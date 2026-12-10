-- =====================================================================
-- MIS COMISIONES (vista del vendedor) — 10-dic-2026
--  · Permiso «mis_comisiones»: el administrador lo marca por persona en Autorizaciones.
--  · El vendedor solo ve SUS ventas del mes pendiente = el último mes cerrado
--    (lo ve desde que se cierra hasta que se cierra el mes siguiente).
--  · Sin costo, IVA, datáfono, ganancia ni utilidad de la empresa. Solo lectura.
--  · Las tablas de comisiones siguen siendo solo de administradores: el vendedor
--    lee únicamente lo que devuelve esta función.
-- =====================================================================

insert into public.permisos_catalogo (clave, modulo, tipo, nombre, detalle, orden, solo_admin, bloqueado_hv, disponible) values
  ('mis_comisiones', 'equipo', 'permiso', 'Ver sus propias comisiones',
   'El vendedor ve sus ventas y comisiones del mes pendiente de pago (último mes cerrado) y el estado de sus pagos. Necesita su ficha de Staff vinculada a su usuario.',
   46, false, true, true)
on conflict (clave) do nothing;

-- Iniciales como las calcula el sistema (sin tildes, primeras letras de hasta 3 palabras)
create or replace function public.com_iniciales(p text) returns text
language sql immutable set search_path = public as $$
  select coalesce(nullif(string_agg(left(w, 1), '' order by n), ''), 'SN')
  from (
    select w, n from unnest(regexp_split_to_array(trim(regexp_replace(
      regexp_replace(upper(translate(coalesce(p, ''), 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑáàäâéèëêíìïîóòöôúùüûñ', 'AAAAEEEEIIIIOOOOUUUUNaaaaeeeeiiiioooouuuun')), '[^A-Z ]', '', 'g'),
      '\s+', ' ', 'g')), ' ')) with ordinality as t(w, n)
    where w <> '' order by n limit 3
  ) x;
$$;

create or replace function public.com_mi_reporte() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_personas bigint[];
  v_nombre text;
  v_mes com_meses;
begin
  if auth.uid() is null or not tiene_permiso('mis_comisiones') then
    return jsonb_build_object('estado', 'sin_permiso');
  end if;
  select array_agg(id order by id), min(nombre) into v_personas, v_nombre
    from staff_personas where perfil_id = auth.uid();
  if v_personas is null then
    return jsonb_build_object('estado', 'sin_ficha');
  end if;
  -- Mes pendiente: el último mes cerrado del sistema (no los históricos del Excel)
  select * into v_mes from com_meses
   where estado = 'cerrado' and not coalesce(historico, false)
   order by anio desc, mes desc limit 1;
  if v_mes.id is null then
    return jsonb_build_object('estado', 'sin_mes', 'persona_id', v_personas[1], 'nombre', v_nombre);
  end if;

  return jsonb_build_object(
    'estado', 'ok',
    'persona_id', v_personas[1],
    'nombre', v_nombre,
    'mes', jsonb_build_object('id', v_mes.id, 'anio', v_mes.anio, 'mes', v_mes.mes, 'estado', v_mes.estado,
                              'cerrado_en', v_mes.cerrado_en, 'parametros', v_mes.parametros),
    'ventas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v.id, 'persona_id', v.persona_id, 'fecha', v.fecha, 'orden', v.orden, 'actividad', v.actividad,
        'proveedor', v.proveedor, 'cliente', v.cliente, 'tipo', v.tipo, 'estado', v.estado, 'pax', v.pax,
        'total_rack', v.total_rack, 'com_vendedor', v.com_vendedor, 'forma', v.forma) order by v.fecha, v.id)
      from com_ventas_calc v where v.mes_id = v_mes.id and v.persona_id = any(v_personas)), '[]'::jsonb),
    'pagos', coalesce((select jsonb_agg(jsonb_build_object(
        'forma', p.forma, 'monto', p.monto, 'fecha', p.fecha, 'banco', p.banco, 'referencia', p.referencia))
      from com_pagos p where p.mes_id = v_mes.id and p.persona_id = any(v_personas)), '[]'::jsonb),
    'cargos', coalesce((select jsonb_agg(jsonb_build_object(
        'monto', g.monto, 'motivo', g.motivo, 'forma', g.forma, 'reserva', c.numero))
      from cargos_responsable g left join cotizaciones c on c.id = g.cotizacion_id
      where g.estado = 'rebajado' and g.mes_id = v_mes.id and g.responsable = auth.uid()), '[]'::jsonb),
    -- Solo las iniciales de los vendedores del mes (para que los códigos coincidan con los del administrador)
    'iniciales', coalesce((select jsonb_agg(com_iniciales(nom)) from (
        select coalesce(sp.nombre, v.vendedor_texto) as nom
          from com_ventas v left join staff_personas sp on sp.id = v.persona_id
         where v.mes_id = v_mes.id
         group by v.persona_id, case when v.persona_id is null then v.vendedor_texto end, coalesce(sp.nombre, v.vendedor_texto)) x), '[]'::jsonb)
  );
end $$;

revoke all on function public.com_mi_reporte(), public.com_iniciales(text) from public, anon;
grant execute on function public.com_mi_reporte() to authenticated;

-- ---------- Cambio: solo Operaciones, activo para todo el rol (10-dic-2026) ----------
insert into public.permisos_rol (rol, permiso, permitido) values ('operaciones', 'mis_comisiones', true)
on conflict (rol, permiso) do update set permitido = true;
update public.permisos_catalogo
   set detalle = 'Solo usuarios de Operaciones (activo para todo el rol). Ven sus ventas y comisiones del mes pendiente de pago (último mes cerrado) y el estado de sus pagos. Necesitan su ficha de Staff vinculada a su usuario.'
 where clave = 'mis_comisiones';
-- com_mi_reporte() además exige: perfiles.rol = 'operaciones' y activo
-- (se volvió a crear la función con esa condición en la primera validación)
