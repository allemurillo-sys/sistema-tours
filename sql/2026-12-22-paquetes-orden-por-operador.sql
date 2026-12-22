-- =====================================================
-- PAQUETES: Nº de orden por operador (22 dic 2026)
-- El Nº P lo genera otro sistema para cada servicio, así que un paquete (Combinado
-- Privado) no tiene P propio: cada operador lleva el suyo, solo para el personal, y
-- puede quedar pendiente. Ningún P se repite, ni entre servicios ni entre operadores.
-- =====================================================
alter table public.itinerario_servicios alter column orden_p drop not null;
alter table public.itinerario_servicios drop constraint if exists itinerario_servicios_orden_o_paquete;
alter table public.itinerario_servicios add constraint itinerario_servicios_orden_o_paquete check (orden_p is not null or paquete_id is not null);

create or replace function public.it_comp_limpiar(c jsonb)
returns jsonb language sql immutable set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'etiqueta', left(trim(x->>'etiqueta'), 60), 'orden_p', upper(nullif(trim(coalesce(x->>'orden_p', '')), '')), 'servicio_id', nullif(x->>'servicio_id', '')::bigint,
    'servicio', left(nullif(trim(coalesce(x->>'servicio', '')), ''), 200), 'operador', left(nullif(trim(coalesce(x->>'operador', '')), ''), 120),
    'costo', nullif(x->>'costo', '')::numeric, 'cobro', case when x->>'cobro' in ('persona', 'grupo') then x->>'cobro' end) order by n), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(c) = 'array' then c else '[]'::jsonb end) with ordinality t(x, n)
  where trim(coalesce(x->>'etiqueta', '')) <> '';
$$;
create or replace function public.it_comp_texto(c jsonb)
returns text language sql immutable set search_path to 'public' as $$
  select string_agg((x->>'etiqueta') || ': ' || coalesce(x->>'operador', 'por definir') || coalesce(' ' || (x->>'orden_p'), ''), '; ' order by n)
  from jsonb_array_elements(case when jsonb_typeof(c) = 'array' then c else '[]'::jsonb end) with ordinality t(x, n);
$$;

-- Itinerario donde ya se usa un Nº P (sin contar el servicio que se está editando); null = libre
create or replace function public.it_p_usado(p_orden text, p_servicio bigint)
returns text language sql stable set search_path to 'public' as $$
  select i.numero from itinerario_servicios x join itinerarios i on i.id = x.itinerario_id
   where x.id is distinct from p_servicio
     and (x.orden_p = p_orden or x.componentes @> jsonb_build_array(jsonb_build_object('orden_p', p_orden))) limit 1;
$$;
create or replace function public.itinerario_p_usado(p_orden text, p_servicio bigint)
returns text language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  return it_p_usado(upper(trim(p_orden)), p_servicio);
end $$;
revoke all on function public.it_p_usado(text, bigint) from public, anon, authenticated;
revoke all on function public.itinerario_p_usado(text, bigint) from public, anon;
grant execute on function public.itinerario_p_usado(text, bigint) to authenticated;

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
  v_a text; v_b text; v_cambios text[] := '{}'; v_et text; v_usado text;
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  if v_cliente = '' then raise exception 'Escriba el nombre del cliente.'; end if;
  if v_prop is null and v_prop_txt is null then raise exception 'Indique la propiedad donde se hospeda.'; end if;
  if v_prop is not null then v_prop_txt := null; end if;
  if jsonb_array_length(coalesce(p->'servicios', '[]'::jsonb)) = 0 then raise exception 'Agregue al menos un servicio.'; end if;
  select q into v_p from (
      select upper(trim(x->>'orden_p')) q from jsonb_array_elements(p->'servicios') x where nullif(x->>'paquete_id', '') is null
      union all
      select upper(trim(y->>'orden_p')) from jsonb_array_elements(p->'servicios') x, jsonb_array_elements(it_comp_limpiar(x->'componentes')) y where nullif(x->>'paquete_id', '') is not null
    ) z where coalesce(q, '') <> '' group by q having count(*) > 1 limit 1;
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
    if nullif(s->>'paquete_id', '') is not null then
      -- Un paquete no tiene P propio (el P lo genera otro sistema): lo lleva cada operador y puede quedar pendiente
      v_p := null; v_et := trim(coalesce(s->>'servicio_nombre', ''));
      for v_a in select y->>'orden_p' from jsonb_array_elements(it_comp_limpiar(s->'componentes')) y where (y->>'orden_p') is not null loop
        if v_a !~ '^P[0-9]{5}$' then raise exception 'El Nº de orden "%" debe ser P seguido de 5 números.', v_a; end if;
        v_usado := it_p_usado(v_a, v_sid);
        if v_usado is not null then raise exception 'El Nº de orden % ya está usado en %.', v_a, v_usado; end if;
      end loop;
    else
      if v_p !~ '^P[0-9]{5}$' then raise exception 'El Nº de orden "%" debe ser P seguido de 5 números.', v_p; end if;
      v_et := v_p; v_usado := it_p_usado(v_p, v_sid);
      if v_usado is not null then raise exception 'El Nº de orden % ya está usado en %.', v_p, v_usado; end if;
    end if;
    if trim(coalesce(s->>'servicio_nombre', '')) = '' then raise exception 'Falta el servicio en %.', v_et; end if;
    v_fecha := nullif(s->>'fecha', '')::date;
    if v_fecha is null then raise exception 'Falta la fecha del servicio %.', v_et; end if;
    v_old := null;
    if v_sid is not null then
      select * into v_old from itinerario_servicios where id = v_sid and itinerario_id = it.id;
      if v_old.id is null then raise exception 'El servicio % no pertenece a este itinerario.', v_et; end if;
    end if;
    -- Reglas de fecha: solo para servicios nuevos o con fecha cambiada
    if v_old.id is null or v_old.fecha is distinct from v_fecha then
      if v_fecha < v_hoy then raise exception 'El servicio % no puede tener una fecha anterior a hoy.', v_et; end if;
      if v_old.id is null and v_inicio_ant is not null and v_fecha < v_inicio_ant then
        raise exception 'El servicio % (%) no puede ser anterior al primer servicio del itinerario (%). Si el viaje empieza antes, cambie primero la fecha del primer servicio.',
          v_et, to_char(v_fecha, 'DD/MM/YYYY'), to_char(v_inicio_ant, 'DD/MM/YYYY');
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
      if not exists (select 1 from tar_paquetes where id = (v_newj->>'paquete_id')::bigint) then raise exception 'El paquete de % ya no existe.', v_et; end if;
      v_newj := v_newj || jsonb_build_object('servicio_id', null, 'incluye', left(nullif(trim(coalesce(s->>'incluye', '')), ''), 300),
        'componentes', it_comp_limpiar(s->'componentes'));
    end if;
    if not (v_newj->>'transporte')::boolean then
      v_newj := v_newj || jsonb_build_object('pickup_lugar', null, 'pickup_hora', null, 'dropoff_lugar', null);
    end if;
    if (v_newj->>'adultos')::int + coalesce((v_newj->>'ninos')::int, 0) + coalesce((v_newj->>'estudiantes')::int, 0) + coalesce((v_newj->>'senior')::int, 0) = 0 then
      raise exception 'Indique las personas del servicio %.', v_et;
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
        v_cambios := v_cambios || ('Agregó ' || coalesce(v_p || ' · ', '') || (v_newj->>'servicio_nombre') || ' (' || to_char(v_fecha, 'DD/MM/YYYY') || ')'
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
          v_cambios := v_cambios || (coalesce(v_old.orden_p, v_old.servicio_nombre) || ' · ' || (etiquetas->>k) || ': ' || coalesce(nullif(v_a, ''), '—') || ' → ' || coalesce(nullif(v_b, ''), '—'));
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
    v_cambios := v_cambios || ('Quitó ' || coalesce(v_old.orden_p || ' · ', '') || v_old.servicio_nombre);
    delete from itinerario_servicios where id = v_old.id;
  end loop;

  update itinerarios set fecha_inicio = (select min(fecha) from itinerario_servicios where itinerario_id = it.id) where id = it.id;
  if array_length(v_cambios, 1) > 0 then
    insert into itinerario_bitacora (itinerario_id, accion, detalle) select it.id, 'cambio', c from unnest(v_cambios) c;
  end if;
  return jsonb_build_object('id', it.id, 'numero', it.numero, 'cambios', coalesce(array_length(v_cambios, 1), 0));
end $$;
