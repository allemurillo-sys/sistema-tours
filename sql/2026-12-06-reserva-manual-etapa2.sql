-- Rediseño de la reserva manual · Etapa 2: revisión y pago (6 dic 2026)
-- Recibos RC-AA-00001, pagos con moneda / recibido / tipo de cambio / vuelto, anular en vez de eliminar,
-- responsable de una reserva sin pago y la función de cobro con las reglas Cash / TC.

-- ---------- Recibos ----------
create table if not exists public.recibo_contadores (anio int primary key, ultimo int not null default 0);
alter table public.recibo_contadores enable row level security;

create table if not exists public.recibos (
  id bigserial primary key,
  numero text not null unique,
  cotizacion_id bigint not null references public.cotizaciones(id),
  total_usd numeric(12,2) not null,
  detalle jsonb not null default '{}'::jsonb,
  cobrado_por uuid references public.perfiles(id) default auth.uid(),
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por uuid references public.perfiles(id),
  anulado_motivo text
);
alter table public.recibos enable row level security;
drop policy if exists recibos_leer on public.recibos;
create policy recibos_leer on public.recibos for select using (es_colaborador());

-- ---------- Pagos ----------
alter table public.pagos
  add column if not exists moneda text not null default 'USD',
  add column if not exists recibido numeric(14,2),
  add column if not exists tipo_cambio numeric(10,2),
  add column if not exists vuelto numeric(14,2) not null default 0,
  add column if not exists vuelto_moneda text,
  add column if not exists recibo_id bigint references public.recibos(id),
  add column if not exists anulado_en timestamptz,
  add column if not exists anulado_por uuid references public.perfiles(id),
  add column if not exists anulado_motivo text;
alter table public.pagos drop constraint if exists pagos_moneda_check;
alter table public.pagos add constraint pagos_moneda_check check (moneda in ('USD', 'CRC'));
alter table public.pagos drop constraint if exists pagos_vuelto_moneda_check;
alter table public.pagos add constraint pagos_vuelto_moneda_check check (vuelto_moneda is null or vuelto_moneda in ('USD', 'CRC'));
create index if not exists pagos_recibo_idx on public.pagos(recibo_id);

-- Los pagos ya no se escriben directo desde el panel: solo con las funciones (y nunca se eliminan)
drop policy if exists registrar on public.pagos;

-- ---------- Reserva sin pago: responsable ----------
alter table public.cotizaciones
  add column if not exists sin_pago_responsable uuid references public.perfiles(id),
  add column if not exists sin_pago_en timestamptz;

-- ---------- Saldo: los pagos anulados no cuentan ----------
create or replace view public.resumen_cotizaciones as
 SELECT c.id, c.numero, c.token, c.estado, c.fecha_inicio, c.fecha_fin, c.propiedad_id, c.propiedad_otro,
    c.nombre, c.apellido, c.correo, c.telefono, c.adultos, c.ninos, c.colaborador_id, c.prepago_solicitado,
    c.notas, c.reabierta, c.enviada_en, c.confirmada_en, c.creado_en, c.actualizado_en, c.menores,
    c.cambios_pendientes, c.cancelada_en, c.motivo_cancelacion, c.estado_previo, c.idioma,
    COALESCE(t.total, (0)::numeric) AS total,
    COALESCE(p.pagado, (0)::numeric) AS pagado,
    (COALESCE(t.total, (0)::numeric) - COALESCE(p.pagado, (0)::numeric)) AS balance,
    c.reserva_confirmada_en, c.reserva_confirmada_por, c.alerta_proveedor, c.origen,
    c.sin_pago_responsable, c.sin_pago_en
   FROM ((cotizaciones c
     LEFT JOIN ( SELECT a.cotizacion_id,
            sum((COALESCE(pp.sub, (0)::numeric) +
                CASE WHEN ((a.transporte_modo = 'opcional'::text) AND (a.transporte_respuesta IS TRUE)) THEN a.transporte_costo
                     ELSE (0)::numeric END)) AS total
           FROM (actividades a
             LEFT JOIN ( SELECT actividad_participantes.actividad_id,
                    sum(((actividad_participantes.cantidad)::numeric * actividad_participantes.precio_unitario)) AS sub
                   FROM actividad_participantes GROUP BY actividad_participantes.actividad_id) pp ON ((pp.actividad_id = a.id)))
          GROUP BY a.cotizacion_id) t ON ((t.cotizacion_id = c.id)))
     LEFT JOIN ( SELECT pagos.cotizacion_id, sum(pagos.monto) AS pagado
           FROM pagos WHERE pagos.anulado_en IS NULL
          GROUP BY pagos.cotizacion_id) p ON ((p.cotizacion_id = c.id)));

do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.ver_cotizacion(text,uuid)'::regprocedure) into d;
  n := replace(d, $x$(select sum(monto) from pagos p where p.cotizacion_id = c.id)$x$,
                  $x$(select sum(monto) from pagos p where p.cotizacion_id = c.id and p.anulado_en is null)$x$);
  if n = d then raise exception 'ver_cotizacion: no se encontró el texto a cambiar'; end if;
  execute n;
end $$;

-- Saldo de un servicio (total menos lo aplicado de pagos vigentes)
create or replace function public.saldo_actividad(p_actividad bigint)
returns numeric language sql stable security definer set search_path to 'public' as $$
  select round(total_actividad(p_actividad) - coalesce((select sum(x.monto) from pago_aplicaciones x
    join pagos p on p.id = x.pago_id and p.anulado_en is null where x.actividad_id = p_actividad), 0), 2);
$$;

-- Tipo de cambio de VENTA del día (BAC; si no, el último registrado)
create or replace function public.tipo_cambio_venta()
returns numeric language sql stable security definer set search_path to 'public' as $$
  select venta from tipos_cambio where ok and venta > 0 order by fecha desc, creado_en desc limit 1;
$$;

create or replace function public.siguiente_recibo()
returns text language plpgsql security definer set search_path to 'public' as $$
declare v_anio int := extract(year from (now() at time zone 'America/Costa_Rica'))::int; v_n int;
begin
  insert into recibo_contadores (anio, ultimo) values (v_anio, 1)
    on conflict (anio) do update set ultimo = recibo_contadores.ultimo + 1
    returning ultimo into v_n;
  return 'RC-' || lpad((v_anio % 100)::text, 2, '0') || '-' || lpad(v_n::text, 5, '0');
end $$;

-- ---------- Cobro ----------
-- p_cobro: { "efectivo": { "actividades": [ids], "usd": 0, "crc": 0, "vuelto_moneda": "USD"|"CRC" },
--            "tarjeta":  { "actividades": [ids], "metodo": "Tarjeta"|"Transferencia"|"SINPE Móvil", "referencia": "..." } }
create or replace function public.registrar_cobro(p_cotizacion bigint, p_cobro jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  c record; v_tc numeric; v_recibo bigint; v_numero text; v_total numeric := 0;
  e jsonb := p_cobro->'efectivo'; t jsonb := p_cobro->'tarjeta';
  v_acts bigint[]; v_due numeric; v_usd numeric; v_crc numeric; v_rec numeric; v_vuelto numeric; v_vm text;
  v_vuelto_mon numeric; v_resta numeric; v_id bigint; v_m numeric; v_metodo text; v_ref text;
  v_det jsonb := '{}'::jsonb; v_lin text := '';
begin
  if not tiene_permiso('registrar_pagos') then raise exception 'Tu usuario no tiene autorización para registrar pagos.'; end if;
  select * into c from cotizaciones where id = p_cotizacion for update;
  if c.id is null then raise exception 'No se encontró la reserva.'; end if;
  if c.estado <> 'reserva' then raise exception 'Solo se cobra una reserva confirmada (columna Reserva).'; end if;
  if (e is null or e = 'null'::jsonb) and (t is null or t = 'null'::jsonb) then raise exception 'No hay nada que cobrar.'; end if;

  v_numero := siguiente_recibo();
  insert into recibos (numero, cotizacion_id, total_usd) values (v_numero, c.id, 0) returning id into v_recibo;

  -- Efectivo: servicios Cash, completos; dólares y/o colones
  if e is not null and e <> 'null'::jsonb then
    select array_agg(x::bigint) into v_acts from jsonb_array_elements_text(e->'actividades') x;
    if v_acts is null then raise exception 'Elige los servicios que se pagan en efectivo.'; end if;
    if exists (select 1 from actividades a where a.id = any(v_acts) and (a.cotizacion_id <> c.id or a.estado_servicio = 'cancelado' or a.pago_cliente is distinct from 'cash')) then
      raise exception 'En efectivo solo se cobran servicios de esta reserva con forma de pago Cash.';
    end if;
    select coalesce(sum(saldo_actividad(id)), 0) into v_due from actividades where id = any(v_acts);
    if v_due <= 0 then raise exception 'Los servicios en efectivo ya están pagados.'; end if;
    v_usd := round(coalesce((e->>'usd')::numeric, 0), 2);
    v_crc := round(coalesce((e->>'crc')::numeric, 0), 0);
    if v_usd < 0 or v_crc < 0 then raise exception 'Los montos no pueden ser negativos.'; end if;
    if v_crc > 0 then
      v_tc := tipo_cambio_venta();
      if v_tc is null then raise exception 'No hay tipo de cambio registrado para convertir los colones.'; end if;
    end if;
    v_rec := round(v_usd + case when v_crc > 0 then v_crc / v_tc else 0 end, 2);
    if v_rec + 0.005 < v_due then
      raise exception 'Los servicios en efectivo se pagan completos: faltan $%.', to_char(v_due - v_rec, 'FM999990.00');
    end if;
    v_vuelto := round(v_rec - v_due, 2);
    v_vm := coalesce(nullif(e->>'vuelto_moneda', ''), case when v_usd > 0 then 'USD' else 'CRC' end);
    if v_vm not in ('USD', 'CRC') then raise exception 'Moneda del vuelto no válida.'; end if;
    if v_vm = 'CRC' and v_tc is null then v_tc := tipo_cambio_venta(); end if;
    v_vuelto_mon := case when v_vm = 'USD' then v_vuelto else round(v_vuelto * v_tc, 0) end;
    v_resta := v_vuelto;   -- el vuelto se descuenta de lo recibido para que lo aplicado sea exacto
    -- fila en colones primero, luego dólares
    if v_crc > 0 then
      v_m := round(v_crc / v_tc, 2);
      v_m := v_m - least(v_m, v_resta); v_resta := v_resta - (round(v_crc / v_tc, 2) - v_m);
      insert into pagos (cotizacion_id, monto, metodo, moneda, recibido, tipo_cambio, recibo_id,
                         vuelto, vuelto_moneda)
        values (c.id, v_m, 'Efectivo', 'CRC', v_crc, v_tc, v_recibo,
                case when v_vuelto > 0 then v_vuelto_mon else 0 end, case when v_vuelto > 0 then v_vm end)
        returning id into v_id;
      perform aplicar_pago_interno(v_id, v_acts);
    end if;
    if v_usd > 0 then
      v_m := v_usd - least(v_usd, v_resta); v_resta := v_resta - (v_usd - v_m);
      insert into pagos (cotizacion_id, monto, metodo, moneda, recibido, tipo_cambio, recibo_id, vuelto, vuelto_moneda)
        values (c.id, v_m, 'Efectivo', 'USD', v_usd, v_tc, v_recibo,
                case when v_vuelto > 0 and v_crc = 0 then v_vuelto_mon else 0 end, case when v_vuelto > 0 and v_crc = 0 then v_vm end)
        returning id into v_id;
      perform aplicar_pago_interno(v_id, v_acts);
    end if;
    v_total := v_total + v_due;
    v_det := v_det || jsonb_build_object('efectivo', jsonb_build_object('actividades', to_jsonb(v_acts), 'monto', v_due,
      'usd', v_usd, 'crc', v_crc, 'tipo_cambio', v_tc, 'vuelto', v_vuelto_mon, 'vuelto_moneda', case when v_vuelto > 0 then v_vm end));
    v_lin := v_lin || format('Efectivo $%s', to_char(v_due, 'FM999990.00'))
      || case when v_usd > 0 then format(' · recibió $%s', to_char(v_usd, 'FM999990.00')) else '' end
      || case when v_crc > 0 then format(' · recibió ₡%s (TC %s)', to_char(v_crc, 'FM999999990'), v_tc) else '' end
      || case when v_vuelto > 0 then format(' · vuelto %s%s', case when v_vm = 'USD' then '$' else '₡' end,
           case when v_vm = 'USD' then to_char(v_vuelto_mon, 'FM999990.00') else to_char(v_vuelto_mon, 'FM999999990') end) else '' end;
  end if;

  -- Tarjeta / transferencia / SINPE: servicios TC, completos
  if t is not null and t <> 'null'::jsonb then
    select array_agg(x::bigint) into v_acts from jsonb_array_elements_text(t->'actividades') x;
    if v_acts is null then raise exception 'Elige los servicios que se pagan con tarjeta.'; end if;
    if exists (select 1 from actividades a where a.id = any(v_acts) and (a.cotizacion_id <> c.id or a.estado_servicio = 'cancelado' or a.pago_cliente is distinct from 'tc')) then
      raise exception 'Con tarjeta, transferencia o SINPE solo se cobran servicios de esta reserva con forma de pago TC.';
    end if;
    v_metodo := t->>'metodo';
    if v_metodo not in ('Tarjeta', 'Transferencia', 'SINPE Móvil') then raise exception 'Elige el método: tarjeta, transferencia o SINPE Móvil.'; end if;
    v_ref := nullif(trim(t->>'referencia'), '');
    if v_ref is null then raise exception 'Escribe el número de autorización o de comprobante.'; end if;
    if v_ref ~ '\d{13,}' then raise exception 'No escribas el número de la tarjeta: solo el número de autorización del datáfono.'; end if;
    select coalesce(sum(saldo_actividad(id)), 0) into v_due from actividades where id = any(v_acts);
    if v_due <= 0 then raise exception 'Los servicios con tarjeta ya están pagados.'; end if;
    insert into pagos (cotizacion_id, monto, metodo, moneda, recibido, referencia, recibo_id)
      values (c.id, v_due, v_metodo, 'USD', v_due, v_ref, v_recibo) returning id into v_id;
    perform aplicar_pago_interno(v_id, v_acts);
    v_total := v_total + v_due;
    v_det := v_det || jsonb_build_object('tarjeta', jsonb_build_object('actividades', to_jsonb(v_acts), 'monto', v_due, 'metodo', v_metodo, 'referencia', v_ref));
    v_lin := v_lin || case when v_lin <> '' then ' · ' else '' end || format('%s $%s (ref. %s)', v_metodo, to_char(v_due, 'FM999990.00'), v_ref);
  end if;

  v_det := v_det || jsonb_build_object('saldo_despues', (select coalesce(sum(saldo_actividad(id)), 0) from actividades where cotizacion_id = c.id and estado_servicio <> 'cancelado'));
  update recibos set total_usd = v_total, detalle = v_det where id = v_recibo;
  insert into bitacora (cotizacion_id, accion, detalle) values (c.id, 'pago registrado', v_numero || ' · ' || v_lin);
  return jsonb_build_object('recibo_id', v_recibo, 'numero', v_numero, 'total', v_total, 'detalle', v_det);
end $$;

-- ---------- Reservar sin pago: queda el responsable ----------
create or replace function public.reservar_sin_pago(p_cotizacion bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c record; v_nombre text;
begin
  if not es_colaborador() then raise exception 'No autorizado.'; end if;
  select * into c from cotizaciones where id = p_cotizacion for update;
  if c.estado <> 'reserva' then raise exception 'Solo una reserva confirmada puede quedar sin pago.'; end if;
  select nombre into v_nombre from perfiles where id = auth.uid();
  update cotizaciones set sin_pago_responsable = auth.uid(), sin_pago_en = now() where id = c.id;
  insert into bitacora (cotizacion_id, accion, detalle)
    values (c.id, 'reservada sin pago', 'Responsable: ' || coalesce(v_nombre, '') ||
      '. Si el cliente no llega o cancela y el proveedor cobra el servicio, el cargo queda a su nombre.');
end $$;

-- ---------- Anular un pago (solo administrador): anula su recibo completo ----------
create or replace function public.anular_pago(p_pago bigint, p_motivo text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare p record; r record; v_ids bigint[];
begin
  if not es_admin() then raise exception 'Solo un administrador puede anular pagos.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo de la anulación.'; end if;
  select * into p from pagos where id = p_pago for update;
  if p.id is null then raise exception 'No se encontró el pago.'; end if;
  if p.anulado_en is not null then raise exception 'Este pago ya está anulado.'; end if;
  if p.recibo_id is not null then
    select * into r from recibos where id = p.recibo_id for update;
    select array_agg(id) into v_ids from pagos where recibo_id = r.id and anulado_en is null;
    update recibos set anulado_en = now(), anulado_por = auth.uid(), anulado_motivo = trim(p_motivo) where id = r.id;
  else
    v_ids := array[p.id];
  end if;
  delete from pago_aplicaciones where pago_id = any(v_ids);
  update pagos set anulado_en = now(), anulado_por = auth.uid(), anulado_motivo = trim(p_motivo) where id = any(v_ids);
  insert into bitacora (cotizacion_id, accion, detalle)
    values (p.cotizacion_id, 'pago anulado', coalesce(r.numero || ' (recibo completo)', 'Pago de $' || to_char(p.monto, 'FM999990.00')) || '. Motivo: ' || trim(p_motivo));
  return jsonb_build_object('pagos', to_jsonb(v_ids), 'recibo', r.numero);
end $$;

revoke all on function public.siguiente_recibo() from public, anon;
grant execute on function public.registrar_cobro(bigint, jsonb), public.reservar_sin_pago(bigint), public.anular_pago(bigint, text),
  public.saldo_actividad(bigint), public.tipo_cambio_venta() to authenticated;
