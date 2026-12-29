-- La tarjeta de cumpleaños sale a partir de las 9:00 a. m. (hora de Costa Rica) del día del cumpleaños (29 dic 2026).
-- Si la persona no entró ese día, en los siguientes le sale apenas ingresa.
create or replace function public.staff_tarjeta_cumple(p_usuario uuid, p_ahora timestamptz)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with h as (select (p_ahora at time zone 'America/Costa_Rica')::date as hoy, (p_ahora at time zone 'America/Costa_Rica')::time as hora),
  p as (
    select s.id, s.nombre, s.genero, h.hoy, h.hora, staff_ultimo_cumple(s.fecha_nacimiento, h.hoy) as cumple
    from staff_personas s join perfiles u on u.id = s.perfil_id cross join h
    where s.perfil_id = p_usuario and s.activo and u.activo and s.fecha_nacimiento is not null
  )
  select jsonb_build_object('nombre', split_part(btrim(p.nombre), ' ', 1), 'genero', p.genero,
    'mes', extract(month from p.cumple)::int, 'tarde', p.cumple < p.hoy, 'cumple', p.cumple)
  from p
  where p.cumple >= date '2026-12-29' and p.cumple >= p.hoy - 15
    and (p.cumple < p.hoy or p.hora >= time '09:00')
    and not exists (select 1 from staff_cumple_vistas v where v.persona_id = p.id and v.cumple = p.cumple);
$$;
revoke all on function public.staff_tarjeta_cumple(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.mi_tarjeta_cumple()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select staff_tarjeta_cumple(auth.uid(), now());
$$;
