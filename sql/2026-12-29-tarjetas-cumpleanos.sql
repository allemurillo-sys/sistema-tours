-- Tarjetas de cumpleaños (29 dic 2026)
-- La fecha sale de Perfiles de colaboradores (staff_personas) y se muestra una sola vez por cumpleaños,
-- sin importar si la persona entra por THOT o por Ama de llaves (los dos módulos usan los mismos usuarios).

alter table public.staff_personas add column if not exists genero text
  constraint staff_personas_genero_check check (genero in ('mujer', 'hombre'));
comment on column public.staff_personas.genero is 'Para la tarjeta de cumpleaños. Vacío = la tarjeta usa un texto neutro';

create table if not exists public.staff_cumple_vistas (
  persona_id bigint not null references public.staff_personas(id) on delete cascade,
  cumple date not null,
  modulo text check (modulo in ('thot', 'ama_llaves')),
  vista_en timestamptz not null default now(),
  primary key (persona_id, cumple)
);
alter table public.staff_cumple_vistas enable row level security;
drop policy if exists "staff_cumple_vistas leer" on public.staff_cumple_vistas;
create policy "staff_cumple_vistas leer" on public.staff_cumple_vistas for select to authenticated using (es_admin());
revoke all on public.staff_cumple_vistas from anon, authenticated;
grant select on public.staff_cumple_vistas to authenticated;

-- Cumpleaños más reciente (hoy o antes). El 29 de febrero se celebra el 28 en años no bisiestos.
create or replace function public.staff_ultimo_cumple(nac date, hoy date)
returns date language sql immutable set search_path to 'public' as $$
  select case when este <= hoy then este
              else (nac + make_interval(years => extract(year from hoy)::int - extract(year from nac)::int - 1))::date end
  from (select (nac + make_interval(years => extract(year from hoy)::int - extract(year from nac)::int))::date as este) t;
$$;

-- Tarjeta pendiente del usuario conectado (null si no hay). Si no entró ese día, se le muestra
-- en su siguiente ingreso, hasta 15 días después. Rige a partir del 29 de diciembre de 2026.
create or replace function public.mi_tarjeta_cumple()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with h as (select (now() at time zone 'America/Costa_Rica')::date as hoy),
  p as (
    select s.id, s.nombre, s.genero, h.hoy, staff_ultimo_cumple(s.fecha_nacimiento, h.hoy) as cumple
    from staff_personas s join perfiles u on u.id = s.perfil_id cross join h
    where s.perfil_id = auth.uid() and s.activo and u.activo and s.fecha_nacimiento is not null
  )
  select jsonb_build_object('nombre', split_part(btrim(p.nombre), ' ', 1), 'genero', p.genero,
    'mes', extract(month from p.cumple)::int, 'tarde', p.cumple < p.hoy, 'cumple', p.cumple)
  from p
  where p.cumple >= date '2026-12-29' and p.cumple >= p.hoy - 15
    and not exists (select 1 from staff_cumple_vistas v where v.persona_id = p.id and v.cumple = p.cumple);
$$;

-- La persona cerró su tarjeta: no se vuelve a mostrar en ningún módulo ni dispositivo
create or replace function public.tarjeta_cumple_vista(p_modulo text default null)
returns void language sql security definer set search_path to 'public' as $$
  insert into staff_cumple_vistas (persona_id, cumple, modulo)
  select s.id, (t.j->>'cumple')::date, case when p_modulo in ('thot', 'ama_llaves') then p_modulo end
  from (select mi_tarjeta_cumple() as j) t join staff_personas s on s.perfil_id = auth.uid()
  where t.j is not null
  on conflict do nothing;
$$;

revoke all on function public.mi_tarjeta_cumple() from public, anon;
revoke all on function public.tarjeta_cumple_vista(text) from public, anon;
grant execute on function public.mi_tarjeta_cumple() to authenticated;
grant execute on function public.tarjeta_cumple_vista(text) to authenticated;
