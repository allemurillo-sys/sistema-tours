-- =====================================================================
-- CAJA · CERRAR SIN ELEGIR ADMINISTRADOR — 19-dic-2026
-- Allen: el paso "Entrega a (administrador)" no es necesario y bloqueaba el cierre
-- (los usuarios de Operaciones no veían ningún administrador en la lista).
-- cerrar_caja acepta p_entrega nulo; si llega uno, se sigue anotando quién recibe.
-- =====================================================================
do $do$
declare d text := pg_get_functiondef('public.cerrar_caja(bigint,numeric,numeric,text,uuid)'::regprocedure);
  a1 text := $v$  select nombre into v_quien from perfiles where id = p_entrega and rol = 'administrador' and activo;
  if v_quien is null then raise exception 'Elige el administrador que recibe la caja.'; end if;$v$;
  b1 text := $v$  if p_entrega is not null then
    select nombre into v_quien from perfiles where id = p_entrega and rol = 'administrador' and activo;
    if v_quien is null then raise exception 'El administrador elegido no es válido.'; end if;
  end if;$v$;
  a2 text := $v$format('Cierre %s · recibe %s · debe haber$v$;
  b2 text := $v$format('Cierre %s%s · debe haber$v$;
  a3 text := $v$      v_cc, v_quien, round(v_esp_crc)$v$;
  b3 text := $v$      v_cc, coalesce(' · recibe ' || v_quien, ''), round(v_esp_crc)$v$;
begin
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then raise exception 'cerrar_caja no tiene el texto esperado'; end if;
  execute replace(replace(replace(d, a1, b1), a2, b2), a3, b3);
end $do$;
