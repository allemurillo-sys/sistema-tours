-- Rediseño de la reserva manual · Etapa 4: después de la reserva (6 dic 2026)
-- · Un mensaje por proveedor: grupos de solicitudes P con un solo enlace (cada servicio conserva su P)
-- · El R nace solo cuando el proveedor confirma (en el enlace o registrado por chat)
-- · Tiquete automático cuando el servicio está confirmado y pagado

-- ---------- Grupos de solicitudes (un enlace por proveedor y reserva) ----------
create table if not exists public.solicitud_grupos (
  id bigserial primary key,
  token uuid not null unique default gen_random_uuid(),
  cotizacion_id bigint not null references public.cotizaciones(id),
  operador_id bigint references public.operadores(id),
  creado_por uuid references public.perfiles(id) default auth.uid(),
  creado_en timestamptz not null default now()
);
alter table public.solicitud_grupos enable row level security;
drop policy if exists solicitud_grupos_leer on public.solicitud_grupos;
create policy solicitud_grupos_leer on public.solicitud_grupos for select using (es_colaborador());
alter table public.solicitudes_proveedor add column if not exists grupo_id bigint references public.solicitud_grupos(id);

-- Agrupa solicitudes del mismo proveedor y reserva; reutiliza el grupo si ya lo tienen
create or replace function public.agrupar_solicitudes(p_ids bigint[])
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_cot bigint; v_op bigint; v_grupo bigint; v_token uuid;
begin
  if not es_colaborador() then raise exception 'No autorizado.'; end if;
  select min(cotizacion_id), min(operador_id) into v_cot, v_op from solicitudes_proveedor where id = any(p_ids);
  if v_cot is null then raise exception 'No se encontraron las solicitudes.'; end if;
  if (select count(distinct cotizacion_id) from solicitudes_proveedor where id = any(p_ids)) <> 1
     or (select count(distinct operador_id) from solicitudes_proveedor where id = any(p_ids)) <> 1 then
    raise exception 'Solo se agrupan solicitudes del mismo proveedor y la misma reserva.';
  end if;
  select g.id, g.token into v_grupo, v_token from solicitud_grupos g
   where g.cotizacion_id = v_cot and g.operador_id is not distinct from v_op order by g.id desc limit 1;
  if v_grupo is null then
    insert into solicitud_grupos (cotizacion_id, operador_id) values (v_cot, v_op) returning id, token into v_grupo, v_token;
  end if;
  update solicitudes_proveedor set grupo_id = v_grupo where id = any(p_ids);
  return jsonb_build_object('id', v_grupo, 'token', v_token);
end $$;

-- Página del proveedor con varios servicios (sin usuario: se valida con el token del grupo)
create or replace function public.ver_grupo_solicitudes(p_token uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'operador', (select o.nombre from operadores o where o.id = g.operador_id),
    'empresa', (select jsonb_build_object('nombre_legal', e.nombre_legal, 'cedula', e.cedula, 'direccion', e.direccion,
                                          'movil', e.movil, 'correo', e.correo, 'logo', e.logo) from empresa e where e.id = 1),
    'solicitudes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'codigo', s.codigo, 'token', s.token, 'version', s.version, 'estado', s.estado, 'aviso', s.aviso,
        'contenido', s.contenido, 'respuesta', s.respuesta, 'respuesta_nombre', s.respuesta_nombre,
        'respuesta_en', s.respuesta_en, 'respuesta_origen', s.respuesta_origen,
        'codigo_cliente', case when a.estado_servicio = 'confirmado' and a.codigo_reserva is not null and s.estado = 'confirmada'
                               then c.numero || '-' || a.codigo_reserva end)
        order by s.contenido->>'fecha', s.contenido->>'hora_inicio', s.id)
        from solicitudes_proveedor s
        join cotizaciones c on c.id = s.cotizacion_id
        left join actividades a on a.id = s.actividad_id
       where s.grupo_id = g.id and (s.estado <> 'borrador' or s.version > 1 or es_colaborador())), '[]'::jsonb)
  )
  from solicitud_grupos g where g.token = p_token;
$$;
grant execute on function public.ver_grupo_solicitudes(uuid) to anon, authenticated;
grant execute on function public.agrupar_solicitudes(bigint[]) to authenticated;

-- ---------- R automático ----------
-- Confirma el servicio y genera su R sin pasos del agente; si queda pagado, habilita el tiquete.
create or replace function public.confirmar_servicio_auto(p_actividad bigint)
returns text language plpgsql security definer set search_path to 'public' as $$
declare a record; c record; s record; v_cod text; v_saldo numeric; v_resp text;
begin
  select * into a from actividades where id = p_actividad for update;
  if a.id is null or a.estado_servicio in ('confirmado', 'cancelado') then return null; end if;
  select * into c from cotizaciones where id = a.cotizacion_id;
  if c.estado <> 'reserva' then return null; end if;
  select * into s from solicitudes_proveedor
   where actividad_id = a.id and estado = 'confirmada' and operador_id = a.operador_id order by id desc limit 1;
  if s.id is null then return null; end if;

  v_cod := coalesce(a.codigo_reserva, siguiente_codigo_reserva());
  update actividades set codigo_reserva = v_cod, estado_servicio = 'confirmado' where id = a.id;
  update solicitudes_proveedor set aviso = 'confirmacion_final', aviso_desde = now(),
         contenido = jsonb_set(contenido, '{codigo_reserva}', to_jsonb(c.numero || '-' || v_cod))
   where id = s.id;
  update cotizaciones set reserva_confirmada_en = coalesce(reserva_confirmada_en, now()),
         reserva_confirmada_por = coalesce(reserva_confirmada_por, c.colaborador_id)
   where id = c.id;
  insert into solicitud_eventos (solicitud_id, tipo, texto, detalle, autor)
    values (s.id, 'servicio_confirmado', 'R automático al confirmar el proveedor', jsonb_build_object('codigo', c.numero || '-' || v_cod), auth.uid());
  v_saldo := saldo_actividad(a.id);
  select nombre into v_resp from perfiles where id = coalesce(c.sin_pago_responsable, c.colaborador_id);
  insert into bitacora (cotizacion_id, accion, detalle)
    values (c.id, 'servicio confirmado', c.numero || '-' || v_cod || ' (' || s.codigo || ') · automático al confirmar el proveedor'
      || case when v_saldo > 0 then ' · con saldo pendiente de $' || to_char(v_saldo, 'FM999990.00') || ' (responsable: ' || coalesce(v_resp, '') || ')' else '' end);
  if v_saldo <= 0 then
    update actividades set voucher_habilitado = true, voucher_habilitado_en = now() where id = a.id and not voucher_habilitado;
    insert into bitacora (cotizacion_id, accion, detalle) values (c.id, 'tiquetes habilitados', c.numero || '-' || v_cod || ' · automático: confirmado y pagado');
  end if;
  return c.numero || '-' || v_cod;
end $$;

do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.aplicar_respuesta_solicitud(bigint,text)'::regprocedure) into d;
  n := replace(d, $x$  if p_alerta is not null then$x$,
$x$  -- R automático: el proveedor confirmó (en el enlace o registrado por chat)
  if s.respuesta = 'confirmar' and s.actividad_id is not null then
    perform confirmar_servicio_auto(s.actividad_id);
  end if;
  if p_alerta is not null then$x$);
  if n = d then raise exception 'aplicar_respuesta_solicitud: no se encontró el texto a cambiar'; end if;
  execute n;

  -- Al cobrar: los servicios ya confirmados que quedan pagados habilitan su tiquete solos
  select pg_get_functiondef('public.registrar_cobro(bigint,jsonb)'::regprocedure) into d;
  n := replace(d, $x$  update recibos set total_usd = v_total, detalle = v_det where id = v_recibo;$x$,
$x$  update recibos set total_usd = v_total, detalle = v_det where id = v_recibo;
  with h as (
    update actividades set voucher_habilitado = true, voucher_habilitado_en = now()
     where cotizacion_id = c.id and estado_servicio = 'confirmado' and not voucher_habilitado
       and codigo_reserva is not null and saldo_actividad(id) <= 0
    returning codigo_reserva)
  insert into bitacora (cotizacion_id, accion, detalle)
    select c.id, 'tiquetes habilitados', string_agg(c.numero || '-' || codigo_reserva, ', ') || ' · automático: confirmado y pagado'
      from h having count(*) > 0;$x$);
  if n = d then raise exception 'registrar_cobro: no se encontró el texto a cambiar'; end if;
  execute n;
end $$;
