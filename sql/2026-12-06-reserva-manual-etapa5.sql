-- Rediseño de la reserva manual · Etapa 5: documentos y reglas finales (6 dic 2026)
-- · Cotización con vigencia de 3 días desde que se envía; vencida no se reserva hasta reabrirla
-- · Cancelar un servicio ya solicitado o confirmado: solo administrador, con cargo opcional al responsable
-- · Cargos al responsable: se ven en Cierres (solo admins) y se rebajan de las comisiones
-- · Página del cliente: vencimiento, "¿Cómo llega?" y sin servicios cancelados

-- ---------- 1. Vigencia de las cotizaciones ----------
alter table public.cotizaciones add column if not exists vence_en timestamptz;

create or replace function public.poner_vencimiento()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.estado in ('cotizacion', 'proceso') and new.enviada_en is not null and new.vence_en is null then
    new.vence_en := new.enviada_en + interval '3 days';
  end if;
  -- Una cotización vencida no pasa a reserva hasta que se reabra (y se revise todo)
  if tg_op = 'UPDATE' and old.estado in ('cotizacion', 'proceso') and new.estado = 'reserva'
     and old.vence_en is not null and old.vence_en < now() then
    raise exception 'La cotización venció el %. Reábrela y revisa precios, horarios y disponibilidad antes de reservar.',
      to_char(old.vence_en at time zone 'America/Costa_Rica', 'DD/MM/YYYY');
  end if;
  return new;
end $$;
drop trigger if exists t_vencimiento on public.cotizaciones;
create trigger t_vencimiento before insert or update of enviada_en, estado on public.cotizaciones
  for each row execute function public.poner_vencimiento();

-- Las cotizaciones abiertas que ya existen arrancan con 3 días desde hoy
update public.cotizaciones set vence_en = now() + interval '3 days'
 where estado in ('cotizacion', 'proceso') and enviada_en is not null and vence_en is null;

create or replace function public.reabrir_vencida(p_id bigint)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare c record; v_nuevo timestamptz := now() + interval '3 days';
begin
  if not es_colaborador() then raise exception 'No autorizado.'; end if;
  select * into c from cotizaciones where id = p_id for update;
  if c.id is null or c.estado not in ('cotizacion', 'proceso') then raise exception 'Solo se reabren cotizaciones.'; end if;
  if c.vence_en is null or c.vence_en >= now() then raise exception 'Esta cotización no está vencida.'; end if;
  update cotizaciones set vence_en = v_nuevo where id = p_id;
  insert into bitacora (cotizacion_id, accion, detalle, usuario_id)
    values (p_id, 'cotización reabierta',
            'Había vencido el ' || to_char(c.vence_en at time zone 'America/Costa_Rica', 'DD/MM/YYYY HH24:MI')
            || '. Revisar precios, horarios y disponibilidad. Nueva vigencia hasta '
            || to_char(v_nuevo at time zone 'America/Costa_Rica', 'DD/MM/YYYY HH24:MI') || '.', auth.uid());
  return v_nuevo;
end $$;
grant execute on function public.reabrir_vencida(bigint) to authenticated;

-- El cliente no puede confirmar una cotización vencida
do $$
declare d text;
begin
  d := pg_get_functiondef('public.confirmar_cotizacion(text,uuid)'::regprocedure);
  if position('vence_en' in d) = 0 then
    d := replace(d, E'and estado = ''proceso'' and enviada_en is not null;',
                    E'and estado = ''proceso'' and enviada_en is not null\r\n     and (vence_en is null or vence_en >= now());');
    if position('vence_en' in d) = 0 then raise exception 'No se pudo ajustar confirmar_cotizacion'; end if;
    execute d;
  end if;
end $$;

-- ---------- 2. Cargos al responsable ----------
create table if not exists public.cargos_responsable (
  id bigserial primary key,
  cotizacion_id bigint not null references public.cotizaciones(id),
  actividad_id bigint references public.actividades(id) on delete set null,
  responsable uuid not null references public.perfiles(id),
  monto numeric(12,2) not null check (monto > 0),
  motivo text not null,
  detalle text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'rebajado', 'anulado')),
  mes_id bigint references public.com_meses(id),
  forma text check (forma in ('efectivo', 'deposito')),
  rebajado_en timestamptz,
  rebajado_por uuid references public.perfiles(id),
  anulado_motivo text,
  creado_por uuid references public.perfiles(id) default auth.uid(),
  creado_en timestamptz not null default now()
);
alter table public.cargos_responsable enable row level security;
drop policy if exists cargos_leer on public.cargos_responsable;
create policy cargos_leer on public.cargos_responsable for select using (es_admin());

create or replace function public.rebajar_cargo(p_id bigint, p_mes bigint, p_forma text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare g record;
begin
  if not es_admin() then raise exception 'Solo un administrador puede rebajar cargos.'; end if;
  select * into g from cargos_responsable where id = p_id for update;
  if g.id is null or g.estado = 'anulado' then raise exception 'No se encontró el cargo.'; end if;
  if p_mes is null then   -- deshacer el rebajo
    update cargos_responsable set estado = 'pendiente', mes_id = null, forma = null, rebajado_en = null, rebajado_por = null where id = p_id;
    return;
  end if;
  if p_forma not in ('efectivo', 'deposito') then raise exception 'Forma no válida.'; end if;
  if exists (select 1 from com_meses where id = p_mes and estado <> 'abierto') then raise exception 'Ese mes de comisiones está cerrado.'; end if;
  update cargos_responsable set estado = 'rebajado', mes_id = p_mes, forma = p_forma, rebajado_en = now(), rebajado_por = auth.uid() where id = p_id;
end $$;

create or replace function public.anular_cargo(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare g record;
begin
  if not es_admin() then raise exception 'Solo un administrador puede anular cargos.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo.'; end if;
  select * into g from cargos_responsable where id = p_id for update;
  if g.id is null then raise exception 'No se encontró el cargo.'; end if;
  update cargos_responsable set estado = 'anulado', anulado_motivo = p_motivo, mes_id = null, forma = null where id = p_id;
  insert into bitacora (cotizacion_id, accion, detalle, usuario_id)
    values (g.cotizacion_id, 'cargo al responsable anulado', '$' || g.monto || ': ' || p_motivo, auth.uid());
end $$;
grant execute on function public.rebajar_cargo(bigint, bigint, text), public.anular_cargo(bigint, text) to authenticated;

-- ---------- 3. Cancelar un servicio (solo administrador) ----------
-- p_cargo: null o {"monto": 25, "responsable": "uuid", "detalle": "..."}
create or replace function public.cancelar_servicio(p_actividad bigint, p_motivo text, p_cargo jsonb default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a record; c record; s record; v_cargo bigint; v_monto numeric; v_resp uuid; v_serv text;
begin
  if not es_admin() then raise exception 'Solo un administrador puede cancelar un servicio.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo de la cancelación.'; end if;
  select * into a from actividades where id = p_actividad for update;
  if a.id is null then raise exception 'No se encontró el servicio.'; end if;
  if a.estado_servicio = 'cancelado' then raise exception 'El servicio ya está cancelado.'; end if;
  select * into c from cotizaciones where id = a.cotizacion_id;
  select nombre into v_serv from servicios where id = a.servicio_id;

  update actividades set estado_servicio = 'cancelado', voucher_habilitado = false,
         operador_confirmado = false, operador_confirmado_en = null
   where id = a.id;
  for s in select id from solicitudes_proveedor where actividad_id = a.id and estado not in ('cancelada', 'cerrada') loop
    perform cancelar_solicitud_interna(s.id, 'Servicio cancelado: ' || p_motivo);
  end loop;

  if p_cargo is not null and coalesce((p_cargo->>'monto')::numeric, 0) > 0 then
    v_monto := round((p_cargo->>'monto')::numeric, 2);
    v_resp := nullif(p_cargo->>'responsable', '')::uuid;
    if v_resp is null or not exists (select 1 from perfiles where id = v_resp) then raise exception 'Elige el responsable del cargo.'; end if;
    insert into cargos_responsable (cotizacion_id, actividad_id, responsable, monto, motivo, detalle)
      values (a.cotizacion_id, a.id, v_resp, v_monto,
              'Cancelación de ' || coalesce(v_serv, 'servicio') || ' (' || c.numero || coalesce('-' || a.codigo_reserva, '') || ')',
              nullif(trim(p_cargo->>'detalle'), ''))
      returning id into v_cargo;
  end if;

  insert into bitacora (cotizacion_id, accion, detalle, usuario_id)
    values (a.cotizacion_id, 'servicio cancelado',
            coalesce(v_serv, 'Servicio') || coalesce(' ' || c.numero || '-' || a.codigo_reserva, '') || ' · ' || to_char(a.fecha, 'DD/MM/YYYY')
            || ': ' || p_motivo
            || case when v_cargo is not null then '. Cargo al responsable (' || (select nombre from perfiles where id = v_resp) || '): $' || v_monto else '' end,
            auth.uid());
  return jsonb_build_object('ok', true, 'cargo', v_cargo);
end $$;
grant execute on function public.cancelar_servicio(bigint, text, jsonb) to authenticated;

-- Un servicio ya solicitado o confirmado de una reserva no se borra: lo cancela un administrador
create or replace function public.proteger_servicio_solicitado()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if exists (select 1 from cotizaciones where id = old.cotizacion_id and estado = 'reserva')
     and old.estado_servicio <> 'cancelado'
     and (old.codigo_reserva is not null
          or exists (select 1 from solicitudes_proveedor where actividad_id = old.id and estado in ('enviada', 'confirmada', 'revisar')))
     and not es_admin() then
    raise exception 'Este servicio ya se pidió al proveedor: solo un administrador puede cancelarlo.';
  end if;
  return old;
end $$;
drop trigger if exists t_proteger_solicitado on public.actividades;
create trigger t_proteger_solicitado before delete on public.actividades
  for each row execute function public.proteger_servicio_solicitado();

-- ---------- 4. Página del cliente ----------
-- vence_en y vencida; "¿Cómo llega?"; los servicios cancelados no aparecen
do $$
declare d text;
begin
  d := pg_get_functiondef('public.ver_cotizacion(text,uuid)'::regprocedure);
  if position('''vence_en''' in d) = 0 then
    d := replace(d, E'''prepago_solicitado'', c.prepago_solicitado,',
                    E'''prepago_solicitado'', c.prepago_solicitado,\n    ''vence_en'', case when c.estado in (''cotizacion'', ''proceso'') then c.vence_en end,\n    ''vencida'', (c.estado in (''cotizacion'', ''proceso'') and c.vence_en < now()),');
    d := replace(d, E'''dejada'', a.lugar_dejada,', E'''dejada'', a.lugar_dejada,\n        ''como_llega'', a.como_llega,');
    d := replace(d, E'where a.cotizacion_id = c.id\n    ), ''[]''::jsonb)', E'where a.cotizacion_id = c.id and a.estado_servicio is distinct from ''cancelado''\n    ), ''[]''::jsonb)');
    if position('''vencida''' in d) = 0 or position('''como_llega''' in d) = 0 or position('is distinct from ''cancelado''' in d) = 0 then
      raise exception 'No se pudo ajustar ver_cotizacion';
    end if;
    execute d;
  end if;
end $$;

-- ---------- 5. Resumen de cotizaciones: vence_en y total sin servicios cancelados ----------
do $$
declare v text;
begin
  v := pg_get_viewdef('public.resumen_cotizaciones'::regclass);
  if position('vence_en' in v) = 0 then
    v := replace(v, E'c.sin_pago_en\n   FROM', E'c.sin_pago_en,\n    c.vence_en\n   FROM');
    v := replace(v, E'GROUP BY actividad_participantes.actividad_id) pp ON ((pp.actividad_id = a.id)))\n          GROUP BY a.cotizacion_id)',
                    E'GROUP BY actividad_participantes.actividad_id) pp ON ((pp.actividad_id = a.id)))\n          WHERE a.estado_servicio IS DISTINCT FROM ''cancelado''::text\n          GROUP BY a.cotizacion_id)');
    if position('vence_en' in v) = 0 or position('DISTINCT FROM ''cancelado''' in v) = 0 then raise exception 'No se pudo ajustar la vista'; end if;
    execute 'create or replace view public.resumen_cotizaciones as ' || v;
  end if;
end $$;
