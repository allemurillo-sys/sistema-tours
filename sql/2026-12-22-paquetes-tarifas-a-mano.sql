-- Bitácora: los operadores de un paquete incluyen la tarifa cuando se escribió a mano (22 dic 2026)
create or replace function public.it_comp_texto(c jsonb)
returns text language sql immutable set search_path to 'public' as $$
  select string_agg((x->>'etiqueta') || ': ' || coalesce(x->>'operador', 'por definir') || coalesce(' ' || (x->>'orden_p'), '')
    || case when (x->>'costo') is not null then ' (' || it_dinero('USD', (x->>'costo')::numeric) || case when x->>'cobro' = 'grupo' then ' por grupo)' else ' por persona)' end else '' end, '; ' order by n)
  from jsonb_array_elements(case when jsonb_typeof(c) = 'array' then c else '[]'::jsonb end) with ordinality t(x, n);
$$;
