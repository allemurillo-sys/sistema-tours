// =====================================================
// STAFF › ENTREGAS DE VENTAS (solo administradores)  · antes «Cierres»
//  · Cada entrega registra lo que un usuario entrega de sus ventas (documentos y
//    dinero o comprobantes), una o varias veces por turno: orden de compra,
//    servicio, cliente, tipo de pago, moneda, rack y neto.
//  · «Traer ventas pendientes» carga los cobros del sistema que el usuario aún no
//    ha entregado; cada cobro se entrega una sola vez (tabla cie_pagos).
//  · Las cajas (apertura y cierre del turno) son otro proceso: Staff › Cajas (caja.js).
//  · Consecutivo CI-26-00001 (lo asigna la base de datos y nunca se repite).
//  · Dólares y colones van por separado: nunca se suman ni se convierten.
//  · Lo que queda: Cash = rack − neto · Cash facturado = rack − IVA − neto ·
//    Tarjeta = rack − IVA − retención − neto (IVA incluido en el rack; retención % del rack).
//  · Al recibirlo se cierra; para editarlo se reabre con un motivo (bitácora).
// (usa utilidades de panel.js, staff.js y planilla.js)
// =====================================================

const CIE_TIPOS = { cash: "Cash", cash_facturado: "Cash facturado", tc: "Tarjeta" };
const CIE_CHIP = { cash: "ok", cash_facturado: "aviso", tc: "dep" };
const CIE_MONEDAS = ["USD", "CRC"];
const CIE_MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];

const cie = {
  cargado: false,
  cierres: [],
  lineas: [],
  usuarios: [],         // usuarios de Operaciones y Administración
  admins: [],
  bitacora: [],          // del cierre abierto
  vista: "documentos",   // documentos | reporte | cargos
  pendientes: [],        // cobros del sistema sin entregar: { id, registrado_por }
  actual: null,          // id del cierre abierto
  mes: "",               // "2026-11"
  vendedor: "",
  buscar: "",
  rep: { modo: "mes", desde: "", hasta: "", tipo: "" },   // reporte: mes completo o días específicos, y tipo de pago
  cargos: [],            // cargos al responsable por cancelaciones (solo administradores)
  verCargos: "pendiente" // pendiente | rebajado | anulado | todos
};
const cieEsAdmin = () => app.yo?.rol === "administrador";

const cieVe = () => typeof puede === "function" && puede("cierres");
const cieHoyMes = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const cieHoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const cieR2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cieCierre = (id) => cie.cierres.find((c) => c.id === Number(id));
const cieLineasDe = (id) => cie.lineas.filter((l) => l.cierre_id === Number(id)).sort((a, b) => a.posicion - b.posicion || a.id - b.id);
const cieNombreVend = (uid) => cie.usuarios.find((u) => u.id === uid)?.nombre || "Sin usuario";
const cieNombreUsuario = (uid) => cie.usuarios.find((a) => a.id === uid)?.nombre || (uid === app.yo?.id ? app.yo?.nombre : "") || "—";
const cieNombreMes = (ym) => { const [a, m] = ym.split("-").map(Number); return `${CIE_MESES[m - 1]} ${a}`; };

function cieDinero(n, moneda) {
  const v = Number(n) || 0;
  if (moneda === "CRC") return colones(v, Math.abs(v - Math.round(v)) >= 0.005 ? 2 : 0);
  return colones(v, 2).replace("₡", "$");
}

// ---------- Cálculos ----------
function cieCalc(l, c) {
  const rack = Number(l.rack) || 0, neto = Number(l.neto) || 0;
  const ivaPct = Number(c?.iva_pct ?? 13), retPct = Number(c?.ret_pct ?? 2);
  const iva = l.tipo === "cash" ? 0 : cieR2(rack - rack / (1 + ivaPct / 100));
  const ret = l.tipo === "tc" ? cieR2(rack * retPct / 100) : 0;
  return { rack, neto, iva, ret, queda: cieR2(rack - iva - ret - neto) };
}
const cieVacio = () => ({ rack: 0, iva: 0, ret: 0, neto: 0, queda: 0, efectivo: 0, tarjeta: 0, n: 0 });
// Totales separados por moneda (y opcionalmente por tipo de pago)
function cieTotales(lineas) {
  const t = { USD: cieVacio(), CRC: cieVacio(), tipos: {} };
  for (const l of lineas) {
    const c = cieCierre(l.cierre_id);
    const k = cieCalc(l, c);
    const m = l.moneda === "CRC" ? "CRC" : "USD";
    const tp = (t.tipos[l.tipo] ||= { USD: cieVacio(), CRC: cieVacio() });
    for (const dest of [t[m], tp[m]]) {
      for (const f of ["rack", "iva", "ret", "neto", "queda"]) dest[f] = cieR2(dest[f] + k[f]);
      dest.n++;
      if (l.tipo === "tc") dest.tarjeta = cieR2(dest.tarjeta + k.rack); else dest.efectivo = cieR2(dest.efectivo + k.rack);
    }
  }
  return t;
}
// Monto en dólares y, debajo, en colones (solo si hay)
function ciePar(t, campo, claseUsd = "") {
  const usd = t.USD[campo], crc = t.CRC[campo];
  const hayCrc = t.CRC.n > 0;
  return `<b class="${claseUsd}">${cieDinero(usd, "USD")}</b>${hayCrc ? `<small>+ ${cieDinero(crc, "CRC")}</small>` : ""}`;
}

// ---------- Carga ----------
async function cieAbrir(recargar = false) {
  if (!cieVe()) { $("staffContenido").innerHTML = ""; return; }
  // No interrumpir a quien está escribiendo en el cierre
  if (recargar && cie.cargado && $("staffContenido").contains(document.activeElement) && document.activeElement.matches("input, select, textarea")) return;
  if (!cie.mes) cie.mes = cieHoyMes();
  if (recargar || !cie.cargado) {
    if (!cie.cargado) $("staffContenido").innerHTML = `<p class="nota">Cargando entregas…</p>`;
    try { await cieCargar(); } catch (error) {
      $("staffContenido").innerHTML = "";
      return fallo(error, "No se pudieron cargar las entregas.");
    }
  }
  ciePintar();
}

async function cieCargar() {
  if (!stf.cargado) await stfCargar();
  const [c, l, a] = await Promise.all([
    db.from("cie_cierres").select("*").order("id", { ascending: false }),
    plaTodo(() => db.from("cie_lineas").select("*").order("cierre_id").order("posicion").order("id")),
    db.from("perfiles").select("id, nombre, rol, activo").in("rol", ["operaciones", "administrador"]).order("nombre")
  ]);
  await cieCargarPendientes().catch(() => (cie.pendientes = []));
  const error = c.error || a.error;
  if (error) throw error;
  if (cieEsAdmin()) {
    const g = await db.from("cargos_responsable").select("*, cotizaciones(numero, nombre, apellido)").order("id", { ascending: false });
    cie.cargos = g.error ? [] : g.data;
  }
  cie.cierres = c.data;
  cie.lineas = l;
  cie.usuarios = (a.data || []).sort((x, y) => String(x.nombre).localeCompare(String(y.nombre), "es"));
  cie.admins = cie.usuarios.filter((u) => u.rol === "administrador");
  if (cie.actual) {
    if (!cieCierre(cie.actual)) cie.actual = null;
    else await cieCargarBitacora(cie.actual);
  }
  cie.cargado = true;
}
// Cobros del sistema (no anulados) que todavía no están en ninguna entrega
async function cieCargarPendientes() {
  const [p, e] = await Promise.all([
    plaTodo(() => db.from("pagos").select("id, registrado_por, pago_aplicaciones(id)").is("anulado_en", null).order("id")),
    plaTodo(() => db.from("cie_pagos").select("pago_id").order("pago_id"))
  ]);
  const ya = new Set(e.map((x) => x.pago_id));
  cie.pendientes = p.filter((x) => !ya.has(x.id) && x.pago_aplicaciones?.length);
}
const ciePendientesDe = (uid) => (uid ? cie.pendientes.filter((p) => p.registrado_por === uid).length : 0);
async function cieCargarBitacora(id) {
  const { data, error } = await db.from("cie_bitacora").select("*").eq("cierre_id", id).order("en", { ascending: false }).order("id", { ascending: false });
  if (error) throw error;
  cie.bitacora = data;
}

// =====================================================
// PINTAR
// =====================================================
function ciePintar() {
  const c = cieCierre(cie.actual);
  if (c) return stfRedibujar(htmlCieDoc(c), `cierre-${c.id}`);
  stfRedibujar(cie.vista === "reporte" ? htmlCieReporte() : cie.vista === "cargos" ? htmlCieCargos() : htmlCieLista(), `cierres-${cie.vista}`);
}

function htmlCieSubnav() {
  const op = (v, t) => `<button type="button" class="stf-pill ${cie.vista === v ? "on oscuro" : ""}" data-cie-accion="vista" data-vista="${v}" aria-pressed="${cie.vista === v}">${t}</button>`;
  const pend = cie.cargos.filter((g) => g.estado === "pendiente").length;
  return `<div class="stf-pills cie-subnav no-imprimir">${op("documentos", "Entregas")}${op("reporte", "Reportes")}${cieEsAdmin() ? op("cargos", `Cargos al responsable${pend ? ` (${pend})` : ""}`) : ""}</div>`;
}

// ---------- Cargos al responsable (cancelaciones que cobra el proveedor) · solo administradores ----------
const CIE_CARGO_ESTADO = { pendiente: ["Por rebajar", "aviso"], rebajado: ["Rebajado de comisiones", "ok"], anulado: ["Anulado", "gris"] };
function htmlCieCargos() {
  if (!cieEsAdmin()) return htmlCieSubnav() + `<p class="nota">Solo los administradores ven los cargos.</p>`;
  const lista = cie.cargos.filter((g) => cie.verCargos === "todos" || g.estado === cie.verCargos);
  const total = lista.reduce((s, g) => s + Number(g.monto), 0);
  const nombreMes = (id) => (typeof comMes === "function" && comMes(id) ? comNombreMes(comMes(id)) : "");
  const filas = lista.map((g) => {
    const [txt, chip] = CIE_CARGO_ESTADO[g.estado] || [g.estado, ""];
    const cot = g.cotizaciones || {};
    return `<tr>
      <td>${fechaCorta(String(g.creado_en).slice(0, 10))}</td>
      <td><strong>${escapar(cot.numero || "")}</strong><br><small>${escapar(`${cot.nombre || ""} ${cot.apellido || ""}`.trim())}</small></td>
      <td>${escapar(g.motivo)}${g.detalle ? `<br><small>${escapar(g.detalle)}</small>` : ""}</td>
      <td>${escapar(nombrePerfil(g.responsable))}</td>
      <td class="num"><strong>${cieDinero(g.monto, "USD")}</strong></td>
      <td><span class="stf-chip ${chip}">${txt}</span>${g.estado === "rebajado" && g.mes_id ? `<br><small>${escapar(nombreMes(g.mes_id))} · ${g.forma === "deposito" ? "depósito" : "efectivo"}</small>` : ""}${g.estado === "anulado" && g.anulado_motivo ? `<br><small>${escapar(g.anulado_motivo)}</small>` : ""}</td>
      <td>${g.estado === "anulado" ? "" : `<button type="button" class="enlace peligro" data-cie-accion="anular-cargo" data-id="${g.id}">Anular</button>`}</td>
    </tr>`;
  }).join("");
  const op = (v, t) => `<option value="${v}" ${cie.verCargos === v ? "selected" : ""}>${t}</option>`;
  return `
    ${htmlCieSubnav()}
    <p class="nota">Cuando un administrador cancela un servicio y el proveedor cobra la cancelación, el monto queda a cargo del responsable de la reserva. Se rebaja de sus comisiones en Staff › Comisiones (en el mes que elija).</p>
    <div class="pla-nav no-imprimir cie-filtros">
      <label>Ver <select id="cieVerCargos">${op("pendiente", "Por rebajar")}${op("rebajado", "Rebajados")}${op("anulado", "Anulados")}${op("todos", "Todos")}</select></label>
      <span class="nota">${lista.length} cargo(s) · ${cieDinero(total, "USD")}</span>
    </div>
    <div class="det-seccion sin-margen">
      <div class="tabla-scroll"><table class="tabla pla-tabla">
        <thead><tr><th>Fecha</th><th>Reserva</th><th>Motivo</th><th>Responsable</th><th class="num">Monto</th><th>Estado</th><th></th></tr></thead>
        <tbody>${filas || `<tr><td colspan="7" class="nota">No hay cargos en esta lista.</td></tr>`}</tbody>
      </table></div>
    </div>`;
}
async function cieAnularCargo(id) {
  const motivo = prompt("Motivo para anular este cargo:");
  if (motivo === null) return;
  if (!motivo.trim()) return avisar("Escribe el motivo.", "error");
  const { error } = await db.rpc("anular_cargo", { p_id: Number(id), p_motivo: motivo.trim() });
  if (error) return fallo(error, "No se pudo anular el cargo.");
  await cieCargar();
  ciePintar();
  avisar("Cargo anulado.");
}
// Vendedores: usuarios de Operaciones y Administración (activos; los inactivos solo si ya tienen cierres o están elegidos)
function cieOpcionesVendedor(sel, soloActivos = false) {
  const ids = new Set(cie.cierres.map((c) => c.vendedor_id).filter(Boolean));
  return cie.usuarios
    .filter((u) => (soloActivos ? u.activo : u.activo || ids.has(u.id)) || u.id === sel)
    .map((u) => `<option value="${u.id}" ${u.id === sel ? "selected" : ""}>${escapar(u.nombre)}${u.activo ? "" : " (inactivo)"}</option>`).join("");
}
function cieChipEstado(c) {
  return c.estado === "cerrado"
    ? `<span class="stf-chip ok">✔ Recibida</span>`
    : c.veces_cerrado > 0 ? `<span class="stf-chip alerta">Reabierta</span>` : `<span class="stf-chip aviso">En registro</span>`;
}

// ---------- Lista de cierres ----------
function cieFiltrados() {
  const q = cie.buscar.trim().toLowerCase();
  return cie.cierres.filter((c) => {
    if (cie.vendedor && c.vendedor_id !== cie.vendedor) return false;
    if (q) {
      const ls = cieLineasDe(c.id);
      return [c.numero, c.documento, c.nota, cieNombreVend(c.vendedor_id), ...ls.flatMap((l) => [l.orden, l.servicio, l.cliente])]
        .some((v) => String(v || "").toLowerCase().includes(q));
    }
    return String(c.fecha).startsWith(cie.mes);
  });
}
function htmlCieLista() {
  const lista = cieFiltrados();
  const filas = lista.map((c) => {
    const t = cieTotales(cieLineasDe(c.id));
    return `<tr>
      <td><button type="button" class="enlace" data-cie-accion="abrir" data-id="${c.id}"><strong>${escapar(c.numero)}</strong></button></td>
      <td>${fechaCorta(c.fecha)}</td>
      <td>${escapar(cieNombreVend(c.vendedor_id))}</td>
      <td>${escapar(c.documento || "—")}</td>
      <td class="num">${ciePar(t, "efectivo")}</td>
      <td class="num">${ciePar(t, "tarjeta")}</td>
      <td class="num">${ciePar(t, "queda")}</td>
      <td>${cieChipEstado(c)}</td>
    </tr>`;
  }).join("");
  return `
    ${htmlCieSubnav()}
    <div class="pla-nav no-imprimir cie-filtros">
      <label>Mes <input type="month" id="cieMes" value="${cie.mes}" ${cie.buscar.trim() ? "disabled" : ""}></label>
      <label>Usuario <select id="cieVendedor"><option value="">Todos</option>${cieOpcionesVendedor(cie.vendedor)}</select></label>
      <label class="cie-buscar">Buscar <input type="search" id="cieBuscar" value="${escapar(cie.buscar)}" placeholder="CI-26-00012, documento, orden, cliente…"></label>
      <span class="com-botones"><button type="button" class="btn primario" data-cie-accion="nuevo">+ Nueva entrega</button></span>
    </div>
    ${htmlCiePendientesAviso()}
    <p class="nota">${cie.buscar.trim() ? `Resultados en todos los meses (${lista.length}).` : `${cieNombreMes(cie.mes)}: ${lista.length} entrega(s).`} Los montos en colones se muestran debajo de los dólares.</p>
    <div class="det-seccion sin-margen">
      <div class="tabla-scroll"><table class="tabla pla-tabla">
        <thead><tr><th>Entrega</th><th>Fecha</th><th>Usuario</th><th>Documento</th><th class="num">Efectivo</th><th class="num">Tarjeta</th><th class="num">Queda</th><th>Estado</th></tr></thead>
        <tbody>${filas || `<tr><td colspan="8" class="nota">${cie.buscar.trim() ? "No se encontraron entregas." : "Todavía no hay entregas este mes. Use «+ Nueva entrega» para registrar lo que entrega un usuario."}</td></tr>`}</tbody>
      </table></div>
    </div>`;
}

function htmlCiePendientesAviso() {
  const por = new Map();
  for (const p of cie.pendientes) por.set(p.registrado_por, (por.get(p.registrado_por) || 0) + 1);
  if (!por.size) return "";
  const txt = [...por].map(([uid, n]) => `${escapar(cieNombreVend(uid))} (${n})`).join(", ");
  return `<p class="cie-pend">Cobros del sistema sin entregar: ${txt}.</p>`;
}

// ---------- Documento ----------
function htmlCieDoc(c) {
  const ed = c.estado === "abierto";
  const ls = cieLineasDe(c.id);
  const sel = (campo, val, opciones, etiqueta) => `<select data-cie-linea="${campo}" aria-label="${etiqueta}" ${ed ? "" : "disabled"}>${opciones.map(([k, n]) => `<option value="${k}" ${k === val ? "selected" : ""}>${n}</option>`).join("")}</select>`;
  const inp = (l, campo, tipo = "text", etiqueta = campo) => ed
    ? `<input data-cie-linea="${campo}" type="${tipo}" ${tipo === "number" ? 'step="0.01" min="0" inputmode="decimal"' : ""} value="${escapar(l[campo] ?? "")}" aria-label="${etiqueta}">`
    : escapar(tipo === "number" ? cieDinero(l[campo], l.moneda) : l[campo] || "");
  const filas = ls.map((l) => {
    const k = cieCalc(l, c);
    return `<tr data-cie-fila="${l.id}">
      <td>${inp(l, "orden", "text", "Orden de compra")}${l.pago_ids?.length ? `<small class="cie-sis" title="Traído de los cobros del sistema">sistema</small>` : ""}</td>
      <td>${inp(l, "servicio", "text", "Detalle del servicio")}</td>
      <td>${inp(l, "cliente", "text", "Cliente")}</td>
      <td>${ed ? sel("tipo", l.tipo, Object.entries(CIE_TIPOS), "Tipo de pago") : `<span class="stf-chip ${CIE_CHIP[l.tipo]}">${CIE_TIPOS[l.tipo]}</span>`}</td>
      <td>${ed ? sel("moneda", l.moneda, [["USD", "$ Dólares"], ["CRC", "₡ Colones"]], "Moneda") : l.moneda === "CRC" ? "₡ Colones" : "$ Dólares"}</td>
      <td class="num">${inp(l, "rack", "number", "Total rack")}</td>
      <td class="num">${inp(l, "neto", "number", "Total neto")}</td>
      <td class="num" data-cie-calc="iva">${k.iva ? cieDinero(k.iva, l.moneda) : "—"}</td>
      <td class="num" data-cie-calc="ret">${k.ret ? cieDinero(k.ret, l.moneda) : "—"}</td>
      <td class="num ${k.queda < 0 ? "pla-neg" : ""}" data-cie-calc="queda"><strong>${cieDinero(k.queda, l.moneda)}</strong></td>
      ${ed ? `<td class="pla-acc"><button type="button" class="btn-icono" data-cie-accion="borrar-linea" data-id="${l.id}" aria-label="Eliminar servicio">×</button></td>` : ""}
    </tr>`;
  }).join("");
  const accion = (a) => ({ creado: "Creada", cerrado: "Recibida y cerrada", reabierto: "Reabierta", editado: "Edición", linea_agregada: "Servicio agregado", linea_editada: "Servicio editado", linea_eliminada: "Servicio eliminado", ventas_traidas: "Ventas traídas del sistema" }[a] || a);
  const pend = ciePendientesDe(c.vendedor_id);
  const bit = cie.bitacora.map((b) => `<li class="${b.accion === "reabierto" ? "cie-reabierto" : ""}"><span>${fechaHora(b.en)} · <strong>${escapar(cieNombreUsuario(b.usuario))}</strong> · ${accion(b.accion)}</span>${b.detalle && b.accion !== "creado" ? `<p>${b.accion === "reabierto" ? "Motivo: " : ""}${escapar(b.detalle)}</p>` : ""}</li>`).join("");
  return `
    <div class="pla-nav no-imprimir">
      <button type="button" class="stf-pill" data-cie-accion="volver">← Entregas</button>
      <h3 class="com-titulo">Entrega ${escapar(c.numero)}</h3> ${cieChipEstado(c)}
      <span class="com-botones">
        <button type="button" class="btn" data-cie-accion="imprimir-doc">Imprimir</button>
        ${ed ? `${c.veces_cerrado === 0 ? `<button type="button" class="btn" data-cie-accion="eliminar">Eliminar</button>` : ""}
          <button type="button" class="btn primario" data-cie-accion="cerrar">Recibir y cerrar</button>`
        : `<button type="button" class="btn" data-cie-accion="reabrir">Reabrir para editar</button>`}
      </span>
    </div>
    ${ed && c.veces_cerrado > 0 ? `<p class="cie-aviso">Esta entrega fue reabierta. Los cambios quedan en la bitácora; al terminar use «Recibir y cerrar».</p>` : ""}
    <div class="det-seccion sin-margen">
      <div class="com-form cie-cab">
        <label>Fecha de la entrega <input type="date" data-cie-cab="fecha" value="${c.fecha}" ${ed ? "" : "disabled"}></label>
        <label>Usuario que entrega <select data-cie-cab="vendedor_id" ${ed ? "" : "disabled"}><option value="">— Elija —</option>${cieOpcionesVendedor(c.vendedor_id, true)}</select></label>
        <label>N.º de documento (opcional) <input data-cie-cab="documento" value="${escapar(c.documento || "")}" ${ed ? "" : "disabled"} placeholder="0487"></label>
        <div class="cie-recibido"><span>Recibido por</span><b>${c.recibido_por ? `${escapar(cieNombreUsuario(c.recibido_por))}` : "—"}</b>${c.recibido_en ? `<small>${fechaHora(c.recibido_en)}${c.estado === "abierto" ? " (antes de reabrir)" : ""}</small>` : ""}</div>
        <label class="ancho">Nota (opcional) <input data-cie-cab="nota" value="${escapar(c.nota || "")}" ${ed ? "" : "disabled"}></label>
      </div>
    </div>
    <div class="det-seccion sin-margen">
      <div class="stf-fila-tit"><h3>Servicios entregados (${ls.length})</h3>
        ${ed ? `<span class="com-botones">${pend ? `<button type="button" class="btn primario" data-cie-accion="traer">Traer ventas pendientes (${pend})</button>` : ""}<button type="button" class="btn" data-cie-accion="agregar-linea">+ Agregar servicio</button></span>` : ""}</div>
      ${ed && !pend && c.vendedor_id ? `<p class="nota">${escapar(cieNombreVend(c.vendedor_id))} no tiene cobros del sistema pendientes de entregar.</p>` : ""}
      <div class="tabla-scroll"><table class="tabla pla-tabla cie-lineas ${ed ? "editable" : ""}">
        <thead><tr><th>Orden de compra</th><th>Detalle del servicio</th><th>Cliente</th><th>Pago</th><th>Moneda</th><th class="num">Total rack</th><th class="num">Total neto</th><th class="num">IVA</th><th class="num">Retención</th><th class="num">Queda</th>${ed ? "<th></th>" : ""}</tr></thead>
        <tbody>${filas || `<tr><td colspan="${ed ? 11 : 10}" class="nota">Use «Traer ventas pendientes» o agregue los servicios a mano.</td></tr>`}</tbody>
      </table></div>
      <p class="nota">IVA ${c.iva_pct} % incluido en el rack (Cash facturado y Tarjeta) · retención del datáfono ${c.ret_pct} % del rack (Tarjeta). Cash: rack − neto.</p>
    </div>
    <div id="cieTotales">${htmlCieTotalesDoc(c)}</div>
    <div class="det-seccion sin-margen">
      <h3>Bitácora</h3>
      <ul class="cie-bitacora">${bit || `<li class="nota">Sin movimientos.</li>`}</ul>
    </div>`;
}
function htmlCieTotalesDoc(c) {
  const t = cieTotales(cieLineasDe(c.id));
  const bloque = (m) => t[m].n ? `
    <div class="pla-kpis">
      <div><span>Efectivo entregado (${m === "USD" ? "dólares" : "colones"})</span><b>${cieDinero(t[m].efectivo, m)}</b><small>Cash + Cash facturado</small></div>
      <div><span>Cobrado con tarjeta</span><b>${cieDinero(t[m].tarjeta, m)}</b></div>
      <div><span>Total neto (proveedores)</span><b>${cieDinero(t[m].neto, m)}</b></div>
      <div class="destacado"><span>Queda a la empresa</span><b>${cieDinero(t[m].queda, m)}</b>${t[m].iva || t[m].ret ? `<small>Ya restados: IVA ${cieDinero(t[m].iva, m)} · retención ${cieDinero(t[m].ret, m)}</small>` : ""}</div>
    </div>` : "";
  return bloque("USD") + bloque("CRC");
}
// Actualiza los montos calculados sin redibujar (para no perder el cursor)
function cieRefrescarCalculos(c) {
  for (const l of cieLineasDe(c.id)) {
    const fila = document.querySelector(`[data-cie-fila="${l.id}"]`);
    if (!fila) continue;
    const k = cieCalc(l, c);
    fila.querySelector('[data-cie-calc="iva"]').textContent = k.iva ? cieDinero(k.iva, l.moneda) : "—";
    fila.querySelector('[data-cie-calc="ret"]').textContent = k.ret ? cieDinero(k.ret, l.moneda) : "—";
    const q = fila.querySelector('[data-cie-calc="queda"]');
    q.innerHTML = `<strong>${cieDinero(k.queda, l.moneda)}</strong>`;
    q.classList.toggle("pla-neg", k.queda < 0);
  }
  const tot = $("cieTotales");
  if (tot) tot.innerHTML = htmlCieTotalesDoc(c);
}

// ---------- Acciones del documento ----------
function cieFormNuevo() {
  comModalCie("Entregas", "Nueva entrega", `
    <div class="com-form">
      <label>Fecha de la entrega <input id="cnFecha" type="date" value="${cieHoy()}"></label>
      <label>Usuario que entrega <select id="cnPersona" autofocus><option value="">— Elija —</option>${cieOpcionesVendedor("", true)}</select></label>
      <label class="ancho">N.º de documento (opcional) <input id="cnDoc" placeholder="0487"></label>
      <label class="ancho cie-check"><input type="checkbox" id="cnTraer" checked> Traer sus ventas pendientes del sistema <span id="cnPend" class="nota"></span></label>
    </div>
    <p class="nota">Al crearla se le asigna su número consecutivo (CI-…).</p>`,
    `<button type="button" class="btn primario" data-cie-modal="crear">Crear entrega</button>`);
}
function comModalCie(sub, titulo, cuerpo, botones) {
  stfAbrirModal(`
    <div class="det-cabeza" style="--c: var(--verde)">
      <div><p class="det-numero">${sub}</p><h2 id="stfModalTitulo">${titulo}</h2></div>
      <div class="det-acciones"><button type="button" class="btn" data-stf-accion="cerrar-modal">${botones ? "Cancelar" : "Cerrar"}</button>${botones}</div>
    </div>
    <div class="det-seccion">${cuerpo}</div>`, "angosto");
}
async function cieCrear() {
  const fila = { fecha: $("cnFecha").value || cieHoy(), vendedor_id: $("cnPersona").value || null, documento: $("cnDoc").value.trim() || null };
  if (!fila.vendedor_id) return avisar("Elija el usuario que hace la entrega.", "error");
  const traer = $("cnTraer")?.checked && ciePendientesDe(fila.vendedor_id) > 0;
  const { data, error } = await db.from("cie_cierres").insert(fila).select().single();
  if (error) return fallo(error, "No se pudo crear la entrega.");
  stfCerrarModal();
  cie.cierres.unshift(data);
  cie.actual = data.id;
  await cieCargarBitacora(data.id).catch(() => (cie.bitacora = []));
  ciePintar();
  window.scrollTo(0, 0);
  avisar(`Entrega ${data.numero} creada.`);
  if (traer) await cieTraer(data); else await cieAgregarLinea(data);
}
async function cieTraer(c) {
  const { data, error } = await db.rpc("ent_traer_pendientes", { p_id: c.id });
  if (error) return fallo(error, "No se pudieron traer las ventas.");
  await cieCargar();
  ciePintar();
  avisar(data ? `${data} servicio(s) traídos de los cobros del sistema.` : "No había ventas pendientes de entregar.");
}
async function cieAgregarLinea(c) {
  const ls = cieLineasDe(c.id);
  const ult = ls[ls.length - 1];
  const fila = { cierre_id: c.id, posicion: (ult?.posicion || 0) + 1, tipo: ult?.tipo || "cash", moneda: ult?.moneda || "USD" };
  const { data, error } = await db.from("cie_lineas").insert(fila).select().single();
  if (error) return fallo(error, "No se pudo agregar el servicio.");
  cie.lineas.push(data);
  if (c.veces_cerrado > 0) await cieCargarBitacora(c.id).catch(() => {});
  ciePintar();
  document.querySelector(`[data-cie-fila="${data.id}"] input`)?.focus();
}
async function cieGuardarLinea(el) {
  const fila = el.closest("[data-cie-fila]");
  const l = cie.lineas.find((x) => x.id === Number(fila.dataset.cieFila));
  const c = cieCierre(l.cierre_id);
  const campo = el.dataset.cieLinea;
  let valor = el.value;
  if (campo === "rack" || campo === "neto") {
    valor = cieR2(String(valor).replace(",", "."));
    if (valor < 0) valor = 0;
  } else if (campo !== "tipo" && campo !== "moneda") valor = valor.trim() || null;
  if ((l[campo] ?? null) === valor || (campo === "rack" || campo === "neto") && Number(l[campo]) === valor) return;
  const antes = l[campo];
  l[campo] = valor;
  cieRefrescarCalculos(c);
  const { error } = await db.from("cie_lineas").update({ [campo]: valor }).eq("id", l.id);
  if (error) { l[campo] = antes; ciePintar(); return fallo(error, "No se pudo guardar el servicio."); }
  if (campo === "moneda") ciePintar();
  if (c.veces_cerrado > 0) { await cieCargarBitacora(c.id).catch(() => {}); cieRefrescarBitacora(c); }
}
async function cieGuardarCab(el) {
  const c = cieCierre(cie.actual);
  const campo = el.dataset.cieCab;
  let valor = el.value;
  if (campo === "vendedor_id") valor = valor || null;
  else if (campo === "fecha") valor = valor || c.fecha;
  else valor = valor.trim() || null;
  if ((c[campo] ?? null) === valor) return;
  const antes = c[campo];
  c[campo] = valor;
  const { error } = await db.from("cie_cierres").update({ [campo]: valor }).eq("id", c.id);
  if (error) { c[campo] = antes; ciePintar(); return fallo(error, "No se pudo guardar."); }
  if (c.veces_cerrado > 0) { await cieCargarBitacora(c.id).catch(() => {}); cieRefrescarBitacora(c); }
  if (campo === "vendedor_id") ciePintar();
}
function cieRefrescarBitacora(c) {
  const lista = document.querySelector(".cie-bitacora");
  if (!lista) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = htmlCieDoc(c);
  lista.innerHTML = tmp.querySelector(".cie-bitacora").innerHTML;
}
async function cieBorrarLinea(id) {
  const l = cie.lineas.find((x) => x.id === Number(id));
  const vacia = !l.orden && !l.servicio && !l.cliente && !Number(l.rack) && !Number(l.neto);
  if (!vacia && !confirm(`¿Eliminar el servicio ${[l.orden, l.servicio].filter(Boolean).join(" · ") || "sin nombre"}?`)) return;
  const { error } = await db.from("cie_lineas").delete().eq("id", l.id);
  if (error) return fallo(error, "No se pudo eliminar el servicio.");
  cie.lineas = cie.lineas.filter((x) => x.id !== l.id);
  const c = cieCierre(l.cierre_id);
  if (c.veces_cerrado > 0) await cieCargarBitacora(c.id).catch(() => {});
  if (l.pago_ids?.length) await cieCargarPendientes().catch(() => {});
  ciePintar();
}
async function cieEliminar(c) {
  if (!confirm(`¿Eliminar la entrega ${c.numero}? Su número no se volverá a usar.`)) return;
  const { error } = await db.from("cie_cierres").delete().eq("id", c.id);
  if (error) return fallo(error, "No se pudo eliminar la entrega.");
  cie.cierres = cie.cierres.filter((x) => x.id !== c.id);
  cie.lineas = cie.lineas.filter((x) => x.cierre_id !== c.id);
  cie.actual = null;
  await cieCargarPendientes().catch(() => {});
  ciePintar();
  avisar("Entrega eliminada.");
}
function cieProblemas(c) {
  const ls = cieLineasDe(c.id);
  const p = [];
  if (!c.vendedor_id) p.push("Falta el usuario que hace la entrega.");
  if (!ls.length) p.push("No hay servicios.");
  const sinRack = ls.filter((l) => !Number(l.rack)).length;
  if (sinRack) p.push(`${sinRack} servicio(s) con total rack en 0.`);
  const sinDato = ls.filter((l) => !l.orden || !l.servicio || !l.cliente).length;
  if (sinDato) p.push(`${sinDato} servicio(s) sin orden de compra, detalle o cliente.`);
  const neg = ls.filter((l) => cieCalc(l, c).queda < 0).length;
  if (neg) p.push(`${neg} servicio(s) donde el neto es mayor que lo cobrado (queda negativo).`);
  return p;
}
function cieFormCerrar(c) {
  const p = cieProblemas(c);
  const bloquea = !c.vendedor_id || !cieLineasDe(c.id).length;
  const activos = cie.admins.filter((a) => a.activo);
  const yo = activos.some((a) => a.id === app.yo?.id) ? app.yo.id : activos[0]?.id;
  comModalCie(c.numero, "Recibir y cerrar", `
    ${p.length ? `<div class="cie-aviso"><strong>Revise antes de recibir:</strong><ul>${p.map((x) => `<li>${escapar(x)}</li>`).join("")}</ul></div>` : ""}
    <div class="com-form">
      <label class="ancho">Administrador que recibe <select id="ccAdmin">${activos.map((a) => `<option value="${a.id}" ${a.id === yo ? "selected" : ""}>${escapar(a.nombre)}</option>`).join("")}</select></label>
    </div>
    ${htmlCieTotalesDoc(c)}
    <p class="nota">Al cerrarlo queda bloqueado. Para corregirlo después habrá que reabrirlo indicando el motivo.</p>`,
    bloquea ? "" : `<button type="button" class="btn primario" data-cie-modal="cerrar">Recibir y cerrar</button>`);
}
async function cieCerrar(c) {
  const admin = $("ccAdmin").value;
  const { error } = await db.rpc("cie_cerrar", { p_id: c.id, p_recibido_por: admin });
  if (error) return fallo(error, "No se pudo cerrar.");
  stfCerrarModal();
  await cieCargar(); ciePintar();
  avisar(`Entrega ${c.numero} recibida y cerrada.`);
}
function cieFormReabrir(c) {
  comModalCie(c.numero, "Reabrir para editar", `
    <label class="cie-motivo">¿Por qué se reabre? <textarea id="crMotivo" rows="3" autofocus placeholder="Ej.: el usuario entregó un comprobante que faltaba"></textarea></label>
    <p class="nota">El motivo y su nombre quedan en la bitácora de la entrega. Cada cambio que haga también se registra.</p>`,
    `<button type="button" class="btn primario" data-cie-modal="reabrir">Reabrir</button>`);
}
async function cieReabrir(c) {
  const motivo = $("crMotivo").value.trim();
  if (motivo.length < 5) return avisar("Escriba el motivo para reabrir la entrega.", "error");
  const { error } = await db.rpc("cie_reabrir", { p_id: c.id, p_motivo: motivo });
  if (error) return fallo(error, "No se pudo reabrir.");
  stfCerrarModal();
  await cieCargar(); ciePintar();
  avisar(`Entrega ${c.numero} reabierta.`);
}

// ---------- Imprimir el documento ----------
function cieImprimirDoc(c) {
  const ls = cieLineasDe(c.id);
  const t = cieTotales(ls);
  const filas = ls.map((l) => {
    const k = cieCalc(l, c);
    return `<tr><td>${escapar(l.orden || "")}</td><td>${escapar(l.servicio || "")}</td><td>${escapar(l.cliente || "")}</td><td>${CIE_TIPOS[l.tipo]}</td>
      <td class="num">${cieDinero(k.rack, l.moneda)}</td><td class="num">${cieDinero(k.neto, l.moneda)}</td><td class="num">${k.iva ? cieDinero(k.iva, l.moneda) : ""}</td><td class="num">${k.ret ? cieDinero(k.ret, l.moneda) : ""}</td><td class="num"><strong>${cieDinero(k.queda, l.moneda)}</strong></td></tr>`;
  }).join("");
  const tot = (m) => t[m].n ? `<tr><th colspan="4">Total ${m === "USD" ? "dólares" : "colones"} · efectivo ${cieDinero(t[m].efectivo, m)} · tarjeta ${cieDinero(t[m].tarjeta, m)}</th>
    <th class="num">${cieDinero(t[m].rack, m)}</th><th class="num">${cieDinero(t[m].neto, m)}</th><th class="num">${cieDinero(t[m].iva, m)}</th><th class="num">${cieDinero(t[m].ret, m)}</th><th class="num">${cieDinero(t[m].queda, m)}</th></tr>` : "";
  stfImprimir(`
    <div class="com-reporte cie-imp">
      <div class="pla-recibo-cab"><div><strong>The House of Tours · Home Vacations CR</strong><br>Entrega de ventas</div><div class="der"><strong>${escapar(c.numero)}</strong><br>${fechaAnio(c.fecha)}</div></div>
      <p><strong>Usuario:</strong> ${escapar(cieNombreVend(c.vendedor_id))} &nbsp;·&nbsp; <strong>Documento:</strong> ${escapar(c.documento || "—")} &nbsp;·&nbsp; <strong>Recibido por:</strong> ${c.recibido_por ? escapar(cieNombreUsuario(c.recibido_por)) + (c.recibido_en ? ` (${fechaHora(c.recibido_en)})` : "") : "—"}${c.estado === "abierto" ? " &nbsp;·&nbsp; <em>Documento abierto (sin cerrar)</em>" : ""}</p>
      ${c.nota ? `<p><strong>Nota:</strong> ${escapar(c.nota)}</p>` : ""}
      <table class="com-recibo-tabla"><thead><tr><th>Orden</th><th>Servicio</th><th>Cliente</th><th>Pago</th><th class="num">Rack</th><th class="num">Neto</th><th class="num">IVA</th><th class="num">Retención</th><th class="num">Queda</th></tr></thead>
        <tbody>${filas}</tbody><tfoot>${tot("USD")}${tot("CRC")}</tfoot></table>
      <div class="pla-firmas grande"><span>Entregado por: ${escapar(cieNombreVend(c.vendedor_id))}</span><span>Recibido por: ${c.recibido_por ? escapar(cieNombreUsuario(c.recibido_por)) : ""}</span></div>
    </div>`, true);
}

// =====================================================
// REPORTE MENSUAL
// =====================================================
// Periodo del reporte: el mes elegido o un rango de días
function cieRango() {
  if (cie.rep.modo === "rango" && cie.rep.desde && cie.rep.hasta) {
    return cie.rep.desde <= cie.rep.hasta ? [cie.rep.desde, cie.rep.hasta] : [cie.rep.hasta, cie.rep.desde];
  }
  const [a, m] = cie.mes.split("-").map(Number);
  return [`${cie.mes}-01`, `${cie.mes}-${String(new Date(a, m, 0).getDate()).padStart(2, "0")}`];
}
const cieFechaTxt = (f, anio = false) => { const [a, m, d] = f.split("-").map(Number); return `${d} ${CIE_MESES[m - 1].slice(0, 3).toLowerCase()}${anio ? " " + a : ""}`; };
function ciePeriodoTxt() {
  if (cie.rep.modo !== "rango") return cieNombreMes(cie.mes).toLowerCase();
  const [d, h] = cieRango();
  if (d === h) return `del ${cieFechaTxt(d, true)}`;
  return `del ${cieFechaTxt(d, d.slice(0, 4) !== h.slice(0, 4))} al ${cieFechaTxt(h, true)}`;
}
function cieTituloRep(conVendedor = true) {
  return `${ciePeriodoTxt()}${cie.rep.tipo ? ` · solo ${CIE_TIPOS[cie.rep.tipo]}` : ""}${conVendedor && cie.vendedor ? ` · ${cieNombreVend(cie.vendedor)}` : ""}`;
}
function cieDatosRep() {
  const [desde, hasta] = cieRango();
  const delPeriodo = cie.cierres.filter((c) => c.fecha >= desde && c.fecha <= hasta && (!cie.vendedor || c.vendedor_id === cie.vendedor));
  const recibidos = delPeriodo.filter((c) => c.estado === "cerrado");
  const ids = new Set(recibidos.map((c) => c.id));
  const lineas = cie.lineas.filter((l) => ids.has(l.cierre_id) && (!cie.rep.tipo || l.tipo === cie.rep.tipo));
  // Con filtro de tipo, solo cuentan los cierres que tienen servicios de ese tipo
  const conLineas = new Set(lineas.map((l) => l.cierre_id));
  const cerrados = cie.rep.tipo ? recibidos.filter((c) => conLineas.has(c.id)) : recibidos;
  const lista = delPeriodo.filter((c) => c.estado !== "cerrado" || cerrados.includes(c));
  return { desde, hasta, delMes: lista, cerrados, pendientes: delPeriodo.filter((c) => c.estado !== "cerrado"), lineas, t: cieTotales(lineas) };
}
const cieLineasRep = (d, id) => d.lineas.filter((l) => l.cierre_id === id);
// Semanas de lunes a domingo dentro del periodo
function cieSemanas(desde, hasta) {
  const sem = [];
  const f = new Date(desde + "T12:00:00"), fin = new Date(hasta + "T12:00:00");
  for (let i = 0; f <= fin && i < 400; i++, f.setDate(f.getDate() + 1)) {
    const txt = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
    if (!sem.length || f.getDay() === 1) sem.push([]);
    sem[sem.length - 1].push(txt);
  }
  return sem;
}
function cieTextoSemana(s) {
  const a = s[0], b = s[s.length - 1];
  if (a === b) return cieFechaTxt(a);
  return a.slice(5, 7) === b.slice(5, 7) ? `${Number(a.slice(8))}–${cieFechaTxt(b)}` : `${cieFechaTxt(a)}–${cieFechaTxt(b)}`;
}
function ciePorVendedor(d) {
  const g = new Map();
  for (const c of d.cerrados) {
    if (!g.has(c.vendedor_id)) g.set(c.vendedor_id, { vendedor_id: c.vendedor_id, cierres: 0, lineas: [] });
    const x = g.get(c.vendedor_id);
    x.cierres++;
    x.lineas.push(...cieLineasRep(d, c.id));
  }
  return [...g.values()].map((x) => ({ ...x, t: cieTotales(x.lineas) }))
    .sort((a, b) => b.t.USD.queda - a.t.USD.queda || b.t.CRC.queda - a.t.CRC.queda);
}
function htmlCieReporte() {
  const d = cieDatosRep();
  const t = d.t;
  const monedas = CIE_MONEDAS.filter((m) => t[m].n);
  const pct = (a, b) => (b ? `${(a / b * 100).toFixed(1).replace(".", ",")} %` : "—");
  const tablaTipos = (m) => {
    const filas = Object.keys(CIE_TIPOS).filter((k) => t.tipos[k]?.[m].n).map((k) => {
      const x = t.tipos[k][m];
      return `<tr><td><span class="stf-chip ${CIE_CHIP[k]}">${CIE_TIPOS[k]}</span></td><td class="num">${x.n}</td><td class="num">${cieDinero(x.rack, m)}</td><td class="num">${x.iva ? cieDinero(x.iva, m) : "—"}</td><td class="num">${x.ret ? cieDinero(x.ret, m) : "—"}</td><td class="num">${cieDinero(x.neto, m)}</td><td class="num"><strong>${cieDinero(x.queda, m)}</strong></td><td class="num">${pct(x.queda, x.rack)}</td></tr>`;
    }).join("");
    return `<h4 class="cie-moneda">${m === "USD" ? "Dólares" : "Colones"}</h4>
      <div class="tabla-scroll"><table class="tabla pla-tabla">
        <thead><tr><th>Tipo de pago</th><th class="num">Servicios</th><th class="num">Rack</th><th class="num">IVA</th><th class="num">Retención</th><th class="num">Neto</th><th class="num">Queda</th><th class="num">% del rack</th></tr></thead>
        <tbody>${filas}</tbody>
        <tfoot><tr><td><strong>Total</strong></td><td class="num">${t[m].n}</td><td class="num">${cieDinero(t[m].rack, m)}</td><td class="num">${cieDinero(t[m].iva, m)}</td><td class="num">${cieDinero(t[m].ret, m)}</td><td class="num">${cieDinero(t[m].neto, m)}</td><td class="num">${cieDinero(t[m].queda, m)}</td><td class="num">${pct(t[m].queda, t[m].rack)}</td></tr></tfoot>
      </table></div>`;
  };
  const semanas = cieSemanas(d.desde, d.hasta);
  const barras = (m) => {
    const datos = semanas.map((s) => {
      const ids = new Set(d.cerrados.filter((c) => s.includes(c.fecha)).map((c) => c.id));
      const x = cieTotales(d.lineas.filter((l) => ids.has(l.cierre_id)))[m];
      return { s, ef: x.efectivo, tj: x.tarjeta };
    });
    const max = Math.max(1, ...datos.flatMap((x) => [x.ef, x.tj]));
    return `<h4 class="cie-moneda">${m === "USD" ? "Dólares" : "Colones"}</h4>` + datos.map((x) => `
      <div class="cie-barra"><span class="cie-sem">${cieTextoSemana(x.s)}</span>
        <div class="cie-barras"><i class="ef" style="width:${x.ef / max * 100}%"></i><i class="tj" style="width:${x.tj / max * 100}%"></i></div>
        <span class="cie-montos">${cieDinero(x.ef, m)}<small>${cieDinero(x.tj, m)}</small></span></div>`).join("");
  };
  const vend = ciePorVendedor(d);
  const filasVend = vend.map((v) => `<tr><td><button type="button" class="enlace" data-cie-accion="filtrar-vend" data-id="${v.vendedor_id || ""}">${escapar(cieNombreVend(v.vendedor_id))}</button></td><td class="num">${v.cierres}</td>
    <td class="num">${ciePar(v.t, "efectivo")}</td><td class="num">${ciePar(v.t, "tarjeta")}</td><td class="num">${ciePar(v.t, "queda")}</td></tr>`).join("");
  const filasCie = d.delMes.slice().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || b.id - a.id).map((c) => {
    const x = cieTotales(c.estado === "cerrado" ? cieLineasRep(d, c.id) : cieLineasDe(c.id).filter((l) => !cie.rep.tipo || l.tipo === cie.rep.tipo));
    return `<tr><td><button type="button" class="enlace" data-cie-accion="abrir" data-id="${c.id}"><strong>${escapar(c.numero)}</strong></button></td><td>${fechaCorta(c.fecha)}</td><td>${escapar(cieNombreVend(c.vendedor_id))}</td><td>${escapar(c.documento || "—")}</td>
      <td class="num">${ciePar(x, "efectivo")}</td><td class="num">${ciePar(x, "tarjeta")}</td><td>${cieChipEstado(c)}</td></tr>`;
  }).join("");
  const vacio = !d.cerrados.length;
  return `
    ${htmlCieSubnav()}
    <div class="pla-nav no-imprimir cie-filtros">
      <label>Periodo <select id="cieRepModo"><option value="mes" ${cie.rep.modo === "mes" ? "selected" : ""}>Mes completo</option><option value="rango" ${cie.rep.modo === "rango" ? "selected" : ""}>Días específicos</option></select></label>
      ${cie.rep.modo === "rango" ? `
      <label>Desde <input type="date" id="cieDesde" value="${d.desde}"></label>
      <label>Hasta <input type="date" id="cieHasta" value="${d.hasta}"></label>
      <span class="stf-pills cie-rapidos"><button type="button" class="stf-pill" data-cie-accion="rapido" data-rango="hoy">Hoy</button><button type="button" class="stf-pill" data-cie-accion="rapido" data-rango="ayer">Ayer</button><button type="button" class="stf-pill" data-cie-accion="rapido" data-rango="semana">Esta semana</button></span>`
      : `<span class="cie-mesnav"><button type="button" class="btn" data-cie-accion="mes" data-paso="-1" aria-label="Mes anterior">‹</button>
      <input type="month" id="cieMes" value="${cie.mes}" aria-label="Mes del reporte">
      <button type="button" class="btn" data-cie-accion="mes" data-paso="1" aria-label="Mes siguiente">›</button></span>`}
      <label>Tipo de pago <select id="cieRepTipo"><option value="">Todos</option>${Object.entries(CIE_TIPOS).map(([k, n]) => `<option value="${k}" ${cie.rep.tipo === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Usuario <select id="cieVendedor"><option value="">Todos</option>${cieOpcionesVendedor(cie.vendedor)}</select></label>
      <span class="com-botones">
        <button type="button" class="btn" data-cie-accion="imprimir-rep" ${vacio ? "disabled" : ""}>Imprimir</button>
        <button type="button" class="btn" data-cie-accion="excel" ${vacio ? "disabled" : ""}>Excel</button>
      </span>
    </div>
    <h3 class="cie-rep-tit">Reporte ${cie.rep.modo === "mes" ? "de " : ""}${escapar(cieTituloRep())}</h3>
    ${d.pendientes.length ? `<p class="cie-aviso">⚠ ${d.pendientes.length} entrega(s) del periodo sin recibir: ${d.pendientes.map((c) => `<button type="button" class="enlace" data-cie-accion="abrir" data-id="${c.id}">${escapar(c.numero)}</button> (${escapar(cieNombreVend(c.vendedor_id))})`).join(", ")}. No se suman hasta que se reciban y cierren.</p>` : ""}
    ${vacio ? `<p class="nota">No hay entregas recibidas ${cie.rep.modo === "mes" ? "en " : ""}${escapar(cieTituloRep(false))}${cie.vendedor ? " para este usuario" : ""}.</p>` : `
    <div class="pla-kpis">
      <div><span>Efectivo recibido</span>${ciePar(t, "efectivo")}</div>
      <div><span>Cobrado con tarjeta</span>${ciePar(t, "tarjeta")}</div>
      <div class="destacado"><span>Queda a la empresa</span>${ciePar(t, "queda")}</div>
      <div><span>Entregas recibidas</span><b>${d.cerrados.length}</b><small>de ${vend.length} usuario(s)</small></div>
    </div>
    <div class="det-seccion sin-margen"><h3>Por tipo de pago</h3>${monedas.map(tablaTipos).join("")}</div>
    <div class="det-seccion sin-margen"><h3>Efectivo y tarjeta por semana</h3>
      <p class="cie-leyenda"><span class="ef"></span> Efectivo (Cash + Cash facturado) <span class="tj"></span> Tarjeta · semanas de lunes a domingo</p>
      ${monedas.map(barras).join("")}</div>
    <div class="det-seccion sin-margen"><h3>Por usuario</h3>
      <div class="tabla-scroll"><table class="tabla pla-tabla">
        <thead><tr><th>Usuario</th><th class="num">Entregas</th><th class="num">Efectivo</th><th class="num">Tarjeta</th><th class="num">Queda</th></tr></thead>
        <tbody>${filasVend}</tbody>
        ${vend.length > 1 ? `<tfoot><tr><td><strong>Total</strong></td><td class="num">${d.cerrados.length}</td><td class="num">${ciePar(t, "efectivo")}</td><td class="num">${ciePar(t, "tarjeta")}</td><td class="num">${ciePar(t, "queda")}</td></tr></tfoot>` : ""}
      </table></div></div>`}
    ${d.delMes.length ? `<div class="det-seccion sin-margen"><h3>Entregas del periodo (${d.delMes.length})</h3>
      <div class="tabla-scroll"><table class="tabla pla-tabla">
        <thead><tr><th>Entrega</th><th>Fecha</th><th>Usuario</th><th>Documento</th><th class="num">Efectivo</th><th class="num">Tarjeta</th><th>Estado</th></tr></thead>
        <tbody>${filasCie}</tbody></table></div></div>` : ""}`;
}

function cieImprimirReporte() {
  const d = cieDatosRep();
  const t = d.t;
  const monedas = CIE_MONEDAS.filter((m) => t[m].n);
  const tipos = (m) => Object.keys(CIE_TIPOS).filter((k) => t.tipos[k]?.[m].n).map((k) => {
    const x = t.tipos[k][m];
    return `<tr><td>${CIE_TIPOS[k]}</td><td class="num">${x.n}</td><td class="num">${cieDinero(x.rack, m)}</td><td class="num">${cieDinero(x.iva, m)}</td><td class="num">${cieDinero(x.ret, m)}</td><td class="num">${cieDinero(x.neto, m)}</td><td class="num">${cieDinero(x.queda, m)}</td></tr>`;
  }).join("") + `<tr><th>Total</th><th class="num">${t[m].n}</th><th class="num">${cieDinero(t[m].rack, m)}</th><th class="num">${cieDinero(t[m].iva, m)}</th><th class="num">${cieDinero(t[m].ret, m)}</th><th class="num">${cieDinero(t[m].neto, m)}</th><th class="num">${cieDinero(t[m].queda, m)}</th></tr>`;
  const par = (x, campo) => monedas.map((m) => cieDinero(x[m][campo], m)).join(" + ");
  const vend = ciePorVendedor(d).map((v) => `<tr><td>${escapar(cieNombreVend(v.vendedor_id))}</td><td class="num">${v.cierres}</td><td class="num">${par(v.t, "efectivo")}</td><td class="num">${par(v.t, "tarjeta")}</td><td class="num">${par(v.t, "queda")}</td></tr>`).join("");
  const lista = d.cerrados.slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.id - b.id).map((c) => {
    const x = cieTotales(cieLineasRep(d, c.id));
    return `<tr><td>${escapar(c.numero)}</td><td>${fechaCorta(c.fecha)}</td><td>${escapar(cieNombreVend(c.vendedor_id))}</td><td>${escapar(c.documento || "")}</td><td class="num">${par(x, "efectivo")}</td><td class="num">${par(x, "tarjeta")}</td><td class="num">${par(x, "queda")}</td></tr>`;
  }).join("");
  stfImprimir(`
    <div class="com-reporte cie-imp">
      <h1>Reporte de entregas · ${escapar(cieTituloRep())}</h1>
      <p>The House of Tours · Home Vacations CR · ${d.cerrados.length} entrega(s) recibidas${d.pendientes.length ? ` · ${d.pendientes.length} sin recibir (no incluidos)` : ""}</p>
      <p><strong>Efectivo recibido:</strong> ${par(t, "efectivo")} &nbsp;·&nbsp; <strong>Tarjeta:</strong> ${par(t, "tarjeta")} &nbsp;·&nbsp; <strong>Queda a la empresa:</strong> ${par(t, "queda")}</p>
      ${monedas.map((m) => `<h2>Por tipo de pago · ${m === "USD" ? "dólares" : "colones"}</h2>
        <table class="com-recibo-tabla"><thead><tr><th>Tipo</th><th class="num">Servicios</th><th class="num">Rack</th><th class="num">IVA</th><th class="num">Retención</th><th class="num">Neto</th><th class="num">Queda</th></tr></thead><tbody>${tipos(m)}</tbody></table>`).join("")}
      <h2>Por usuario</h2>
      <table class="com-recibo-tabla"><thead><tr><th>Usuario</th><th class="num">Entregas</th><th class="num">Efectivo</th><th class="num">Tarjeta</th><th class="num">Queda</th></tr></thead><tbody>${vend}</tbody></table>
      <h2>Entregas recibidas</h2>
      <table class="com-recibo-tabla"><thead><tr><th>Entrega</th><th>Fecha</th><th>Usuario</th><th>Documento</th><th class="num">Efectivo</th><th class="num">Tarjeta</th><th class="num">Queda</th></tr></thead><tbody>${lista}</tbody></table>
    </div>`);
}

async function cieExcel() {
  const d = cieDatosRep();
  const t = d.t;
  const ExcelJS = await stfCargarExcel();
  const wb = new ExcelJS.Workbook();
  const fmt = { USD: '"$"#,##0.00', CRC: '"₡"#,##0' };
  const negrita = (row) => { row.font = { bold: true }; return row; };

  const r = wb.addWorksheet("Resumen");
  r.columns = [{ width: 26 }, { width: 11 }, { width: 15 }, { width: 14 }, { width: 14 }, { width: 15 }, { width: 15 }, { width: 15 }];
  r.addRow([`Reporte de entregas · ${cieTituloRep()}`]).font = { bold: true, size: 14 };
  r.addRow([`${d.cerrados.length} entrega(s) recibidas${d.pendientes.length ? ` · ${d.pendientes.length} sin recibir (no incluidos)` : ""}`]);
  for (const m of CIE_MONEDAS.filter((x) => t[x].n)) {
    r.addRow([]);
    negrita(r.addRow([m === "USD" ? "DÓLARES" : "COLONES"]));
    negrita(r.addRow(["Tipo de pago", "Servicios", "Rack", "IVA", "Retención", "Neto", "Queda", "Efectivo / Tarjeta"]));
    for (const k of Object.keys(CIE_TIPOS)) {
      const x = t.tipos[k]?.[m];
      if (!x?.n) continue;
      const row = r.addRow([CIE_TIPOS[k], x.n, x.rack, x.iva, x.ret, x.neto, x.queda, k === "tc" ? x.tarjeta : x.efectivo]);
      for (let c = 3; c <= 8; c++) row.getCell(c).numFmt = fmt[m];
    }
    const tot = negrita(r.addRow(["Total", t[m].n, t[m].rack, t[m].iva, t[m].ret, t[m].neto, t[m].queda]));
    for (let c = 3; c <= 7; c++) tot.getCell(c).numFmt = fmt[m];
    const ef = r.addRow(["Efectivo recibido", "", t[m].efectivo]); ef.getCell(3).numFmt = fmt[m];
    const tj = r.addRow(["Cobrado con tarjeta", "", t[m].tarjeta]); tj.getCell(3).numFmt = fmt[m];
  }
  r.addRow([]);
  negrita(r.addRow(["POR USUARIO"]));
  negrita(r.addRow(["Usuario", "Entregas", "Efectivo $", "Tarjeta $", "Queda $", "Efectivo ₡", "Tarjeta ₡", "Queda ₡"]));
  for (const v of ciePorVendedor(d)) {
    const row = r.addRow([cieNombreVend(v.vendedor_id), v.cierres, v.t.USD.efectivo, v.t.USD.tarjeta, v.t.USD.queda, v.t.CRC.efectivo, v.t.CRC.tarjeta, v.t.CRC.queda]);
    for (let c = 3; c <= 5; c++) row.getCell(c).numFmt = fmt.USD;
    for (let c = 6; c <= 8; c++) row.getCell(c).numFmt = fmt.CRC;
  }
  r.views = [{ showGridLines: false }];

  const s = wb.addWorksheet("Servicios");
  s.columns = [["Entrega", 13], ["Fecha", 11], ["Usuario", 26], ["Documento", 11], ["Orden", 11], ["Servicio", 32], ["Cliente", 24], ["Pago", 15], ["Moneda", 8], ["Rack", 12], ["IVA", 11], ["Retención", 11], ["Neto", 12], ["Queda", 12]]
    .map(([header, width]) => ({ header, width }));
  s.getRow(1).font = { bold: true };
  for (const c of d.cerrados.slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.id - b.id)) {
    for (const l of cieLineasRep(d, c.id)) {
      const k = cieCalc(l, c);
      const row = s.addRow([c.numero, new Date(c.fecha + "T12:00:00"), cieNombreVend(c.vendedor_id), c.documento || "", l.orden || "", l.servicio || "", l.cliente || "", CIE_TIPOS[l.tipo], l.moneda, k.rack, k.iva, k.ret, k.neto, k.queda]);
      for (let col = 10; col <= 14; col++) row.getCell(col).numFmt = fmt[l.moneda] || fmt.USD;
    }
  }
  s.getColumn(2).numFmt = "dd/mm/yyyy";
  s.views = [{ state: "frozen", ySplit: 1 }];
  s.autoFilter = { from: "A1", to: "N1" };
  stfDescargar(new Blob([await wb.xlsx.writeBuffer()]), `Entregas_${nombreArchivo(cie.rep.modo === "rango" ? `${d.desde}_a_${d.hasta}` : cieNombreMes(cie.mes))}${cie.rep.tipo ? "_" + nombreArchivo(CIE_TIPOS[cie.rep.tipo]) : ""}.xlsx`);
}

// =====================================================
// EVENTOS
// =====================================================
$("staffContenido").addEventListener("click", (e) => {
  if (stf.pestana !== "cierres") return;
  const b = e.target.closest("[data-cie-accion]");
  if (!b) return;
  const c = cieCierre(cie.actual);
  const acciones = {
    "vista": () => { cie.vista = b.dataset.vista; cie.actual = null; ciePintar(); },
    "traer": () => cieTraer(c),
    "nuevo": () => cieFormNuevo(),
    "abrir": async () => { cie.actual = Number(b.dataset.id); await cieCargarBitacora(cie.actual).catch(() => (cie.bitacora = [])); ciePintar(); window.scrollTo(0, 0); },
    "volver": () => { cie.actual = null; ciePintar(); },
    "agregar-linea": () => cieAgregarLinea(c),
    "borrar-linea": () => cieBorrarLinea(b.dataset.id),
    "eliminar": () => cieEliminar(c),
    "cerrar": () => cieFormCerrar(c),
    "reabrir": () => cieFormReabrir(c),
    "imprimir-doc": () => cieImprimirDoc(c),
    "mes": () => {
      const [a, m] = cie.mes.split("-").map(Number);
      const f = new Date(a, m - 1 + Number(b.dataset.paso), 1);
      cie.mes = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}`;
      ciePintar();
    },
    "rapido": () => {
      const f = new Date(), txt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
      if (b.dataset.rango === "ayer") f.setDate(f.getDate() - 1);
      if (b.dataset.rango === "semana") {
        const lunes = new Date(f); lunes.setDate(f.getDate() - ((f.getDay() + 6) % 7));
        cie.rep.desde = txt(lunes); cie.rep.hasta = txt(f);
      } else { cie.rep.desde = txt(f); cie.rep.hasta = txt(f); }
      ciePintar();
    },
    "filtrar-vend": () => { cie.vendedor = b.dataset.id || ""; ciePintar(); },
    "anular-cargo": () => cieAnularCargo(b.dataset.id),
    "imprimir-rep": () => cieImprimirReporte(),
    "excel": () => cieExcel().catch((err) => fallo(err, "No se pudo generar el Excel."))
  };
  if (acciones[b.dataset.cieAccion]) conBoton(b, async () => { await acciones[b.dataset.cieAccion](); });
});
$("staffContenido").addEventListener("change", (e) => {
  if (stf.pestana !== "cierres") return;
  const t = e.target;
  if (t.id === "cieMes") { if (t.value) cie.mes = t.value; return ciePintar(); }
  if (t.id === "cieVendedor") { cie.vendedor = t.value; return ciePintar(); }
  if (t.id === "cieVerCargos") { cie.verCargos = t.value; return ciePintar(); }
  if (t.id === "cieRepTipo") { cie.rep.tipo = t.value; return ciePintar(); }
  if (t.id === "cieRepModo") {
    cie.rep.modo = t.value;
    if (t.value === "rango" && !cie.rep.desde) { const [a, b] = cieRango(); cie.rep.desde = a; cie.rep.hasta = b; }
    return ciePintar();
  }
  if (t.id === "cieDesde" || t.id === "cieHasta") {
    if (t.value) cie.rep[t.id === "cieDesde" ? "desde" : "hasta"] = t.value;
    return ciePintar();
  }
  if (t.dataset.cieLinea) return cieGuardarLinea(t).catch((err) => fallo(err));
  if (t.dataset.cieCab) return cieGuardarCab(t).catch((err) => fallo(err));
});
$("staffContenido").addEventListener("input", (e) => {
  if (stf.pestana !== "cierres") return;
  if (e.target.id === "cieBuscar") {
    cie.buscar = e.target.value;
    clearTimeout(cieAbrir.t);
    cieAbrir.t = setTimeout(() => {
      const pos = e.target.selectionStart;
      ciePintar();
      const nuevo = $("cieBuscar");
      if (nuevo) { nuevo.focus(); try { nuevo.setSelectionRange(pos, pos); } catch (err) { /* sin cursor */ } }
    }, 250);
  }
});
// Enter en la última casilla de un servicio agrega otro
$("staffContenido").addEventListener("keydown", (e) => {
  if (stf.pestana !== "cierres" || e.key !== "Enter" || !e.target.dataset.cieLinea) return;
  e.preventDefault();
  const fila = e.target.closest("[data-cie-fila]");
  const campos = [...fila.querySelectorAll("[data-cie-linea]")];
  const i = campos.indexOf(e.target);
  if (i < campos.length - 1) return campos[i + 1].focus();
  e.target.blur();
  const sig = fila.nextElementSibling?.querySelector("[data-cie-linea]");
  if (sig) sig.focus();
  else { const c = cieCierre(cie.actual); if (c) setTimeout(() => cieAgregarLinea(c), 50); }
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-cie-modal]");
  if (!b || $("staffModal").hidden) return;
  const c = cieCierre(cie.actual);
  const acciones = {
    "crear": () => cieCrear(),
    "cerrar": () => cieCerrar(c),
    "reabrir": () => cieReabrir(c)
  };
  if (acciones[b.dataset.cieModal]) conBoton(b, async () => { await acciones[b.dataset.cieModal](); });
});
// Nueva entrega: muestra cuántos cobros pendientes tiene el usuario elegido
document.addEventListener("change", (e) => {
  if (e.target.id !== "cnPersona" || !$("cnPend")) return;
  const n = ciePendientesDe(e.target.value);
  $("cnPend").textContent = e.target.value ? (n ? `(${n} cobro(s))` : "(no tiene pendientes)") : "";
});
