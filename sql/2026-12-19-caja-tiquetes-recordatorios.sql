-- =====================================================================
-- Caja · Tiquetes La Catarata (19 dic 2026, pedido de Allen)
--  · Si el usuario no tiene tiquetes, el campo puede quedar en 0 (vacío = 0).
--    En ese caso se le recuerda solicitar tiquetes a la jefatura (y queda en la bitácora al cerrar).
--  · Más del máximo (10) ya no bloquea: se avisa que tiene más de los que debe tener
--    y se exige justificación (apertura: la justificación de la apertura; cierre: tiq_nota).
-- =====================================================================

alter table public.cajas add column if not exists tiq_nota text;

-- APERTURA: se cambia solo la validación de tiquetes dentro de abrir_caja_v2
do $$
declare d text;
begin
  select pg_get_functiondef('public.abrir_caja_v2(jsonb, jsonb, integer, integer, boolean, text)'::regprocedure) into d;
  if position('if p_tiquetes is null or p_tiquetes < 0 or p_tiquetes > v_max then raise exception ''Los tiquetes en caja deben ser de 0 a %.'', v_max; end if;' in d) = 0
     or position('  if array_length(v_avisos, 1) > 0 then' in d) = 0 then
    raise exception 'abrir_caja_v2: no se encontró el texto a cambiar';
  end if;
  d := replace(d,
    'if p_tiquetes is null or p_tiquetes < 0 or p_tiquetes > v_max then raise exception ''Los tiquetes en caja deben ser de 0 a %.'', v_max; end if;',
    'p_tiquetes := coalesce(p_tiquetes, 0);
  if p_tiquetes < 0 then raise exception ''Los tiquetes en caja no pueden ser negativos.''; end if;');
  d := replace(d,
    '  if array_length(v_avisos, 1) > 0 then',
    '  -- 4) Más tiquetes de los que debe tener
  if p_tiquetes > v_max then
    v_avisos := v_avisos || format(''Tiquetes: tiene %s, más de los %s que debe tener'', p_tiquetes, v_max);
  end if;
  if array_length(v_avisos, 1) > 0 then');
  execute d;
end $$;

-- CIERRE: nueva versión con justificación de tiquetes (p_nota_tiq, opcional para páginas viejas)
drop function if exists public.cerrar_caja_v2(bigint, jsonb, jsonb, int, int, numeric, numeric, text, text, uuid);
create or replace function public.cerrar_caja_v2(p_caja bigint, p_conteo jsonb, p_queda jsonb, p_tiquetes int, p_tiq_recibidos int,
  p_tiq_cobro_usd numeric, p_tiq_cobro_crc numeric, p_nota text, p_nota_queda text, p_entrega uuid, p_nota_tiq text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare k record; cfg jsonb := caja_config(); c jsonb; q jsonb; v_mon text; v_k text; v_cant numeric; v_vend int;
  v_max int := (cfg #>> '{tiquete,max}')::int; r jsonb;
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
  p_tiquetes := coalesce(p_tiquetes, 0);
  if p_tiquetes < 0 then raise exception 'Los tiquetes en caja no pueden ser negativos.'; end if;
  if p_tiquetes > v_max and coalesce(trim(p_nota_tiq), '') = '' then
    raise exception 'Tiene % tiquetes, más de los % que debe tener: escriba la justificación.', p_tiquetes, v_max; end if;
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
         tiq_cobro_usd = round(coalesce(p_tiq_cobro_usd, 0), 2), tiq_cobro_crc = round(coalesce(p_tiq_cobro_crc, 0)),
         tiq_nota = case when p_tiquetes > v_max then trim(p_nota_tiq) else null end
   where id = k.id;
  r := cerrar_caja(p_caja, (c->>'usd')::numeric, (c->>'crc')::numeric, p_nota, p_entrega);
  if p_tiquetes = 0 then
    insert into caja_bitacora (caja_id, accion, detalle) values (k.id, 'aviso', 'Cerró sin tiquetes de La Catarata: debe solicitarlos a la jefatura.');
  elsif p_tiquetes > v_max then
    insert into caja_bitacora (caja_id, accion, detalle) values (k.id, 'aviso',
      format('Cerró con %s tiquetes, más de los %s que debe tener. Justificación: %s', p_tiquetes, v_max, trim(p_nota_tiq)));
  end if;
  return r || jsonb_build_object('entrega_usd', (c->>'usd')::numeric - (q->>'usd')::numeric, 'entrega_crc', (c->>'crc')::numeric - (q->>'crc')::numeric);
end $$;
revoke all on function public.cerrar_caja_v2(bigint, jsonb, jsonb, int, int, numeric, numeric, text, text, uuid, text) from public, anon;
grant execute on function public.cerrar_caja_v2(bigint, jsonb, jsonb, int, int, numeric, numeric, text, text, uuid, text) to authenticated;
