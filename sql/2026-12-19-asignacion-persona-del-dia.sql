-- =====================================================================
-- THOT Sistema · Ama de llaves (esquema hv)
-- Cambio: asignación de personal · "Persona solo por este día"
--   · Al asignar se puede escribir el nombre de alguien contratado solo por ese día
--     (sin usuario y sin estar en la lista de planilla).
--   · Ese nombre queda solo en la asignación y la bitácora de ESE día; no aparece en otros días.
--   · personal_externo.fecha: vacía = persona de la lista (planilla); con fecha = solo ese día.
-- Fecha: 2026-12-19 · YA APLICADO en el proyecto cotizador-tours.
-- =====================================================================
alter table hv.personal_externo add column if not exists fecha date;
drop index if exists hv.personal_externo_nombre_uq;
create unique index if not exists personal_externo_nombre_uq on hv.personal_externo (lower(trim(nombre)), coalesce(fecha, date '1900-01-01')) where activo;

drop function if exists hv.personal_externo_guardar(bigint, text, boolean);
create or replace function hv.personal_externo_guardar(p_id bigint, p_nombre text, p_activo boolean default true, p_fecha date default null)
returns bigint language plpgsql security definer set search_path to 'hv', 'public' as $f$
declare v_id bigint;
begin
  if not hv.tengo('asignacion_editar') then raise exception 'No tiene permiso para asignar personal'; end if;
  p_nombre := nullif(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'), '');
  if p_id is null then
    if p_nombre is null or length(p_nombre) < 2 then raise exception 'Escriba el nombre de la persona'; end if;
    if p_fecha is not null then perform hv.asig_revisar(p_fecha); end if;
    select id into v_id from hv.personal_externo
     where lower(nombre) = lower(p_nombre) and activo and fecha is not distinct from p_fecha;
    if v_id is not null then return v_id; end if;
    insert into hv.personal_externo (nombre, creado_por, fecha) values (p_nombre, auth.uid(), p_fecha) returning id into v_id;
    if p_fecha is not null then
      insert into hv.ocupacion_historial (fecha, usuario_id, tipo, detalle)
      values (p_fecha, auth.uid(), 'asignacion', 'Agregó a ' || p_nombre || ' solo por este día (sin usuario)');
    end if;
    return v_id;
  end if;
  update hv.personal_externo set nombre = coalesce(p_nombre, nombre), activo = coalesce(p_activo, activo) where id = p_id returning id into v_id;
  if v_id is null then raise exception 'La persona no existe'; end if;
  return v_id;
exception when unique_violation then
  raise exception 'Ya existe una persona con ese nombre';
end $f$;
revoke all on function hv.personal_externo_guardar(bigint, text, boolean, date) from public, anon;
grant execute on function hv.personal_externo_guardar(bigint, text, boolean, date) to authenticated;

-- Una persona "solo por este día" no se puede asignar en otro día
do $$
declare d text := pg_get_functiondef('hv.asignacion_persona(date,uuid,bigint,bigint[])'::regprocedure);
        m text := 'select nombre into v_nom from hv.personal_externo where id = p_externo and activo;';
begin
  if position(m in d) > 0 then
    execute replace(d, m, 'select nombre into v_nom from hv.personal_externo where id = p_externo and activo and (fecha is null or fecha = p_fecha);');
  end if;
end $$;
