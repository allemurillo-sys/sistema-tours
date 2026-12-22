-- =====================================================
-- ITINERARIO EN INGLÉS (22 dic 2026)
-- Las etiquetas del documento se traducen solas. Los textos del personal (servicio,
-- incluye, nota) guardan su inglés revisado junto al español del que salió: si luego
-- cambia el español, esa traducción deja de usarse y el sistema vuelve a pedir revisión.
-- =====================================================
alter table public.itinerario_servicios add column if not exists traduccion_en jsonb;   -- { servicio|incluye|notas: { es, en } }

create or replace function public.it_en(t jsonb, campo text, actual text)
returns text language sql immutable set search_path to 'public' as $$
  select case when actual is not null and t->campo->>'es' = actual then nullif(trim(t->campo->>'en'), '') end;
$$;
revoke all on function public.it_en(jsonb, text, text) from public, anon, authenticated;

create or replace function public.itinerario_traducir(p_id bigint, p_textos jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; s itinerario_servicios; v jsonb; c text; v_es text; v_n int := 0;
begin
  if not tiene_permiso('itinerarios') then raise exception 'Sin permiso para itinerarios.'; end if;
  if not exists (select 1 from itinerarios where id = p_id and eliminado_en is null) then raise exception 'El itinerario no existe o fue eliminado.'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_textos, '[]'::jsonb)) loop
    select * into s from itinerario_servicios where id = (x->>'id')::bigint and itinerario_id = p_id for update;
    if s.id is null then raise exception 'El itinerario cambió mientras revisaba los textos. Vuelva a abrir esta ventana.'; end if;
    v := '{}'::jsonb;
    foreach c in array array['servicio', 'incluye', 'notas'] loop
      v_es := case c when 'servicio' then s.servicio_nombre when 'incluye' then s.incluye else s.notas end;
      if v_es is null then continue; end if;
      if (x->c->>'es') is distinct from v_es then raise exception 'El itinerario cambió mientras revisaba los textos. Vuelva a abrir esta ventana.'; end if;
      if trim(coalesce(x->c->>'en', '')) = '' then raise exception 'Falta un texto en inglés.'; end if;
      v := v || jsonb_build_object(c, jsonb_build_object('es', v_es, 'en', left(trim(x->c->>'en'), 600)));
    end loop;
    if s.traduccion_en is distinct from v then update itinerario_servicios set traduccion_en = v where id = s.id; v_n := v_n + 1; end if;
  end loop;
  if v_n > 0 then insert into itinerario_bitacora (itinerario_id, accion, detalle) values (p_id, 'accion', 'Guardó los textos en inglés'); end if;
end $$;
revoke all on function public.itinerario_traducir(bigint, jsonb) from public, anon;
grant execute on function public.itinerario_traducir(bigint, jsonb) to authenticated;

-- El documento lleva «en» con los textos en inglés (revisados o, para el servicio, el del Tarifario)
do $do$
declare d text := pg_get_functiondef('public.itinerario_documento(itinerarios)'::regprocedure); a text := $q$'incluye', s.incluye,$q$;
begin
  if position('it_en(' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'No coincide el documento'; end if;
  execute replace(d, a, a || $q$ 'en', jsonb_build_object(
          'servicio', coalesce(it_en(s.traduccion_en, 'servicio', s.servicio_nombre), (select nullif(trim(v.traducciones->'en'->>'nombre'), '') from servicios v where v.id = s.servicio_id and v.nombre = s.servicio_nombre)),
          'incluye', it_en(s.traduccion_en, 'incluye', s.incluye), 'notas', it_en(s.traduccion_en, 'notas', s.notas)),$q$);
end $do$;
