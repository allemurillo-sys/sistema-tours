-- =====================================================================
-- CAJA · PRECARGA, FONDO FIJO, TIQUETES Y CIERRE POR DENOMINACIÓN — 18-dic-2026
--  · Fondo fijo de cada usuario: ₡75 000 y $100 (caja_config).
--  · Al cerrar: conteo por denominación, qué queda en la gaveta (debe ser el
--    fondo fijo; si no, justificación obligatoria) y monto a entregar.
--  · Al abrir: se precarga lo que quedó en el cierre anterior; hay que confirmar
--    "Confirmo que conté el efectivo"; si no coincide con el cierre anterior o
--    con el fondo fijo, justificación obligatoria y queda registrada.
--  · Tiquetes La Catarata (0 a 10 por usuario): inventario aparte, no se suman
--    al efectivo. Se registran los recibidos (reposición) y los vendidos.
--    El efectivo cobrado por tiquetes se suma a "Debe haber".
-- =====================================================================

alter table public.cajas
  add column if not exists confirmo_conteo boolean not null default false,
  add column if not exists nota_apertura text,
  add column if not exists tiq_apertura int,
  add column if not exists tiq_rec_apertura int not null default 0,
  add column if not exists tiq_rec_turno int not null default 0,
  add column if not exists tiq_cierre int,
  add column if not exists tiq_vendidos int,
  add column if not exists tiq_cobro_usd numeric not null default 0,
  add column if not exists tiq_cobro_crc numeric not null default 0,
  add column if not exists conteo_detalle jsonb,
  add column if not exists queda_detalle jsonb,
  add column if not exists queda_usd numeric,
  add column if not exists queda_crc numeric,
  add column if not exists entrega_usd numeric,
  add column if not exists entrega_crc numeric,
  add column if not exists nota_queda text;

-- Configuración de la caja (cambiar aquí si el fondo o el tiquete cambian)
create or replace function public.caja_config() returns jsonb
language sql immutable set search_path = public as $$
  select '{"fondo":{"CRC":75000,"USD":100},
           "tiquete":{"nombre":"Tiquetes La Catarata","valor":14.4,"max":10}}'::jsonb;
$$;
grant execute on function public.caja_config() to authenticated;

-- Valida un detalle por denominación y devuelve {det, usd, crc}
create or replace function public.caja_det(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare v_den jsonb := caja_denominaciones(); v_mon text; v_k text; v_cant numeric; v_ok boolean;
  v_usd numeric := 0; v_crc numeric := 0; v_det jsonb := '{"CRC":{},"USD":{}}'::jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Falta el detalle por denominación.'; end if;
  foreach v_mon in array array['CRC', 'USD'] loop
    for v_k, v_cant in select key, (value #>> '{}')::numeric from jsonb_each(coalesce(p -> v_mon, '{}'::jsonb)) loop
      select exists (select 1 from jsonb_array_elements(v_den -> v_mon) d where (d #>> '{}')::numeric = v_k::numeric) into v_ok;
      if not v_ok then raise exception 'Denominación no válida: % %', v_mon, v_k; end if;
      if v_cant is null or v_cant < 0 or v_cant <> trunc(v_cant) then raise exception 'Cantidad no válida para % %.', v_mon, v_k; end if;
      if v_cant > 0 then
        v_det := jsonb_set(v_det, array[v_mon, (v_k::numeric)::text], to_jsonb(v_cant));
        if v_mon = 'CRC' then v_crc := v_crc + v_k::numeric * v_cant; else v_usd := v_usd + v_k::numeric * v_cant; end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('det', v_det, 'usd', round(v_usd, 2), 'crc', round(v_crc));
end $$;

-- Lo que se precarga al abrir: lo que quedó en el último cierre del usuario
create or replace function public.caja_precarga() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare k record; v_det jsonb;
begin
  select numero, queda_detalle, queda_usd, queda_crc, fondo_detalle, tiq_cierre, cerrada_en into k
    from cajas where usuario_id = auth.uid() and estado = 'cerrada'
   order by cerrada_en desc nulls last, id desc limit 1;
  v_det := coalesce(k.queda_detalle, k.fondo_detalle);
  if v_det is null then
    select fondo_detalle into v_det from cajas where usuario_id = auth.uid() and fondo_detalle is not null order by id desc limit 1;
  end if;
  return jsonb_build_object('config', caja_config(),
    'prev', case when k.numero is null then null else jsonb_build_object(
      'numero', k.numero, 'cerrada_en', k.cerrada_en, 'de_cierre', k.queda_detalle is not null,
      'usd', k.queda_usd, 'crc', k.queda_crc, 'tiquetes', k.tiq_cierre) end,
    'detalle', v_det);
end $$;
revoke all on function public.caja_precarga() from public, anon;
grant execute on function public.caja_precarga() to authenticated;

-- ---------------------------------------------------------------------
-- APERTURA
-- ---------------------------------------------------------------------
create or replace function public.abrir_caja_v2(p_detalle jsonb, p_otros jsonb, p_tiquetes int, p_tiq_recibidos int,
  p_confirmo boolean, p_nota text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_anio int := extract(year from (now() at time zone 'America/Costa_Rica'))::int;
  v_n int; v_num text; v_id bigint;
  cfg jsonb := caja_config(); d jsonb;
  v_f_usd numeric := (cfg #>> '{fondo,USD}')::numeric; v_f_crc numeric := (cfg #>> '{fondo,CRC}')::numeric;
  v_max int := (cfg #>> '{tiquete,max}')::int;
  v_otros jsonb := '[]'::jsonb; o jsonb;
  v_prev record; v_avisos text[] := '{}'; v_aviso text;
begin
  if not tiene_permiso('registrar_pagos') then raise exception 'Tu usuario no tiene autorización para cobrar.'; end if;
  if exists (select 1 from cajas where usuario_id = auth.uid() and estado = 'abierta') then raise exception 'Ya tienes una caja abierta.'; end if;
  if not coalesce(p_confirmo, false) then raise exception 'Marque «Confirmo que conté el efectivo» para abrir la caja.'; end if;
  d := caja_det(p_detalle);
  if p_tiquetes is null or p_tiquetes < 0 or p_tiquetes > v_max then raise exception 'Los tiquetes en caja deben ser de 0 a %.', v_max; end if;
  if coalesce(p_tiq_recibidos, 0) < 0 then raise exception 'Los tiquetes recibidos no pueden ser negativos.'; end if;

  for o in select * from jsonb_array_elements(coalesce(p_otros, '[]'::jsonb)) loop
    if coalesce(o->>'tipo', '') not in ('Factura pendiente de entregar', 'Vale o adelanto', 'Otro documento con valor') then
      raise exception 'Tipo de valor no válido: %', o->>'tipo'; end if;
    if coalesce(trim(o->>'descripcion'), '') = '' then raise exception 'Escribe la descripción o referencia de cada valor.'; end if;
    if coalesce(o->>'moneda', '') not in ('CRC', 'USD') then raise exception 'Moneda no válida en otros valores.'; end if;
    if coalesce((o->>'monto')::numeric, 0) <= 0 then raise exception 'El monto de "%" debe ser mayor que cero.', trim(o->>'descripcion'); end if;
    v_otros := v_otros || jsonb_build_object('tipo', o->>'tipo', 'descripcion', trim(o->>'descripcion'), 'moneda', o->>'moneda',
      'monto', case when o->>'moneda' = 'CRC' then round((o->>'monto')::numeric) else round((o->>'monto')::numeric, 2) end);
  end loop;

  select numero, queda_usd, queda_crc, tiq_cierre into v_prev from cajas
   where usuario_id = auth.uid() and estado = 'cerrada' order by cerrada_en desc nulls last, id desc limit 1;

  -- 1) Contra lo que quedó en el cierre anterior
  if v_prev.queda_usd is not null and ((d->>'usd')::numeric <> v_prev.queda_usd or (d->>'crc')::numeric <> v_prev.queda_crc) then
    v_avisos := v_avisos || format('Efectivo distinto al cierre anterior %s: hay ₡%s / $%s y quedaron ₡%s / $%s',
      v_prev.numero, d->>'crc', d->>'usd', round(v_prev.queda_crc), round(v_prev.queda_usd, 2));
  end if;
  -- 2) Contra el fondo fijo
  if (d->>'usd')::numeric <> v_f_usd or (d->>'crc')::numeric <> v_f_crc then
    v_avisos := v_avisos || format('Fondo distinto al fijo: diferencia ₡%s / $%s',
      (d->>'crc')::numeric - v_f_crc, (d->>'usd')::numeric - v_f_usd);
  end if;
  -- 3) Tiquetes contra el cierre anterior + recibidos
  if v_prev.tiq_cierre is not null and p_tiquetes <> v_prev.tiq_cierre + coalesce(p_tiq_recibidos, 0) then
    v_avisos := v_avisos || format('Tiquetes: hay %s y deberían ser %s (%s del cierre anterior + %s recibidos)',
      p_tiquetes, v_prev.tiq_cierre + coalesce(p_tiq_recibidos, 0), v_prev.tiq_cierre, coalesce(p_tiq_recibidos, 0));
  end if;

  if array_length(v_avisos, 1) > 0 then
    v_aviso := array_to_string(v_avisos, ' · ');
    if coalesce(trim(p_nota), '') = '' then raise exception 'Hay diferencias en la apertura (%). Escriba la justificación.', v_aviso; end if;
  end if;

  insert into caja_contadores (anio, ultimo) values (v_anio, 1)
    on conflict (anio) do update set ultimo = caja_contadores.ultimo + 1 returning ultimo into v_n;
  v_num := 'CJ-' || lpad((v_anio % 100)::text, 2, '0') || '-' || lpad(v_n::text, 5, '0');
  insert into cajas (numero, usuario_id, fondo_usd, fondo_crc, fondo_detalle, otros_valores, aviso_apertura,
                     confirmo_conteo, nota_apertura, tiq_apertura, tiq_rec_apertura)
    values (v_num, auth.uid(), (d->>'usd')::numeric, (d->>'crc')::numeric, d->'det', v_otros, v_aviso,
            true, nullif(trim(p_nota), ''), p_tiquetes, coalesce(p_tiq_recibidos, 0))
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'numero', v_num, 'aviso', v_aviso);
end $$;
revoke all on function public.abrir_caja_v2(jsonb, jsonb, int, int, boolean, text) from public, anon;
grant execute on function public.abrir_caja_v2(jsonb, jsonb, int, int, boolean, text) to authenticated;

-- Las páginas viejas piden recargar
create or replace function public.abrir_caja_detalle(p_detalle jsonb, p_otros jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  raise exception 'El sistema se actualizó: recarga la página (Ctrl + Shift + R) para abrir la caja.';
end $$;

-- ---------------------------------------------------------------------
-- CIERRE (núcleo): "debe haber" incluye el efectivo de tiquetes; el documento
-- de Cierres lleva entrega, lo que queda, tiquetes y justificaciones.
-- ---------------------------------------------------------------------
create or replace function public.cerrar_caja(p_caja bigint, p_conteo_usd numeric, p_conteo_crc numeric, p_nota text, p_entrega uuid)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare k record; t jsonb; v_esp_usd numeric; v_esp_crc numeric; v_dif_usd numeric; v_dif_crc numeric;
  v_cierre bigint; v_num text; v_persona bigint; v_resumen text; l record; v_pos int := 0;
begin
  select * into k from cajas where id = p_caja for update;
  if k.id is null then raise exception 'No se encontró la caja.'; end if;
  if k.usuario_id <> auth.uid() and not es_admin() then raise exception 'Solo quien abrió la caja (o un administrador) puede cerrarla.'; end if;
  if k.estado <> 'abierta' then raise exception 'Esta caja ya está cerrada.'; end if;
  if p_conteo_usd is null or p_conteo_crc is null or p_conteo_usd < 0 or p_conteo_crc < 0 then raise exception 'Escribe el conteo físico en dólares y en colones (0 si no hay).'; end if;
  if not exists (select 1 from perfiles where id = p_entrega and rol = 'administrador' and activo) then raise exception 'Elige el administrador que recibe la caja.'; end if;
  t := caja_totales(k.id);
  v_esp_usd := k.fondo_usd + (t->>'usd_recibido')::numeric - (t->>'usd_vuelto')::numeric + coalesce(k.tiq_cobro_usd, 0);
  v_esp_crc := k.fondo_crc + (t->>'crc_recibido')::numeric - (t->>'crc_vuelto')::numeric + coalesce(k.tiq_cobro_crc, 0);
  v_dif_usd := round(p_conteo_usd - v_esp_usd, 2);
  v_dif_crc := round(p_conteo_crc - v_esp_crc);
  if (v_dif_usd <> 0 or v_dif_crc <> 0) and coalesce(trim(p_nota), '') = '' then
    raise exception 'El conteo no coincide (USD %, CRC %): escribe una nota que explique la diferencia.', v_dif_usd, v_dif_crc;
  end if;
  select id into v_persona from staff_personas where perfil_id = k.usuario_id limit 1;
  v_resumen := format('Caja %s · fondo $%s / ₡%s · efectivo recibido $%s / ₡%s · vueltos $%s / ₡%s · debe haber $%s / ₡%s · conteo $%s / ₡%s · diferencia $%s / ₡%s · tarjeta $%s · transferencia $%s · SINPE $%s%s',
    k.numero, k.fondo_usd, k.fondo_crc, t->>'usd_recibido', t->>'crc_recibido', t->>'usd_vuelto', t->>'crc_vuelto',
    v_esp_usd, v_esp_crc, p_conteo_usd, p_conteo_crc, v_dif_usd, v_dif_crc, t->>'tarjeta', t->>'transferencia', t->>'sinpe',
    case when coalesce(trim(p_nota), '') <> '' then ' · Nota: ' || trim(p_nota) else '' end)
    || case when k.queda_usd is not null then format(' · entrega $%s / ₡%s · queda en caja $%s / ₡%s',
         k.entrega_usd, round(k.entrega_crc), k.queda_usd, round(k.queda_crc)) else '' end
    || coalesce(' · Justificación del fondo: ' || k.nota_queda, '')
    || case when k.tiq_cierre is not null then format(' · Tiquetes: apertura %s, recibidos %s, cierre %s, vendidos %s, efectivo por tiquetes $%s / ₡%s',
         coalesce(k.tiq_apertura::text, '—'), k.tiq_rec_turno, k.tiq_cierre, coalesce(k.tiq_vendidos::text, '—'), k.tiq_cobro_usd, round(k.tiq_cobro_crc)) else '' end
    || coalesce(' · Otros valores: ' || (select string_agg((x->>'tipo') || ' (' || (x->>'descripcion') || ') '
         || case when x->>'moneda' = 'CRC' then '₡' else '$' end || (x->>'monto'), '; ')
         from jsonb_array_elements(coalesce(k.otros_valores, '[]'::jsonb)) x), '')
    || coalesce(' · Aviso de apertura: ' || k.aviso_apertura, '')
    || coalesce(' · Justificación de apertura: ' || k.nota_apertura, '');
  insert into cie_cierres (fecha, persona_id, vendedor_id, documento, nota, caja_id)
    values ((now() at time zone 'America/Costa_Rica')::date, v_persona, k.usuario_id, k.numero, v_resumen, k.id)
    returning id, numero into v_cierre, v_num;
  for l in
    select r.numero || ' · ' || c.numero as orden, s.nombre as servicio, trim(c.nombre || ' ' || c.apellido) as cliente,
           coalesce(a.tipo_cobro, case when a.pago_cliente = 'tc' then 'tc' else 'cash' end) as tipo,
           sum(x.monto) as rack,
           case when total_actividad(a.id) > 0 then round(
             (coalesce((select sum(ap.cantidad * coalesce(ap.neto_unitario, 0)) from actividad_participantes ap where ap.actividad_id = a.id), 0)
              + case when lleva_transporte(a.transporte_modo, a.transporte_respuesta) then coalesce(a.transporte_neto, 0) else 0 end)
             * sum(x.monto) / total_actividad(a.id), 2) else 0 end as neto
      from pagos p
      join pago_aplicaciones x on x.pago_id = p.id
      join actividades a on a.id = x.actividad_id
      join cotizaciones c on c.id = a.cotizacion_id
      left join servicios s on s.id = a.servicio_id
      left join recibos r on r.id = p.recibo_id
     where p.caja_id = k.id and p.anulado_en is null
     group by r.id, r.numero, c.numero, c.nombre, c.apellido, s.nombre, a.id
     order by min(p.id), a.fecha
  loop
    v_pos := v_pos + 1;
    insert into cie_lineas (cierre_id, posicion, orden, servicio, cliente, tipo, moneda, rack, neto)
      values (v_cierre, v_pos, l.orden, l.servicio, l.cliente, l.tipo, 'USD', l.rack, greatest(l.neto, 0));
  end loop;
  insert into cie_bitacora (cierre_id, accion, detalle) values (v_cierre, 'creado desde la caja', k.numero || ' · entregado a ' || (select nombre from perfiles where id = p_entrega));
  update cajas set estado = 'cerrada', cerrada_en = now(), conteo_usd = p_conteo_usd, conteo_crc = p_conteo_crc,
         esperado_usd = v_esp_usd, esperado_crc = v_esp_crc, dif_usd = v_dif_usd, dif_crc = v_dif_crc,
         nota = nullif(trim(p_nota), ''), entregada_a = p_entrega, cierre_id = v_cierre
   where id = k.id;
  return jsonb_build_object('cierre', v_num, 'dif_usd', v_dif_usd, 'dif_crc', v_dif_crc, 'esperado_usd', v_esp_usd, 'esperado_crc', v_esp_crc);
end $function$;

-- ---------------------------------------------------------------------
-- CIERRE (pantalla nueva): conteo y lo que queda por denominación, tiquetes
-- ---------------------------------------------------------------------
create or replace function public.cerrar_caja_v2(p_caja bigint, p_conteo jsonb, p_queda jsonb, p_tiquetes int, p_tiq_recibidos int,
  p_tiq_cobro_usd numeric, p_tiq_cobro_crc numeric, p_nota text, p_nota_queda text, p_entrega uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare k record; cfg jsonb := caja_config(); c jsonb; q jsonb; v_mon text; v_k text; v_cant numeric; v_vend int;
  v_max int := (cfg #>> '{tiquete,max}')::int;
begin
  select * into k from cajas where id = p_caja for update;
  if k.id is null then raise exception 'No se encontró la caja.'; end if;
  if k.usuario_id <> auth.uid() and not es_admin() then raise exception 'Solo quien abrió la caja (o un administrador) puede cerrarla.'; end if;
  if k.estado <> 'abierta' then raise exception 'Esta caja ya está cerrada.'; end if;
  c := caja_det(p_conteo);
  q := caja_det(p_queda);
  foreach v_mon in array array['CRC', 'USD'] loop
    for v_k, v_cant in select key, (value #>> '{}')::numeric from jsonb_each(q -> 'det' -> v_mon) loop
      if v_cant > coalesce((c #>> array['det', v_mon, v_k])::numeric, 0) then
        raise exception 'En «Queda en caja» hay más de % % de lo que contó.', v_mon, v_k; end if;
    end loop;
  end loop;
  if (q->>'usd')::numeric <> (cfg #>> '{fondo,USD}')::numeric or (q->>'crc')::numeric <> (cfg #>> '{fondo,CRC}')::numeric then
    if coalesce(trim(p_nota_queda), '') = '' then
      raise exception 'Lo que queda en caja (₡% / $%) no es el fondo fijo: escriba la justificación.', q->>'crc', q->>'usd'; end if;
  end if;
  if p_tiquetes is null or p_tiquetes < 0 or p_tiquetes > v_max then raise exception 'Los tiquetes en caja deben ser de 0 a %.', v_max; end if;
  if coalesce(p_tiq_recibidos, 0) < 0 then raise exception 'Los tiquetes recibidos no pueden ser negativos.'; end if;
  if coalesce(p_tiq_cobro_usd, 0) < 0 or coalesce(p_tiq_cobro_crc, 0) < 0 then raise exception 'El efectivo por tiquetes no puede ser negativo.'; end if;
  if k.tiq_apertura is not null then
    v_vend := k.tiq_apertura + coalesce(p_tiq_recibidos, 0) - p_tiquetes;
    if v_vend < 0 then raise exception 'Los tiquetes no cuadran: abrió con %, recibió % y cierra con %. Revise los recibidos.', k.tiq_apertura, coalesce(p_tiq_recibidos, 0), p_tiquetes; end if;
  end if;
  update cajas set conteo_detalle = c->'det', queda_detalle = q->'det',
         queda_usd = (q->>'usd')::numeric, queda_crc = (q->>'crc')::numeric,
         entrega_usd = (c->>'usd')::numeric - (q->>'usd')::numeric, entrega_crc = (c->>'crc')::numeric - (q->>'crc')::numeric,
         nota_queda = nullif(trim(p_nota_queda), ''),
         tiq_rec_turno = coalesce(p_tiq_recibidos, 0), tiq_cierre = p_tiquetes, tiq_vendidos = v_vend,
         tiq_cobro_usd = round(coalesce(p_tiq_cobro_usd, 0), 2), tiq_cobro_crc = round(coalesce(p_tiq_cobro_crc, 0))
   where id = k.id;
  return cerrar_caja(p_caja, (c->>'usd')::numeric, (c->>'crc')::numeric, p_nota, p_entrega)
         || jsonb_build_object('entrega_usd', (c->>'usd')::numeric - (q->>'usd')::numeric, 'entrega_crc', (c->>'crc')::numeric - (q->>'crc')::numeric);
end $$;
revoke all on function public.cerrar_caja_v2(bigint, jsonb, jsonb, int, int, numeric, numeric, text, text, uuid) from public, anon;
grant execute on function public.cerrar_caja_v2(bigint, jsonb, jsonb, int, int, numeric, numeric, text, text, uuid) to authenticated;
