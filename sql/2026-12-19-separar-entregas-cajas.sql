-- =====================================================================
-- Separar ENTREGAS (antes "Cierres") y CAJAS (19 dic 2026)
--  · ENTREGAS: cada usuario entrega sus ventas (documentos y dinero o comprobantes),
--    una o varias veces por turno. Solo esto alimenta los reportes de ventas.
--    Las tablas siguen llamándose cie_* y el consecutivo sigue siendo CI-AA-00001.
--  · CAJAS: apertura, turno y cierre de la caja de cada usuario (trazabilidad del
--    dinero). Cerrar la caja YA NO crea una entrega. El cierre de caja tiene su
--    propio consecutivo CC-AA-00001 y su bitácora. Solo administradores (permiso «cajas»).
--  · Relación: los cobros salen de la caja del usuario y se entregan en Entregas.
--    El efectivo entregado durante el turno se descuenta del "debe haber" de la caja.
--    Si al cerrar la caja hay cobros sin entregar, solo se avisa y queda en la bitácora.
--  · CI-26-00015 (creado por la caja CJ-26-00001) pasa a ser el cierre de caja CC-26-00015.
-- =====================================================================

-- ---------- Permisos ----------
update public.permisos_catalogo
   set nombre = 'Entregas de ventas',
       detalle = 'Registrar las entregas de ventas de cada usuario (documentos, dinero o comprobantes) y ver sus reportes.'
 where clave = 'cierres';
insert into public.permisos_catalogo (clave, modulo, tipo, nombre, detalle, orden, solo_admin, bloqueado_hv, disponible) values
  ('cajas', 'equipo', 'permiso', 'Cajas', 'Historial de apertura y cierre de caja de cada usuario: fondo, conteo, sobrantes, faltantes y bitácora.', 48, true, true, true)
on conflict (clave) do nothing;

-- ---------- Cobros entregados ----------
-- Cada cobro del sistema se entrega en una sola entrega (evita contarlo dos veces).
alter table public.cie_lineas add column if not exists pago_ids bigint[];
create table if not exists public.cie_pagos (
  pago_id bigint primary key references public.pagos(id),
  cierre_id bigint not null references public.cie_cierres(id) on delete cascade,
  creado_en timestamptz not null default now()
);
create index if not exists cie_pagos_cierre_idx on public.cie_pagos(cierre_id);
alter table public.cie_pagos enable row level security;
drop policy if exists cie_pagos_leer on public.cie_pagos;
create policy cie_pagos_leer on public.cie_pagos for select to authenticated using (tiene_permiso('cierres') or tiene_permiso('cajas'));

-- Al quitar una línea traída del sistema, sus cobros vuelven a quedar pendientes
create or replace function public.cie_tg_liberar_pagos()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if old.pago_ids is not null then
    delete from cie_pagos cp
     where cp.cierre_id = old.cierre_id and cp.pago_id = any(old.pago_ids)
       and not exists (select 1 from cie_lineas l where l.cierre_id = old.cierre_id and l.id <> old.id and l.pago_ids && array[cp.pago_id]);
  end if;
  return old;
end $$;
drop trigger if exists cie_tg_liberar_pagos on public.cie_lineas;
create trigger cie_tg_liberar_pagos after delete on public.cie_lineas for each row execute function public.cie_tg_liberar_pagos();

-- Trae a la entrega los cobros del usuario que todavía no se han entregado
create or replace function public.ent_traer_pendientes(p_id bigint)
returns int language plpgsql security definer set search_path to 'public' as $$
declare c cie_cierres; l record; v_pos int; v_lin bigint; v_n int := 0;
begin
  if not tiene_permiso('cierres') then raise exception 'Sin permiso.'; end if;
  select * into c from cie_cierres where id = p_id for update;
  if c.id is null then raise exception 'La entrega no existe.'; end if;
  if c.estado = 'cerrado' then raise exception 'La entrega % está cerrada. Reábrala indicando el motivo para editarla.', c.numero; end if;
  if c.vendedor_id is null then raise exception 'Elija primero el usuario que entrega.'; end if;
  select coalesce(max(posicion), 0) into v_pos from cie_lineas where cierre_id = p_id;
  for l in
    select r.numero || ' · ' || co.numero as orden, s.nombre as servicio, trim(co.nombre || ' ' || co.apellido) as cliente,
           coalesce(a.tipo_cobro, case when a.pago_cliente = 'tc' then 'tc' else 'cash' end) as tipo,
           sum(x.monto) as rack,
           case when total_actividad(a.id) > 0 then round(
             (coalesce((select sum(ap.cantidad * coalesce(ap.neto_unitario, 0)) from actividad_participantes ap where ap.actividad_id = a.id), 0)
              + case when lleva_transporte(a.transporte_modo, a.transporte_respuesta) then coalesce(a.transporte_neto, 0) else 0 end)
             * sum(x.monto) / total_actividad(a.id), 2) else 0 end as neto,
           array_agg(distinct p.id) as ids
      from pagos p
      join pago_aplicaciones x on x.pago_id = p.id
      join actividades a on a.id = x.actividad_id
      join cotizaciones co on co.id = a.cotizacion_id
      left join servicios s on s.id = a.servicio_id
      left join recibos r on r.id = p.recibo_id
     where p.registrado_por = c.vendedor_id and p.anulado_en is null
       and not exists (select 1 from cie_pagos cp where cp.pago_id = p.id)
     group by r.id, r.numero, co.numero, co.nombre, co.apellido, s.nombre, a.id
     order by min(p.id), a.fecha
  loop
    v_pos := v_pos + 1;
    insert into cie_lineas (cierre_id, posicion, orden, servicio, cliente, tipo, moneda, rack, neto, pago_ids)
      values (p_id, v_pos, l.orden, l.servicio, l.cliente, l.tipo, 'USD', l.rack, greatest(l.neto, 0), l.ids)
      returning id into v_lin;
    insert into cie_pagos (pago_id, cierre_id) select unnest(l.ids), p_id on conflict (pago_id) do nothing;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    insert into cie_bitacora (cierre_id, accion, detalle) values (p_id, 'ventas_traidas', v_n || ' servicio(s) traídos de los cobros del sistema');
  end if;
  return v_n;
end $$;
revoke all on function public.ent_traer_pendientes(bigint) from public, anon;
grant execute on function public.ent_traer_pendientes(bigint) to authenticated;

-- ---------- Textos de Entregas ----------
create or replace function public.cie_tg_creado()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into cie_bitacora (cierre_id, accion, detalle) values (new.id, 'creado', 'Entrega ' || new.numero || ' creada');
  return new;
end $$;

create or replace function public.cie_cerrar(p_id bigint, p_recibido_por uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c cie_cierres; nombre text;
begin
  if not tiene_permiso('cierres') then raise exception 'Sin permiso.'; end if;
  select * into c from cie_cierres where id = p_id for update;
  if c.id is null then raise exception 'La entrega no existe.'; end if;
  if c.estado = 'cerrado' then raise exception 'La entrega ya está recibida.'; end if;
  if c.vendedor_id is null then raise exception 'Indique el usuario que hace la entrega.'; end if;
  if not exists (select 1 from cie_lineas where cierre_id = p_id) then raise exception 'Agregue al menos un servicio antes de recibir.'; end if;
  select pf.nombre into nombre from perfiles pf where pf.id = p_recibido_por and pf.rol = 'administrador' and pf.activo;
  if nombre is null then raise exception 'Quien recibe debe ser un administrador activo.'; end if;
  perform set_config('cie.cerrar', '1', true);
  update cie_cierres set estado = 'cerrado', recibido_por = p_recibido_por, recibido_en = now(), veces_cerrado = veces_cerrado + 1 where id = p_id;
  perform set_config('cie.cerrar', '', true);
  insert into cie_bitacora (cierre_id, accion, detalle) values (p_id, 'cerrado',
    case when c.veces_cerrado > 0 then 'Recibida de nuevo. ' else '' end || 'Recibida por ' || nombre);
end $$;

create or replace function public.cie_reabrir(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c cie_cierres;
begin
  if not tiene_permiso('cierres') then raise exception 'Sin permiso.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Escriba el motivo para reabrir la entrega.'; end if;
  select * into c from cie_cierres where id = p_id for update;
  if c.id is null then raise exception 'La entrega no existe.'; end if;
  if c.estado <> 'cerrado' then raise exception 'La entrega ya está abierta.'; end if;
  perform set_config('cie.reabrir', '1', true);
  update cie_cierres set estado = 'abierto' where id = p_id;
  perform set_config('cie.reabrir', '', true);
  insert into cie_bitacora (cierre_id, accion, detalle) values (p_id, 'reabierto', trim(p_motivo));
end $$;

create or replace function public.cie_tg_cierre()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    new.numero := 'CI-' || to_char(now() at time zone 'America/Costa_Rica', 'YY') || '-' || lpad(nextval('cie_consecutivo')::text, 5, '0');
    new.estado := 'abierto';
    new.veces_cerrado := 0;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.veces_cerrado > 0 then raise exception 'Una entrega que ya fue recibida no se puede eliminar.'; end if;
    return old;
  end if;
  new.numero := old.numero;
  new.creado_por := old.creado_por; new.creado_en := old.creado_en;
  if old.estado = 'cerrado' and new.estado = 'cerrado' then
    raise exception 'La entrega % está recibida. Reábrala indicando el motivo para editarla.', old.numero;
  end if;
  if old.estado = 'cerrado' and new.estado = 'abierto' and coalesce(current_setting('cie.reabrir', true), '') <> '1' then
    raise exception 'Para reabrir una entrega use el botón Reabrir e indique el motivo.';
  end if;
  if old.estado = 'abierto' and new.estado = 'cerrado' and coalesce(current_setting('cie.cerrar', true), '') <> '1' then
    raise exception 'Para recibir una entrega use el botón Recibir y cerrar.';
  end if;
  new.actualizado_en := now();
  return new;
end $$;

create or replace function public.cie_tg_linea()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare c cie_cierres; l cie_lineas; txt text;
begin
  if tg_op = 'DELETE' then l := old; else l := new; end if;
  select * into c from cie_cierres where id = l.cierre_id;
  if c.id is null then if tg_op = 'DELETE' then return old; else return new; end if; end if;
  if c.estado = 'cerrado' then
    raise exception 'La entrega % está recibida. Reábrala indicando el motivo para editarla.', c.numero;
  end if;
  if c.veces_cerrado > 0 then
    txt := concat_ws(' · ', nullif(l.orden, ''), nullif(l.servicio, ''), nullif(l.cliente, ''));
    if tg_op = 'INSERT' then
      insert into cie_bitacora (cierre_id, accion, detalle) values (c.id, 'linea_agregada', 'Línea agregada' || coalesce(': ' || nullif(txt, ''), ''));
    elsif tg_op = 'DELETE' then
      insert into cie_bitacora (cierre_id, accion, detalle) values (c.id, 'linea_eliminada', 'Línea eliminada' || coalesce(': ' || nullif(txt, ''), '') ||
        ' (' || old.moneda || ' rack ' || old.rack || ', neto ' || old.neto || ')');
    elsif (old.orden, old.servicio, old.cliente, old.tipo, old.moneda, old.rack, old.neto) is distinct from
          (new.orden, new.servicio, new.cliente, new.tipo, new.moneda, new.rack, new.neto) then
      insert into cie_bitacora (cierre_id, accion, detalle) values (c.id, 'linea_editada', 'Línea editada' || coalesce(': ' || nullif(txt, ''), '') ||
        case when old.tipo <> new.tipo then ' · tipo ' || old.tipo || ' → ' || new.tipo else '' end ||
        case when old.moneda <> new.moneda then ' · moneda ' || old.moneda || ' → ' || new.moneda else '' end ||
        case when old.rack <> new.rack then ' · rack ' || old.rack || ' → ' || new.rack else '' end ||
        case when old.neto <> new.neto then ' · neto ' || old.neto || ' → ' || new.neto else '' end);
    end if;
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;

-- ---------- Cajas: consecutivo de cierre, bitácora y efectivo entregado ----------
-- CC-26-00015 lo usa CJ-26-00001 (era CI-26-00015); los siguientes cierres de caja siguen desde 16.
create sequence if not exists public.cc_consecutivo start 16;
alter table public.cajas
  add column if not exists numero_cierre text unique,
  add column if not exists entregado_usd numeric(12,2),
  add column if not exists entregado_crc numeric(14,0),
  add column if not exists sin_entregar int;

create table if not exists public.caja_bitacora (
  id bigint generated always as identity primary key,
  caja_id bigint not null references public.cajas(id) on delete cascade,
  accion text not null,
  detalle text,
  usuario uuid references auth.users(id) default auth.uid(),
  en timestamptz not null default now()
);
create index if not exists caja_bitacora_caja_idx on public.caja_bitacora(caja_id);
alter table public.caja_bitacora enable row level security;
drop policy if exists caja_bitacora_leer on public.caja_bitacora;
create policy caja_bitacora_leer on public.caja_bitacora for select to authenticated using (tiene_permiso('cajas'));

drop policy if exists cajas_leer on public.cajas;
create policy cajas_leer on public.cajas for select using (usuario_id = auth.uid() or tiene_permiso('cajas'));

-- Apertura → bitácora
create or replace function public.caja_tg_abierta()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into caja_bitacora (caja_id, accion, detalle, usuario, en) values (new.id, 'abierta',
    format('Fondo ₡%s · $%s', round(new.fondo_crc), new.fondo_usd)
    || case when new.tiq_apertura is not null then format(' · %s tiquete(s)', new.tiq_apertura) else '' end
    || coalesce(' · Aviso: ' || new.aviso_apertura, '')
    || coalesce(' · Justificación: ' || new.nota_apertura, ''),
    coalesce(auth.uid(), new.usuario_id), new.abierta_en);
  return new;
end $$;
drop trigger if exists caja_tg_abierta on public.cajas;
create trigger caja_tg_abierta after insert on public.cajas for each row execute function public.caja_tg_abierta();

-- Movimientos del turno: lo cobrado, lo entregado en Entregas y lo pendiente de entregar
create or replace function public.caja_totales(p_caja bigint)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with p as (
    select p.*, cp.cierre_id
      from pagos p left join cie_pagos cp on cp.pago_id = p.id
     where p.caja_id = p_caja and p.anulado_en is null
       and exists (select 1 from cajas k where k.id = p_caja and (k.usuario_id = auth.uid() or tiene_permiso('cajas')))
  )
  select jsonb_build_object(
    'usd_recibido', coalesce(sum(recibido) filter (where metodo = 'Efectivo' and moneda = 'USD'), 0),
    'crc_recibido', coalesce(sum(recibido) filter (where metodo = 'Efectivo' and moneda = 'CRC'), 0),
    'usd_vuelto', coalesce(sum(vuelto) filter (where metodo = 'Efectivo' and vuelto_moneda = 'USD'), 0),
    'crc_vuelto', coalesce(sum(vuelto) filter (where metodo = 'Efectivo' and vuelto_moneda = 'CRC'), 0),
    'usd_entregado', coalesce(sum(recibido) filter (where metodo = 'Efectivo' and moneda = 'USD' and cierre_id is not null), 0)
                   - coalesce(sum(vuelto) filter (where metodo = 'Efectivo' and vuelto_moneda = 'USD' and cierre_id is not null), 0),
    'crc_entregado', coalesce(sum(recibido) filter (where metodo = 'Efectivo' and moneda = 'CRC' and cierre_id is not null), 0)
                   - coalesce(sum(vuelto) filter (where metodo = 'Efectivo' and vuelto_moneda = 'CRC' and cierre_id is not null), 0),
    'tarjeta', coalesce(sum(monto) filter (where metodo = 'Tarjeta'), 0),
    'transferencia', coalesce(sum(monto) filter (where metodo = 'Transferencia'), 0),
    'sinpe', coalesce(sum(monto) filter (where metodo = 'SINPE Móvil'), 0),
    'sin_entregar', count(*) filter (where cierre_id is null),
    'entregados', coalesce(jsonb_agg(id) filter (where cierre_id is not null), '[]'::jsonb),
    'entregas', coalesce((select jsonb_agg(distinct c.numero) from p join cie_cierres c on c.id = p.cierre_id), '[]'::jsonb))
  from p;
$$;

-- Cierre de la caja: ya no crea una entrega; descuenta lo entregado en el turno
create or replace function public.cerrar_caja(p_caja bigint, p_conteo_usd numeric, p_conteo_crc numeric, p_nota text, p_entrega uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare k record; t jsonb; v_esp_usd numeric; v_esp_crc numeric; v_dif_usd numeric; v_dif_crc numeric;
  v_ent_usd numeric; v_ent_crc numeric; v_cc text; v_sin int; v_quien text; v_lista text;
begin
  select * into k from cajas where id = p_caja for update;
  if k.id is null then raise exception 'No se encontró la caja.'; end if;
  if k.usuario_id <> auth.uid() and not es_admin() then raise exception 'Solo quien abrió la caja (o un administrador) puede cerrarla.'; end if;
  if k.estado <> 'abierta' then raise exception 'Esta caja ya está cerrada.'; end if;
  if p_conteo_usd is null or p_conteo_crc is null or p_conteo_usd < 0 or p_conteo_crc < 0 then raise exception 'Escribe el conteo físico en dólares y en colones (0 si no hay).'; end if;
  select nombre into v_quien from perfiles where id = p_entrega and rol = 'administrador' and activo;
  if v_quien is null then raise exception 'Elige el administrador que recibe la caja.'; end if;
  t := caja_totales(k.id);
  v_ent_usd := (t->>'usd_entregado')::numeric;
  v_ent_crc := (t->>'crc_entregado')::numeric;
  v_esp_usd := k.fondo_usd + (t->>'usd_recibido')::numeric - (t->>'usd_vuelto')::numeric - v_ent_usd + coalesce(k.tiq_cobro_usd, 0);
  v_esp_crc := k.fondo_crc + (t->>'crc_recibido')::numeric - (t->>'crc_vuelto')::numeric - v_ent_crc + coalesce(k.tiq_cobro_crc, 0);
  v_dif_usd := round(p_conteo_usd - v_esp_usd, 2);
  v_dif_crc := round(p_conteo_crc - v_esp_crc);
  if (v_dif_usd <> 0 or v_dif_crc <> 0) and coalesce(trim(p_nota), '') = '' then
    raise exception 'El conteo no coincide (USD %, CRC %): escribe una nota que explique la diferencia.', v_dif_usd, v_dif_crc;
  end if;
  v_sin := (t->>'sin_entregar')::int;
  v_cc := 'CC-' || to_char(now() at time zone 'America/Costa_Rica', 'YY') || '-' || lpad(nextval('cc_consecutivo')::text, 5, '0');
  update cajas set estado = 'cerrada', cerrada_en = now(), conteo_usd = p_conteo_usd, conteo_crc = p_conteo_crc,
         esperado_usd = v_esp_usd, esperado_crc = v_esp_crc, dif_usd = v_dif_usd, dif_crc = v_dif_crc,
         nota = nullif(trim(p_nota), ''), entregada_a = p_entrega, numero_cierre = v_cc,
         entregado_usd = v_ent_usd, entregado_crc = v_ent_crc, sin_entregar = v_sin
   where id = k.id;
  insert into caja_bitacora (caja_id, accion, detalle) values (k.id, 'cerrada',
    format('Cierre %s · recibe %s · debe haber ₡%s / $%s · conteo ₡%s / $%s · diferencia ₡%s / $%s',
      v_cc, v_quien, round(v_esp_crc), v_esp_usd, round(p_conteo_crc), p_conteo_usd, v_dif_crc, v_dif_usd)
    || case when v_ent_usd <> 0 or v_ent_crc <> 0 then format(' · ya entregado en Entregas ₡%s / $%s', round(v_ent_crc), v_ent_usd) else '' end
    || coalesce(' · Nota: ' || nullif(trim(p_nota), ''), ''));
  if v_sin > 0 then
    select string_agg(coalesce(r.numero, 'pago ' || p.id) || ' ' || p.metodo, ', ' order by p.id) into v_lista
      from pagos p left join recibos r on r.id = p.recibo_id
     where p.caja_id = k.id and p.anulado_en is null and not exists (select 1 from cie_pagos cp where cp.pago_id = p.id);
    insert into caja_bitacora (caja_id, accion, detalle) values (k.id, 'aviso',
      format('Cerró con %s cobro(s) sin entregar en Entregas: %s', v_sin, v_lista));
  end if;
  return jsonb_build_object('cierre', v_cc, 'sin_entregar', v_sin, 'dif_usd', v_dif_usd, 'dif_crc', v_dif_crc,
    'esperado_usd', v_esp_usd, 'esperado_crc', v_esp_crc);
end $function$;

-- ---------- Datos existentes ----------
-- Bitácora de las cajas que ya existen
insert into public.caja_bitacora (caja_id, accion, detalle, usuario, en)
select k.id, 'abierta',
  format('Fondo ₡%s · $%s', round(k.fondo_crc), k.fondo_usd)
  || case when k.tiq_apertura is not null then format(' · %s tiquete(s)', k.tiq_apertura) else '' end
  || coalesce(' · Aviso: ' || k.aviso_apertura, '') || coalesce(' · Justificación: ' || k.nota_apertura, ''),
  k.usuario_id, k.abierta_en
from public.cajas k
where not exists (select 1 from public.caja_bitacora b where b.caja_id = k.id and b.accion = 'abierta');

-- CJ-26-00001: su "cierre" CI-26-00015 pasa a ser el cierre de caja CC-26-00015
update public.cajas k
   set numero_cierre = 'CC-26-00015', entregado_usd = 0, entregado_crc = 0, sin_entregar = 0
 where k.numero = 'CJ-26-00001' and k.estado = 'cerrada' and k.numero_cierre is null;
insert into public.caja_bitacora (caja_id, accion, detalle, usuario, en)
select k.id, 'cerrada',
  format('Cierre CC-26-00015 · recibe %s · debe haber ₡%s / $%s · conteo ₡%s / $%s · diferencia ₡%s / $%s',
    coalesce((select nombre from perfiles where id = k.entregada_a), '—'), round(k.esperado_crc), k.esperado_usd,
    round(k.conteo_crc), k.conteo_usd, k.dif_crc, k.dif_usd) || coalesce(' · Nota: ' || k.nota, ''),
  k.usuario_id, k.cerrada_en
from public.cajas k where k.numero = 'CJ-26-00001' and k.cerrada_en is not null
  and not exists (select 1 from public.caja_bitacora b where b.caja_id = k.id and b.accion = 'cerrada');
insert into public.caja_bitacora (caja_id, accion, detalle, usuario)
select k.id, 'traslado', 'El cierre de esta caja estaba en Cierres como CI-26-00015; pasó a ser CC-26-00015 al separar Entregas y Cajas.', null
from public.cajas k where k.numero = 'CJ-26-00001'
  and not exists (select 1 from public.caja_bitacora b where b.caja_id = k.id and b.accion = 'traslado');

update public.cajas set cierre_id = null where cierre_id is not null;
delete from public.cie_cierres where numero = 'CI-26-00015' and veces_cerrado = 0
  and not exists (select 1 from public.cie_lineas l where l.cierre_id = cie_cierres.id);
alter table public.cajas drop column if exists cierre_id;
alter table public.cie_cierres drop column if exists caja_id;

-- La prueba (transacción deshecha) consumió el número CI-26-00018 sin usarlo: se devuelve.
do $$ begin
  if (select last_value from public.cie_consecutivo) = 18 and not exists (select 1 from public.cie_cierres where numero = 'CI-26-00018') then
    perform setval('public.cie_consecutivo', 17);
  end if;
end $$;
