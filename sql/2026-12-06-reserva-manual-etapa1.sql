-- Rediseño de la reserva manual · Etapa 1 (6 dic 2026)
-- 1) "¿Cómo llega?" en cada servicio (cuando no lleva transporte)
-- 2) La orden de compra (solicitud P) muestra el usuario que hizo la reserva y "¿Cómo llega?"
-- 3) Transporte incluido que el cliente rechaza (transporte_respuesta = false): la orden no pide pick up

alter table public.actividades add column if not exists como_llega text;

create or replace function public.lleva_transporte(p_modo text, p_respuesta boolean)
returns boolean language sql immutable as $$
  select (p_modo = 'incluido' and p_respuesta is distinct from false)
      or (p_modo = 'opcional' and p_respuesta is true);
$$;

create or replace function public.solicitud_contenido(p_actividad bigint)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with filas as (
    select k.orden, ap.opcion, k.nombre || case when ap.opcion <> '' then ' · ' || ap.opcion else '' end as categoria,
           ap.cantidad, coalesce(ap.neto_unitario, 0) as neto, nullif(ap.iva_pct, 0) as pct,
           round(ap.cantidad * coalesce(ap.neto_unitario, 0), 2) as subtotal
      from actividad_participantes ap join categorias_cliente k on k.id = ap.categoria_id
     where ap.actividad_id = p_actividad and ap.cantidad > 0
  ), filas2 as (
    select f.*, case when pct is not null then round(neto / (1 + pct / 100), 2) end as neto_sin_iva,
                case when pct is not null then round(subtotal / (1 + pct / 100), 2) end as subtotal_sin_iva
      from filas f
  )
  select jsonb_build_object(
    'cotizacion', c.numero,
    'codigo_reserva', case when a.codigo_reserva is not null then c.numero || '-' || a.codigo_reserva end,
    'titular', trim(c.nombre || ' ' || c.apellido),
    'agente', pf.nombre,
    'servicio', s.nombre,
    'operador', o.nombre,
    'fecha', a.fecha,
    'hora_inicio', a.hora_inicio,
    'hora_fin', a.hora_fin,
    'transporte', lleva_transporte(a.transporte_modo, a.transporte_respuesta),
    'recogida', a.lugar_recogida,
    'hora_recogida', a.hora_recogida,
    'dejada', a.lugar_dejada,
    'como_llega', case when not lleva_transporte(a.transporte_modo, a.transporte_respuesta) then nullif(trim(a.como_llega), '') end,
    'participantes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'categoria', f.categoria, 'cantidad', f.cantidad, 'neto', f.neto, 'subtotal', f.subtotal,
               'iva_pct', f.pct, 'neto_sin_iva', f.neto_sin_iva, 'iva', case when f.pct is not null then f.neto - f.neto_sin_iva end,
               'subtotal_sin_iva', f.subtotal_sin_iva, 'subtotal_iva', case when f.pct is not null then f.subtotal - f.subtotal_sin_iva end)
             order by f.orden, f.opcion)
        from filas2 f), '[]'::jsonb),
    'transporte_neto', case when lleva_transporte(a.transporte_modo, a.transporte_respuesta)
                            then coalesce(a.transporte_neto, 0) else 0 end,
    'total', round(coalesce((select sum(subtotal) from filas), 0)
                   + case when lleva_transporte(a.transporte_modo, a.transporte_respuesta)
                          then coalesce(a.transporte_neto, 0) else 0 end, 2),
    'total_iva', (select case when count(pct) > 0 then sum(subtotal - subtotal_sin_iva) filter (where pct is not null) end from filas2),
    'iva_pct', (select case when count(distinct pct) = 1 then max(pct) end from filas2),
    'no_facturar', (a.pago_cliente = 'cash' and coalesce(operador_acepta_cash(a.operador_id), false)),
    'notas', a.notas_proveedor
  )
  from actividades a
  join cotizaciones c on c.id = a.cotizacion_id
  left join perfiles pf on pf.id = c.colaborador_id
  left join servicios s on s.id = a.servicio_id
  left join operadores o on o.id = a.operador_id
  where a.id = p_actividad;
$function$;

-- Al comparar la orden enviada con la actual: el usuario que hizo la reserva no cuenta como cambio,
-- y un dato vacío nuevo ("como_llega": null) tampoco (las órdenes ya enviadas no lo tenían)
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.revisar_cambios_solicitudes(bigint)'::regprocedure) into d;
  n := replace(d, $x$array['codigo_reserva', 'operador', 'cotizacion', 'servicio']$x$,
                  $x$array['codigo_reserva', 'operador', 'cotizacion', 'servicio', 'agente']$x$);
  n := replace(n, $x$(s.contenido - quitar) is distinct from (v_nuevo - quitar)$x$,
                  $x$jsonb_strip_nulls(s.contenido - quitar) is distinct from jsonb_strip_nulls(v_nuevo - quitar)$x$);
  if n = d or position('jsonb_strip_nulls' in n) = 0 or position($x$'agente'$x$ in n) = 0 then
    raise exception 'revisar_cambios_solicitudes: no se encontró el texto a cambiar';
  end if;
  execute n;
end $$;
