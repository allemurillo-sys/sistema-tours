// =====================================================
// STAFF › MIS COMISIONES (vista del vendedor)
//  · Solo usuarios de Operaciones (permiso «mis_comisiones», activo para todo el rol)
//    + ficha de Staff vinculada al usuario.
//  · Solo SUS ventas del mes pendiente = el último mes cerrado
//    (se ve desde que se cierra hasta que se cierra el mes siguiente).
//  · Solo lectura. Sin costo, IVA, ganancia ni utilidad de la empresa.
//  · Los datos vienen de la función segura com_mi_reporte(): el vendedor
//    no tiene acceso directo a las tablas de comisiones.
// (usa utilidades de panel.js, staff.js y comisiones.js)
// =====================================================

const mc = { datos: null, filtro: "todas" };
const mcVe = () => app.yo?.rol === "operaciones" && app.permisos.has("mis_comisiones");   // solo Operaciones

async function mcAbrir(recargar = false) {
  if (!mcVe()) { $("staffContenido").innerHTML = ""; return; }
  if (recargar || !mc.datos) {
    $("staffContenido").innerHTML = `<p class="nota">Cargando sus comisiones…</p>`;
    const { data, error } = await db.rpc("com_mi_reporte");
    if (error) { $("staffContenido").innerHTML = ""; return fallo(error, "No se pudieron cargar sus comisiones."); }
    mc.datos = mcPreparar(data);
  }
  stfRedibujar(htmlMisComisiones(), `miscomisiones-${mc.filtro}`);
}

// Convierte la respuesta en el mismo formato que usa el reporte del administrador
function mcPreparar(d) {
  if (!d || d.estado !== "ok") return d || { estado: "sin_permiso" };
  const ventas = d.ventas.map((v) => ({ ...v, total_rack: n2(v.total_rack), com_vendedor: n2(v.com_vendedor), pax: n2(v.pax) }));
  const t = comTotales(ventas);
  const g = { persona_id: d.persona_id, texto: d.nombre, ventas, t };
  // Mismo código que ve el administrador: si otro vendedor del mes tiene las mismas iniciales se agrega el número de ficha
  const ini0 = comIniciales(d.nombre);
  const ini = (d.iniciales || []).filter((x) => x === ini0).length > 1 ? `${ini0}${d.persona_id}` : ini0;
  const cod = comCodigos(comPrefijoMes(d.mes), ini, g);
  const pago = (forma) => d.pagos.find((p) => p.forma === forma) || null;
  const cargos = (forma) => d.cargos.filter((x) => x.forma === forma).reduce((s, x) => s + n2(x.monto), 0);
  const mt = comCalcMontos(t, cargos("efectivo"), cargos("deposito"), pago("efectivo"), pago("deposito"), true);
  return { ...d, ventas, t, g, cod, mt, pEf: pago("efectivo"), pDep: pago("deposito") };
}

function htmlMisComisiones() {
  const d = mc.datos;
  const aviso = (titulo, texto) => `<div class="det-seccion sin-margen mc-vacio"><h3>${titulo}</h3><p class="nota">${texto}</p></div>`;
  if (d.estado === "sin_permiso") return aviso("Sin acceso", "Su usuario no tiene el permiso para ver comisiones. Hable con administración.");
  if (d.estado === "sin_ficha") return aviso("Usuario sin ficha de Staff", "Su usuario no está vinculado a una ficha de Staff. Avise a administración para que lo vincule.");
  if (d.estado === "sin_mes") return aviso("No hay un reporte pendiente", "Todavía no hay un mes de comisiones cerrado. Cuando administración cierre el mes, aquí verá sus ventas y su comisión.");

  const m = d.mes, { t, cod, mt } = d;
  const validas = d.ventas.filter((v) => v.estado === "valida");
  const nEf = validas.filter((v) => v.forma === "efectivo").length, nDep = validas.filter((v) => v.forma === "deposito").length;
  const pagado = d.pEf || !(mt.efectivo > 0.004), pagadoDep = d.pDep || !(mt.deposito > 0.004);
  const estadoMes = pagado && pagadoDep ? `<span class="stf-chip ok">Pagado</span>` : `<span class="stf-chip alerta">Pendiente de pago</span>`;
  const estado = (p, monto) => p ? `<span class="stf-chip ok">✓ Pagado ${fechaCorta(p.fecha)} · ${usd(p.monto)}</span>` : monto > 0.004 ? `<span class="stf-chip alerta">○ Pendiente</span>` : `<span class="stf-chip gris">Nada que pagar</span>`;
  const lista = d.ventas.filter((v) => mc.filtro === "todas" || (v.estado === "valida" && v.forma === mc.filtro));
  const idCorto = (v) => (cod.linea.get(v.id) || "").split("-").slice(-2).join("-");
  const filas = lista.map((v) => `
    <tr class="${v.estado !== "valida" ? "inactivo" : ""}">
      <td>${v.fecha ? fechaCorta(v.fecha) : "—"}</td>
      <td>${escapar(v.orden || "")}</td>
      <td>${escapar(v.actividad || "")}<small>${escapar(v.proveedor || "")}</small></td>
      <td>${escapar(v.cliente || "")}</td>
      <td>${v.estado === "valida" && v.tipo ? comChipTipo(v.tipo) : `<span class="stf-chip gris">No se paga</span>`}</td>
      <td class="num">${horasTxt(v.pax)}</td>
      <td class="num">${usd(v.total_rack)}</td>
      <td class="num"><strong>${v.estado === "valida" ? usd(v.com_vendedor) : "—"}</strong></td>
      <td><span class="com-cod">${idCorto(v)}</span></td>
    </tr>`).join("");
  const filtro = (k, txt) => `<button type="button" class="stf-pill ${mc.filtro === k ? "on" : ""}" aria-pressed="${mc.filtro === k}" data-mc-accion="filtro" data-filtro="${k}">${txt}</button>`;
  const cargos = d.cargos.length ? `
    <div class="det-seccion sin-margen com-revisar">
      <h3>Cargos por cancelaciones rebajados este mes</h3>
      <ul class="pla-lista">${d.cargos.map((x) => `<li>${escapar(x.reserva || "")} · ${escapar(x.motivo || "")}: <strong>−${usd(x.monto)}</strong> del ${x.forma === "deposito" ? "depósito" : "efectivo"}</li>`).join("")}</ul>
    </div>` : "";

  return `
    <div class="pla-nav">
      <h3 class="com-titulo">Mis comisiones · ${comNombreMes(m)}</h3> ${estadoMes}
      <span class="com-botones"><button type="button" class="btn" data-mc-accion="imprimir">Imprimir</button></span>
    </div>
    <p class="nota">${escapar(d.nombre)} · Mes cerrado el ${fechaAnio(String(m.cerrado_en).slice(0, 10))} · Solo se muestran sus ventas de este mes.</p>
    <div class="pla-kpis">
      <div><span>Mis ventas del mes</span><b>${usd(t.ventas)}</b><small>${t.filas} venta${t.filas === 1 ? "" : "s"}</small></div>
      <div class="destacado"><span>Mi comisión total</span><b>${usd(t.vendedor)}</b><small>${m.parametros?.vendedor ?? 20} % de la ganancia de cada venta</small></div>
    </div>
    <div class="com-pago-dos mc-pagos">
      <div class="com-pago ef">
        <span class="com-pago-tit">💵 En efectivo</span>
        <b>${usd(mt.efectivo)}</b>
        <small class="com-cod">${cod.ef}</small>
        ${mt.cEf ? `<small>Menos cargos por cancelaciones ${usd(mt.cEf)}</small>` : ""}
        ${mt.traslado ? `<span class="com-traslado">↘ ${usd(mt.traslado)} pasan a su depósito <small class="com-cod">${cod.tr}</small></span>` : ""}
        ${estado(d.pEf, mt.efectivo)}
      </div>
      <div class="com-pago dep">
        <span class="com-pago-tit">🏦 Por depósito</span>
        <b>${usd(mt.deposito)}</b>
        ${comDesgloseDep(t, cod.dep)}
        ${mt.cDep ? `<small>Menos cargos por cancelaciones ${usd(mt.cDep)}</small>` : ""}
        ${mt.traslado ? `<span class="com-traslado">＋ ${usd(mt.traslado)} del efectivo <small class="com-cod">${cod.tr}</small></span>` : ""}
        ${estado(d.pDep, mt.deposito)}
        ${d.pDep && (d.pDep.banco || d.pDep.referencia) ? `<small>${escapar(d.pDep.banco || "")}${d.pDep.referencia ? ` · Comprobante ${escapar(d.pDep.referencia)}` : ""}</small>` : ""}
      </div>
    </div>
    ${cargos}
    <div class="det-seccion sin-margen">
      <div class="stf-fila-tit">
        <h3>Mis ventas</h3>
        <div class="stf-chips">${filtro("todas", `Todas (${d.ventas.length})`)}${filtro("efectivo", `💵 Efectivo (${nEf})`)}${filtro("deposito", `🏦 Depósito (${nDep})`)}</div>
      </div>
      <div class="tabla-scroll"><table class="tabla pla-tabla com-ventas">
        <thead><tr><th>Fecha</th><th>Orden</th><th>Actividad</th><th>Cliente</th><th>Tipo</th><th class="num">Pax</th><th class="num">Total</th><th class="num">Comisión</th><th>ID</th></tr></thead>
        <tbody>${filas || `<tr><td colspan="9" class="nota">No tiene ventas en este grupo.</td></tr>`}</tbody>
        ${mc.filtro === "todas" && d.ventas.length ? `<tfoot><tr><th colspan="6">Total del mes</th><td class="num">${usd(t.ventas)}</td><td class="num">${usd(t.vendedor)}</td><td></td></tr></tfoot>` : ""}
      </table></div>
      <p class="nota">Solo lectura. Si una venta no aparece o tiene un dato incorrecto, avise a administración.</p>
    </div>
    <div class="det-seccion sin-margen mc-vacio">
      <h3>Meses anteriores</h3>
      <p class="nota">No disponibles. Solo se muestra el reporte del mes pendiente de pago.</p>
    </div>`;
}

function mcImprimir() {
  const d = mc.datos;
  if (d?.estado !== "ok") return;
  const { t, cod, mt } = d;
  const filas = d.ventas.filter((v) => v.estado === "valida").map((v) => `<tr><td>${v.fecha ? fechaCorta(v.fecha) : ""}</td><td>${escapar(v.orden || "")}</td><td>${escapar(v.actividad || "")}</td><td>${escapar(v.cliente || "")}</td><td>${COM_TIPOS[v.tipo] || ""}</td><td>${cod.linea.get(v.id) || ""}</td><td class="num">${usd(v.total_rack)}</td><td class="num">${usd(v.com_vendedor)}</td></tr>`).join("");
  stfImprimir(`
    <div class="com-reporte">
      <h1>Mis comisiones · ${comNombreMes(d.mes)}</h1>
      <p>The House of Tours · Home Vacations CR · ${escapar(d.nombre)}</p>
      <table class="com-recibo-tabla"><thead><tr><th>Fecha</th><th>Orden</th><th>Actividad</th><th>Cliente</th><th>Tipo</th><th>Identificador</th><th class="num">Total</th><th class="num">Comisión</th></tr></thead>
        <tbody>${filas}</tbody>
        <tfoot><tr><th colspan="6">Total</th><th class="num">${usd(t.ventas)}</th><th class="num">${usd(t.vendedor)}</th></tr></tfoot></table>
      <p>En efectivo: <strong>${usd(mt.efectivo)}</strong> (${cod.ef}) · Por depósito: <strong>${usd(mt.deposito)}</strong> (${cod.dep}: TC ${usd(t.tc)} + CF ${usd(t.cf)}${mt.traslado ? ` + ${usd(mt.traslado)} trasladados del efectivo, ${cod.tr}` : ""})${mt.cEf + mt.cDep ? ` · Cargos por cancelaciones: −${usd(mt.cEf + mt.cDep)}` : ""}</p>
    </div>`);
}

$("staffContenido").addEventListener("click", (e) => {
  if (stf.pestana !== "miscomisiones") return;
  const b = e.target.closest("[data-mc-accion]");
  if (!b) return;
  if (b.dataset.mcAccion === "filtro") { mc.filtro = b.dataset.filtro; return mcAbrir(); }
  if (b.dataset.mcAccion === "imprimir") return mcImprimir();
});
