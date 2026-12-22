-- =====================================================
-- PAQUETES (22 dic 2026): un servicio propio de THOT formado por varios servicios
-- (ej.: Combinado Privado = transporte + guía + entradas + almuerzo).
-- · Tarifario › Paquetes (administrador): componentes con su operador y precio por
--   persona según el tamaño del grupo y las fechas.
-- · Itinerarios: el cliente ve UNA línea con «Incluye: …»; el operador de cada parte
--   queda guardado solo para el personal (no sale en ver_itinerario / itinerario_ver).
-- =====================================================
create table if not exists public.tar_paquetes (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) > 0),
  proveedor text not null default 'The House of Tours',
  incluye text,                                   -- texto corto para el cliente
  componentes jsonb not null default '[]'::jsonb, -- [{etiqueta, opciones: [{servicio_id} | {operador, costo, cobro: 'persona'|'grupo'}]}]; la primera opción es la habitual
  precios jsonb not null default '[]'::jsonb,     -- [{min, max, inicio, fin, adulto, nino, estudiante, senior}] USD por persona
  activo boolean not null default true,
  creado_por uuid default auth.uid() references public.perfiles(id),
  creado_en timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id),
  actualizado_en timestamptz not null default now()
);
create unique index if not exists tar_paquetes_nombre_idx on public.tar_paquetes (lower(trim(nombre)));
alter table public.tar_paquetes enable row level security;
drop policy if exists tar_paquetes_leer on public.tar_paquetes;
create policy tar_paquetes_leer on public.tar_paquetes for select to authenticated
  using (tar_es_admin() or tiene_permiso('itinerarios') or tiene_permiso('ver_tarifario'));

create table if not exists public.tar_paquetes_bitacora (
  id bigint generated always as identity primary key,
  paquete_id bigint not null references public.tar_paquetes(id) on delete cascade,
  usuario_id uuid default auth.uid() references public.perfiles(id),
  en timestamptz not null default now(),
  detalle text not null
);
create index if not exists tar_paquetes_bitacora_idx on public.tar_paquetes_bitacora (paquete_id, en desc);
alter table public.tar_paquetes_bitacora enable row level security;
drop policy if exists tar_paquetes_bitacora_leer on public.tar_paquetes_bitacora;
create policy tar_paquetes_bitacora_leer on public.tar_paquetes_bitacora for select to authenticated using (tar_es_admin());
-- Escritura: únicamente por paquete_guardar
revoke insert, update, delete, truncate on public.tar_paquetes, public.tar_paquetes_bitacora from anon, authenticated;
revoke select on public.tar_paquetes, public.tar_paquetes_bitacora from anon;

alter table public.itinerario_servicios
  add column if not exists paquete_id bigint references public.tar_paquetes(id),
  add column if not exists incluye text,
  add column if not exists componentes jsonb;    -- [{etiqueta, servicio_id, servicio, operador, costo, cobro}] solo personal
create index if not exists itinerario_servicios_paquete_idx on public.itinerario_servicios (paquete_id) where paquete_id is not null;

-- ---------- Utilidades ----------
create or replace function public.it_comp_limpiar(c jsonb)
returns jsonb language sql immutable set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'etiqueta', left(trim(x->>'etiqueta'), 60), 'servicio_id', nullif(x->>'servicio_id', '')::bigint,
    'servicio', left(nullif(trim(coalesce(x->>'servicio', '')), ''), 200), 'operador', left(nullif(trim(coalesce(x->>'operador', '')), ''), 120),
    'costo', nullif(x->>'costo', '')::numeric, 'cobro', case when x->>'cobro' in ('persona', 'grupo') then x->>'cobro' end) order by n), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(c) = 'array' then c else '[]'::jsonb end) with ordinality t(x, n)
  where trim(coalesce(x->>'etiqueta', '')) <> '';
$$;
create or replace function public.it_comp_texto(c jsonb)
returns text language sql immutable set search_path to 'public' as $$
  select string_agg((x->>'etiqueta') || ': ' || coalesce(x->>'operador', 'por definir'), '; ' order by n)
  from jsonb_array_elements(case when jsonb_typeof(c) = 'array' then c else '[]'::jsonb end) with ordinality t(x, n);
$$;
revoke all on function public.it_comp_limpiar(jsonb), public.it_comp_texto(jsonb) from public, anon;

-- ---------- Guardar paquete (solo administrador) ----------
create or replace function public.paquete_guardar(p jsonb)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint; v_old tar_paquetes;
  v_nombre text := trim(coalesce(p->>'nombre', '')); v_prov text := coalesce(nullif(trim(coalesce(p->>'proveedor', '')), ''), 'The House of Tours');
  v_incluye text := left(nullif(trim(coalesce(p->>'incluye', '')), ''), 300); v_activo boolean := coalesce((p->>'activo')::boolean, true);
  v_comp jsonb := coalesce(p->'componentes', '[]'::jsonb); v_pre jsonb := coalesce(p->'precios', '[]'::jsonb); c text[] := '{}'; x jsonb;
begin
  if not tar_es_admin() then raise exception 'Solo un administrador puede cambiar los paquetes.'; end if;
  if v_nombre = '' then raise exception 'Escriba el nombre del paquete.'; end if;
  if exists (select 1 from tar_paquetes where lower(trim(nombre)) = lower(v_nombre) and id is distinct from v_id) then raise exception 'Ya existe un paquete llamado "%".', v_nombre; end if;
  if jsonb_array_length(v_comp) = 0 then raise exception 'Agregue al menos un componente.'; end if;
  for x in select * from jsonb_array_elements(v_comp) loop
    if trim(coalesce(x->>'etiqueta', '')) = '' then raise exception 'Hay un componente sin nombre.'; end if;
    if exists (select 1 from jsonb_array_elements(coalesce(x->'opciones', '[]'::jsonb)) o
                where (o->>'servicio_id') is null and trim(coalesce(o->>'operador', '')) = '') then
      raise exception 'Falta el operador en una opción de "%".', x->>'etiqueta'; end if;
    if exists (select 1 from jsonb_array_elements(coalesce(x->'opciones', '[]'::jsonb)) o
                where (o->>'servicio_id') is not null and not exists (select 1 from servicios s where s.id = (o->>'servicio_id')::bigint)) then
      raise exception 'Una opción de "%" ya no existe en el Tarifario.', x->>'etiqueta'; end if;
  end loop;
  for x in select * from jsonb_array_elements(v_pre) loop
    if (x->>'min') is null or (x->>'max') is null or (x->>'min')::int < 1 or (x->>'max')::int < (x->>'min')::int then raise exception 'Revise el número de personas de cada precio (de menor a mayor).'; end if;
    if (x->>'inicio') is null or (x->>'fin') is null or (x->>'fin')::date < (x->>'inicio')::date then raise exception 'Cada precio necesita sus fechas de temporada.'; end if;
    if coalesce((x->>'adulto')::numeric, 0) <= 0 then raise exception 'Falta el precio de adulto para % a % personas.', x->>'min', x->>'max'; end if;
    if least((x->>'nino')::numeric, (x->>'estudiante')::numeric, (x->>'senior')::numeric) < 0 then raise exception 'Los precios no pueden ser negativos.'; end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(v_pre) with ordinality a(x, n) join jsonb_array_elements(v_pre) with ordinality b(x, n) on a.n < b.n
              where (a.x->>'min')::int <= (b.x->>'max')::int and (b.x->>'min')::int <= (a.x->>'max')::int
                and (a.x->>'inicio')::date <= (b.x->>'fin')::date and (b.x->>'inicio')::date <= (a.x->>'fin')::date) then
    raise exception 'Hay dos precios para el mismo tamaño de grupo en las mismas fechas.'; end if;

  if v_id is null then
    insert into tar_paquetes (nombre, proveedor, incluye, componentes, precios, activo, actualizado_por)
      values (v_nombre, v_prov, v_incluye, v_comp, v_pre, v_activo, auth.uid()) returning id into v_id;
    c := c || ('Creó el paquete ' || v_nombre);
  else
    select * into v_old from tar_paquetes where id = v_id for update;
    if v_old.id is null then raise exception 'El paquete no existe.'; end if;
    if v_old.nombre <> v_nombre then c := c || ('Nombre: ' || v_old.nombre || ' → ' || v_nombre); end if;
    if v_old.proveedor <> v_prov then c := c || ('Proveedor: ' || v_old.proveedor || ' → ' || v_prov); end if;
    if v_old.incluye is distinct from v_incluye then c := c || ('Incluye: ' || coalesce(v_old.incluye, '—') || ' → ' || coalesce(v_incluye, '—')); end if;
    if v_old.activo <> v_activo then c := c || case when v_activo then 'Activó el paquete' else 'Desactivó el paquete' end; end if;
    if v_old.componentes <> v_comp then c := c || ('Componentes: ' || paquete_comp_texto(v_old.componentes) || ' → ' || paquete_comp_texto(v_comp)); end if;
    if v_old.precios <> v_pre then c := c || ('Precios: ' || paquete_precios_texto(v_old.precios) || ' → ' || paquete_precios_texto(v_pre)); end if;
    if array_length(c, 1) is null then return v_id; end if;
    update tar_paquetes set nombre = v_nombre, proveedor = v_prov, incluye = v_incluye, componentes = v_comp, precios = v_pre, activo = v_activo,
      actualizado_por = auth.uid(), actualizado_en = now() where id = v_id;
  end if;
  insert into tar_paquetes_bitacora (paquete_id, detalle) select v_id, d from unnest(c) d;
  return v_id;
end $$;
create or replace function public.paquete_comp_texto(c jsonb)
returns text language sql stable set search_path to 'public' as $$
  select coalesce(string_agg((x->>'etiqueta') || ' (' || coalesce((select string_agg(coalesce(
      (select f.servicio || ' · ' || o.nombre from tar_fichas f join tar_operadores o on o.id = f.operador_id where f.servicio_id = (y->>'servicio_id')::bigint limit 1),
      (y->>'operador') || case when (y->>'costo') is not null then ' ' || it_dinero('USD', (y->>'costo')::numeric) || ' por ' || (y->>'cobro') else '' end), ' / ')
      from jsonb_array_elements(coalesce(x->'opciones', '[]'::jsonb)) y), 'por definir') || ')', '; '), '—')
  from jsonb_array_elements(c) x;
$$;
create or replace function public.paquete_precios_texto(c jsonb)
returns text language sql stable set search_path to 'public' as $$
  select coalesce(string_agg((x->>'min') || '-' || (x->>'max') || ' pers. ' || to_char((x->>'inicio')::date, 'DD/MM/YY') || '–' || to_char((x->>'fin')::date, 'DD/MM/YY')
    || ': adulto ' || it_dinero('USD', (x->>'adulto')::numeric) || case when (x->>'nino') is not null then ', niño ' || it_dinero('USD', (x->>'nino')::numeric) else '' end
    || case when (x->>'estudiante') is not null then ', estudiante ' || it_dinero('USD', (x->>'estudiante')::numeric) else '' end || case when (x->>'senior') is not null then ', senior ' || it_dinero('USD', (x->>'senior')::numeric) else '' end, '; '), 'sin precios')
  from jsonb_array_elements(c) x;
$$;
revoke all on function public.paquete_comp_texto(jsonb), public.paquete_precios_texto(jsonb) from public, anon, authenticated;
revoke all on function public.paquete_guardar(jsonb) from public, anon;
grant execute on function public.paquete_guardar(jsonb) to authenticated;

-- ---------- Itinerarios: guardan el paquete y sus operadores ----------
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
    'pickup_lugar', 'pick up', 'pickup_hora', 'hora de pick up', 'dropoff_lugar', 'drop off', 'notas', 'nota', 'orden_p', 'Nº de orden', 'incluye', 'incluye', 'componentes', 'operadores');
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
      'dropoff_lugar', nullif(trim(coalesce(s->>'dropoff_lugar', '')), ''), 'notas', nullif(trim(coalesce(s->>'notas', '')), ''),
      'paquete_id', nullif(s->>'paquete_id', '')::bigint, 'incluye', null, 'componentes', null);
    -- Paquete (varios servicios en uno): lo que ve el cliente («incluye») y, solo para el personal, el operador de cada parte
    if (v_newj->>'paquete_id') is not null then
      if not exists (select 1 from tar_paquetes where id = (v_newj->>'paquete_id')::bigint) then raise exception 'El paquete de % ya no existe.', v_p; end if;
      v_newj := v_newj || jsonb_build_object('servicio_id', null, 'incluye', left(nullif(trim(coalesce(s->>'incluye', '')), ''), 300),
        'componentes', it_comp_limpiar(s->'componentes'));
    end if;
    if not (v_newj->>'transporte')::boolean then
      v_newj := v_newj || jsonb_build_object('pickup_lugar', null, 'pickup_hora', null, 'dropoff_lugar', null);
    end if;
    if (v_newj->>'adultos')::int + coalesce((v_newj->>'ninos')::int, 0) + coalesce((v_newj->>'estudiantes')::int, 0) + coalesce((v_newj->>'senior')::int, 0) = 0 then
      raise exception 'Indique las personas del servicio %.', v_p;
    end if;

    if v_old.id is null then
      insert into itinerario_servicios (itinerario_id, orden_p, fecha, hora, estado, servicio_id, servicio_nombre, operador_nombre, operador_manual,
        tarifa_modo, moneda, adultos, ninos, estudiantes, senior, precio_adulto, precio_nino, precio_estudiante, precio_senior, precio_servicio,
        transporte, pickup_lugar, pickup_hora, dropoff_lugar, notas, paquete_id, incluye, componentes, subtotal)
      select it.id, x.orden_p, x.fecha, x.hora, x.estado, x.servicio_id, x.servicio_nombre, x.operador_nombre, x.operador_manual,
        x.tarifa_modo, x.moneda, x.adultos, x.ninos, x.estudiantes, x.senior, x.precio_adulto, x.precio_nino, x.precio_estudiante, x.precio_senior, x.precio_servicio,
        x.transporte, x.pickup_lugar, x.pickup_hora, x.dropoff_lugar, x.notas, x.paquete_id, x.incluye, x.componentes, it_subtotal(v_newj)
      from jsonb_populate_record(null::itinerario_servicios, v_newj) x
      returning id into v_sid;
      if not v_nuevo then
        v_cambios := v_cambios || ('Agregó ' || v_p || ' · ' || (v_newj->>'servicio_nombre') || ' (' || to_char(v_fecha, 'DD/MM/YYYY') || ')'
                     || case when (v_newj->>'servicio_id') is null and (v_newj->>'paquete_id') is null then ', escrito a mano' else '' end);
      end if;
    else
      v_oldj := to_jsonb(v_old);
      for k in select jsonb_object_keys(etiquetas) loop
        v_a := v_oldj->>k; v_b := v_newj->>k;
        if k like 'precio_%' then v_a := it_dinero(v_old.moneda, (v_oldj->>k)::numeric); v_b := it_dinero(v_newj->>'moneda', (v_newj->>k)::numeric); end if;
        if k in ('hora', 'pickup_hora') then v_a := left(v_a, 5); v_b := left(v_b, 5); end if;
        if k = 'fecha' then v_a := to_char((v_oldj->>k)::date, 'DD/MM/YYYY'); v_b := to_char(v_fecha, 'DD/MM/YYYY'); end if;
        if k = 'transporte' then v_a := case when v_a = 'true' then 'sí' else 'no' end; v_b := case when v_b = 'true' then 'sí' else 'no' end; end if;
        if k = 'componentes' then v_a := it_comp_texto(v_oldj->k); v_b := it_comp_texto(v_newj->k); end if;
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
        dropoff_lugar = n.dropoff_lugar, notas = n.notas, paquete_id = n.paquete_id, incluye = n.incluye,
        componentes = n.componentes, subtotal = it_subtotal(v_newj)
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

-- El documento del cliente lleva «incluye», nunca los operadores de cada parte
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
        'pickup_hora', to_char(s.pickup_hora, 'HH24:MI'), 'dropoff_lugar', s.dropoff_lugar, 'notas', s.notas, 'incluye', s.incluye, 'subtotal', s.subtotal)
        order by s.fecha, s.hora nulls last, s.orden_p) from itinerario_servicios s where s.itinerario_id = p_it.id), '[]'::jsonb));
$$;
revoke all on function public.itinerario_documento(itinerarios) from public, anon, authenticated;

-- ---------- Combinado Privado (los precios los escribe el administrador) ----------
insert into public.tar_paquetes (nombre, incluye, componentes)
select 'Combinado Privado', 'transporte, guía, entrada a Místico, entrada al volcán, entrada a la catarata y almuerzo',
  '[{"etiqueta":"Transporte","opciones":[{"servicio_id":109}]},
    {"etiqueta":"Guía","opciones":[{"servicio_id":187},{"servicio_id":219}]},
    {"etiqueta":"Entrada a Místico","opciones":[{"servicio_id":55},{"servicio_id":54}]},
    {"etiqueta":"Entrada al volcán","opciones":[{"servicio_id":250}]},
    {"etiqueta":"Entrada a la catarata","opciones":[{"servicio_id":7}]},
    {"etiqueta":"Almuerzo","opciones":[{"servicio_id":249}]}]'::jsonb
where not exists (select 1 from public.tar_paquetes where lower(nombre) = 'combinado privado');
