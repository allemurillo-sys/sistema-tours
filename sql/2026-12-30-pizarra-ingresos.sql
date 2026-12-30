-- =====================================================================
-- PIZARRA DE INGRESOS (30 dic 2026) · Reservas › Pizarra de ingresos
-- Control de los check-in de la semana para Operaciones y administradores.
--  · Fecha, casa, noches y personas llegan solas del Reporte de Limpieza
--    (hv.ocupacion, "Queda: Entra"); huésped, hora, $$ y nota los pone el usuario.
--  · Todo se puede modificar. Lo cambiado a mano no lo pisa Limpieza: se guarda aparte
--    lo que dice Limpieza (hv_personas / hv_noches) para mostrar la diferencia.
--  · Si el ingreso se quita de Limpieza: si nadie lo tocó se borra solo; si ya tenía
--    datos queda marcado para revisar (en_limpieza = false).
--  · tipo: 'ir' = hay que ir al check-in; 'auto' = ingreso autónomo (self check-in).
--  · Todo cambio queda en ing_bitacora y sube ing_version (para actualizar en vivo).
--  · Pantallas sin usuario (oficina): cada equipo crea una llave secreta propia y muestra
--    un código de 6 números; un administrador lo autoriza. Solo pueden LEER la pizarra.
--  · Las tablas no tienen políticas: solo se usan por las funciones de abajo.
-- =====================================================================

-- ---------- Permiso ----------
insert into public.permisos_catalogo (clave, modulo, tipo, nombre, detalle, orden, solo_admin, bloqueado_hv, disponible) values
  ('pizarra_ingresos', 'tours', 'permiso', 'Pizarra de ingresos', 'Ver los ingresos (check-in) de la semana, completarlos, editarlos y agregar notas.', 15, false, true, true)
on conflict (clave) do nothing;
insert into public.permisos_rol (rol, permiso, permitido) values ('operaciones', 'pizarra_ingresos', true)
on conflict do nothing;

-- ---------- Tablas ----------
create table if not exists public.ing_casas (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) between 1 and 40),
  tipo text not null default 'ir' check (tipo in ('ir', 'auto')),
  hv_propiedad_id bigint unique,          -- casa del Reporte de Limpieza (null = no está en Limpieza)
  propiedad_id bigint references public.propiedades(id) on delete set null,  -- para el enlace de ubicación
  activa boolean not null default true
);
create unique index if not exists ing_casas_nombre_idx on public.ing_casas (lower(nombre));

create table if not exists public.ingresos (
  id bigint generated always as identity primary key,
  fecha date not null,
  casa_id bigint not null references public.ing_casas(id),
  tipo text not null default 'ir' check (tipo in ('ir', 'auto')),
  huesped text,
  personas int check (personas between 0 and 99),
  noches int check (noches between 0 and 365),
  hora_modo text not null default 'pendiente' check (hora_modo in ('pendiente', 'fija', 'rango')),
  hora time,
  hora_fin time,
  cobro boolean not null default false,
  nota text check (length(nota) <= 160),
  completado_en timestamptz,
  completado_por uuid references public.perfiles(id),
  hv_fecha date,                          -- fila de Limpieza de la que viene
  hv_propiedad_id bigint,
  hv_personas int,
  hv_noches int,
  en_limpieza boolean not null default false,
  creado_por uuid references public.perfiles(id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  eliminado_en timestamptz,
  eliminado_por uuid references public.perfiles(id),
  check (hora_modo <> 'fija' or hora is not null),
  check (hora_modo <> 'rango' or (hora is not null and hora_fin is not null and hora_fin > hora))
);
create index if not exists ingresos_fecha_idx on public.ingresos (fecha) where eliminado_en is null;
create unique index if not exists ingresos_hv_idx on public.ingresos (hv_fecha, hv_propiedad_id) where hv_fecha is not null;

create table if not exists public.ing_notas (
  id bigint generated always as identity primary key,
  texto text not null check (length(trim(texto)) between 1 and 300),
  creado_por uuid references public.perfiles(id),
  creado_en timestamptz not null default now(),
  eliminado_en timestamptz,
  eliminado_por uuid references public.perfiles(id)
);

create table if not exists public.ing_bitacora (
  id bigint generated always as identity primary key,
  ingreso_id bigint references public.ingresos(id) on delete cascade,
  usuario_id uuid references public.perfiles(id),
  en timestamptz not null default now(),
  accion text not null,
  detalle text
);
create index if not exists ing_bitacora_idx on public.ing_bitacora (ingreso_id, en desc);

create table if not exists public.ing_version (
  id int primary key default 1 check (id = 1),
  v bigint not null default 1,
  en timestamptz not null default now(),
  detalle text,
  ingreso_id bigint
);
insert into public.ing_version (id) values (1) on conflict do nothing;

create table if not exists public.ing_pantallas (
  id bigint generated always as identity primary key,
  llave_hash text not null unique,        -- huella de la llave que guarda el equipo (nunca la llave)
  estado text not null default 'espera' check (estado in ('espera', 'activa', 'desconectada')),
  codigo text,
  codigo_vence timestamptz,
  nombre text,
  nombre_completo boolean not null default true,
  autorizada_por uuid references public.perfiles(id),
  autorizada_en timestamptz,
  ultima_senal timestamptz,
  creado_en timestamptz not null default now()
);
create unique index if not exists ing_pantallas_codigo_idx on public.ing_pantallas (codigo) where codigo is not null;

alter table public.ing_casas enable row level security;
alter table public.ingresos enable row level security;
alter table public.ing_notas enable row level security;
alter table public.ing_bitacora enable row level security;
alter table public.ing_version enable row level security;
alter table public.ing_pantallas enable row level security;
revoke all on public.ing_casas, public.ingresos, public.ing_notas, public.ing_bitacora, public.ing_version, public.ing_pantallas from anon, authenticated;

-- ---------- Casas (códigos que usa el equipo en la Pizarra anterior) ----------
insert into public.ing_casas (nombre, tipo, hv_propiedad_id, propiedad_id)
select x.nombre, x.tipo,
       (select h.id from hv.propiedades h where h.nombre = x.hv),
       (select p.id from public.propiedades p where p.nombre = x.prop)
from (values
  ('Villa Arthur', 'ir', 'Villa Arthur', 'Villa Arthur'), ('Villa Aurora', 'ir', null, 'Villa Aurora'),
  ('Villa Diria', 'ir', 'Villa Diria', null), ('Villa Ensueño', 'ir', 'Villa Ensueño', 'Villa Ensueño'),
  ('Villa Familiar', 'ir', null, null), ('Villa Foresta', 'ir', 'Villa Foresta', 'Villa Foresta'),
  ('Villa Graceland', 'ir', 'Villa Graceland', 'Villa Graceland'), ('Villa Harmony', 'ir', 'Villa Harmony', 'Villa Harmony'),
  ('Villa Jose Manuel', 'ir', 'Villa Jose Manuel', 'Villa Jose Manuel'), ('Villa Mandala', 'ir', 'Villa Mandala', 'Villa Mandala'),
  ('Villa Marcela', 'ir', null, 'Villa Marcela'), ('Villa Margarita', 'ir', null, 'Villa Margarita'),
  ('Villa María', 'ir', null, 'Villa María'), ('Villa Paraíso', 'ir', 'Villa Paraíso', 'Villa Paraiso'),
  ('Villa Sunset', 'ir', 'Villa Sunset', 'Villa Sunset'), ('Villa Tropical', 'ir', 'Villa tropical', null),
  ('Villa Tucan', 'ir', null, 'Villa Tucan'), ('Villas del Rio', 'ir', 'Villas del Rio', 'Villas del Rio'),
  ('Andrey', 'auto', 'Andrey', null), ('Arenal Hub', 'auto', null, null),
  ('Azul 1', 'auto', 'Azul 1', 'Azul Peace 1'), ('Azul 2', 'auto', 'Azul 2', 'Azul Peace 2'),
  ('C1', 'auto', 'Habitare 1', 'Habitare 1'), ('C2', 'auto', 'Habitare 2', 'Habitare 2'),
  ('C3', 'auto', 'Habitare 3', 'Habitare 3'), ('C4', 'auto', 'Habitare 4', 'Habitare 4'),
  ('Casa Luis', 'auto', 'Casa Luis', null), ('CH1', 'auto', 'CH1', 'Downtown Studio CH1'), ('CH2', 'auto', 'CH2', 'Downtown Studio CH2'),
  ('EK1', 'auto', null, null), ('EK2', 'auto', null, null),
  ('Fonda 1', 'auto', 'Fonda 1', 'Downtown Apartment F1'), ('Fonda 2', 'auto', 'Fonda 2', 'Downtown Apartment F2'),
  ('H2', 'auto', null, null), ('H3', 'auto', null, null), ('H4', 'auto', null, null),
  ('J1', 'auto', 'Sueños 1', 'Butterfly Cabin J1'), ('J2', 'auto', 'Sueños 2', 'Toucan Cabin J2'),
  ('J3', 'auto', 'Sueños 3', 'Sloth Cabin J3'), ('J4', 'auto', 'Sueños 4', 'Macaw Cabin J4'), ('J5', 'auto', 'Sueños 5', 'Tapir Cabin J5'),
  ('Jorge 1', 'auto', null, null), ('Luba', 'auto', 'Luba', 'Villa Luba'), ('Mom', 'auto', 'Mom', null),
  ('Oasis', 'auto', null, 'Villa Oasis'), ('Odette', 'auto', null, null), ('Ohana', 'auto', 'Villa Ohana', null),
  ('Tucanes', 'auto', null, 'Cabaña Tucanes'), ('Urban', 'auto', 'Urban', 'Villa Urban'),
  ('Yaras 5', 'auto', 'Yaras 5', null), ('Yaras 6', 'auto', 'Yaras 6', null)
) x(nombre, tipo, hv, prop)
on conflict do nothing;

-- ---------- Utilidades internas ----------
create or replace function public.ing_puede()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select es_admin() or tiene_permiso('pizarra_ingresos');
$$;

create or replace function public.ing_hora(t time)
returns text language sql immutable set search_path to 'public' as $$
  select to_char(t, 'FMHH12:MI') || case when t < time '12:00' then ' a. m.' else ' p. m.' end;
$$;

create or replace function public.ing_hora_texto(modo text, a time, b time)
returns text language sql immutable set search_path to 'public' as $$
  select case modo when 'fija' then ing_hora(a) when 'rango' then ing_hora(a) || ' a ' || ing_hora(b) else 'sin hora' end;
$$;

create or replace function public.ing_anotar(p_id bigint, p_accion text, p_detalle text, p_resumen text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if p_id is not null then
    insert into ing_bitacora (ingreso_id, usuario_id, accion, detalle)
    values (p_id, (select id from perfiles where id = auth.uid()), p_accion, p_detalle);
  end if;
  update ing_version set v = v + 1, en = now(), detalle = p_resumen, ingreso_id = p_id where id = 1;
end $$;

-- ---------- Del Reporte de Limpieza a la pizarra ----------
create or replace function public.ing_desde_limpieza(p_fecha date, p_prop bigint, p_entra boolean, p_noches int, p_pax int)
returns void language plpgsql security definer set search_path to 'public' as $$
declare i ingresos; c ing_casas; v_nombre text;
begin
  select * into i from ingresos where hv_fecha = p_fecha and hv_propiedad_id = p_prop for update;

  if not p_entra then
    if i.id is null then return; end if;
    if i.eliminado_en is not null then
      update ingresos set hv_fecha = null, hv_propiedad_id = null, en_limpieza = false where id = i.id;
      return;
    end if;
    select * into c from ing_casas where id = i.casa_id;
    if i.creado_por is null and i.huesped is null and i.nota is null and i.hora_modo = 'pendiente' and not i.cobro and i.completado_en is null
       and i.personas is not distinct from i.hv_personas and i.noches is not distinct from i.hv_noches and i.fecha = i.hv_fecha then
      delete from ingresos where id = i.id;
      perform ing_anotar(null, null, null, c.nombre || ': se quitó de Limpieza');
    elsif i.en_limpieza then
      update ingresos set en_limpieza = false, actualizado_en = now() where id = i.id;
      perform ing_anotar(i.id, 'limpieza', 'Ya no aparece como ingreso en Limpieza', c.nombre || ': revisar, ya no está en Limpieza');
    end if;
    return;
  end if;

  select * into c from ing_casas where hv_propiedad_id = p_prop;
  if c.id is null then   -- casa nueva en Limpieza: se agrega sola (el usuario define luego su tipo)
    select nombre into v_nombre from hv.propiedades where id = p_prop;
    if v_nombre is null then return; end if;
    update ing_casas set hv_propiedad_id = p_prop where lower(nombre) = lower(v_nombre) and hv_propiedad_id is null returning * into c;
    if c.id is null then
      insert into ing_casas (nombre, tipo, hv_propiedad_id) values (left(v_nombre, 40), 'ir', p_prop) returning * into c;
    end if;
  end if;

  if i.id is not null then
    if i.eliminado_en is not null then return; end if;
    if i.hv_personas is not distinct from p_pax and i.hv_noches is not distinct from p_noches and i.en_limpieza then return; end if;
    -- Sigue a Limpieza salvo lo que el usuario haya cambiado a mano
    update ingresos set
      personas = case when personas is null or personas is not distinct from hv_personas then p_pax else personas end,
      noches = case when noches is null or noches is not distinct from hv_noches then p_noches else noches end,
      hv_personas = p_pax, hv_noches = p_noches, en_limpieza = true, actualizado_en = now()
    where id = i.id;
    perform ing_anotar(i.id, 'limpieza', 'Limpieza indica ' || coalesce(p_pax::text, '—') || ' personas, ' || coalesce(p_noches::text, '—') || ' noches', c.nombre || ': datos de Limpieza actualizados');
    return;
  end if;

  -- ¿Ya lo había agregado un usuario a mano? Se une, sin duplicar ni cambiar lo que escribió
  select * into i from ingresos where fecha = p_fecha and casa_id = c.id and hv_fecha is null and eliminado_en is null order by id limit 1 for update;
  if i.id is not null then
    update ingresos set hv_fecha = p_fecha, hv_propiedad_id = p_prop, hv_personas = p_pax, hv_noches = p_noches, en_limpieza = true,
      personas = coalesce(personas, p_pax), noches = coalesce(noches, p_noches), actualizado_en = now() where id = i.id;
    perform ing_anotar(i.id, 'limpieza', 'Unido con el ingreso de Limpieza', c.nombre || ': unido con Limpieza');
    return;
  end if;

  insert into ingresos (fecha, casa_id, tipo, personas, noches, hv_fecha, hv_propiedad_id, hv_personas, hv_noches, en_limpieza)
  values (p_fecha, c.id, c.tipo, p_pax, p_noches, p_fecha, p_prop, p_pax, p_noches, true) returning * into i;
  perform ing_anotar(i.id, 'creado', 'Traído de Limpieza', c.nombre || ': nuevo ingreso');
end $$;

-- Un problema aquí nunca debe impedir guardar el Reporte de Limpieza
create or replace function public.ing_trg_limpieza()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  begin
    if tg_op = 'DELETE' then
      if old.entrada = 'ENTRA' then perform ing_desde_limpieza(old.fecha, old.propiedad_id, false, null, null); end if;
    elsif new.entrada = 'ENTRA' or (tg_op = 'UPDATE' and old.entrada = 'ENTRA') then
      perform ing_desde_limpieza(new.fecha, new.propiedad_id, new.entrada is not distinct from 'ENTRA', new.noches::int, new.pax::int);
    end if;
  exception when others then
    raise warning 'Pizarra de ingresos: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists ing_limpieza on hv.ocupacion;
create trigger ing_limpieza after insert or delete or update of entrada, noches, pax on hv.ocupacion
  for each row execute function public.ing_trg_limpieza();

-- ---------- Leer ----------
create or replace function public.ing_datos_semana(p_lunes date, p_completo boolean, p_interno boolean)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'hoy', (now() at time zone 'America/Costa_Rica')::date,
    'cambio', (select jsonb_build_object('en', en, 'detalle', detalle, 'id', ingreso_id) from ing_version where id = 1),
    'ingresos', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', i.id, 'f', i.fecha, 'casa', c.nombre, 'tipo', i.tipo,
        'huesped', case when p_completo or i.huesped is null then i.huesped
                        else split_part(i.huesped, ' ', 1) || coalesce(' ' || nullif(left(split_part(i.huesped, ' ', 2), 1), '') || '.', '') end,
        'p', i.personas, 'n', i.noches, 'modo', i.hora_modo, 'h', to_char(i.hora, 'HH24:MI'), 'h2', to_char(i.hora_fin, 'HH24:MI'),
        'cobro', nullif(i.cobro, false), 'nota', i.nota, 'ok', i.completado_en)
        || case when p_interno then jsonb_build_object('casa_id', i.casa_id, 'ok_por', (select nombre from perfiles where id = i.completado_por),
             'hp', i.hv_personas, 'hn', i.hv_noches, 'hv', i.hv_fecha is not null, 'en_limp', i.en_limpieza,
             'limp_editable', i.hv_fecha = i.fecha and i.en_limpieza and c.hv_propiedad_id = i.hv_propiedad_id and not hv.ocupacion_cerrada(i.hv_fecha),
             'mapa', (select nullif(u.enlace, '') from propiedades_ubicacion u where u.propiedad_id = c.propiedad_id)) else '{}'::jsonb end)
        order by i.fecha, i.id)
      from ingresos i join ing_casas c on c.id = i.casa_id
      where i.eliminado_en is null and i.fecha between p_lunes and p_lunes + 6), '[]'::jsonb),
    'notas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'texto', texto) order by id) from ing_notas where eliminado_en is null), '[]'::jsonb));
$$;

create or replace function public.ing_v()
returns text language sql stable security definer set search_path to 'public' as $$
  select v::text || '.' || to_char(now() at time zone 'America/Costa_Rica', 'YYMMDD') from ing_version where id = 1;
$$;

-- Devuelve la semana; si la versión es la misma, solo { v } (casi sin transferencia)
create or replace function public.ing_semana(p_lunes date, p_v text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not ing_puede() then raise exception 'No tienes permiso para ver la pizarra de ingresos'; end if;
  if p_v = ing_v() then return jsonb_build_object('v', p_v); end if;
  return jsonb_build_object('v', ing_v()) || ing_datos_semana(p_lunes, true, true);
end $$;

create or replace function public.ing_casas_lista()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not ing_puede() then raise exception 'No tienes permiso para ver la pizarra de ingresos'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'tipo', tipo, 'activa', activa, 'hv', hv_propiedad_id is not null) order by nombre) from ing_casas), '[]'::jsonb);
end $$;

create or replace function public.ing_historial(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not ing_puede() then raise exception 'No tienes permiso para ver la pizarra de ingresos'; end if;
  return coalesce((select jsonb_agg(x) from (
    select b.en, coalesce(p.nombre, 'Sistema') as quien, b.detalle from ing_bitacora b left join perfiles p on p.id = b.usuario_id
    where b.ingreso_id = p_id order by b.id desc limit 40) x), '[]'::jsonb);
end $$;

-- ---------- Guardar (crear o editar; solo cambia los campos que vienen en p) ----------
create or replace function public.ing_guardar(p jsonb)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint; o ingresos; n ingresos; c ing_casas; co ing_casas; d text[] := '{}'; v_res text;
begin
  if not ing_puede() then raise exception 'No tienes permiso para modificar la pizarra de ingresos'; end if;
  if v_id is not null then
    select * into o from ingresos where id = v_id and eliminado_en is null for update;
    if o.id is null then raise exception 'Este ingreso ya no existe. Actualiza la pizarra.'; end if;
    n := o;
  else
    n.hora_modo := 'pendiente'; n.cobro := false; n.tipo := null;
  end if;

  if p ? 'casa_id' then n.casa_id := nullif(p->>'casa_id', '')::bigint; end if;
  if p ? 'fecha' then n.fecha := nullif(p->>'fecha', '')::date; end if;
  select * into c from ing_casas where id = n.casa_id;
  if c.id is null then raise exception 'Elige la propiedad'; end if;
  if n.fecha is null then raise exception 'Indica la fecha de ingreso'; end if;
  if p ? 'tipo' then n.tipo := p->>'tipo'; end if;
  n.tipo := coalesce(n.tipo, c.tipo);
  if p ? 'huesped' then n.huesped := nullif(left(trim(coalesce(p->>'huesped', '')), 80), ''); end if;
  if p ? 'personas' then n.personas := nullif(p->>'personas', '')::int; end if;
  if p ? 'noches' then n.noches := nullif(p->>'noches', '')::int; end if;
  if p ? 'cobro' then n.cobro := coalesce((p->>'cobro')::boolean, false); end if;
  if p ? 'nota' then n.nota := nullif(trim(coalesce(p->>'nota', '')), ''); end if;
  if p ? 'hora_modo' then
    n.hora_modo := p->>'hora_modo'; n.hora := nullif(p->>'hora', '')::time; n.hora_fin := nullif(p->>'hora_fin', '')::time;
  end if;
  if n.tipo = 'auto' then n.completado_en := null; n.completado_por := null; end if;
  if n.hora_modo = 'pendiente' then n.hora := null; n.hora_fin := null; end if;
  if n.hora_modo = 'fija' then n.hora_fin := null; if n.hora is null then raise exception 'Indica la hora de ingreso'; end if; end if;
  if n.hora_modo = 'rango' and (n.hora is null or n.hora_fin is null or n.hora_fin <= n.hora) then
    raise exception 'La hora "Desde" debe ser anterior a la hora "Hasta"'; end if;
  if n.tipo = 'auto' and length(n.nota) > 60 then raise exception 'La nota de un ingreso autónomo puede tener hasta 60 caracteres'; end if;
  if length(n.nota) > 160 then raise exception 'La nota puede tener hasta 160 caracteres'; end if;
  if (v_id is null or n.fecha <> o.fecha or n.casa_id <> o.casa_id)
     and exists (select 1 from ingresos where fecha = n.fecha and casa_id = n.casa_id and eliminado_en is null and id is distinct from v_id) then
    raise exception 'Ya hay un ingreso de % ese día. Ábrelo para modificarlo.', c.nombre;
  end if;

  if v_id is null then
    insert into ingresos (fecha, casa_id, tipo, huesped, personas, noches, hora_modo, hora, hora_fin, cobro, nota, creado_por)
    values (n.fecha, n.casa_id, n.tipo, n.huesped, n.personas, n.noches, n.hora_modo, n.hora, n.hora_fin, n.cobro, n.nota, auth.uid())
    returning id into v_id;
    -- Si ese día ya estaba en Limpieza (y se había eliminado de la pizarra), queda unido
    perform ing_anotar(v_id, 'creado', 'Agregado a mano', c.nombre || ': nuevo ingreso');
    return v_id;
  end if;

  if n.casa_id <> o.casa_id then select * into co from ing_casas where id = o.casa_id; d := d || ('Propiedad: ' || co.nombre || ' → ' || c.nombre); end if;
  if n.fecha <> o.fecha then d := d || ('Fecha: ' || to_char(o.fecha, 'DD/MM') || ' → ' || to_char(n.fecha, 'DD/MM')); end if;
  if n.tipo <> o.tipo then d := d || (case n.tipo when 'auto' then 'Pasó a ingreso autónomo' else 'Pasó a check-in en persona' end); end if;
  if n.huesped is distinct from o.huesped then d := d || ('Huésped: ' || coalesce(o.huesped, '—') || ' → ' || coalesce(n.huesped, '—')); end if;
  if n.personas is distinct from o.personas then d := d || ('Personas: ' || coalesce(o.personas::text, '—') || ' → ' || coalesce(n.personas::text, '—')); end if;
  if n.noches is distinct from o.noches then d := d || ('Noches: ' || coalesce(o.noches::text, '—') || ' → ' || coalesce(n.noches::text, '—')); end if;
  if (n.hora_modo, n.hora, n.hora_fin) is distinct from (o.hora_modo, o.hora, o.hora_fin) then
    d := d || ('Hora: ' || ing_hora_texto(o.hora_modo, o.hora, o.hora_fin) || ' → ' || ing_hora_texto(n.hora_modo, n.hora, n.hora_fin)); end if;
  if n.cobro <> o.cobro then d := d || (case when n.cobro then 'Venta por cobrar: sí' else 'Venta por cobrar: no' end); end if;
  if n.nota is distinct from o.nota then d := d || ('Nota: ' || coalesce(n.nota, '(borrada)')); end if;

  if array_length(d, 1) is not null then
    update ingresos set fecha = n.fecha, casa_id = n.casa_id, tipo = n.tipo, huesped = n.huesped, personas = n.personas, noches = n.noches,
      hora_modo = n.hora_modo, hora = n.hora, hora_fin = n.hora_fin, cobro = n.cobro, nota = n.nota,
      completado_en = n.completado_en, completado_por = n.completado_por, actualizado_en = now() where id = v_id;
    v_res := case when (n.hora_modo, n.hora, n.hora_fin) is distinct from (o.hora_modo, o.hora, o.hora_fin)
      then c.nombre || ': ' || ing_hora_texto(n.hora_modo, n.hora, n.hora_fin) else c.nombre || ': ' || lower(left(d[1], 1)) || substr(d[1], 2) end;
    perform ing_anotar(v_id, 'editado', array_to_string(d, ' · '), v_res);
  end if;

  -- Corregir también el Reporte de Limpieza (con sus propias reglas y permisos)
  if coalesce((p->>'limpieza')::boolean, false) and o.hv_fecha is not null then
    if n.fecha <> o.hv_fecha or c.hv_propiedad_id is distinct from o.hv_propiedad_id then
      raise exception 'Solo se pueden corregir en Limpieza las noches y personas de la misma casa y fecha'; end if;
    perform hv.ocupacion_guardar_campos(o.hv_fecha, o.hv_propiedad_id,
      jsonb_strip_nulls(jsonb_build_object('noches', n.noches::text, 'pax', n.personas::text)));
  end if;
  return v_id;
end $$;

create or replace function public.ing_completar(p_id bigint, p_si boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare i ingresos; v_casa text;
begin
  if not ing_puede() then raise exception 'No tienes permiso para modificar la pizarra de ingresos'; end if;
  select * into i from ingresos where id = p_id and eliminado_en is null for update;
  if i.id is null then raise exception 'Este ingreso ya no existe. Actualiza la pizarra.'; end if;
  if i.tipo <> 'ir' then raise exception 'Los ingresos autónomos no se completan'; end if;
  if (i.completado_en is not null) = p_si then return; end if;
  select nombre into v_casa from ing_casas where id = i.casa_id;
  update ingresos set completado_en = case when p_si then now() end, completado_por = case when p_si then auth.uid() end, actualizado_en = now() where id = p_id;
  perform ing_anotar(p_id, 'completado', case when p_si then 'Check-in completado' else 'Se deshizo el check-in completado' end,
    v_casa || case when p_si then ': check-in completado' else ': pendiente de nuevo' end);
end $$;

create or replace function public.ing_eliminar(p_id bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_casa text;
begin
  if not ing_puede() then raise exception 'No tienes permiso para modificar la pizarra de ingresos'; end if;
  update ingresos set eliminado_en = now(), eliminado_por = auth.uid() where id = p_id and eliminado_en is null
    returning (select nombre from ing_casas where id = casa_id) into v_casa;
  if v_casa is null then return; end if;
  perform ing_anotar(p_id, 'eliminado', 'Eliminado de la pizarra', v_casa || ': eliminado');
end $$;

create or replace function public.ing_nota_guardar(p_texto text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not ing_puede() then raise exception 'No tienes permiso para modificar la pizarra de ingresos'; end if;
  insert into ing_notas (texto, creado_por) values (trim(p_texto), auth.uid());
  perform ing_anotar(null, null, null, 'Nota nueva');
end $$;

create or replace function public.ing_nota_eliminar(p_id bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not ing_puede() then raise exception 'No tienes permiso para modificar la pizarra de ingresos'; end if;
  update ing_notas set eliminado_en = now(), eliminado_por = auth.uid() where id = p_id and eliminado_en is null;
  if found then perform ing_anotar(null, null, null, 'Se quitó una nota'); end if;
end $$;

-- Agregar o editar una casa (nombre corto y tipo habitual)
create or replace function public.ing_casa_guardar(p_id bigint, p_nombre text, p_tipo text, p_activa boolean)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare v_id bigint := p_id;
begin
  if not ing_puede() then raise exception 'No tienes permiso para modificar la pizarra de ingresos'; end if;
  p_nombre := trim(coalesce(p_nombre, ''));
  if p_nombre = '' then raise exception 'Escribe el nombre de la propiedad'; end if;
  if exists (select 1 from ing_casas where lower(nombre) = lower(p_nombre) and id is distinct from p_id) then raise exception 'Esa propiedad ya está en la lista'; end if;
  if v_id is null then
    insert into ing_casas (nombre, tipo) values (p_nombre, p_tipo) returning id into v_id;
  else
    update ing_casas set nombre = p_nombre, tipo = p_tipo, activa = coalesce(p_activa, true) where id = v_id;
  end if;
  perform ing_anotar(null, null, null, p_nombre || ': propiedad actualizada');
  return v_id;
end $$;

-- ---------- Pantallas sin usuario ----------
-- El equipo guarda una llave secreta que él mismo creó; aquí solo queda su huella (sha256).
create or replace function public.pantalla_codigo(p_llave text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare h text; s ing_pantallas; v_cod text;
begin
  if length(coalesce(p_llave, '')) < 40 or length(p_llave) > 200 then raise exception 'Llave no válida'; end if;
  h := encode(sha256(convert_to(p_llave, 'UTF8')), 'hex');
  delete from ing_pantallas where estado = 'espera' and codigo_vence < now() - interval '1 hour' and llave_hash <> h;
  select * into s from ing_pantallas where llave_hash = h for update;
  if s.estado = 'activa' then return jsonb_build_object('estado', 'activa'); end if;
  if s.estado = 'espera' and s.codigo_vence > now() + interval '30 seconds' then
    return jsonb_build_object('estado', 'espera', 'codigo', s.codigo, 'vence', s.codigo_vence); end if;
  if s.id is null and (select count(*) from ing_pantallas where estado = 'espera') >= 40 then
    raise exception 'Hay demasiadas pantallas esperando código. Intenta más tarde.'; end if;
  loop
    v_cod := lpad(floor(random() * 1000000)::int::text, 6, '0');
    exit when not exists (select 1 from ing_pantallas where codigo = v_cod);
  end loop;
  insert into ing_pantallas (llave_hash, estado, codigo, codigo_vence) values (h, 'espera', v_cod, now() + interval '10 minutes')
  on conflict (llave_hash) do update set estado = 'espera', codigo = excluded.codigo, codigo_vence = excluded.codigo_vence;
  return jsonb_build_object('estado', 'espera', 'codigo', v_cod, 'vence', now() + interval '10 minutes');
end $$;

create or replace function public.pantalla_datos(p_llave text, p_v text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare s ing_pantallas; v_hoy date := (now() at time zone 'America/Costa_Rica')::date; v text;
begin
  select * into s from ing_pantallas where llave_hash = encode(sha256(convert_to(coalesce(p_llave, ''), 'UTF8')), 'hex');
  if s.id is null or s.estado <> 'activa' then return jsonb_build_object('estado', 'sin_autorizar'); end if;
  if s.ultima_senal is null or s.ultima_senal < now() - interval '1 minute' then
    update ing_pantallas set ultima_senal = now() where id = s.id; end if;
  v := ing_v() || case when s.nombre_completo then 'c' else 'i' end;
  if p_v = v then return jsonb_build_object('v', v); end if;
  return jsonb_build_object('estado', 'activa', 'v', v, 'pantalla', s.nombre)
      || ing_datos_semana(v_hoy - (extract(isodow from v_hoy)::int - 1), s.nombre_completo, false);
end $$;

create or replace function public.pantalla_autorizar(p_codigo text, p_nombre text, p_completo boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not es_admin() then raise exception 'Solo un administrador puede autorizar pantallas'; end if;
  p_codigo := regexp_replace(coalesce(p_codigo, ''), '\D', '', 'g');
  if trim(coalesce(p_nombre, '')) = '' then raise exception 'Escribe un nombre para la pantalla'; end if;
  update ing_pantallas set estado = 'activa', codigo = null, codigo_vence = null, nombre = left(trim(p_nombre), 60),
    nombre_completo = coalesce(p_completo, true), autorizada_por = auth.uid(), autorizada_en = now(), ultima_senal = now()
  where codigo = p_codigo and estado = 'espera' and codigo_vence > now();
  if not found then raise exception 'Ese código no existe o ya venció. Usa el código que se ve en la pantalla en este momento.'; end if;
end $$;

create or replace function public.pantallas_lista()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not es_admin() then raise exception 'Solo un administrador puede ver las pantallas'; end if;
  return coalesce((select jsonb_agg(x) from (
    select s.id, s.nombre, s.nombre_completo, s.autorizada_en, p.nombre as autorizada_por, s.ultima_senal,
           s.ultima_senal > now() - interval '3 minutes' as conectada
    from ing_pantallas s left join perfiles p on p.id = s.autorizada_por where s.estado = 'activa' order by s.id) x), '[]'::jsonb);
end $$;

create or replace function public.pantalla_desconectar(p_id bigint)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not es_admin() then raise exception 'Solo un administrador puede desconectar pantallas'; end if;
  update ing_pantallas set estado = 'desconectada', codigo = null, codigo_vence = null where id = p_id;
end $$;

-- ---------- Quién puede llamar cada función ----------
revoke execute on function
  public.ing_puede(), public.ing_anotar(bigint, text, text, text), public.ing_desde_limpieza(date, bigint, boolean, int, int), public.ing_trg_limpieza(),
  public.ing_datos_semana(date, boolean, boolean), public.ing_v(), public.ing_semana(date, text), public.ing_casas_lista(), public.ing_historial(bigint),
  public.ing_guardar(jsonb), public.ing_completar(bigint, boolean), public.ing_eliminar(bigint), public.ing_nota_guardar(text), public.ing_nota_eliminar(bigint),
  public.ing_casa_guardar(bigint, text, text, boolean), public.pantalla_codigo(text), public.pantalla_datos(text, text),
  public.pantalla_autorizar(text, text, boolean), public.pantallas_lista(), public.pantalla_desconectar(bigint)
from public, anon, authenticated;
grant execute on function
  public.ing_semana(date, text), public.ing_casas_lista(), public.ing_historial(bigint), public.ing_guardar(jsonb), public.ing_completar(bigint, boolean),
  public.ing_eliminar(bigint), public.ing_nota_guardar(text), public.ing_nota_eliminar(bigint), public.ing_casa_guardar(bigint, text, text, boolean),
  public.pantalla_autorizar(text, text, boolean), public.pantallas_lista(), public.pantalla_desconectar(bigint)
to authenticated;
grant execute on function public.pantalla_codigo(text), public.pantalla_datos(text, text) to anon, authenticated;

-- ---------- Arranque: ingresos de esta semana que ya están en Limpieza ----------
select public.ing_desde_limpieza(o.fecha, o.propiedad_id, true, o.noches::int, o.pax::int)
from hv.ocupacion o where o.entrada = 'ENTRA' and o.fecha >= date '2026-12-28';
