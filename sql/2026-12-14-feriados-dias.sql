-- Planilla › días feriados por colaborador (14 dic 2026)
-- El administrador anota los días feriado de cada línea; el sistema calcula
-- pago feriados = salario mensual ÷ 30 × días. El monto sigue guardándose en
-- la columna "feriados" (ya existente), así el bruto y la CCSS no cambian de lógica.
-- Las quincenas importadas del Excel conservan su monto mientras no se anoten días.
alter table public.pla_lineas
  add column if not exists feriados_dias numeric(4,1) not null default 0;

alter table public.pla_lineas
  add constraint pla_lineas_feriados_dias_rango check (feriados_dias >= 0 and feriados_dias <= 15);

comment on column public.pla_lineas.feriados_dias is 'Días feriado que el administrador indica para esta línea (0 = ninguno).';
