-- =====================================================================
-- THOT Sistema · Ama de llaves (esquema hv)
-- Cambio: ASIGNACIÓN DE PERSONAL en el Reporte de Limpieza
--   · La ama de llaves asigna cada propiedad del día a una o varias personas
--     (mucamas, supervisora, ella misma o personal sin usuario de planilla), con orden de recorrido.
--   · Solo se arma cuando Operaciones ya marcó "Reporte terminado" de ese día.
--   · "Publicar asignación": aviso a cada persona (campana + celular) con SUS casas y resumen
--     en el grupo de Telegram con el mismo formato del mensaje de WhatsApp (INGRESA = entra hoy).
--   · Después de publicada, cada cambio avisa solo a la persona afectada y al grupo.
--   · Mucamas: si el día tiene asignación, solo marcan el estado de limpieza de SUS casas
--     (si la casa es compartida, cualquiera de las asignadas puede marcar cualquier estado).
--   · Permiso nuevo: asignacion_editar (Ama de llaves; editable en Autorizaciones).
-- Fecha: 2026-12-19 · YA APLICADO en el proyecto cotizador-tours.
-- =====================================================================

-- 1) Personal sin usuario (planilla) -----------------------------------
create table if not exists hv.personal_externo (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) between 2 and 60),
  activo boolean not null default true,
  creado_por uuid references public.perfiles(id),
  creado_en timestamptz not null default now()
);
create unique index if not exists personal_externo_nombre_uq on hv.personal_externo (lower(trim(nombre))) where activo;

-- 2) Asignación del día --------------------------------------------------
create table if not exists hv.asignacion (
  id bigint generated always as identity primary key,
  fecha date not null,
  propiedad_id bigint not null references hv.propiedades(id) on delete cascade,
  usuario_id uuid references public.perfiles(id) on delete cascade,
  externo_id bigint references hv.personal_externo(id) on delete cascade,
  orden smallint not null default 1,
  asignado_por uuid references public.perfiles(id),
  asignado_en timestamptz not null default now(),
  constraint asignacion_una_persona check ((usuario_id is null) <> (externo_id is null))
);
create unique index if not exists asignacion_usuario_uq on hv.asignacion (fecha, propiedad_id, usuario_id) where usuario_id is not null;
create unique index if not exists asignacion_externo_uq on hv.asignacion (fecha, propiedad_id, externo_id) where externo_id is not null;
create index if not exists asignacion_fecha_idx on hv.asignacion (fecha);

alter table hv.ocupacion_dia add column if not exists asig_publicada_por uuid references public.perfiles(id);
alter table hv.ocupacion_dia add column if not exists asig_publicada_en timestamptz;
alter table hv.ocupacion_dia add column if not exists asig_avisos integer not null default 0;

alter table hv.ocupacion_historial drop constraint if exists ocupacion_historial_tipo_check;
alter table hv.ocupacion_historial add constraint ocupacion_historial_tipo_check
  check (tipo = any (array['tablero','limpieza','copia','creado','archivo','aviso','alerta','terminado','auto','asignacion']));
alter table hv.telegram_alertas drop constraint if exists telegram_alertas_tipo_check;
alter table hv.telegram_alertas add constraint telegram_alertas_tipo_check
  check (tipo = any (array['nuevo','repeticion','escalamiento','recordatorio_respuesta','cambio_estado','resumen','prueba','vinculo','asignacion']));

-- Lectura: igual que el Reporte de Limpieza (mucamas y supervisoras: solo el día, desde las 8:00 a. m.)
alter table hv.asignacion enable row level security;
alter table hv.personal_externo enable row level security;
drop policy if exists asignacion_ver on hv.asignacion;
create policy asignacion_ver on hv.asignacion for select to authenticated using (hv.puede_ver_ocupacion_fecha(fecha));
drop policy if exists personal_externo_ver on hv.personal_externo;
create policy personal_externo_ver on hv.personal_externo for select to authenticated using (hv.mi_rol() is not null);
grant select on hv.asignacion, hv.personal_externo to authenticated;
grant all on hv.asignacion, hv.personal_externo to service_role;
do $$ begin
  alter publication supabase_realtime add table hv.asignacion;
exception when duplicate_object then null; end $$;

-- 3) Permiso -------------------------------------------------------------
insert into public.permisos_catalogo (clave, modulo, tipo, nombre, detalle, orden, solo_admin, bloqueado_hv, disponible)
values ('asignacion_editar', 'ama_llaves', 'permiso', 'Limpieza: asignar personal a las propiedades',
        'Armar, cambiar y publicar la asignación del día.', 225, false, false, true)
on conflict (clave) do nothing;
insert into public.permisos_rol (rol, permiso, permitido) values
  ('ama_llaves', 'asignacion_editar', true), ('supervisora', 'asignacion_editar', false),
  ('operaciones', 'asignacion_editar', false), ('mucama', 'asignacion_editar', false)
on conflict do nothing;

-- 4) Telegram: mensaje al grupo (sin esperar al reloj) ----------------------
create or replace function hv.tg_html(p text) returns text language sql immutable as $f$
  select replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$f$;

create or replace function hv.tg_grupo(p_texto text, p_tipo text default 'asignacion')
returns boolean language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare c hv.telegram_config; v_token text; v_body jsonb;
begin
  select * into c from hv.telegram_config where id = 1;
  select bot_token into v_token from hv.telegram_secretos where id = 1;
  if c.id is null or not c.activo or c.grupo_chat_id is null or v_token is null then return false; end if;
  v_body := jsonb_build_object('chat_id', c.grupo_chat_id, 'text', left(p_texto, 4000), 'parse_mode', 'HTML',
                               'disable_web_page_preview', true);
  if c.app_url is not null then
    v_body := v_body || jsonb_build_object('reply_markup', jsonb_build_object('inline_keyboard',
      jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '📋 Abrir el Reporte de Limpieza', 'url', c.app_url)))));
  end if;
  perform net.http_post(url := 'https://api.telegram.org/bot' || v_token || '/sendMessage', body := v_body,
                        headers := jsonb_build_object('Content-Type', 'application/json'));
  insert into hv.telegram_alertas (tipo, mencionados, chat_id, estado_envio, modo)
  values (p_tipo, '{}', c.grupo_chat_id, 'enviado', c.modo);
  return true;
exception when others then
  return false;  -- un fallo de Telegram nunca debe impedir la asignación
end $f$;
revoke all on function hv.tg_grupo(text, text) from public, anon, authenticated;

-- Nombre de una persona asignada, para Telegram (con mención si conectó su Telegram)
create or replace function hv.asig_nombre_tg(p_usuario uuid, p_externo bigint)
returns text language sql stable security definer set search_path to 'hv', 'public' as $f$
  select case when p_usuario is not null then
      coalesce((select case when v.telegram_user_id is not null
                       then '<a href="tg://user?id=' || v.telegram_user_id || '">' || hv.tg_html(p.nombre) || '</a>'
                       else hv.tg_html(p.nombre) end
                  from public.perfiles p left join hv.telegram_vinculos v on v.usuario_id = p.id where p.id = p_usuario), '—')
    else coalesce((select hv.tg_html(nombre) from hv.personal_externo where id = p_externo), '—') end
$f$;

-- Lista de casas de una persona en un día: "Ohana (INGRESA), Graceland (INGRESA)"
create or replace function hv.asig_lista(p_fecha date, p_usuario uuid, p_externo bigint, p_numerada boolean default false)
returns text language sql stable security definer set search_path to 'hv', 'public' as $f$
  select string_agg(case when p_numerada then x.rn || '. ' else '' end || x.txt, case when p_numerada then ' · ' else ', ' end order by x.rn)
    from (select row_number() over (order by a.orden, pr.nombre) rn, pr.nombre
                 || case when o.entrada = 'ENTRA' then ' (INGRESA' || case when p_numerada then ' HOY' else '' end || ')' else '' end
                 || case when p_numerada then coalesce((select ', con ' || string_agg(coalesce(split_part(pf.nombre, ' ', 1), ex.nombre), ' y ')
                                                         from hv.asignacion b
                                                         left join public.perfiles pf on pf.id = b.usuario_id
                                                         left join hv.personal_externo ex on ex.id = b.externo_id
                                                        where b.fecha = a.fecha and b.propiedad_id = a.propiedad_id and b.id <> a.id), '') else '' end as txt
            from hv.asignacion a
            join hv.propiedades pr on pr.id = a.propiedad_id
            left join hv.ocupacion o on o.fecha = a.fecha and o.propiedad_id = a.propiedad_id
           where a.fecha = p_fecha and a.usuario_id is not distinct from p_usuario and a.externo_id is not distinct from p_externo
           order by a.orden, pr.nombre) x
$f$;

-- 5) Reglas para armar ----------------------------------------------------
create or replace function hv.asig_revisar(p_fecha date)
returns void language plpgsql stable security definer set search_path to 'hv', 'public' as $f$
begin
  if not hv.tengo('asignacion_editar') then raise exception 'No tiene permiso para asignar personal'; end if;
  if p_fecha < hv.ocupacion_hoy() or hv.ocupacion_cerrada(p_fecha) then
    raise exception 'Este Reporte de Limpieza ya está cerrado: la asignación no se puede cambiar';
  end if;
  if not exists (select 1 from hv.ocupacion_dia where fecha = p_fecha and terminado_en is not null) then
    raise exception 'La asignación se arma cuando Operaciones termine el Reporte de Limpieza de este día';
  end if;
end $f$;

-- 6) Personal sin usuario: agregar, renombrar o quitar de la lista ----------
create or replace function hv.personal_externo_guardar(p_id bigint, p_nombre text, p_activo boolean default true)
returns bigint language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare v_id bigint;
begin
  if not hv.tengo('asignacion_editar') then raise exception 'No tiene permiso para asignar personal'; end if;
  p_nombre := nullif(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'), '');
  if p_id is null then
    if p_nombre is null or length(p_nombre) < 2 then raise exception 'Escriba el nombre de la persona'; end if;
    select id into v_id from hv.personal_externo where lower(nombre) = lower(p_nombre) and activo;
    if v_id is not null then return v_id; end if;
    insert into hv.personal_externo (nombre, creado_por) values (p_nombre, auth.uid()) returning id into v_id;
    return v_id;
  end if;
  update hv.personal_externo set nombre = coalesce(p_nombre, nombre), activo = coalesce(p_activo, activo) where id = p_id returning id into v_id;
  if v_id is null then raise exception 'La persona no existe'; end if;
  return v_id;
exception when unique_violation then
  raise exception 'Ya existe una persona con ese nombre en la lista';
end $f$;

-- 7) Guardar las casas de UNA persona (en orden de recorrido) --------------
--    p_propiedades vacío = quitarle todas las casas de ese día.
create or replace function hv.asignacion_persona(p_fecha date, p_usuario uuid, p_externo bigint, p_propiedades bigint[])
returns integer language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare v_nom text; v_antes bigint[]; v_nuevas bigint[]; v_mas text; v_menos text; v_pub boolean; v_lista text; v_n int := 0; i int;
begin
  perform hv.asig_revisar(p_fecha);
  if (p_usuario is null) = (p_externo is null) then raise exception 'Indique una sola persona'; end if;
  if p_usuario is not null then
    select nombre into v_nom from public.perfiles where id = p_usuario and activo and rol in ('mucama', 'supervisora', 'ama_llaves');
    if v_nom is null then raise exception 'Solo se puede asignar a mucamas, supervisoras o ama de llaves activas'; end if;
  else
    select nombre into v_nom from hv.personal_externo where id = p_externo and activo;
    if v_nom is null then raise exception 'La persona sin usuario no está en la lista'; end if;
  end if;
  -- Sin repetidos, conservando el orden
  select coalesce(array_agg(x order by o), '{}') into v_nuevas
    from (select x, min(o) o from unnest(coalesce(p_propiedades, '{}')) with ordinality t(x, o) group by x) q;
  if exists (select 1 from unnest(v_nuevas) x where not exists (select 1 from hv.propiedades p where p.id = x and p.activa and p.en_ocupacion)) then
    raise exception 'Una de las propiedades no está en el Reporte de Limpieza';
  end if;

  select coalesce(array_agg(propiedad_id order by orden), '{}') into v_antes from hv.asignacion
   where fecha = p_fecha and usuario_id is not distinct from p_usuario and externo_id is not distinct from p_externo;
  if v_antes = v_nuevas then return cardinality(v_nuevas); end if;

  delete from hv.asignacion where fecha = p_fecha and usuario_id is not distinct from p_usuario and externo_id is not distinct from p_externo
     and not (propiedad_id = any (v_nuevas));
  for i in 1 .. coalesce(array_length(v_nuevas, 1), 0) loop
    update hv.asignacion set orden = i
     where fecha = p_fecha and propiedad_id = v_nuevas[i] and usuario_id is not distinct from p_usuario and externo_id is not distinct from p_externo;
    if not found then
      insert into hv.asignacion (fecha, propiedad_id, usuario_id, externo_id, orden, asignado_por)
      values (p_fecha, v_nuevas[i], p_usuario, p_externo, i, auth.uid());
    end if;
    v_n := v_n + 1;
  end loop;

  select string_agg(p.nombre, ', ' order by p.nombre) into v_mas from hv.propiedades p where p.id = any (v_nuevas) and not (p.id = any (v_antes));
  select string_agg(p.nombre, ', ' order by p.nombre) into v_menos from hv.propiedades p where p.id = any (v_antes) and not (p.id = any (v_nuevas));
  v_lista := hv.asig_lista(p_fecha, p_usuario, p_externo, true);
  insert into hv.ocupacion_historial (fecha, usuario_id, tipo, detalle)
  values (p_fecha, auth.uid(), 'asignacion', 'Asignación de ' || v_nom || ': ' || coalesce(v_lista, 'sin casas')
          || coalesce(' · Agregó: ' || v_mas, '') || coalesce(' · Quitó: ' || v_menos, ''));

  -- Ya publicada: se avisa solo a la persona afectada y al grupo (si cambió qué casas tiene, no solo el orden)
  select asig_publicada_en is not null into v_pub from hv.ocupacion_dia where fecha = p_fecha;
  if coalesce(v_pub, false) and (v_mas is not null or v_menos is not null) then
    if p_usuario is not null and p_usuario is distinct from auth.uid() then
      insert into hv.notificaciones (usuario_id, numero_caso, propiedad_nombre, mensaje, tipo, fecha_ref)
      values (p_usuario, '👥 Cambio en su asignación', null,
              left(concat_ws(' · ', 'Se le agregó: ' || v_mas, 'Se le quitó: ' || v_menos)
                   || ' — Su recorrido: ' || coalesce(v_lista, 'sin casas asignadas'), 900),
              'ocupacion', p_fecha);
    end if;
    perform hv.tg_grupo('🔄 <b>Cambio de asignación</b> · ' || to_char(p_fecha, 'DD/MM/YY') || ' · '
      || to_char(now() at time zone 'America/Costa_Rica', 'FMHH12:MI')
      || case when extract(hour from now() at time zone 'America/Costa_Rica') < 12 then ' a. m.' else ' p. m.' end || E'\n'
      || hv.asig_nombre_tg(p_usuario, p_externo) || ': '
      || concat_ws(' · ', '➕ ' || hv.tg_html(v_mas), '➖ ' || hv.tg_html(v_menos)) || E'\n'
      || 'Ahora: ' || coalesce(hv.tg_html(hv.asig_lista(p_fecha, p_usuario, p_externo)), 'sin casas'));
  end if;
  return v_n;
end $f$;

-- 8) Publicar: aviso a cada persona y resumen al grupo ----------------------
create or replace function hv.asignacion_publicar(p_fecha date)
returns integer language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare v_prev timestamptz; v_n int; v_txt text; v_fc text := to_char(p_fecha, 'DD/MM/YY'); v_act boolean; v_quien text;
begin
  perform hv.asig_revisar(p_fecha);
  if not exists (select 1 from hv.asignacion where fecha = p_fecha) then
    raise exception 'Todavía no hay nadie asignado en este día';
  end if;
  select asig_publicada_en into v_prev from hv.ocupacion_dia where fecha = p_fecha;
  v_act := v_prev is not null;
  update hv.ocupacion_dia set asig_publicada_por = auth.uid(), asig_publicada_en = now(), asig_avisos = asig_avisos + 1 where fecha = p_fecha;

  insert into hv.notificaciones (usuario_id, numero_caso, propiedad_nombre, mensaje, tipo, fecha_ref)
  select u.usuario_id,
         case when v_act then '👥 Asignación actualizada' else '👥 Su asignación' end
           || case when p_fecha = hv.ocupacion_hoy() then ' de hoy' else ' del ' || v_fc end,
         null, left(hv.asig_lista(p_fecha, u.usuario_id, null, true), 900), 'ocupacion', p_fecha
    from (select distinct usuario_id from hv.asignacion where fecha = p_fecha and usuario_id is not null) u
   where u.usuario_id is distinct from auth.uid();
  get diagnostics v_n = row_count;

  select nombre into v_quien from public.perfiles where id = auth.uid();
  select string_agg('<b>' || hv.asig_nombre_tg(q.usuario_id, q.externo_id) || '</b>: ' || hv.tg_html(hv.asig_lista(p_fecha, q.usuario_id, q.externo_id)), E'\n' order by q.nom)
    into v_txt
    from (select distinct a.usuario_id, a.externo_id, coalesce(pf.nombre, ex.nombre) nom
            from hv.asignacion a left join public.perfiles pf on pf.id = a.usuario_id left join hv.personal_externo ex on ex.id = a.externo_id
           where a.fecha = p_fecha) q;
  perform hv.tg_grupo('👥 <b>' || case when v_act then 'Asignación actualizada' else 'Asignación de personal' end || ' · ' || v_fc || '</b>' || E'\n'
    || v_txt || E'\n\n' || '<i>INGRESA = entra hoy (prioridad, lista antes de las 3:00 p. m.)</i>' || E'\n'
    || 'Publicada por ' || hv.tg_html(coalesce(v_quien, '—')));

  insert into hv.ocupacion_historial (fecha, usuario_id, tipo, detalle)
  values (p_fecha, auth.uid(), 'asignacion',
          case when v_act then 'Volvió a publicar la asignación' else 'Publicó la asignación' end || ' (aviso a ' || v_n || ' persona(s) y al grupo de Telegram)');
  return v_n;
end $f$;

revoke all on function hv.asignacion_persona(date, uuid, bigint, bigint[]), hv.asignacion_publicar(date),
                       hv.personal_externo_guardar(bigint, text, boolean) from public, anon;
grant execute on function hv.asignacion_persona(date, uuid, bigint, bigint[]), hv.asignacion_publicar(date),
                          hv.personal_externo_guardar(bigint, text, boolean) to authenticated;

-- 9) Estado de limpieza: la mucama marca solo SUS casas (si el día tiene asignación) --
do $$
declare d text := pg_get_functiondef('hv.ocupacion_limpieza(date,bigint,text,text,uuid)'::regprocedure);
        m text := '  select nombre into v_prop from hv.propiedades where id = p_propiedad;';
begin
  if position('Solo puede marcar las propiedades que tiene asignadas' in d) = 0 then
    if position(m in d) = 0 then raise exception 'No se encontró el punto de inserción en ocupacion_limpieza'; end if;
    d := replace(d, m,
'  -- Asignación de personal: si el día ya tiene asignación, la mucama solo marca las casas asignadas a ella
  if hv.mi_rol() = ''mucama'' and exists (select 1 from hv.asignacion where fecha = p_fecha)
     and not exists (select 1 from hv.asignacion where fecha = p_fecha and propiedad_id = p_propiedad and usuario_id = auth.uid()) then
    raise exception ''Solo puede marcar las propiedades que tiene asignadas hoy. Si necesita marcar esta, pídale a la ama de llaves que se la asigne.'';
  end if;
' || m);
    execute d;
  end if;
end $$;
