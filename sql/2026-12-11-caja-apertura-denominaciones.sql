-- =====================================================================
-- CAJA · APERTURA POR DENOMINACIÓN Y OTROS VALORES — 11-dic-2026
--  · El fondo inicial se registra por billetes y monedas (colones y dólares);
--    el total lo calcula la base de datos a partir del detalle.
--  · "Otros valores en caja": factura pendiente de entregar, vale o adelanto,
--    otro documento con valor. Se guardan aparte y nunca se suman al efectivo.
--  · Si el fondo no coincide con el conteo del cierre anterior del mismo usuario,
--    queda un aviso en la caja y en el documento de Cierres (no bloquea).
-- =====================================================================

alter table public.cajas
  add column if not exists fondo_detalle jsonb,
  add column if not exists otros_valores jsonb not null default '[]'::jsonb,
  add column if not exists aviso_apertura text;

-- Denominaciones aceptadas (las mismas que muestra la pantalla)
create or replace function public.caja_denominaciones() returns jsonb
language sql immutable set search_path = public as $$
  select '{"CRC":[50000,20000,10000,5000,2000,1000,500,100,50,25,10,5],
           "USD":[100,50,20,10,5,2,1,0.25,0.10,0.05,0.01]}'::jsonb;
$$;

create or replace function public.abrir_caja_detalle(p_detalle jsonb, p_otros jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_anio int := extract(year from (now() at time zone 'America/Costa_Rica'))::int;
  v_n int; v_num text; v_id bigint;
  v_den jsonb := caja_denominaciones();
  v_mon text; v_k text; v_cant numeric; v_ok boolean;
  v_usd numeric := 0; v_crc numeric := 0;
  v_det jsonb := '{"CRC":{},"USD":{}}'::jsonb;
  v_otros jsonb := '[]'::jsonb; o jsonb;
  v_prev record; v_aviso text;
begin
  if not tiene_permiso('registrar_pagos') then raise exception 'Tu usuario no tiene autorización para cobrar.'; end if;
  if exists (select 1 from cajas where usuario_id = auth.uid() and estado = 'abierta') then raise exception 'Ya tienes una caja abierta.'; end if;
  if p_detalle is null or jsonb_typeof(p_detalle) <> 'object' then raise exception 'Falta el detalle del fondo por denominación.'; end if;

  -- Detalle por denominación: solo denominaciones válidas y cantidades enteras >= 0
  foreach v_mon in array array['CRC', 'USD'] loop
    for v_k, v_cant in select key, (value #>> '{}')::numeric from jsonb_each(coalesce(p_detalle -> v_mon, '{}'::jsonb)) loop
      select exists (select 1 from jsonb_array_elements(v_den -> v_mon) d where (d #>> '{}')::numeric = v_k::numeric) into v_ok;
      if not v_ok then raise exception 'Denominación no válida: % %', v_mon, v_k; end if;
      if v_cant is null or v_cant < 0 or v_cant <> trunc(v_cant) then raise exception 'Cantidad no válida para % %.', v_mon, v_k; end if;
      if v_cant > 0 then
        v_det := jsonb_set(v_det, array[v_mon, (v_k::numeric)::text], to_jsonb(v_cant));
        if v_mon = 'CRC' then v_crc := v_crc + v_k::numeric * v_cant; else v_usd := v_usd + v_k::numeric * v_cant; end if;
      end if;
    end loop;
  end loop;

  -- Otros valores: tipo permitido, descripción, moneda y monto > 0
  for o in select * from jsonb_array_elements(coalesce(p_otros, '[]'::jsonb)) loop
    if coalesce(o->>'tipo', '') not in ('Factura pendiente de entregar', 'Vale o adelanto', 'Otro documento con valor') then
      raise exception 'Tipo de valor no válido: %', o->>'tipo'; end if;
    if coalesce(trim(o->>'descripcion'), '') = '' then raise exception 'Escribe la descripción o referencia de cada valor.'; end if;
    if coalesce(o->>'moneda', '') not in ('CRC', 'USD') then raise exception 'Moneda no válida en otros valores.'; end if;
    if coalesce((o->>'monto')::numeric, 0) <= 0 then raise exception 'El monto de "%" debe ser mayor que cero.', trim(o->>'descripcion'); end if;
    v_otros := v_otros || jsonb_build_object('tipo', o->>'tipo', 'descripcion', trim(o->>'descripcion'), 'moneda', o->>'moneda',
      'monto', case when o->>'moneda' = 'CRC' then round((o->>'monto')::numeric) else round((o->>'monto')::numeric, 2) end);
  end loop;

  -- Aviso si el fondo no coincide con lo que contó al cerrar su caja anterior
  select numero, conteo_usd, conteo_crc into v_prev from cajas
   where usuario_id = auth.uid() and estado = 'cerrada' order by cerrada_en desc nulls last, id desc limit 1;
  if v_prev.numero is not null and (round(v_usd, 2) <> round(coalesce(v_prev.conteo_usd, 0), 2) or round(v_crc) <> round(coalesce(v_prev.conteo_crc, 0))) then
    v_aviso := format('El fondo ($%s / ₡%s) no coincide con el conteo del cierre anterior %s ($%s / ₡%s).',
      round(v_usd, 2), round(v_crc), v_prev.numero, round(coalesce(v_prev.conteo_usd, 0), 2), round(coalesce(v_prev.conteo_crc, 0)));
  end if;

  insert into caja_contadores (anio, ultimo) values (v_anio, 1)
    on conflict (anio) do update set ultimo = caja_contadores.ultimo + 1 returning ultimo into v_n;
  v_num := 'CJ-' || lpad((v_anio % 100)::text, 2, '0') || '-' || lpad(v_n::text, 5, '0');
  insert into cajas (numero, usuario_id, fondo_usd, fondo_crc, fondo_detalle, otros_valores, aviso_apertura)
    values (v_num, auth.uid(), round(v_usd, 2), round(v_crc), v_det, v_otros, v_aviso)
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'numero', v_num, 'aviso', v_aviso);
end $$;

revoke all on function public.abrir_caja_detalle(jsonb, jsonb) from public, anon;
grant execute on function public.abrir_caja_detalle(jsonb, jsonb) to authenticated;

-- La apertura anterior (solo montos) ya no se usa: una página vieja pide actualizar
create or replace function public.abrir_caja(p_fondo_usd numeric, p_fondo_crc numeric)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  raise exception 'El sistema se actualizó: recarga la página (Ctrl + Shift + R) para abrir la caja por denominación.';
end $$;

-- Cierre: el documento de Cierres incluye otros valores y el aviso de apertura
-- (se aplica con el cuerpo vigente de cerrar_caja, cambiando solo v_resumen)
do $do$
declare d text := pg_get_functiondef('public.cerrar_caja(bigint,numeric,numeric,text,uuid)'::regprocedure);
  viejo text := $v$case when coalesce(trim(p_nota), '') <> '' then ' · Nota: ' || trim(p_nota) else '' end);$v$;
  nuevo text := $n$case when coalesce(trim(p_nota), '') <> '' then ' · Nota: ' || trim(p_nota) else '' end)
    || coalesce(' · Otros valores: ' || (select string_agg((x->>'tipo') || ' (' || (x->>'descripcion') || ') '
         || case when x->>'moneda' = 'CRC' then '₡' else '$' end || (x->>'monto'), '; ')
         from jsonb_array_elements(coalesce(k.otros_valores, '[]'::jsonb)) x), '')
    || coalesce(' · Aviso de apertura: ' || k.aviso_apertura, '');$n$;
begin
  if position(viejo in d) = 0 then raise exception 'cerrar_caja no tiene el texto esperado'; end if;
  execute replace(d, viejo, nuevo);
end $do$;
