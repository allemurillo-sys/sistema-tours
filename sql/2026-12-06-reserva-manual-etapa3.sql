-- Rediseño de la reserva manual · Etapa 3: caja por turno, unida a Cierres (6 dic 2026)
-- Cada usuario abre su caja (fondo USD/CRC); los cobros quedan en su turno; cobrar en efectivo exige caja abierta.
-- Al cerrar: conteo físico, diferencia (con nota obligatoria si no cuadra) y se crea el documento en Cierres (CI-AA-00001).

create table if not exists public.caja_contadores (anio int primary key, ultimo int not null default 0);
alter table public.caja_contadores enable row level security;

create table if not exists public.cajas (
  id bigserial primary key,
  numero text not null unique,
  usuario_id uuid not null references public.perfiles(id) default auth.uid(),
  estado text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  abierta_en timestamptz not null default now(),
  fondo_usd numeric(12,2) not null default 0 check (fondo_usd >= 0),
  fondo_crc numeric(14,0) not null default 0 check (fondo_crc >= 0),
  cerrada_en timestamptz,
  conteo_usd numeric(12,2), conteo_crc numeric(14,0),
  esperado_usd numeric(12,2), esperado_crc numeric(14,0),
  dif_usd numeric(12,2), dif_crc numeric(14,0),
  nota text,
  entregada_a uuid references public.perfiles(id),
  cierre_id bigint references public.cie_cierres(id)
);
create unique index if not exists cajas_una_abierta on public.cajas (usuario_id) where estado = 'abierta';
alter table public.cajas enable row level security;
drop policy if exists cajas_leer on public.cajas;
create policy cajas_leer on public.cajas for select using (usuario_id = auth.uid() or tiene_permiso('cierres'));

alter table public.pagos add column if not exists caja_id bigint references public.cajas(id);
create index if not exists pagos_caja_idx on public.pagos(caja_id);
alter table public.cie_cierres add column if not exists caja_id bigint references public.cajas(id);

-- Movimientos de efectivo de un turno por moneda (los pagos anulados no cuentan)
create or replace function public.caja_totales(p_caja bigint)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'usd_recibido', coalesce(sum(recibido) filter (where metodo = 'Efectivo' and moneda = 'USD'), 0),
    'crc_recibido', coalesce(sum(recibido) filter (where metodo = 'Efectivo' and moneda = 'CRC'), 0),
    'usd_vuelto', coalesce(sum(vuelto) filter (where metodo = 'Efectivo' and vuelto_moneda = 'USD'), 0),
    'crc_vuelto', coalesce(sum(vuelto) filter (where metodo = 'Efectivo' and vuelto_moneda = 'CRC'), 0),
    'tarjeta', coalesce(sum(monto) filter (where metodo = 'Tarjeta'), 0),
    'transferencia', coalesce(sum(monto) filter (where metodo = 'Transferencia'), 0),
    'sinpe', coalesce(sum(monto) filter (where metodo = 'SINPE Móvil'), 0))
  from pagos where caja_id = p_caja and anulado_en is null
    and exists (select 1 from cajas k where k.id = p_caja and (k.usuario_id = auth.uid() or tiene_permiso('cierres')));
$$;

create or replace function public.abrir_caja(p_fondo_usd numeric, p_fondo_crc numeric)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_anio int := extract(year from (now() at time zone 'America/Costa_Rica'))::int; v_n int; v_num text; v_id bigint;
begin
  if not tiene_permiso('registrar_pagos') then raise exception 'Tu usuario no tiene autorización para cobrar.'; end if;
  if exists (select 1 from cajas where usuario_id = auth.uid() and estado = 'abierta') then raise exception 'Ya tienes una caja abierta.'; end if;
  if coalesce(p_fondo_usd, 0) < 0 or coalesce(p_fondo_crc, 0) < 0 then raise exception 'El fondo no puede ser negativo.'; end if;
  insert into caja_contadores (anio, ultimo) values (v_anio, 1)
    on conflict (anio) do update set ultimo = caja_contadores.ultimo + 1 returning ultimo into v_n;
  v_num := 'CJ-' || lpad((v_anio % 100)::text, 2, '0') || '-' || lpad(v_n::text, 5, '0');
  insert into cajas (numero, usuario_id, fondo_usd, fondo_crc) values (v_num, auth.uid(), round(coalesce(p_fondo_usd, 0), 2), round(coalesce(p_fondo_crc, 0)))
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'numero', v_num);
end $$;

create or replace function public.cerrar_caja(p_caja bigint, p_conteo_usd numeric, p_conteo_crc numeric, p_nota text, p_entrega uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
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
  v_esp_usd := k.fondo_usd + (t->>'usd_recibido')::numeric - (t->>'usd_vuelto')::numeric;
  v_esp_crc := k.fondo_crc + (t->>'crc_recibido')::numeric - (t->>'crc_vuelto')::numeric;
  v_dif_usd := round(p_conteo_usd - v_esp_usd, 2);
  v_dif_crc := round(p_conteo_crc - v_esp_crc);
  if (v_dif_usd <> 0 or v_dif_crc <> 0) and coalesce(trim(p_nota), '') = '' then
    raise exception 'El conteo no coincide (USD %, CRC %): escribe una nota que explique la diferencia.', v_dif_usd, v_dif_crc;
  end if;

  -- Documento en Cierres para el administrador (lo recibe y bloquea allá)
  select id into v_persona from staff_personas where perfil_id = k.usuario_id limit 1;
  v_resumen := format('Caja %s · fondo $%s / ₡%s · efectivo recibido $%s / ₡%s · vueltos $%s / ₡%s · debe haber $%s / ₡%s · conteo $%s / ₡%s · diferencia $%s / ₡%s · tarjeta $%s · transferencia $%s · SINPE $%s%s',
    k.numero, k.fondo_usd, k.fondo_crc, t->>'usd_recibido', t->>'crc_recibido', t->>'usd_vuelto', t->>'crc_vuelto',
    v_esp_usd, v_esp_crc, p_conteo_usd, p_conteo_crc, v_dif_usd, v_dif_crc, t->>'tarjeta', t->>'transferencia', t->>'sinpe',
    case when coalesce(trim(p_nota), '') <> '' then ' · Nota: ' || trim(p_nota) else '' end);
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
end $$;

-- El cobro queda en la caja abierta del usuario; en efectivo la caja es obligatoria
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.registrar_cobro(bigint,jsonb)'::regprocedure) into d;
  n := replace(d, $x$v_det jsonb := '{}'::jsonb; v_lin text := '';$x$, $x$v_det jsonb := '{}'::jsonb; v_lin text := ''; v_caja bigint;$x$);
  n := replace(n, $x$  v_numero := siguiente_recibo();$x$,
$x$  select id into v_caja from cajas where usuario_id = auth.uid() and estado = 'abierta';
  if v_caja is null and e is not null and e <> 'null'::jsonb then
    raise exception 'Abre tu caja (botón Caja) antes de cobrar en efectivo.';
  end if;
  v_numero := siguiente_recibo();$x$);
  n := replace(n, $x$insert into pagos (cotizacion_id, monto, metodo, moneda, recibido, tipo_cambio, recibo_id, vuelto, vuelto_moneda)$x$,
                  $x$insert into pagos (caja_id, cotizacion_id, monto, metodo, moneda, recibido, tipo_cambio, recibo_id, vuelto, vuelto_moneda)$x$);
  n := replace(n, $x$values (c.id, v_m, 'Efectivo'$x$, $x$values (v_caja, c.id, v_m, 'Efectivo'$x$);
  n := replace(n, $x$insert into pagos (cotizacion_id, monto, metodo, moneda, recibido, referencia, recibo_id)
      values (c.id, v_due$x$, $x$insert into pagos (caja_id, cotizacion_id, monto, metodo, moneda, recibido, referencia, recibo_id)
      values (v_caja, c.id, v_due$x$);
  if n = d or position('v_caja bigint' in n) = 0 or position('Abre tu caja' in n) = 0
     or (length(n) - length(replace(n, 'values (v_caja, c.id', ''))) / length('values (v_caja, c.id') <> 3 then
    raise exception 'registrar_cobro: no se encontró el texto a cambiar';
  end if;
  execute n;
end $$;

grant execute on function public.abrir_caja(numeric, numeric), public.cerrar_caja(bigint, numeric, numeric, text, uuid), public.caja_totales(bigint) to authenticated;
