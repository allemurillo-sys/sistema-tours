-- =====================================================
-- PIZARRA DE INGRESOS: alertas contra el Reporte de Limpieza
-- Limpieza alimenta y alerta; la pizarra NUNCA cambia Limpieza, y Limpieza nunca pisa lo que escribió un usuario.
-- La semana se puede llenar por adelantado. Cada ingreso de hoy en adelante se compara con Limpieza al leerlo:
-- la alerta desaparece sola cuando se corrige en cualquiera de los dos lados.
-- =====================================================

-- null = todo coincide (o Limpieza todavía no dice nada de esa casa ese día)
create or replace function public.ing_alerta(i ingresos)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_prop bigint; o record; a text[] := '{}'; v_p int; v_n int;
begin
  if i.fecha < (now() at time zone 'America/Costa_Rica')::date then return null; end if;
  select hv_propiedad_id into v_prop from ing_casas where id = i.casa_id;
  if v_prop is null then return null; end if;   -- casa que no está en Limpieza: solo se lleva a mano
  select entrada, pax::int as pax, noches::int as noches into o from hv.ocupacion where fecha = i.fecha and propiedad_id = v_prop;

  if o.entrada = 'ENTRA' then
    if o.pax <> i.personas then v_p := o.pax; a := a || ('Limpieza indica ' || o.pax || case when o.pax = 1 then ' persona' else ' personas' end); end if;
    if o.noches <> i.noches then v_n := o.noches; a := a || ('Limpieza indica ' || o.noches || case when o.noches = 1 then ' noche' else ' noches' end); end if;
  elsif o.entrada = 'OCUPADA' then a := a || 'Limpieza: sigue ocupada ese día'::text;
  elsif o.entrada = 'LIBRE' then a := a || 'Limpieza: queda libre, no hay ingreso'::text;
  elsif o.entrada = 'BLOQUEADA' then a := a || 'Limpieza: está bloqueada'::text;
  elsif o.entrada is not null then a := a || 'Limpieza no la tiene como ingreso'::text;
  elsif (i.hv_fecha = i.fecha and i.hv_propiedad_id = v_prop and not i.en_limpieza)
     or exists (select 1 from hv.ocupacion_dia where fecha = i.fecha and terminado_en is not null) then
    a := a || 'Limpieza no la tiene como ingreso'::text;
  end if;
  if i.en_limpieza and i.hv_propiedad_id = v_prop and i.hv_fecha <> i.fecha then
    a := a || ('En Limpieza entra el ' || to_char(i.hv_fecha, 'DD/MM')); end if;

  if cardinality(a) = 0 then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object('t', to_jsonb(a), 'p', v_p, 'n', v_n));
end $$;
revoke all on function public.ing_alerta(ingresos) from public, anon, authenticated;

create or replace function public.ing_desde_limpieza(p_fecha date, p_prop bigint, p_entra boolean, p_noches int, p_pax int)
returns void language plpgsql security definer set search_path to 'public' as $$
declare i ingresos; c ing_casas; v_nombre text; v_solo boolean;
begin
  select * into i from ingresos where hv_fecha = p_fecha and hv_propiedad_id = p_prop for update;

  if not p_entra then
    if i.id is null then return; end if;
    if i.eliminado_en is not null then
      update ingresos set hv_fecha = null, hv_propiedad_id = null, en_limpieza = false where id = i.id;
      return;
    end if;
    select * into c from ing_casas where id = i.casa_id;
    if i.creado_por is null and i.huesped is null and i.nota is null and i.hora_modo = 'pendiente' and not i.cobro and i.completado_en is null
       and i.personas is not distinct from i.hv_personas and i.noches is not distinct from i.hv_noches and i.fecha = i.hv_fecha then
      delete from ingresos where id = i.id;
      perform ing_anotar(null, null, null, c.nombre || ': se quitó de Limpieza');
    elsif i.en_limpieza then
      update ingresos set en_limpieza = false, actualizado_en = now() where id = i.id;
      perform ing_anotar(i.id, 'limpieza', 'Ya no aparece como ingreso en Limpieza', c.nombre || ': revisar, ya no está en Limpieza');
    end if;
    return;
  end if;

  select * into c from ing_casas where hv_propiedad_id = p_prop;
  if c.id is null then   -- casa nueva en Limpieza: se agrega sola (el usuario define luego su tipo)
    select nombre into v_nombre from hv.propiedades where id = p_prop;
    if v_nombre is null then return; end if;
    update ing_casas set hv_propiedad_id = p_prop where lower(nombre) = lower(v_nombre) and hv_propiedad_id is null returning * into c;
    if c.id is null then
      insert into ing_casas (nombre, tipo, hv_propiedad_id) values (left(v_nombre, 40), 'ir', p_prop) returning * into c;
    end if;
  end if;

  if i.id is not null then
    if i.eliminado_en is not null then return; end if;
    if i.hv_personas is not distinct from p_pax and i.hv_noches is not distinct from p_noches and i.en_limpieza then return; end if;
    -- Si nadie la ha tocado, sigue a Limpieza. Si un usuario ya la trabajó, no se cambia nada: la pizarra alerta (ing_alerta)
    v_solo := i.creado_por is null and i.huesped is null and i.nota is null and i.hora_modo = 'pendiente' and not i.cobro and i.completado_en is null;
    update ingresos set
      personas = case when personas is null or (v_solo and personas is not distinct from hv_personas) then p_pax else personas end,
      noches = case when noches is null or (v_solo and noches is not distinct from hv_noches) then p_noches else noches end,
      hv_personas = p_pax, hv_noches = p_noches, en_limpieza = true, actualizado_en = now()
    where id = i.id;
    perform ing_anotar(i.id, 'limpieza', 'Limpieza indica ' || coalesce(p_pax::text, '—') || ' personas, ' || coalesce(p_noches::text, '—') || ' noches', c.nombre || case when v_solo then ': datos de Limpieza actualizados' else ': Limpieza cambió, revisar' end);
    return;
  end if;

  -- ¿Ya lo había agregado un usuario a mano? Se une, sin duplicar ni cambiar lo que escribió
  select * into i from ingresos where fecha = p_fecha and casa_id = c.id and eliminado_en is null order by id limit 1 for update;
  if i.id is not null then
    update ingresos set hv_fecha = p_fecha, hv_propiedad_id = p_prop, hv_personas = p_pax, hv_noches = p_noches, en_limpieza = true,
      personas = coalesce(personas, p_pax), noches = coalesce(noches, p_noches), actualizado_en = now() where id = i.id;
    perform ing_anotar(i.id, 'limpieza', 'Unido con el ingreso de Limpieza', c.nombre || ': unido con Limpieza');
    return;
  end if;

  insert into ingresos (fecha, casa_id, tipo, personas, noches, hv_fecha, hv_propiedad_id, hv_personas, hv_noches, en_limpieza)
  values (p_fecha, c.id, c.tipo, p_pax, p_noches, p_fecha, p_prop, p_pax, p_noches, true) returning * into i;
  perform ing_anotar(i.id, 'creado', 'Traído de Limpieza', c.nombre || ': nuevo ingreso');
end $$;

-- Un problema aquí nunca debe impedir guardar el Reporte de Limpieza
create or replace function public.ing_trg_limpieza()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_fecha date; v_prop bigint;
begin
  begin
    if tg_op = 'UPDATE' and (new.entrada, new.noches, new.pax) is not distinct from (old.entrada, old.noches, old.pax) then return null; end if;
    if tg_op = 'DELETE' then
      v_fecha := old.fecha; v_prop := old.propiedad_id;
      if old.entrada = 'ENTRA' then perform ing_desde_limpieza(old.fecha, old.propiedad_id, false, null, null); end if;
    else
      v_fecha := new.fecha; v_prop := new.propiedad_id;
      if new.entrada = 'ENTRA' or (tg_op = 'UPDATE' and old.entrada = 'ENTRA') then
        perform ing_desde_limpieza(new.fecha, new.propiedad_id, new.entrada is not distinct from 'ENTRA', new.noches::int, new.pax::int);
      end if;
    end if;
    -- Que la pizarra se entere aunque la casa no entre (alerta de libre, ocupada o bloqueada)
    if (tg_op <> 'DELETE' and new.entrada = 'ENTRA') or (tg_op <> 'INSERT' and old.entrada = 'ENTRA')
       or exists (select 1 from ingresos i join ing_casas c on c.id = i.casa_id where i.fecha = v_fecha and c.hv_propiedad_id = v_prop and i.eliminado_en is null) then
      update ing_version set v = v + 1 where id = 1;
    end if;
  exception when others then
    raise warning 'Pizarra de ingresos: %', sqlerrm;
  end;
  return null;
end $$;

-- Al terminar el reporte del día, las casas que Limpieza no incluyó también se alertan
create or replace function public.ing_trg_limpieza_dia()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  begin
    update ing_version set v = v + 1 where id = 1;
  exception when others then
    raise warning 'Pizarra de ingresos: %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.ing_trg_limpieza_dia() from public, anon, authenticated;
drop trigger if exists ing_limpieza_dia on hv.ocupacion_dia;
create trigger ing_limpieza_dia after update of terminado_en on hv.ocupacion_dia
  for each row when (old.terminado_en is distinct from new.terminado_en) execute function public.ing_trg_limpieza_dia();

create or replace function public.ing_datos_semana(p_lunes date, p_completo boolean, p_interno boolean)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'hoy', (now() at time zone 'America/Costa_Rica')::date,
    'cambio', (select jsonb_build_object('en', en, 'detalle', detalle, 'id', ingreso_id) from ing_version where id = 1),
    'ingresos', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', i.id, 'f', i.fecha, 'casa', c.nombre, 'tipo', i.tipo,
        'huesped', case when p_completo or i.huesped is null then i.huesped
                        else split_part(i.huesped, ' ', 1) || coalesce(' ' || nullif(left(split_part(i.huesped, ' ', 2), 1), '') || '.', '') end,
        'p', i.personas, 'n', i.noches, 'modo', i.hora_modo, 'h', to_char(i.hora, 'HH24:MI'), 'h2', to_char(i.hora_fin, 'HH24:MI'),
        'cobro', nullif(i.cobro, false), 'nota', i.nota, 'ok', i.completado_en)
        || case when p_interno then jsonb_build_object('casa_id', i.casa_id, 'ok_por', (select nombre from perfiles where id = i.completado_por),
             'hv', i.hv_fecha is not null, 'en_limp', true, 'al', ing_alerta(i),
             'mapa', (select nullif(u.enlace, '') from propiedades_ubicacion u where u.propiedad_id = c.propiedad_id)) else jsonb_strip_nulls(jsonb_build_object('rev', case when ing_alerta(i) is not null then true end)) end)
        order by i.fecha, i.id)
      from ingresos i join ing_casas c on c.id = i.casa_id
      where i.eliminado_en is null and i.fecha between p_lunes and p_lunes + 6), '[]'::jsonb),
    -- Entran según Limpieza, pero no están en la pizarra (por ejemplo, se eliminaron)
    'faltan', case when p_interno then coalesce((select jsonb_agg(jsonb_build_object('f', o.fecha, 'casa_id', c.id, 'casa', c.nombre, 'tipo', c.tipo, 'p', o.pax::int, 'n', o.noches::int) order by o.fecha, c.nombre)
      from hv.ocupacion o join ing_casas c on c.hv_propiedad_id = o.propiedad_id
      where o.entrada = 'ENTRA' and o.fecha between greatest(p_lunes, (now() at time zone 'America/Costa_Rica')::date) and p_lunes + 6
        and not exists (select 1 from ingresos i where i.eliminado_en is null
          and ((i.fecha = o.fecha and i.casa_id = c.id) or (i.hv_fecha = o.fecha and i.hv_propiedad_id = o.propiedad_id)))), '[]'::jsonb) end,
    'notas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'texto', texto) order by id) from ing_notas where eliminado_en is null), '[]'::jsonb));
$$;

-- Sin la opción de corregir Limpieza: la pizarra ya no escribe en Limpieza
create or replace function public.ing_guardar(p jsonb)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint; o ingresos; n ingresos; c ing_casas; co ing_casas; d text[] := '{}'; v_res text;
begin
  if not ing_puede() then raise exception 'No tienes permiso para modificar la pizarra de ingresos'; end if;
  if v_id is not null then
    select * into o from ingresos where id = v_id and eliminado_en is null for update;
    if o.id is null then raise exception 'Este ingreso ya no existe. Actualiza la pizarra.'; end if;
    n := o;
  else
    n.hora_modo := 'pendiente'; n.cobro := false; n.tipo := null;
  end if;

  if p ? 'casa_id' then n.casa_id := nullif(p->>'casa_id', '')::bigint; end if;
  if p ? 'fecha' then n.fecha := nullif(p->>'fecha', '')::date; end if;
  select * into c from ing_casas where id = n.casa_id;
  if c.id is null then raise exception 'Elige la propiedad'; end if;
  if n.fecha is null then raise exception 'Indica la fecha de ingreso'; end if;
  if p ? 'tipo' then n.tipo := p->>'tipo'; end if;
  n.tipo := coalesce(n.tipo, c.tipo);
  if p ? 'huesped' then n.huesped := nullif(left(trim(coalesce(p->>'huesped', '')), 80), ''); end if;
  if p ? 'personas' then n.personas := nullif(p->>'personas', '')::int; end if;
  if p ? 'noches' then n.noches := nullif(p->>'noches', '')::int; end if;
  if p ? 'cobro' then n.cobro := coalesce((p->>'cobro')::boolean, false); end if;
  if p ? 'nota' then n.nota := nullif(trim(coalesce(p->>'nota', '')), ''); end if;
  if p ? 'hora_modo' then
    n.hora_modo := p->>'hora_modo'; n.hora := nullif(p->>'hora', '')::time; n.hora_fin := nullif(p->>'hora_fin', '')::time;
  end if;
  if n.tipo = 'auto' then n.completado_en := null; n.completado_por := null; end if;
  if n.hora_modo = 'pendiente' then n.hora := null; n.hora_fin := null; end if;
  if n.hora_modo = 'fija' then n.hora_fin := null; if n.hora is null then raise exception 'Indica la hora de ingreso'; end if; end if;
  if n.hora_modo = 'rango' and (n.hora is null or n.hora_fin is null or n.hora_fin <= n.hora) then
    raise exception 'La hora "Desde" debe ser anterior a la hora "Hasta"'; end if;
  if n.tipo = 'auto' and length(n.nota) > 60 then raise exception 'La nota de un ingreso autónomo puede tener hasta 60 caracteres'; end if;
  if length(n.nota) > 160 then raise exception 'La nota puede tener hasta 160 caracteres'; end if;
  if (v_id is null or n.fecha <> o.fecha or n.casa_id <> o.casa_id)
     and exists (select 1 from ingresos where fecha = n.fecha and casa_id = n.casa_id and eliminado_en is null and id is distinct from v_id) then
    raise exception 'Ya hay un ingreso de % ese día. Ábrelo para modificarlo.', c.nombre;
  end if;

  if v_id is null then
    insert into ingresos (fecha, casa_id, tipo, huesped, personas, noches, hora_modo, hora, hora_fin, cobro, nota, creado_por)
    values (n.fecha, n.casa_id, n.tipo, n.huesped, n.personas, n.noches, n.hora_modo, n.hora, n.hora_fin, n.cobro, n.nota, auth.uid())
    returning id into v_id;
    -- Si ese día ya estaba en Limpieza (y se había eliminado de la pizarra), queda unido
    perform ing_anotar(v_id, 'creado', 'Agregado a mano', c.nombre || ': nuevo ingreso');
    return v_id;
  end if;

  if n.casa_id <> o.casa_id then select * into co from ing_casas where id = o.casa_id; d := d || ('Propiedad: ' || co.nombre || ' → ' || c.nombre); end if;
  if n.fecha <> o.fecha then d := d || ('Fecha: ' || to_char(o.fecha, 'DD/MM') || ' → ' || to_char(n.fecha, 'DD/MM')); end if;
  if n.tipo <> o.tipo then d := d || (case n.tipo when 'auto' then 'Pasó a ingreso autónomo' else 'Pasó a check-in en persona' end); end if;
  if n.huesped is distinct from o.huesped then d := d || ('Huésped: ' || coalesce(o.huesped, '—') || ' → ' || coalesce(n.huesped, '—')); end if;
  if n.personas is distinct from o.personas then d := d || ('Personas: ' || coalesce(o.personas::text, '—') || ' → ' || coalesce(n.personas::text, '—')); end if;
  if n.noches is distinct from o.noches then d := d || ('Noches: ' || coalesce(o.noches::text, '—') || ' → ' || coalesce(n.noches::text, '—')); end if;
  if (n.hora_modo, n.hora, n.hora_fin) is distinct from (o.hora_modo, o.hora, o.hora_fin) then
    d := d || ('Hora: ' || ing_hora_texto(o.hora_modo, o.hora, o.hora_fin) || ' → ' || ing_hora_texto(n.hora_modo, n.hora, n.hora_fin)); end if;
  if n.cobro <> o.cobro then d := d || (case when n.cobro then 'Venta por cobrar: sí' else 'Venta por cobrar: no' end); end if;
  if n.nota is distinct from o.nota then d := d || ('Nota: ' || coalesce(n.nota, '(borrada)')); end if;

  if array_length(d, 1) is not null then
    update ingresos set fecha = n.fecha, casa_id = n.casa_id, tipo = n.tipo, huesped = n.huesped, personas = n.personas, noches = n.noches,
      hora_modo = n.hora_modo, hora = n.hora, hora_fin = n.hora_fin, cobro = n.cobro, nota = n.nota,
      completado_en = n.completado_en, completado_por = n.completado_por, actualizado_en = now() where id = v_id;
    v_res := case when (n.hora_modo, n.hora, n.hora_fin) is distinct from (o.hora_modo, o.hora, o.hora_fin)
      then c.nombre || ': ' || ing_hora_texto(n.hora_modo, n.hora, n.hora_fin) else c.nombre || ': ' || lower(left(d[1], 1)) || substr(d[1], 2) end;
    perform ing_anotar(v_id, 'editado', array_to_string(d, ' · '), v_res);
  end if;

  return v_id;
end $$;

update public.ing_version set v = v + 1 where id = 1;
