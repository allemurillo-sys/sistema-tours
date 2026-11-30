-- =====================================================================
-- Cierres de ventas (Personal y horarios › Cierres)
--  · Solo administradores. Registra la "entrega de facturas" de cada vendedor.
--  · Cada cierre es un documento con consecutivo CI-26-00001 (nunca se reutiliza
--    ni se reinicia; el "26" es el año en que se creó).
--  · Cada línea indica su moneda (USD o CRC); nunca se suman entre sí.
--  · Lo que queda: Cash = rack − neto · Cash facturado = rack − IVA − neto ·
--    TC = rack − IVA − retención − neto (IVA = rack − rack ÷ 1,13; retención = 2 % del rack).
--  · Un cierre recibido queda bloqueado; para editarlo se reabre con un motivo
--    que queda en la bitácora junto con el usuario.
-- =====================================================================

insert into public.permisos_catalogo (clave, modulo, tipo, nombre, detalle, orden, solo_admin, bloqueado_hv, disponible) values
  ('cierres', 'equipo', 'permiso', 'Cierres de ventas', 'Registrar las entregas de facturas de los vendedores y ver los reportes de efectivo y tarjeta.', 47, true, true, true)
on conflict (clave) do nothing;

create sequence if not exists public.cie_consecutivo;

create table if not exists public.cie_cierres (
  id bigint generated always as identity primary key,
  numero text unique,
  fecha date not null default current_date,
  persona_id bigint references public.staff_personas(id),
  documento text,
  nota text,
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  iva_pct numeric not null default 13,
  ret_pct numeric not null default 2,
  recibido_por uuid references auth.users(id),
  recibido_en timestamptz,
  veces_cerrado int not null default 0,
  creado_por uuid references auth.users(id) default auth.uid(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists public.cie_lineas (
  id bigint generated always as identity primary key,
  cierre_id bigint not null references public.cie_cierres(id) on delete cascade,
  posicion int not null default 0,
  orden text,
  servicio text,
  cliente text,
  tipo text not null default 'cash' check (tipo in ('cash', 'cash_facturado', 'tc')),
  moneda text not null default 'USD' check (moneda in ('USD', 'CRC')),
  rack numeric not null default 0 check (rack >= 0),
  neto numeric not null default 0 check (neto >= 0),
  creado_en timestamptz not null default now()
);
create index if not exists cie_lineas_cierre on public.cie_lineas (cierre_id);

create table if not exists public.cie_bitacora (
  id bigint generated always as identity primary key,
  cierre_id bigint not null references public.cie_cierres(id) on delete cascade,
  accion text not null,
  detalle text,
  usuario uuid references auth.users(id) default auth.uid(),
  en timestamptz not null default now()
);
create index if not exists cie_bitacora_cierre on public.cie_bitacora (cierre_id);

-- ---------- Consecutivo y bloqueo ----------
create or replace function public.cie_tg_cierre() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  if tg_op = 'INSERT' then
    new.numero := 'CI-' || to_char(now() at time zone 'America/Costa_Rica', 'YY') || '-' || lpad(nextval('cie_consecutivo')::text, 5, '0');
    new.estado := 'abierto';
    new.veces_cerrado := 0;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.veces_cerrado > 0 then raise exception 'Un cierre que ya fue recibido no se puede eliminar.'; end if;
    return old;
  end if;
  new.numero := old.numero;
  new.creado_por := old.creado_por; new.creado_en := old.creado_en;
  if old.estado = 'cerrado' and new.estado = 'cerrado' then
    raise exception 'El cierre % está cerrado. Reábralo indicando el motivo para editarlo.', old.numero;
  end if;
  if old.estado = 'cerrado' and new.estado = 'abierto' and coalesce(current_setting('cie.reabrir', true), '') <> '1' then
    raise exception 'Para reabrir un cierre use el botón Reabrir e indique el motivo.';
  end if;
  if old.estado = 'abierto' and new.estado = 'cerrado' and coalesce(current_setting('cie.cerrar', true), '') <> '1' then
    raise exception 'Para cerrar un cierre use el botón Recibir y cerrar.';
  end if;
  new.actualizado_en := now();
  return new;
end $f$;
drop trigger if exists cie_tg_cierre on public.cie_cierres;
create trigger cie_tg_cierre before insert or update or delete on public.cie_cierres
  for each row execute function public.cie_tg_cierre();

-- Líneas: no se tocan si el cierre está cerrado; si el cierre ya fue recibido antes,
-- cada cambio hecho después de reabrirlo queda en la bitácora.
create or replace function public.cie_tg_linea() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
declare c cie_cierres; l cie_lineas; txt text;
begin
  if tg_op = 'DELETE' then l := old; else l := new; end if;
  select * into c from cie_cierres where id = l.cierre_id;
  -- se está borrando el cierre completo
  if c.id is null then if tg_op = 'DELETE' then return old; else return new; end if; end if;
  if c.estado = 'cerrado' then
    raise exception 'El cierre % está cerrado. Reábralo indicando el motivo para editarlo.', c.numero;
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
end $f$;
drop trigger if exists cie_tg_linea on public.cie_lineas;
create trigger cie_tg_linea before insert or update or delete on public.cie_lineas
  for each row execute function public.cie_tg_linea();

create or replace function public.cie_tg_creado() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  insert into cie_bitacora (cierre_id, accion, detalle) values (new.id, 'creado', 'Cierre ' || new.numero || ' creado');
  return new;
end $f$;
drop trigger if exists cie_tg_creado on public.cie_cierres;
create trigger cie_tg_creado after insert on public.cie_cierres
  for each row execute function public.cie_tg_creado();

-- ---------- Recibir y cerrar / Reabrir ----------
create or replace function public.cie_cerrar(p_id bigint, p_recibido_por uuid)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare c cie_cierres; nombre text;
begin
  if not tiene_permiso('cierres') then raise exception 'Sin permiso.'; end if;
  select * into c from cie_cierres where id = p_id for update;
  if c.id is null then raise exception 'El cierre no existe.'; end if;
  if c.estado = 'cerrado' then raise exception 'El cierre ya está cerrado.'; end if;
  if c.persona_id is null then raise exception 'Indique el vendedor que hace la entrega.'; end if;
  if not exists (select 1 from cie_lineas where cierre_id = p_id) then raise exception 'Agregue al menos un servicio antes de cerrar.'; end if;
  select pf.nombre into nombre from perfiles pf where pf.id = p_recibido_por and pf.rol = 'administrador' and pf.activo;
  if nombre is null then raise exception 'Quien recibe debe ser un administrador activo.'; end if;
  perform set_config('cie.cerrar', '1', true);
  update cie_cierres set estado = 'cerrado', recibido_por = p_recibido_por, recibido_en = now(), veces_cerrado = veces_cerrado + 1 where id = p_id;
  perform set_config('cie.cerrar', '', true);
  insert into cie_bitacora (cierre_id, accion, detalle) values (p_id, 'cerrado',
    case when c.veces_cerrado > 0 then 'Cerrado de nuevo. ' else '' end || 'Recibido por ' || nombre);
end $f$;

create or replace function public.cie_reabrir(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare c cie_cierres;
begin
  if not tiene_permiso('cierres') then raise exception 'Sin permiso.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Escriba el motivo para reabrir el cierre.'; end if;
  select * into c from cie_cierres where id = p_id for update;
  if c.id is null then raise exception 'El cierre no existe.'; end if;
  if c.estado <> 'cerrado' then raise exception 'El cierre ya está abierto.'; end if;
  perform set_config('cie.reabrir', '1', true);
  update cie_cierres set estado = 'abierto' where id = p_id;
  perform set_config('cie.reabrir', '', true);
  insert into cie_bitacora (cierre_id, accion, detalle) values (p_id, 'reabierto', trim(p_motivo));
end $f$;

-- Cambios del encabezado después de reabrir también quedan en la bitácora
create or replace function public.cie_tg_cabecera_log() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
declare cambios text := '';
begin
  if new.veces_cerrado = 0 or new.estado <> 'abierto' or old.estado <> 'abierto' then return new; end if;
  if old.fecha is distinct from new.fecha then cambios := cambios || ' · fecha ' || coalesce(old.fecha::text, '—') || ' → ' || coalesce(new.fecha::text, '—'); end if;
  if old.persona_id is distinct from new.persona_id then cambios := cambios || ' · vendedor ' ||
    coalesce((select nombre from staff_personas where id = old.persona_id), '—') || ' → ' || coalesce((select nombre from staff_personas where id = new.persona_id), '—'); end if;
  if old.documento is distinct from new.documento then cambios := cambios || ' · documento ' || coalesce(old.documento, '—') || ' → ' || coalesce(new.documento, '—'); end if;
  if old.nota is distinct from new.nota then cambios := cambios || ' · nota cambiada'; end if;
  if cambios <> '' then insert into cie_bitacora (cierre_id, accion, detalle) values (new.id, 'editado', 'Encabezado editado' || cambios); end if;
  return new;
end $f$;
drop trigger if exists cie_tg_cabecera_log on public.cie_cierres;
create trigger cie_tg_cabecera_log after update on public.cie_cierres
  for each row execute function public.cie_tg_cabecera_log();

-- ---------- Seguridad: solo administradores ----------
alter table public.cie_cierres enable row level security;
alter table public.cie_lineas enable row level security;
alter table public.cie_bitacora enable row level security;
create policy cie_cierres_admin on public.cie_cierres for all to authenticated using (tiene_permiso('cierres')) with check (tiene_permiso('cierres'));
create policy cie_lineas_admin on public.cie_lineas for all to authenticated using (tiene_permiso('cierres')) with check (tiene_permiso('cierres'));
create policy cie_bitacora_leer on public.cie_bitacora for select to authenticated using (tiene_permiso('cierres'));
revoke all on public.cie_cierres, public.cie_lineas, public.cie_bitacora from anon;
grant select, insert, update, delete on public.cie_cierres, public.cie_lineas to authenticated;
grant select on public.cie_bitacora to authenticated;
grant usage on sequence public.cie_consecutivo to authenticated;
revoke all on function public.cie_cerrar(bigint, uuid), public.cie_reabrir(bigint, text) from anon, public;
grant execute on function public.cie_cerrar(bigint, uuid), public.cie_reabrir(bigint, text) to authenticated;

-- =====================================================================
-- Cambio (30 nov 2026): el vendedor es un USUARIO de Operaciones o Administración
-- (migración cierres_vendedor_usuario). persona_id queda obsoleto.
-- =====================================================================
alter table public.cie_cierres add column if not exists vendedor_id uuid references auth.users(id);
-- (los cierres existentes se pasaron de persona_id a vendedor_id con staff_personas.perfil_id)
-- cie_cerrar exige vendedor_id y cie_tg_cabecera_log registra el cambio de vendedor con perfiles.nombre
comment on column public.cie_cierres.persona_id is 'Obsoleto: el vendedor ahora es vendedor_id (usuario de Operaciones o Administración).';
