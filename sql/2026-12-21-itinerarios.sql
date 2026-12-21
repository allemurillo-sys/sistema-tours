-- =====================================================================
-- ITINERARIOS MANUALES (21 dic 2026)
-- Documento "Itinerario de servicios" que el usuario arma para el cliente
-- mientras THOT no es el sistema de reservas. Toma datos del Tarifario y de
-- Propiedades, pero NO los modifica: lo escrito a mano se queda solo en el itinerario.
--  · Número IT-AA-00001 por itinerario (se reinicia cada año).
--  · Cada servicio lleva un Nº de orden P + 5 números que da el usuario, único entre
--    todos los itinerarios (también los eliminados).
--  · Estado por servicio indicado por el usuario: cotizado / proceso / confirmado.
--  · Fecha del itinerario = fecha del primer servicio (se calcula sola).
--  · Fechas: un servicio nuevo no puede ir antes del primer servicio ya guardado
--    ni antes de hoy (los servicios se ordenan solos por fecha y hora).
--  · Lo ven, editan y eliminan (con justificación) Operaciones y Administración
--    (permiso «itinerarios»); cada cambio queda en la bitácora.
--  · Eliminar = ocultar (queda con su justificación; solo administradores lo ven).
--  · Enlace de solo lectura para el cliente (número + token).
-- =====================================================================

-- ---------- Permiso ----------
insert into public.permisos_catalogo (clave, modulo, tipo, nombre, detalle, orden, solo_admin, bloqueado_hv, disponible) values
  ('itinerarios', 'tours', 'permiso', 'Itinerarios', 'Crear, editar, descargar, compartir y eliminar itinerarios manuales para el cliente.', 25, false, true, true)
on conflict (clave) do nothing;
insert into public.permisos_rol (rol, permiso, permitido) values ('operaciones', 'itinerarios', true)
on conflict do nothing;

-- ---------- Tablas ----------
create table if not exists public.itinerario_contadores (
  anio int primary key,
  ultimo int not null default 0
);
alter table public.itinerario_contadores enable row level security;

create table if not exists public.itinerarios (
  id bigint generated always as identity primary key,
  numero text not null unique,
  cliente text not null check (length(trim(cliente)) > 0),
  propiedad_id bigint references public.propiedades(id),
  propiedad_texto text,                       -- escrita a mano (no se agrega a Propiedades)
  prepago_usd numeric(12,2) not null default 0 check (prepago_usd >= 0),
  prepago_crc numeric(14,2) not null default 0 check (prepago_crc >= 0),
  fecha_inicio date,                          -- fecha del primer servicio (automática)
  token uuid not null default gen_random_uuid(),
  enlace_activo boolean not null default false,
  creado_por uuid not null references public.perfiles(id),
  creado_en timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id),
  actualizado_en timestamptz not null default now(),
  eliminado_por uuid references public.perfiles(id),
  eliminado_en timestamptz,
  eliminado_motivo text
);
create index if not exists itinerarios_fecha_idx on public.itinerarios(fecha_inicio);
alter table public.itinerarios enable row level security;

create table if not exists public.itinerario_servicios (
  id bigint generated always as identity primary key,
  itinerario_id bigint not null references public.itinerarios(id) on delete cascade,
  orden_p text not null unique check (orden_p ~ '^P[0-9]{5}$'),
  fecha date not null,
  hora time,
  estado text not null default 'cotizado' check (estado in ('cotizado', 'proceso', 'confirmado')),
  servicio_id bigint,                         -- del Tarifario (null = escrito a mano)
  servicio_nombre text not null check (length(trim(servicio_nombre)) > 0),
  operador_nombre text,
  operador_manual boolean not null default false,
  tarifa_modo text not null default 'persona' check (tarifa_modo in ('persona', 'servicio')),
  moneda text not null default 'USD' check (moneda in ('USD', 'CRC')),
  adultos int not null default 0 check (adultos >= 0),
  ninos int check (ninos >= 0),               -- null = casilla no activada
  estudiantes int check (estudiantes >= 0),
  senior int check (senior >= 0),
  precio_adulto numeric(14,2) not null default 0 check (precio_adulto >= 0),
  precio_nino numeric(14,2) not null default 0 check (precio_nino >= 0),
  precio_estudiante numeric(14,2) not null default 0 check (precio_estudiante >= 0),
  precio_senior numeric(14,2) not null default 0 check (precio_senior >= 0),
  precio_servicio numeric(14,2) not null default 0 check (precio_servicio >= 0),
  transporte boolean not null default false,
  pickup_lugar text,
  pickup_hora time,
  dropoff_lugar text,
  notas text,
  subtotal numeric(14,2) not null default 0
);
create index if not exists itinerario_servicios_it_idx on public.itinerario_servicios(itinerario_id, fecha, hora);
alter table public.itinerario_servicios enable row level security;

create table if not exists public.itinerario_bitacora (
  id bigint generated always as identity primary key,
  itinerario_id bigint not null references public.itinerarios(id) on delete cascade,
  usuario_id uuid default auth.uid() references public.perfiles(id),
  en timestamptz not null default now(),
  accion text not null,
  detalle text
);
create index if not exists itinerario_bitacora_it_idx on public.itinerario_bitacora(itinerario_id, en desc);
alter table public.itinerario_bitacora enable row level security;

-- Lectura: quien tiene el permiso; los eliminados solo los ve el administrador.
-- Escritura: únicamente por las funciones de abajo.
drop policy if exists itinerarios_leer on public.itinerarios;
create policy itinerarios_leer on public.itinerarios for select to authenticated
  using (tiene_permiso('itinerarios') and (eliminado_en is null or exists (select 1 from perfiles p where p.id = auth.uid() and p.rol = 'administrador' and p.activo)));
drop policy if exists itinerario_servicios_leer on public.itinerario_servicios;
create policy itinerario_servicios_leer on public.itinerario_servicios for select to authenticated
  using (exists (select 1 from itinerarios i where i.id = itinerario_id));
drop policy if exists itinerario_bitacora_leer on public.itinerario_bitacora;
create policy itinerario_bitacora_leer on public.itinerario_bitacora for select to authenticated
  using (exists (select 1 from itinerarios i where i.id = itinerario_id));

-- ---------- Utilidades ----------
create or replace function public.it_dinero(m text, v numeric)
returns text language sql immutable set search_path to 'public' as $$
  select case when m = 'CRC' then '₡' || replace(to_char(coalesce(v, 0), 'FM999,999,990'), ',', ' ') else '$' || to_char(coalesce(v, 0), 'FM999,999,990.00') end;
$$;

create or replace function public.it_subtotal(s jsonb)
returns numeric language sql immutable set search_path to 'public' as $$
  select round(case when coalesce(s->>'tarifa_modo', 'persona') = 'servicio'
    then coalesce((s->>'precio_servicio')::numeric, 0)
    else coalesce((s->>'adultos')::int, 0) * coalesce((s->>'precio_adulto')::numeric, 0)
       + coalesce((s->>'ninos')::int, 0) * coalesce((s->>'precio_nino')::numeric, 0)
       + coalesce((s->>'estudiantes')::int, 0) * coalesce((s->>'precio_estudiante')::numeric, 0)
       + coalesce((s->>'senior')::int, 0) * coalesce((s->>'precio_senior')::numeric, 0) end, 2);
$$;

-- ---------- Guardar (crear o editar) ----------
-- p: { id?, cliente, propiedad_id?, propiedad_texto?, prepago_usd, prepago_crc,
--      servicios: [ { id?, orden_p, fecha, hora, estado, servicio_id?, servicio_nombre, operador_nombre,
--                     operador_manual, tarifa_modo, moneda, adultos, ninos, estudiantes, senior,
--                     precio_adulto, precio_nino, precio_estudiante, precio_senior, precio_servicio,
--                     transporte, pickup_lugar, pickup_hora, dropoff_lugar, notas } ] }
create or replace function public.itinerario_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint;
  it itinerarios; v_nuevo boolean := v_id is null;
  v_anio int := extract(year from (now() at time zone 'America/Costa_Rica'))::int;
  v_hoy date := (now() at time zone 'America/Costa_Rica')::date;
  v_n int; v_inicio_ant date; s jsonb; v_sid bigint; v_old itinerario_servicios; v_oldj jsonb; v_newj jsonb;
  v_p text; v_fecha date; v_ids bigint[] := '{}'; v_cliente text := trim(coalesce(p->>'cliente', ''));
  v_prop bigint := nullif(p->>'propiedad_id', '')::bigint;
  v_prop_txt text := nullif(trim(coalesce(p->>'propiedad_texto', '')), '');
  k text; etiquetas jsonb := jsonb_build_object(
    'fecha', 'fecha', 'hora', 'hora', 'estado', 'estado', 'servicio_nombre', 'servicio', 'operador_nombre', 'proveedor',
    'tarifa_modo', 'tarifa', 'moneda', 'moneda', 'adultos', 'adultos', 'ninos', 'niños', 'estudiantes', 'estudiantes',
    'senior', 'senior', 'precio_adulto', 'tarifa Adulto', 'precio_nino', 'tarifa Niño', 'precio_estudiante', 'tarifa Estudiante',
    'precio_senior', 'tarifa Senior', 'precio_servicio', 'tarifa por servicio', 'transporte', 'transporte',
    'pickup_lugar', 'pick up', 'pickup_hora', 'hora de pick up', 'dropoff_lugar', 'drop off', 'notas', 'nota', 'orden_p', 'Nº de orden');
  v_a text; v_b text; v_cambios text[] := '{}';
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  if v_cliente = '' then raise exception 'Escriba el nombre del cliente.'; end if;
  if v_prop is null and v_prop_txt is null then raise exception 'Indique la propiedad donde se hospeda.'; end if;
  if v_prop is not null then v_prop_txt := null; end if;
  if jsonb_array_length(coalesce(p->'servicios', '[]'::jsonb)) = 0 then raise exception 'Agregue al menos un servicio.'; end if;
  select upper(trim(x->>'orden_p')) into v_p from jsonb_array_elements(p->'servicios') x
   group by upper(trim(x->>'orden_p')) having count(*) > 1 limit 1;
  if v_p is not null then raise exception 'El Nº de orden % está repetido en este itinerario.', v_p; end if;

  if v_nuevo then
    insert into itinerario_contadores (anio, ultimo) values (v_anio, 1)
      on conflict (anio) do update set ultimo = itinerario_contadores.ultimo + 1 returning ultimo into v_n;
    insert into itinerarios (numero, cliente, propiedad_id, propiedad_texto, prepago_usd, prepago_crc, creado_por, actualizado_por)
      values ('IT-' || lpad((v_anio % 100)::text, 2, '0') || '-' || lpad(v_n::text, 5, '0'), v_cliente, v_prop, v_prop_txt,
              coalesce((p->>'prepago_usd')::numeric, 0), coalesce((p->>'prepago_crc')::numeric, 0), auth.uid(), auth.uid())
      returning * into it;
    insert into itinerario_bitacora (itinerario_id, accion, detalle) values (it.id, 'creado', 'Creó el itinerario ' || it.numero);
  else
    select * into it from itinerarios where id = v_id for update;
    if it.id is null or it.eliminado_en is not null then raise exception 'El itinerario no existe o fue eliminado.'; end if;
    v_inicio_ant := it.fecha_inicio;
    if it.cliente is distinct from v_cliente then v_cambios := v_cambios || ('Cliente: ' || it.cliente || ' → ' || v_cliente); end if;
    if it.propiedad_id is distinct from v_prop or it.propiedad_texto is distinct from v_prop_txt then
      v_cambios := v_cambios || ('Propiedad: ' || coalesce((select nombre from propiedades where id = it.propiedad_id), it.propiedad_texto, '—')
                   || ' → ' || coalesce((select nombre from propiedades where id = v_prop), v_prop_txt, '—'));
    end if;
    if it.prepago_usd is distinct from coalesce((p->>'prepago_usd')::numeric, 0) then
      v_cambios := v_cambios || ('Prepago USD: ' || it_dinero('USD', it.prepago_usd) || ' → ' || it_dinero('USD', coalesce((p->>'prepago_usd')::numeric, 0))); end if;
    if it.prepago_crc is distinct from coalesce((p->>'prepago_crc')::numeric, 0) then
      v_cambios := v_cambios || ('Prepago CRC: ' || it_dinero('CRC', it.prepago_crc) || ' → ' || it_dinero('CRC', coalesce((p->>'prepago_crc')::numeric, 0))); end if;
    update itinerarios set cliente = v_cliente, propiedad_id = v_prop, propiedad_texto = v_prop_txt,
      prepago_usd = coalesce((p->>'prepago_usd')::numeric, 0), prepago_crc = coalesce((p->>'prepago_crc')::numeric, 0),
      actualizado_por = auth.uid(), actualizado_en = now() where id = it.id;
  end if;

  -- Servicios
  for s in select * from jsonb_array_elements(p->'servicios') loop
    v_sid := nullif(s->>'id', '')::bigint;
    v_p := upper(trim(coalesce(s->>'orden_p', '')));
    if v_p !~ '^P[0-9]{5}$' then raise exception 'El Nº de orden "%" debe ser P seguido de 5 números.', v_p; end if;
    if trim(coalesce(s->>'servicio_nombre', '')) = '' then raise exception 'Falta el servicio en %.', v_p; end if;
    v_fecha := nullif(s->>'fecha', '')::date;
    if v_fecha is null then raise exception 'Falta la fecha del servicio %.', v_p; end if;
    if exists (select 1 from itinerario_servicios x where x.orden_p = v_p and x.id is distinct from v_sid) then
      raise exception 'El Nº de orden % ya está usado en %.', v_p,
        (select i.numero from itinerario_servicios x join itinerarios i on i.id = x.itinerario_id where x.orden_p = v_p limit 1);
    end if;
    v_old := null;
    if v_sid is not null then
      select * into v_old from itinerario_servicios where id = v_sid and itinerario_id = it.id;
      if v_old.id is null then raise exception 'El servicio % no pertenece a este itinerario.', v_p; end if;
    end if;
    -- Reglas de fecha: solo para servicios nuevos o con fecha cambiada
    if v_old.id is null or v_old.fecha is distinct from v_fecha then
      if v_fecha < v_hoy then raise exception 'El servicio % no puede tener una fecha anterior a hoy.', v_p; end if;
      if v_old.id is null and v_inicio_ant is not null and v_fecha < v_inicio_ant then
        raise exception 'El servicio % (%) no puede ser anterior al primer servicio del itinerario (%). Si el viaje empieza antes, cambie primero la fecha del primer servicio.',
          v_p, to_char(v_fecha, 'DD/MM/YYYY'), to_char(v_inicio_ant, 'DD/MM/YYYY');
      end if;
    end if;
    v_newj := jsonb_build_object(
      'orden_p', v_p, 'fecha', v_fecha, 'hora', nullif(s->>'hora', '')::time,
      'estado', coalesce(nullif(s->>'estado', ''), 'cotizado'),
      'servicio_id', nullif(s->>'servicio_id', '')::bigint, 'servicio_nombre', trim(s->>'servicio_nombre'),
      'operador_nombre', nullif(trim(coalesce(s->>'operador_nombre', '')), ''), 'operador_manual', coalesce((s->>'operador_manual')::boolean, false),
      'tarifa_modo', coalesce(nullif(s->>'tarifa_modo', ''), 'persona'), 'moneda', coalesce(nullif(s->>'moneda', ''), 'USD'),
      'adultos', coalesce((s->>'adultos')::int, 0), 'ninos', nullif(s->>'ninos', '')::int,
      'estudiantes', nullif(s->>'estudiantes', '')::int, 'senior', nullif(s->>'senior', '')::int,
      'precio_adulto', coalesce((s->>'precio_adulto')::numeric, 0), 'precio_nino', coalesce((s->>'precio_nino')::numeric, 0),
      'precio_estudiante', coalesce((s->>'precio_estudiante')::numeric, 0), 'precio_senior', coalesce((s->>'precio_senior')::numeric, 0),
      'precio_servicio', coalesce((s->>'precio_servicio')::numeric, 0),
      'transporte', coalesce((s->>'transporte')::boolean, false),
      'pickup_lugar', nullif(trim(coalesce(s->>'pickup_lugar', '')), ''), 'pickup_hora', nullif(s->>'pickup_hora', '')::time,
      'dropoff_lugar', nullif(trim(coalesce(s->>'dropoff_lugar', '')), ''), 'notas', nullif(trim(coalesce(s->>'notas', '')), ''));
    if not (v_newj->>'transporte')::boolean then
      v_newj := v_newj || jsonb_build_object('pickup_lugar', null, 'pickup_hora', null, 'dropoff_lugar', null);
    end if;
    if (v_newj->>'adultos')::int + coalesce((v_newj->>'ninos')::int, 0) + coalesce((v_newj->>'estudiantes')::int, 0) + coalesce((v_newj->>'senior')::int, 0) = 0 then
      raise exception 'Indique las personas del servicio %.', v_p;
    end if;

    if v_old.id is null then
      insert into itinerario_servicios (itinerario_id, orden_p, fecha, hora, estado, servicio_id, servicio_nombre, operador_nombre, operador_manual,
        tarifa_modo, moneda, adultos, ninos, estudiantes, senior, precio_adulto, precio_nino, precio_estudiante, precio_senior, precio_servicio,
        transporte, pickup_lugar, pickup_hora, dropoff_lugar, notas, subtotal)
      select it.id, x.orden_p, x.fecha, x.hora, x.estado, x.servicio_id, x.servicio_nombre, x.operador_nombre, x.operador_manual,
        x.tarifa_modo, x.moneda, x.adultos, x.ninos, x.estudiantes, x.senior, x.precio_adulto, x.precio_nino, x.precio_estudiante, x.precio_senior, x.precio_servicio,
        x.transporte, x.pickup_lugar, x.pickup_hora, x.dropoff_lugar, x.notas, it_subtotal(v_newj)
      from jsonb_populate_record(null::itinerario_servicios, v_newj) x
      returning id into v_sid;
      if not v_nuevo then
        v_cambios := v_cambios || ('Agregó ' || v_p || ' · ' || (v_newj->>'servicio_nombre') || ' (' || to_char(v_fecha, 'DD/MM/YYYY') || ')'
                     || case when (v_newj->>'servicio_id') is null then ', escrito a mano' else '' end);
      end if;
    else
      v_oldj := to_jsonb(v_old);
      for k in select jsonb_object_keys(etiquetas) loop
        v_a := v_oldj->>k; v_b := v_newj->>k;
        if k like 'precio_%' then v_a := it_dinero(v_old.moneda, (v_oldj->>k)::numeric); v_b := it_dinero(v_newj->>'moneda', (v_newj->>k)::numeric); end if;
        if k in ('hora', 'pickup_hora') then v_a := left(v_a, 5); v_b := left(v_b, 5); end if;
        if k = 'fecha' then v_a := to_char((v_oldj->>k)::date, 'DD/MM/YYYY'); v_b := to_char(v_fecha, 'DD/MM/YYYY'); end if;
        if k = 'transporte' then v_a := case when v_a = 'true' then 'sí' else 'no' end; v_b := case when v_b = 'true' then 'sí' else 'no' end; end if;
        if k = 'tarifa_modo' then v_a := 'por ' || v_a; v_b := 'por ' || v_b; end if;
        if v_a is distinct from v_b then
          v_cambios := v_cambios || (v_old.orden_p || ' · ' || (etiquetas->>k) || ': ' || coalesce(nullif(v_a, ''), '—') || ' → ' || coalesce(nullif(v_b, ''), '—'));
        end if;
      end loop;
      update itinerario_servicios x set orden_p = n.orden_p, fecha = n.fecha, hora = n.hora, estado = n.estado, servicio_id = n.servicio_id,
        servicio_nombre = n.servicio_nombre, operador_nombre = n.operador_nombre, operador_manual = n.operador_manual,
        tarifa_modo = n.tarifa_modo, moneda = n.moneda, adultos = n.adultos, ninos = n.ninos, estudiantes = n.estudiantes, senior = n.senior,
        precio_adulto = n.precio_adulto, precio_nino = n.precio_nino, precio_estudiante = n.precio_estudiante, precio_senior = n.precio_senior,
        precio_servicio = n.precio_servicio, transporte = n.transporte, pickup_lugar = n.pickup_lugar, pickup_hora = n.pickup_hora,
        dropoff_lugar = n.dropoff_lugar, notas = n.notas, subtotal = it_subtotal(v_newj)
      from jsonb_populate_record(null::itinerario_servicios, v_newj) n where x.id = v_sid;
    end if;
    v_ids := v_ids || v_sid;
  end loop;

  -- Servicios quitados
  for v_old in select * from itinerario_servicios where itinerario_id = it.id and not (id = any(v_ids)) loop
    v_cambios := v_cambios || ('Quitó ' || v_old.orden_p || ' · ' || v_old.servicio_nombre);
    delete from itinerario_servicios where id = v_old.id;
  end loop;

  update itinerarios set fecha_inicio = (select min(fecha) from itinerario_servicios where itinerario_id = it.id) where id = it.id;
  if array_length(v_cambios, 1) > 0 then
    insert into itinerario_bitacora (itinerario_id, accion, detalle) select it.id, 'cambio', c from unnest(v_cambios) c;
  end if;
  return jsonb_build_object('id', it.id, 'numero', it.numero, 'cambios', coalesce(array_length(v_cambios, 1), 0));
end $$;

-- ---------- Eliminar (ocultar con justificación) ----------
create or replace function public.itinerario_eliminar(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare it itinerarios;
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 10 then raise exception 'La justificación debe tener al menos 10 caracteres.'; end if;
  select * into it from itinerarios where id = p_id for update;
  if it.id is null or it.eliminado_en is not null then raise exception 'El itinerario no existe o ya fue eliminado.'; end if;
  update itinerarios set eliminado_en = now(), eliminado_por = auth.uid(), eliminado_motivo = trim(p_motivo), enlace_activo = false where id = p_id;
  insert into itinerario_bitacora (itinerario_id, accion, detalle) values (p_id, 'eliminado', 'Eliminó el itinerario. Justificación: ' || trim(p_motivo));
end $$;

-- ---------- Enlace para el cliente ----------
create or replace function public.itinerario_enlace(p_id bigint, p_activo boolean)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare it itinerarios;
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  select * into it from itinerarios where id = p_id for update;
  if it.id is null or it.eliminado_en is not null then raise exception 'El itinerario no existe o fue eliminado.'; end if;
  if it.enlace_activo is distinct from p_activo then
    update itinerarios set enlace_activo = p_activo where id = p_id;
    insert into itinerario_bitacora (itinerario_id, accion, detalle)
      values (p_id, 'enlace', case when p_activo then 'Activó el enlace para el cliente' else 'Desactivó el enlace para el cliente' end);
  end if;
  return it.token;
end $$;

-- Registro de acciones sin cambios de datos (descargas, envío del enlace)
create or replace function public.itinerario_registrar(p_id bigint, p_detalle text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  if not exists (select 1 from itinerarios where id = p_id and eliminado_en is null) then raise exception 'El itinerario no existe.'; end if;
  insert into itinerario_bitacora (itinerario_id, accion, detalle) values (p_id, 'accion', left(p_detalle, 200));
end $$;

-- ---------- Documento (panel y página del cliente) ----------
create or replace function public.itinerario_documento(p_it itinerarios)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'numero', p_it.numero, 'cliente', p_it.cliente,
    'propiedad', coalesce((select nombre from propiedades where id = p_it.propiedad_id), p_it.propiedad_texto),
    'creado_en', p_it.creado_en, 'prepago_usd', p_it.prepago_usd, 'prepago_crc', p_it.prepago_crc,
    'elaborado_por', (select nombre from perfiles where id = p_it.creado_por),
    'empresa', (select jsonb_build_object('nombre_legal', e.nombre_legal, 'cedula', e.cedula, 'direccion', e.direccion, 'movil', e.movil, 'correo', e.correo, 'logo', e.logo) from empresa e limit 1),
    'servicios', coalesce((select jsonb_agg(jsonb_build_object(
        'orden_p', s.orden_p, 'fecha', s.fecha, 'hora', to_char(s.hora, 'HH24:MI'), 'estado', s.estado,
        'servicio', s.servicio_nombre, 'proveedor', s.operador_nombre, 'tarifa_modo', s.tarifa_modo, 'moneda', s.moneda,
        'adultos', s.adultos, 'ninos', s.ninos, 'estudiantes', s.estudiantes, 'senior', s.senior,
        'precio_adulto', s.precio_adulto, 'precio_nino', s.precio_nino, 'precio_estudiante', s.precio_estudiante, 'precio_senior', s.precio_senior,
        'precio_servicio', s.precio_servicio, 'transporte', s.transporte, 'pickup_lugar', s.pickup_lugar,
        'pickup_hora', to_char(s.pickup_hora, 'HH24:MI'), 'dropoff_lugar', s.dropoff_lugar, 'notas', s.notas, 'subtotal', s.subtotal)
        order by s.fecha, s.hora nulls last, s.orden_p) from itinerario_servicios s where s.itinerario_id = p_it.id), '[]'::jsonb));
$$;
revoke all on function public.itinerario_documento(itinerarios) from public, anon, authenticated;

-- Página pública del cliente: solo con número + token y enlace activo
create or replace function public.ver_itinerario(p_numero text, p_token uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare it itinerarios;
begin
  select * into it from itinerarios where numero = p_numero and token = p_token and enlace_activo and eliminado_en is null;
  if it.id is null then return null; end if;
  return itinerario_documento(it);
end $$;

-- Mismo documento para el panel (descargas)
create or replace function public.itinerario_ver(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare it itinerarios;
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  select * into it from itinerarios where id = p_id;
  if it.id is null then return null; end if;
  return itinerario_documento(it);
end $$;

revoke all on function public.itinerario_guardar(jsonb) from public, anon;
revoke all on function public.itinerario_eliminar(bigint, text) from public, anon;
revoke all on function public.itinerario_enlace(bigint, boolean) from public, anon;
revoke all on function public.itinerario_registrar(bigint, text) from public, anon;
revoke all on function public.itinerario_ver(bigint) from public, anon;
grant execute on function public.itinerario_guardar(jsonb) to authenticated;
grant execute on function public.itinerario_eliminar(bigint, text) to authenticated;
grant execute on function public.itinerario_enlace(bigint, boolean) to authenticated;
grant execute on function public.itinerario_registrar(bigint, text) to authenticated;
grant execute on function public.itinerario_ver(bigint) to authenticated;
revoke all on function public.ver_itinerario(text, uuid) from public;
grant execute on function public.ver_itinerario(text, uuid) to anon, authenticated;
revoke all on function public.it_subtotal(jsonb) from public, anon;
revoke all on function public.it_dinero(text, numeric) from public, anon;
