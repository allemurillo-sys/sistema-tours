-- =====================================================================
-- Reporte de Limpieza · Estadías automáticas (opción A)
-- Fecha: 2026-12-05
--
-- Cuando Operaciones marca una propiedad "Queda: Entra" con N noches, el
-- sistema llena de una vez los días siguientes de esa estadía:
--   · del día siguiente al ingreso hasta la última noche: Amanece Ocupada / Queda Ocupada
--   · el día de salida (ingreso + N):                      Amanece Sale / Queda vacío
--     (el operador indica si queda Libre, Entra o Bloqueada)
-- Reglas:
--   1. Lo manual siempre manda: lo automático lleva la marca "auto" y se puede cambiar.
--   2. Salida anticipada: si un día de la estadía deja de estar Ocupada (ej. Sale),
--      se quitan los días automáticos posteriores de esa estadía.
--   3. Extensión: se corrigen las noches en el día del ingreso. Si ese día ya está
--      archivado, se escriben las noches que faltan en una fila Ocupada (cuenta desde ese día).
--   4. Nunca se sobrescribe un día llenado a mano: si no coincide, se deja un aviso
--      en esa fila y no se sigue llenando después de ella.
--   6. Nunca se tocan días archivados.
--   7. Todo queda en la bitácora (tipo "auto").
-- Las filas automáticas no llevan noches ni pax (igual que hoy las filas Ocupadas).
-- Lo automático no cuenta como "crear el tablero": la bitácora del día sigue diciendo
-- quién de Operaciones lo creó. El límite de 2 días de antelación sigue para lo manual.
-- =====================================================================

-- 1) Columnas nuevas -------------------------------------------------------
alter table hv.ocupacion
  add column if not exists auto boolean not null default false,  -- fila llenada por el sistema
  add column if not exists estadia_ancla date,                   -- día desde el que se calculó (ingreso o extensión)
  add column if not exists estadia_ingreso date,                 -- día de ingreso del huésped (si se conoce)
  add column if not exists estadia_salida date,                  -- día en que sale
  add column if not exists aviso_estadia text,                   -- aviso cuando lo manual no coincide con la estadía
  add column if not exists aviso_ancla date;
create index if not exists ocupacion_estadia_idx on hv.ocupacion (propiedad_id, estadia_ancla) where estadia_ancla is not null;

alter table hv.ocupacion_historial drop constraint if exists ocupacion_historial_tipo_check;
alter table hv.ocupacion_historial add constraint ocupacion_historial_tipo_check
  check (tipo in ('tablero','limpieza','copia','creado','archivo','aviso','alerta','terminado','auto'));

-- 2) Quitar los días automáticos de una estadía después de una fecha ----------
create or replace function hv.ocupacion_estadia_quitar(p_prop bigint, p_ancla date, p_despues date, p_motivo text)
returns integer language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare r hv.ocupacion; n int := 0; v_prop text;
begin
  select nombre into v_prop from hv.propiedades where id = p_prop;
  update hv.ocupacion set aviso_estadia = null, aviso_ancla = null
   where propiedad_id = p_prop and aviso_ancla = p_ancla and fecha > p_despues and not hv.ocupacion_cerrada(fecha);
  update hv.ocupacion set estadia_ancla = null, estadia_ingreso = null, estadia_salida = null
   where propiedad_id = p_prop and estadia_ancla = p_ancla and not auto and fecha > p_despues and not hv.ocupacion_cerrada(fecha);
  for r in select * from hv.ocupacion
            where propiedad_id = p_prop and estadia_ancla = p_ancla and auto and fecha > p_despues and not hv.ocupacion_cerrada(fecha)
            order by fecha for update loop
    if r.limpieza is null and r.nota is null then
      delete from hv.ocupacion where fecha = r.fecha and propiedad_id = p_prop;
    else  -- tiene marca de limpieza o nota: se conserva eso y se vacía lo demás
      update hv.ocupacion set estado = null, entrada = null, noches = null, pax = null, auto = false,
             estadia_ancla = null, estadia_ingreso = null, estadia_salida = null, actualizado_por = auth.uid(), actualizado_en = now()
       where fecha = r.fecha and propiedad_id = p_prop;
    end if;
    insert into hv.ocupacion_historial (fecha, propiedad_id, propiedad_nombre, usuario_id, tipo, detalle)
    values (r.fecha, p_prop, v_prop, auth.uid(), 'auto', 'Automático quitado: ' || p_motivo);
    n := n + 1;
  end loop;
  return n;
end $f$;

-- 3) Llenar los días de una estadía. Devuelve el último día que quedó cubierto ---
create or replace function hv.ocupacion_estadia_llenar(p_prop bigint, p_ancla date, p_noches integer, p_ingreso date)
returns date language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare v_sal date := p_ancla + p_noches; x date; r hv.ocupacion; v_e text; v_q text; v_prop text;
        v_fin date := p_ancla; v_origen text; v_det text;
begin
  if p_noches is null or p_noches < 1 then return p_ancla; end if;
  select nombre into v_prop from hv.propiedades where id = p_prop;
  v_origen := case when p_ingreso = p_ancla then 'el ingreso del ' || to_char(p_ancla, 'DD/MM') || ' (' || p_noches || (case when p_noches = 1 then ' noche)' else ' noches)' end)
                   else 'lo indicado el ' || to_char(p_ancla, 'DD/MM') || ' (' || p_noches || (case when p_noches = 1 then ' noche más)' else ' noches más)' end) end;
  for x in select d::date from generate_series(p_ancla + 1, v_sal, interval '1 day') d loop
    if hv.ocupacion_cerrada(x) then v_fin := x; continue; end if;
    v_e := case when x < v_sal then 'OCUPADA' else 'SALE' end;
    v_q := case when x < v_sal then 'OCUPADA' end;
    select * into r from hv.ocupacion where fecha = x and propiedad_id = p_prop for update;

    if not found or r.auto or (r.estado is null and r.entrada is null) then
      -- Día libre para el sistema (sin datos o ya automático)
      if found and r.auto and r.estado is not distinct from v_e and r.entrada is not distinct from v_q
         and r.estadia_ancla = p_ancla and r.estadia_salida = v_sal and r.estadia_ingreso is not distinct from p_ingreso then
        v_fin := x; continue;                                    -- ya estaba igual
      end if;
      insert into hv.ocupacion as o (fecha, propiedad_id, estado, entrada, noches, pax, auto, estadia_ancla, estadia_ingreso, estadia_salida,
                                     aviso_estadia, aviso_ancla, actualizado_por, actualizado_en)
      values (x, p_prop, v_e, v_q, null, null, true, p_ancla, p_ingreso, v_sal, null, null, auth.uid(), now())
      on conflict (fecha, propiedad_id) do update set estado = excluded.estado, entrada = excluded.entrada, noches = null, pax = null,
        auto = true, estadia_ancla = excluded.estadia_ancla, estadia_ingreso = excluded.estadia_ingreso, estadia_salida = excluded.estadia_salida,
        aviso_estadia = null, aviso_ancla = null, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
      v_det := 'Automático según ' || v_origen || ': '
        || case when v_e = 'OCUPADA'
                then 'amanece Ocupada y queda Ocupada' || coalesce(' · noche ' || (x - p_ingreso + 1) || ' de ' || (v_sal - p_ingreso), '')
                else 'amanece en Sale (falta indicar cómo queda)' end;
      insert into hv.ocupacion_historial (fecha, propiedad_id, propiedad_nombre, usuario_id, tipo, detalle)
      values (x, p_prop, v_prop, auth.uid(), 'auto', v_det);
      v_fin := x;

    elsif (x < v_sal and r.estado = 'OCUPADA') or (x = v_sal and r.estado = 'SALE') then
      -- Lo puso alguien a mano y coincide: solo se asocia a la estadía (para mostrar noche y salida)
      update hv.ocupacion set estadia_ancla = p_ancla, estadia_ingreso = p_ingreso, estadia_salida = v_sal,
             aviso_estadia = null, aviso_ancla = null
       where fecha = x and propiedad_id = p_prop;
      v_fin := x;

    else
      -- Lo puso alguien a mano y NO coincide: no se toca, se deja un aviso y no se sigue llenando
      update hv.ocupacion set aviso_ancla = p_ancla,
             aviso_estadia = 'Según ' || v_origen || ', ' || case when x < v_sal
               then 'debería seguir Ocupada (sale el ' || to_char(v_sal, 'DD/MM') || '). Revise si el huésped salió antes o corrija las noches.'
               else 'este día debería amanecer en Sale.' end
       where fecha = x and propiedad_id = p_prop;
      v_fin := x;   -- lo automático que hubiera después de este día se quita
      exit;
    end if;
  end loop;
  return v_fin;
end $f$;

-- 4) Recalcular después de que Operaciones guarda una fila --------------------
create or replace function hv.ocupacion_estadia_recalcular(p_fecha date, p_prop bigint, v_old hv.ocupacion, v_new hv.ocupacion, p_cambios jsonb)
returns void language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare v_es_ancla boolean; v_toca boolean; v_fin date; v_ingreso date;
begin
  v_toca := p_cambios ?| array['estado','entrada','noches'];
  if not v_toca then return; end if;

  -- a) Era un día de una estadía y dejó de estar Ocupada: la estadía termina aquí (salida anticipada)
  if v_old.estadia_ancla is not null and v_old.estadia_ancla <> p_fecha and p_fecha < v_old.estadia_salida
     and v_new.estado is distinct from 'OCUPADA' then
    perform hv.ocupacion_estadia_quitar(p_prop, v_old.estadia_ancla, p_fecha,
      'la estadía terminó antes (se cambió el ' || to_char(p_fecha, 'DD/MM') || ')');
    update hv.ocupacion set estadia_ancla = case when estado = 'SALE' then estadia_ancla end,
           estadia_ingreso = case when estado = 'SALE' then estadia_ingreso end,
           estadia_salida = case when estado = 'SALE' then p_fecha end
     where fecha = p_fecha and propiedad_id = p_prop;
  end if;

  -- b) ¿Esta fila define una estadía? Entra con noches, u Ocupada con noches (extensión: noches que faltan desde este día)
  v_es_ancla := coalesce(v_new.noches, 0) >= 1 and v_new.entrada in ('ENTRA', 'OCUPADA');
  if v_es_ancla then
    v_ingreso := case when v_new.entrada = 'ENTRA' then p_fecha else v_old.estadia_ingreso end;
    -- Si era parte de otra estadía (extensión o cambio), esa otra se corta aquí
    if v_new.entrada = 'OCUPADA' and v_old.estadia_ancla is not null and v_old.estadia_ancla <> p_fecha then
      perform hv.ocupacion_estadia_quitar(p_prop, v_old.estadia_ancla, p_fecha, 'se indicaron nuevas noches el ' || to_char(p_fecha, 'DD/MM'));
      update hv.ocupacion set estadia_salida = p_fecha + v_new.noches where fecha = p_fecha and propiedad_id = p_prop;
    end if;
    v_fin := hv.ocupacion_estadia_llenar(p_prop, p_fecha, v_new.noches, v_ingreso);
    perform hv.ocupacion_estadia_quitar(p_prop, p_fecha, v_fin, 'cambiaron las noches del ' || to_char(p_fecha, 'DD/MM'));
  elsif exists (select 1 from hv.ocupacion where propiedad_id = p_prop and fecha > p_fecha and (estadia_ancla = p_fecha or aviso_ancla = p_fecha)) then
    perform hv.ocupacion_estadia_quitar(p_prop, p_fecha, p_fecha, 'se quitó el ingreso o las noches del ' || to_char(p_fecha, 'DD/MM'));
  end if;
end $f$;

-- 5) Guardado por campo: ahora marca la fila como manual y recalcula la estadía ---
create or replace function hv.ocupacion_guardar_campos(p_fecha date, p_propiedad bigint, p_cambios jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'hv', 'public'
as $function$
declare v_old hv.ocupacion; v_new hv.ocupacion; v_det text[] := '{}'; v_prop text;
        v_estado text; v_entrada text; v_noches int; v_pax int; v_nota text;
        num_ok constant text := '^\s*\d{1,4}\s*$';
begin
  if not hv.tengo('ocupacion_editar') then raise exception 'No tiene permiso para llenar el Reporte de Limpieza'; end if;
  if hv.ocupacion_cerrada(p_fecha) then raise exception 'Este reporte ya está archivado (se cierra a las 8:15 p. m.) y no se puede editar'; end if;
  perform hv.ocupacion_revisar_antelacion(p_fecha);
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' then raise exception 'No hay cambios para guardar'; end if;
  select nombre into v_prop from hv.propiedades where id = p_propiedad;
  if v_prop is null then raise exception 'La propiedad no existe'; end if;

  -- Se bloquea la fila mientras se guarda: dos cambios seguidos se aplican uno tras otro, sin pisarse
  select * into v_old from hv.ocupacion where fecha = p_fecha and propiedad_id = p_propiedad for update;

  v_estado := v_old.estado; v_entrada := v_old.entrada; v_noches := v_old.noches; v_pax := v_old.pax; v_nota := v_old.nota;
  if p_cambios ? 'estado'  then v_estado  := nullif(nullif(trim(coalesce(p_cambios->>'estado', '')), ''), '-'); end if;
  if p_cambios ? 'entrada' then v_entrada := nullif(nullif(trim(coalesce(p_cambios->>'entrada', '')), ''), '-'); end if;
  if p_cambios ? 'noches'  then
    v_noches := case when coalesce(p_cambios->>'noches', '') ~ num_ok then least(greatest((p_cambios->>'noches')::numeric, 0), 365)::int end;
  end if;
  if p_cambios ? 'pax' then
    v_pax := case when coalesce(p_cambios->>'pax', '') ~ num_ok then least(greatest((p_cambios->>'pax')::numeric, 0), 99)::int end;
  end if;
  if p_cambios ? 'nota' then v_nota := nullif(left(trim(coalesce(p_cambios->>'nota', '')), 200), ''); end if;

  -- Regla: si amanece Ocupada, queda Ocupada (el huésped sigue); si deja de amanecer Ocupada, "Queda Ocupada" se limpia
  if p_cambios ? 'estado' and not p_cambios ? 'entrada' then
    if v_estado = 'OCUPADA' then v_entrada := 'OCUPADA';
    elsif v_entrada = 'OCUPADA' then v_entrada := null; end if;
  end if;
  if v_estado = 'OCUPADA' and v_entrada is distinct from 'OCUPADA' and v_entrada is not null then
    raise exception 'Si la propiedad amanece Ocupada, solo puede quedar Ocupada (el huésped sigue)';
  end if;
  if v_entrada = 'OCUPADA' and v_estado is distinct from 'OCUPADA' and v_estado is not null then
    raise exception '"Queda ocupada" solo aplica cuando la propiedad amanece Ocupada';
  end if;

  if v_old.estado  is distinct from v_estado  then v_det := v_det || ('Amanece: ' || coalesce(initcap(v_old.estado), '—') || ' → ' || coalesce(initcap(v_estado), '—')); end if;
  if v_old.entrada is distinct from v_entrada then v_det := v_det || ('Queda: '   || coalesce(initcap(v_old.entrada), '—') || ' → ' || coalesce(initcap(v_entrada), '—')); end if;
  if v_old.noches  is distinct from v_noches  then v_det := v_det || ('Noches: '  || coalesce(v_old.noches::text, '—') || ' → ' || coalesce(v_noches::text, '—')); end if;
  if v_old.pax     is distinct from v_pax     then v_det := v_det || ('Pax: '     || coalesce(v_old.pax::text, '—') || ' → ' || coalesce(v_pax::text, '—')); end if;
  if v_old.nota    is distinct from v_nota    then v_det := v_det || ('Nota: '    || coalesce(v_nota, '(borrada)')); end if;
  if array_length(v_det, 1) is null then
    return to_jsonb(v_old);            -- nada cambió: se devuelve lo guardado (puede ser null si la fila no existe)
  end if;

  perform hv.ocupacion_marcar_creador(p_fecha);
  insert into hv.ocupacion as o (fecha, propiedad_id, estado, entrada, noches, pax, nota, auto, actualizado_por, actualizado_en)
  values (p_fecha, p_propiedad, v_estado, v_entrada, v_noches, v_pax, v_nota, false, auth.uid(), now())
  on conflict (fecha, propiedad_id) do update set estado = excluded.estado, entrada = excluded.entrada, noches = excluded.noches,
    pax = excluded.pax, nota = excluded.nota, auto = false,
    aviso_estadia = case when p_cambios ?| array['estado','entrada','noches'] then null else o.aviso_estadia end,
    aviso_ancla   = case when p_cambios ?| array['estado','entrada','noches'] then null else o.aviso_ancla end,
    actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en
  returning * into v_new;

  insert into hv.ocupacion_historial (fecha, propiedad_id, propiedad_nombre, usuario_id, tipo, detalle)
  values (p_fecha, p_propiedad, v_prop, auth.uid(), 'tablero', array_to_string(v_det, ' · '));

  -- Estadía: llena, corta o quita los días siguientes según lo que cambió
  perform hv.ocupacion_estadia_recalcular(p_fecha, p_propiedad, v_old, v_new, p_cambios);
  select * into v_new from hv.ocupacion where fecha = p_fecha and propiedad_id = p_propiedad;
  return to_jsonb(v_new);
end $function$;

-- 6) "Armar desde el día anterior": ya no reemplaza lo que el día tiene lleno -----
--    (incluido lo automático) y no copia las noches a las filas Ocupadas.
create or replace function hv.ocupacion_copiar(p_desde date, p_hasta date)
returns integer language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare n integer;
begin
  if not hv.tengo('ocupacion_editar') then raise exception 'No tiene permiso para llenar el Reporte de Limpieza'; end if;
  if hv.ocupacion_cerrada(p_hasta) then raise exception 'Este reporte ya está archivado (se cierra a las 8:15 p. m.) y no se puede editar'; end if;
  perform hv.ocupacion_revisar_antelacion(p_hasta);
  insert into hv.ocupacion as o (fecha, propiedad_id, estado, entrada, noches, pax, actualizado_por, actualizado_en)
  select p_hasta, a.propiedad_id,
         case a.entrada when 'ENTRA' then 'OCUPADA' when 'OCUPADA' then 'OCUPADA' else 'LIBRE' end,
         case a.entrada when 'ENTRA' then 'OCUPADA' when 'OCUPADA' then 'OCUPADA' when 'BLOQUEADA' then 'BLOQUEADA' else null end,
         null, null, auth.uid(), now()
    from hv.ocupacion a
   where a.fecha = p_desde and a.entrada is not null
  on conflict (fecha, propiedad_id) do update set estado = excluded.estado, entrada = excluded.entrada,
    actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en
   where o.estado is null and o.entrada is null;
  get diagnostics n = row_count;
  if n > 0 then perform hv.ocupacion_marcar_creador(p_hasta); end if;
  insert into hv.ocupacion_historial (fecha, usuario_id, tipo, detalle)
  values (p_hasta, auth.uid(), 'copia', 'Día armado desde el ' || to_char(p_desde, 'DD/MM/YYYY') || ': lo que ese día "Queda" pasó a "Amanece" (' || n || ' propiedades; lo ya lleno no se tocó)');
  return n;
end $f$;

-- 7) Permisos: las funciones internas no se llaman desde la app --------------
revoke all on function hv.ocupacion_estadia_quitar(bigint, date, date, text) from public, anon, authenticated;
revoke all on function hv.ocupacion_estadia_llenar(bigint, date, integer, date) from public, anon, authenticated;
revoke all on function hv.ocupacion_estadia_recalcular(date, bigint, hv.ocupacion, hv.ocupacion, jsonb) from public, anon, authenticated;
revoke all on function hv.ocupacion_guardar_campos(date, bigint, jsonb) from public, anon;
grant execute on function hv.ocupacion_guardar_campos(date, bigint, jsonb) to authenticated, service_role;

-- 8) Estadías que ya están en curso hoy: se llenan sus próximos días ----------
--    (ingresos de los últimos 30 días con noches, que todavía no salen y que
--     siguen Ocupadas sin interrupción hasta hoy)
do $$
declare e record;
begin
  for e in
    select distinct on (a.propiedad_id) a.propiedad_id, a.fecha, a.noches
      from hv.ocupacion a
     where a.entrada = 'ENTRA' and a.noches >= 1
       and a.fecha between hv.ocupacion_hoy() - 30 and hv.ocupacion_hoy()
       and a.fecha + a.noches > hv.ocupacion_hoy()
     order by a.propiedad_id, a.fecha desc
  loop
    if not exists (select 1 from generate_series(e.fecha + 1, hv.ocupacion_hoy(), interval '1 day') d
                    where not exists (select 1 from hv.ocupacion o where o.propiedad_id = e.propiedad_id and o.fecha = d::date and o.estado = 'OCUPADA')) then
      perform hv.ocupacion_estadia_llenar(e.propiedad_id, e.fecha, e.noches, e.fecha);
    end if;
  end loop;
end $$;
