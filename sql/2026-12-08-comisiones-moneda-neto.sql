-- Comisiones: moneda del costo (neto) por venta.
-- El rack siempre es en dólares. El neto puede venir en colones: se guarda tal cual
-- con el tipo de cambio usado (₡ por cada $1) y la vista lo convierte a dólares.

alter table public.com_ventas
  add column if not exists neto_moneda text not null default 'USD',
  add column if not exists tipo_cambio numeric(10,2);

alter table public.com_ventas drop constraint if exists com_ventas_neto_moneda_chk;
alter table public.com_ventas add constraint com_ventas_neto_moneda_chk check (
  neto_moneda in ('USD', 'CRC') and (neto_moneda = 'USD' or tipo_cambio > 0)
);

create or replace view public.com_ventas_calc with (security_invoker = true) as
 SELECT v.id, v.mes_id, v.fecha, v.proveedor, v.actividad, v.cliente, v.vendedor_texto, v.persona_id,
    v.orden, v.tipo, v.estado, v.estado_original, v.pax, v.rack, v.neto,
    v.com_vendedor_fijo, v.com_empresa_fijo, v.nota, v.creado_por, v.creado_en, v.revisada_en, v.revisada_por,
    c.total_rack, c.total_neto, c.iva, c.datafono, c.sin_iva, c.ganancia,
    CASE WHEN v.estado <> 'valida' THEN 0::numeric
         ELSE COALESCE(v.com_vendedor_fijo, round(c.ganancia * p.vendedor / 100::numeric, 2)) END AS com_vendedor,
    CASE WHEN v.estado <> 'valida' THEN 0::numeric
         ELSE COALESCE(v.com_empresa_fijo, c.ganancia - round(c.ganancia * p.vendedor / 100::numeric, 2)) END AS com_empresa,
    CASE WHEN v.tipo = 'cash' THEN 'efectivo'
         WHEN v.tipo = ANY (ARRAY['cash_facturado', 'tc']) THEN 'deposito'
         ELSE NULL::text END AS forma,
    v.neto_moneda, v.tipo_cambio, n.neto_usd
   FROM com_ventas v
     JOIN com_meses m ON m.id = v.mes_id
     CROSS JOIN LATERAL ( SELECT COALESCE((m.parametros ->> 'iva')::numeric, 13::numeric) AS iva,
            COALESCE((m.parametros ->> 'datafono')::numeric, 2::numeric) AS datafono,
            COALESCE((m.parametros ->> 'vendedor')::numeric, 20::numeric) AS vendedor) p
     CROSS JOIN LATERAL ( SELECT CASE WHEN v.neto_moneda = 'CRC' THEN round(v.neto / v.tipo_cambio, 4) ELSE v.neto END AS neto_usd) n
     CROSS JOIN LATERAL ( SELECT round(v.rack * v.pax, 2) AS tr) t
     CROSS JOIN LATERAL ( SELECT t.tr AS total_rack,
            round(n.neto_usd * v.pax, 2) AS total_neto,
            CASE WHEN v.tipo = ANY (ARRAY['cash_facturado', 'tc']) THEN round(t.tr - t.tr / (1::numeric + p.iva / 100::numeric), 2)
                 ELSE 0::numeric END AS iva,
            CASE WHEN v.tipo = 'tc' THEN round(t.tr * p.datafono / 100::numeric, 2)
                 ELSE 0::numeric END AS datafono) b
     CROSS JOIN LATERAL ( SELECT b.total_rack, b.total_neto, b.iva, b.datafono,
            b.total_rack - b.iva - b.datafono AS sin_iva,
            b.total_rack - b.iva - b.datafono - b.total_neto AS ganancia) c;
