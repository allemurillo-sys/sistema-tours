// =====================================================
// STAFF › CAJAS (solo administradores · permiso «cajas»)  · 19-dic-2026
//  · Historial de apertura y cierre de la caja de cada usuario: fondo, cobros del
//    turno, lo ya entregado en Entregas, conteo, sobrantes o faltantes, lo que
//    entregó al cerrar, lo que quedó, tiquetes, avisos, justificaciones y bitácora.
//  · Es un proceso aparte de Entregas: no entra en los reportes de ventas.
//  · Cada cierre de caja tiene su consecutivo CC-AA-00001.
// (usa utilidades de panel.js, staff.js y caja.js)
// =====================================================

const cjh = {
  cargado: false,
  cajas: [],
  actual: null,      // id de la caja abierta en detalle
  det: null,         // { pagos, entregas: Map(pago_id → CI), bitacora, totales }
  mes: "",
  usuario: ""
};
const cjhVe = () => typeof puede === "function" && puede("cajas");
const cjhCaja = (id) => cjh.cajas.find((k) => k.id === Number(id));
const cjhMesDe = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const cjhN = (x) => Number(x) || 0;

async function cjhAbrir(recargar = false) {
  if (!cjhVe()) { $("staffContenido").innerHTML = ""; return; }
  if (!cjh.mes) cjh.mes = cjhMesDe(Date.now());
  if (recargar || !cjh.cargado) {
    if (!cjh.cargado) $("staffContenido").innerHTML = `<p class="nota">Cargando cajas…</p>`;
    try {
      await cjhCargar();
      if (cjh.actual) await cjhCargarDetalle(cjh.actual);
    } catch (error) {
      $("staffContenido").innerHTML = "";
      return fallo(error, "No se pudieron cargar las cajas.");
    }
  }
  cjhPintar();
}

async function cjhCargar() {
  const { data, error } = await db.from("cajas").select("*").order("id", { ascending: false }).limit(2000);
  if (error) throw error;
  cjh.cajas = data;
  cjh.cargado = true;
  if (cjh.actual && !cjhCaja(cjh.actual)) cjh.actual = null;
}

async function cjhCargarDetalle(id) {
  const k = cjhCaja(id);
  const [p, b, t] = await Promise.all([
    db.from("pagos").select("*, recibos(numero), cotizaciones(numero, nombre, apellido)").eq("caja_id", id).order("id"),
    db.from("caja_bitacora").select("*").eq("caja_id", id).order("en").order("id"),
    k?.estado === "abierta" ? db.rpc("caja_totales", { p_caja: id }) : Promise.resolve({ data: null })
  ]);
  if (p.error) throw p.error;
  const ids = p.data.map((x) => x.id);
  const e = ids.length ? await db.from("cie_pagos").select("pago_id, cie_cierres(id, numero)").in("pago_id", ids) : { data: [] };
  cjh.det = {
    pagos: p.data,
    entregas: new Map((e.data || []).map((x) => [x.pago_id, x.cie_cierres])),
    bitacora: b.error ? [] : b.data,
    totales: t.data || null
  };
}

function cjhPintar() {
  const k = cjhCaja(cjh.actual);
  if (k && cjh.det) return stfRedibujar(htmlCjhDetalle(k), `caja-${k.id}`);
  stfRedibujar(htmlCjhLista(), "cajas-lista");
}

// ---------- Lista ----------
function cjhDif(k) {
  if (k.estado === "abierta") return `<span class="stf-chip ok">Abierta</span>`;
  const u = cjhN(k.dif_usd), c = cjhN(k.dif_crc);
  return u || c ? `<span class="cj-dif">${c ? cjSigno("CRC", c) : ""}${c && u ? "<br>" : ""}${u ? cjSigno("USD", u) : ""}</span>` : `<span class="cj-ok">✔ Cuadra</span>`;
}
const cjhPar = (crc, usd) => (crc == null && usd == null ? "—" : `${cajaCRC(crc)}<br>${cajaUSD(usd)}`);

function cjhFiltradas() {
  return cjh.cajas.filter((k) => (!cjh.usuario || k.usuario_id === cjh.usuario) && (k.estado === "abierta" || cjhMesDe(k.abierta_en) === cjh.mes));
}

function htmlCjhLista() {
  const lista = cjhFiltradas();
  const usuarios = [...new Set(cjh.cajas.map((k) => k.usuario_id))].map((id) => [id, nombrePerfil(id) || "—"]).sort((a, b) => a[1].localeCompare(b[1], "es"));
  const cerradas = lista.filter((k) => k.estado === "cerrada");
  const conDif = cerradas.filter((k) => cjhN(k.dif_usd) || cjhN(k.dif_crc));
  const suma = (campo) => cerradas.reduce((s, k) => s + cjhN(k[campo]), 0);
  const conAviso = lista.filter((k) => k.aviso_apertura || k.nota_queda || cjhN(k.sin_entregar)).length;
  const filas = lista.map((k) => {
    const notas = [
      k.aviso_apertura ? `⚠ Apertura: ${escapar(k.aviso_apertura)}` : "",
      k.nota_apertura ? `Justificación apertura: ${escapar(k.nota_apertura)}` : "",
      k.nota ? `Nota del conteo: ${escapar(k.nota)}` : "",
      k.nota_queda ? `Fondo: ${escapar(k.nota_queda)}` : "",
      cjhN(k.sin_entregar) ? `⚠ Cerró con ${k.sin_entregar} cobro(s) sin entregar` : "",
      k.tiq_nota ? `Tiquetes de más: ${escapar(k.tiq_nota)}` : "",
      k.estado === "cerrada" && k.tiq_cierre === 0 ? `🔔 Cerró sin tiquetes: pedir a la jefatura` : ""
    ].filter(Boolean);
    return `<tr>
      <td><button type="button" class="enlace" data-cjh-accion="abrir" data-id="${k.id}"><strong>${escapar(k.numero)}</strong></button>${k.numero_cierre ? `<br><small>${escapar(k.numero_cierre)}</small>` : ""}</td>
      <td>${escapar(nombrePerfil(k.usuario_id))}</td>
      <td>${escapar(fechaHora(k.abierta_en))}<br><small>${cajaCRC(k.fondo_crc)} · ${cajaUSD(k.fondo_usd)}</small></td>
      <td>${k.cerrada_en ? escapar(fechaHora(k.cerrada_en)) : "—"}${k.entregada_a ? `<br><small>Recibe: ${escapar(nombrePerfil(k.entregada_a))}</small>` : ""}</td>
      <td class="num">${k.estado === "cerrada" ? cjhPar(k.entregado_crc ?? 0, k.entregado_usd ?? 0) : "—"}</td>
      <td class="num">${k.esperado_crc != null ? cjhPar(k.esperado_crc, k.esperado_usd) : "—"}</td>
      <td class="num">${k.conteo_crc != null ? cjhPar(k.conteo_crc, k.conteo_usd) : "—"}</td>
      <td class="num">${cjhDif(k)}</td>
      <td class="num">${k.entrega_crc != null ? cjhPar(k.entrega_crc, k.entrega_usd) : "—"}</td>
      <td class="num">${k.queda_crc != null ? cjhPar(k.queda_crc, k.queda_usd) : "—"}</td>
      <td class="num">${k.tiq_apertura != null ? k.tiq_apertura : "—"} → ${k.tiq_cierre != null ? k.tiq_cierre : "—"}${k.tiq_vendidos != null ? `<br><small>${k.tiq_vendidos} vendido(s)</small>` : ""}</td>
      <td class="cjh-notas">${notas.length ? notas.map((x) => `<div>${x}</div>`).join("") : `<span class="nota">—</span>`}</td>
    </tr>`;
  }).join("");
  const kpiDif = (campo, mon) => { const v = suma(campo); return v ? `<span class="${v < 0 ? "cj-dif" : "cj-ok"}">${cjSigno(mon, mon === "CRC" ? Math.round(v) : cjR2(v))}</span>` : "0"; };
  return `
    <p class="nota">Apertura y cierre de la caja de cada usuario (trazabilidad del dinero). Las ventas se registran aparte, en Entregas. Las cajas abiertas siempre aparecen.</p>
    <div class="pla-nav no-imprimir cie-filtros">
      <label>Mes <input type="month" id="cjhMes" value="${cjh.mes}"></label>
      <label>Usuario <select id="cjhUsuario"><option value="">Todos</option>${usuarios.map(([id, n]) => `<option value="${id}"${cjh.usuario === id ? " selected" : ""}>${escapar(n)}</option>`).join("")}</select></label>
      <span class="com-botones"><button type="button" class="btn" data-cjh-accion="actualizar">Actualizar</button></span>
    </div>
    <div class="pla-kpis">
      <div><span>Cajas del periodo</span><b>${lista.length}</b><small>${lista.length - cerradas.length} abierta(s)</small></div>
      <div><span>Cierres con diferencia</span><b>${conDif.length}</b><small>de ${cerradas.length} cerrada(s)</small></div>
      <div><span>Diferencia neta en colones</span><b>${kpiDif("dif_crc", "CRC")}</b><small>sobrantes (+) y faltantes (−)</small></div>
      <div><span>Diferencia neta en dólares</span><b>${kpiDif("dif_usd", "USD")}</b><small>${conAviso} caja(s) con avisos</small></div>
    </div>
    <div class="det-seccion sin-margen">
      <div class="tabla-scroll"><table class="tabla pla-tabla cjh-tabla">
        <thead><tr><th>Caja · cierre</th><th>Usuario</th><th>Apertura · fondo</th><th>Cierre</th><th class="num">Entregado en Entregas</th><th class="num">Debe haber</th><th class="num">Conteo</th><th class="num">Diferencia</th><th class="num">Entregó al cerrar</th><th class="num">Quedó</th><th class="num">Tiquetes</th><th>Avisos y justificaciones</th></tr></thead>
        <tbody>${filas || `<tr><td colspan="12" class="nota">No hay cajas en este periodo.</td></tr>`}</tbody>
      </table></div>
    </div>`;
}

// ---------- Detalle ----------
function cjhChipsDen(det, mon) {
  const filas = Object.entries(det?.[mon] || {}).map(([d, c]) => [Number(d), Number(c)]).filter(([, c]) => c > 0).sort((a, b) => b[0] - a[0]);
  return filas.length ? filas.map(([d, c]) => `<span class="cj-chip">${c} × ${cjEtq(mon, d)}</span>`).join("") : `<span class="nota">—</span>`;
}
function cjhBloqueDen(titulo, det) {
  if (!det) return "";
  return `<div class="cjh-den"><span class="mn-l">${titulo}</span>
    <div><small>Colones</small><div class="cj-chips">${cjhChipsDen(det, "CRC")}</div></div>
    <div><small>Dólares</small><div class="cj-chips">${cjhChipsDen(det, "USD")}</div></div></div>`;
}
// Valores del cierre: guardados si la caja está cerrada; en vivo si sigue abierta
function cjhCuentas(k) {
  const p = cjh.det.pagos.filter((x) => !x.anulado_en);
  const ef = (mon, campo, monCampo, soloEnt) => p.filter((x) => x.metodo === "Efectivo" && x[monCampo] === mon && (!soloEnt || cjh.det.entregas.has(x.id))).reduce((s, x) => s + cjhN(x[campo]), 0);
  const c = {};
  for (const m of ["USD", "CRC"]) {
    const cobrado = ef(m, "recibido", "moneda"), vuelto = ef(m, "vuelto", "vuelto_moneda");
    const entregado = k.estado === "cerrada" ? cjhN(m === "USD" ? k.entregado_usd : k.entregado_crc) : ef(m, "recibido", "moneda", true) - ef(m, "vuelto", "vuelto_moneda", true);
    const tiq = cjhN(m === "USD" ? k.tiq_cobro_usd : k.tiq_cobro_crc);
    const fondo = cjhN(m === "USD" ? k.fondo_usd : k.fondo_crc);
    c[m] = { fondo, cobrado, vuelto, entregado, tiq,
      esperado: k.estado === "cerrada" ? cjhN(m === "USD" ? k.esperado_usd : k.esperado_crc) : fondo + cobrado - vuelto - entregado + tiq };
  }
  const otros = (met) => p.filter((x) => x.metodo === met).reduce((s, x) => s + cjhN(x.monto), 0);
  c.tarjeta = otros("Tarjeta"); c.transferencia = otros("Transferencia"); c.sinpe = otros("SINPE Móvil");
  c.sinEntregar = p.filter((x) => !cjh.det.entregas.has(x.id)).length;
  return c;
}

function htmlCjhDetalle(k) {
  const d = cjh.det, c = cjhCuentas(k);
  const fmt = (m, v) => (m === "USD" ? cajaUSD(v) : cajaCRC(v));
  const otros = k.otros_valores || [];
  const filasPagos = d.pagos.map((p) => {
    const ent = d.entregas.get(p.id);
    return `<tr class="${p.anulado_en ? "cj-anulado" : ""}">
      <td>${escapar(p.recibos?.numero || "")}</td>
      <td>${new Date(p.creado_en).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" })}</td>
      <td>${escapar(p.cotizaciones?.numero || "")}<br><small>${escapar(`${p.cotizaciones?.nombre ?? ""} ${p.cotizaciones?.apellido ?? ""}`)}</small></td>
      <td>${escapar(p.metodo)}${p.metodo === "Efectivo" ? " " + p.moneda : ""}${p.anulado_en ? " · ANULADO" : ""}</td>
      <td class="num">${p.metodo === "Efectivo" && p.moneda === "CRC" ? cajaCRC(p.recibido) : cajaUSD(p.recibido ?? p.monto)}</td>
      <td class="num">${cjhN(p.vuelto) ? (p.vuelto_moneda === "CRC" ? cajaCRC(p.vuelto) : cajaUSD(p.vuelto)) : "—"}</td>
      <td>${p.anulado_en ? "" : ent ? `<strong>${escapar(ent.numero)}</strong>` : `<span class="cj-pend">Sin entregar</span>`}</td>
    </tr>`;
  }).join("");
  const filaMon = (m) => {
    const x = c[m];
    const conteo = k.estado === "cerrada" ? (m === "USD" ? k.conteo_usd : k.conteo_crc) : null;
    const dif = k.estado === "cerrada" ? cjhN(m === "USD" ? k.dif_usd : k.dif_crc) : null;
    return `<tr><td><strong>Efectivo ${m}</strong></td><td class="num">${fmt(m, x.fondo)}</td><td class="num">${fmt(m, x.cobrado)}</td><td class="num">${x.vuelto ? "−" + fmt(m, x.vuelto) : "—"}</td>
      <td class="num">${x.entregado ? "−" + fmt(m, x.entregado) : "—"}</td><td class="num">${x.tiq ? fmt(m, x.tiq) : "—"}</td>
      <td class="num"><strong>${fmt(m, x.esperado)}</strong></td><td class="num">${conteo != null ? fmt(m, conteo) : "—"}</td>
      <td class="num">${dif == null ? "—" : dif ? `<span class="cj-dif">${cjSigno(m, dif)}</span>` : `<span class="cj-ok">✔ 0</span>`}</td></tr>`;
  };
  const accion = (a) => ({ abierta: "Apertura", cerrada: "Cierre", aviso: "Aviso", traslado: "Traslado" }[a] || a);
  const bit = d.bitacora.map((b) => `<li class="${b.accion === "aviso" ? "cie-reabierto" : ""}"><span>${fechaHora(b.en)}${b.usuario ? ` · <strong>${escapar(nombrePerfil(b.usuario) || "—")}</strong>` : ""} · ${accion(b.accion)}</span>${b.detalle ? `<p>${escapar(b.detalle)}</p>` : ""}</li>`).join("");
  return `
    <div class="pla-nav no-imprimir">
      <button type="button" class="stf-pill" data-cjh-accion="volver">← Cajas</button>
      <h3 class="com-titulo">Caja ${escapar(k.numero)}${k.numero_cierre ? ` · cierre ${escapar(k.numero_cierre)}` : ""}</h3>
      ${k.estado === "abierta" ? `<span class="stf-chip ok">Abierta</span>` : `<span class="stf-chip gris">Cerrada</span>`}
      <span class="com-botones"><button type="button" class="btn" data-cjh-accion="imprimir">Imprimir</button></span>
    </div>
    <div class="det-seccion sin-margen">
      <div class="pla-kpis">
        <div><span>Usuario</span><b>${escapar(nombrePerfil(k.usuario_id))}</b></div>
        <div><span>Apertura</span><b>${escapar(fechaHora(k.abierta_en))}</b><small>Fondo ${cajaCRC(k.fondo_crc)} · ${cajaUSD(k.fondo_usd)}</small></div>
        <div><span>Cierre</span><b>${k.cerrada_en ? escapar(fechaHora(k.cerrada_en)) : "—"}</b>${k.entregada_a ? `<small>Recibe: ${escapar(nombrePerfil(k.entregada_a))}</small>` : ""}</div>
        <div class="destacado"><span>Diferencia del conteo</span><b>${cjhDif(k)}</b></div>
      </div>
    </div>
    <div class="det-seccion sin-margen">
      <h3>Apertura</h3>
      ${cjhBloqueDen("Fondo por denominación", k.fondo_detalle)}
      <p class="nota">Tiquetes al abrir: ${k.tiq_apertura ?? "—"}${cjhN(k.tiq_rec_apertura) ? ` (+${k.tiq_rec_apertura} recibidos)` : ""}${k.confirmo_conteo ? " · confirmó que contó el efectivo" : ""}</p>
      ${otros.length ? `<span class="mn-l">Otros valores en caja</span><ul class="cj-otros-lista">${otros.map((o) => `<li>${escapar(o.tipo)} · ${escapar(o.descripcion)} · <strong>${o.moneda === "CRC" ? cajaCRC(o.monto) : cajaUSD(o.monto)}</strong></li>`).join("")}</ul>` : ""}
      ${k.aviso_apertura ? `<p class="cie-aviso">⚠ ${escapar(k.aviso_apertura)}${k.nota_apertura ? `<br>Justificación: ${escapar(k.nota_apertura)}` : ""}</p>` : ""}
    </div>
    <div class="det-seccion sin-margen">
      <h3>Cobros del turno (${d.pagos.length})</h3>
      ${d.pagos.length ? `<div class="tabla-scroll"><table class="tabla pla-tabla cjh-tabla">
        <thead><tr><th>Recibo</th><th>Hora</th><th>Reserva</th><th>Método</th><th class="num">Recibido</th><th class="num">Vuelto</th><th>Entrega</th></tr></thead>
        <tbody>${filasPagos}</tbody></table></div>` : `<p class="nota">No hubo cobros del sistema en este turno.</p>`}
      ${c.sinEntregar && k.estado === "abierta" ? `<p class="nota">${c.sinEntregar} cobro(s) todavía sin entregar.</p>` : ""}
    </div>
    <div class="det-seccion sin-margen">
      <h3>${k.estado === "cerrada" ? "Cierre de caja" : "Estado actual (en vivo)"}</h3>
      <div class="tabla-scroll"><table class="tabla pla-tabla cjh-tabla">
        <thead><tr><th></th><th class="num">Fondo</th><th class="num">Cobrado</th><th class="num">Vueltos</th><th class="num">Ya entregado en Entregas</th><th class="num">Tiquetes</th><th class="num">Debe haber</th><th class="num">Conteo</th><th class="num">Diferencia</th></tr></thead>
        <tbody>${filaMon("USD")}${filaMon("CRC")}
          <tr><td>Tarjeta</td><td></td><td class="num">${cajaUSD(c.tarjeta)}</td><td colspan="6" class="nota">Según el cierre del datáfono</td></tr>
          <tr><td>Transferencia</td><td></td><td class="num">${cajaUSD(c.transferencia)}</td><td colspan="6" class="nota">Según los comprobantes</td></tr>
          <tr><td>SINPE Móvil</td><td></td><td class="num">${cajaUSD(c.sinpe)}</td><td colspan="6" class="nota">Según los comprobantes</td></tr>
        </tbody></table></div>
      ${k.nota ? `<p><strong>Nota del conteo:</strong> ${escapar(k.nota)}</p>` : ""}
      ${k.estado === "cerrada" ? `
        ${cjhBloqueDen("Conteo por denominación", k.conteo_detalle)}
        <div class="pla-kpis">
          <div><span>Entregó al cerrar</span><b>${k.entrega_crc != null ? `${cajaCRC(k.entrega_crc)} · ${cajaUSD(k.entrega_usd)}` : "—"}</b></div>
          <div><span>Quedó en caja</span><b>${k.queda_crc != null ? `${cajaCRC(k.queda_crc)} · ${cajaUSD(k.queda_usd)}` : "—"}</b>${k.nota_queda ? `<small>${escapar(k.nota_queda)}</small>` : ""}</div>
          <div><span>Tiquetes</span><b>${k.tiq_apertura ?? "—"} → ${k.tiq_cierre ?? "—"}</b><small>${k.tiq_vendidos != null ? `${k.tiq_vendidos} vendido(s)` : ""}${cjhN(k.tiq_rec_turno) ? ` · ${k.tiq_rec_turno} recibidos` : ""}${k.tiq_nota ? `<br>Justificación: ${escapar(k.tiq_nota)}` : ""}${k.tiq_cierre === 0 ? "<br>Sin tiquetes: pedir a la jefatura" : ""}</small></div>
          <div><span>Cobros sin entregar al cerrar</span><b>${cjhN(k.sin_entregar)}</b></div>
        </div>
        ${cjhBloqueDen("Quedó por denominación", k.queda_detalle)}` : ""}
    </div>
    <div class="det-seccion sin-margen">
      <h3>Bitácora</h3>
      <ul class="cie-bitacora">${bit || `<li class="nota">Sin movimientos.</li>`}</ul>
    </div>`;
}

function cjhImprimir(k) {
  const d = cjh.det, c = cjhCuentas(k);
  const fmt = (m, v) => (m === "USD" ? cajaUSD(v) : cajaCRC(v));
  const fila = (m) => `<tr><td>Efectivo ${m}</td><td class="num">${fmt(m, c[m].fondo)}</td><td class="num">${fmt(m, c[m].cobrado)}</td><td class="num">${fmt(m, c[m].vuelto)}</td><td class="num">${fmt(m, c[m].entregado)}</td><td class="num">${fmt(m, c[m].tiq)}</td><td class="num"><strong>${fmt(m, c[m].esperado)}</strong></td>
    <td class="num">${k.estado === "cerrada" ? fmt(m, m === "USD" ? k.conteo_usd : k.conteo_crc) : "—"}</td><td class="num">${k.estado === "cerrada" ? cjSigno(m, cjhN(m === "USD" ? k.dif_usd : k.dif_crc)) || "0" : "—"}</td></tr>`;
  const pagos = d.pagos.map((p) => `<tr><td>${escapar(p.recibos?.numero || "")}</td><td>${escapar(p.cotizaciones?.numero || "")}</td><td>${escapar(p.metodo)}${p.anulado_en ? " · ANULADO" : ""}</td><td class="num">${p.metodo === "Efectivo" && p.moneda === "CRC" ? cajaCRC(p.recibido) : cajaUSD(p.recibido ?? p.monto)}</td><td>${p.anulado_en ? "" : escapar(d.entregas.get(p.id)?.numero || "Sin entregar")}</td></tr>`).join("");
  stfImprimir(`
    <div class="com-reporte cie-imp">
      <div class="pla-recibo-cab"><div><strong>The House of Tours · Home Vacations CR</strong><br>Apertura y cierre de caja</div><div class="der"><strong>${escapar(k.numero)}</strong>${k.numero_cierre ? `<br>Cierre ${escapar(k.numero_cierre)}` : ""}</div></div>
      <p><strong>Usuario:</strong> ${escapar(nombrePerfil(k.usuario_id))} &nbsp;·&nbsp; <strong>Apertura:</strong> ${escapar(fechaHora(k.abierta_en))} &nbsp;·&nbsp; <strong>Cierre:</strong> ${k.cerrada_en ? escapar(fechaHora(k.cerrada_en)) : "abierta"}${k.entregada_a ? ` &nbsp;·&nbsp; <strong>Recibe:</strong> ${escapar(nombrePerfil(k.entregada_a))}` : ""}</p>
      ${k.aviso_apertura ? `<p><strong>Aviso de apertura:</strong> ${escapar(k.aviso_apertura)}${k.nota_apertura ? ` · Justificación: ${escapar(k.nota_apertura)}` : ""}</p>` : ""}
      <table class="com-recibo-tabla"><thead><tr><th></th><th class="num">Fondo</th><th class="num">Cobrado</th><th class="num">Vueltos</th><th class="num">Entregado en Entregas</th><th class="num">Tiquetes</th><th class="num">Debe haber</th><th class="num">Conteo</th><th class="num">Diferencia</th></tr></thead>
        <tbody>${fila("USD")}${fila("CRC")}</tbody></table>
      <p>Tarjeta ${cajaUSD(c.tarjeta)} · Transferencia ${cajaUSD(c.transferencia)} · SINPE ${cajaUSD(c.sinpe)}</p>
      ${k.estado === "cerrada" ? `<p><strong>Entregó al cerrar:</strong> ${cajaCRC(k.entrega_crc)} · ${cajaUSD(k.entrega_usd)} &nbsp;·&nbsp; <strong>Quedó en caja:</strong> ${cajaCRC(k.queda_crc)} · ${cajaUSD(k.queda_usd)} &nbsp;·&nbsp; <strong>Tiquetes:</strong> ${k.tiq_apertura ?? "—"} → ${k.tiq_cierre ?? "—"}</p>` : ""}
      ${k.nota ? `<p><strong>Nota del conteo:</strong> ${escapar(k.nota)}</p>` : ""}
      ${k.nota_queda ? `<p><strong>Justificación del fondo:</strong> ${escapar(k.nota_queda)}</p>` : ""}
      ${pagos ? `<h2>Cobros del turno</h2><table class="com-recibo-tabla"><thead><tr><th>Recibo</th><th>Reserva</th><th>Método</th><th class="num">Monto</th><th>Entrega</th></tr></thead><tbody>${pagos}</tbody></table>` : ""}
      ${d.bitacora.length ? `<h2>Bitácora</h2><ul>${d.bitacora.map((b) => `<li>${fechaHora(b.en)} · ${escapar(b.detalle || b.accion)}</li>`).join("")}</ul>` : ""}
      <div class="pla-firmas grande"><span>Entrega: ${escapar(nombrePerfil(k.usuario_id))}</span><span>Recibe: ${k.entregada_a ? escapar(nombrePerfil(k.entregada_a)) : ""}</span></div>
    </div>`, true);
}

// ---------- Eventos ----------
$("staffContenido").addEventListener("click", (e) => {
  if (stf.pestana !== "cajas") return;
  const b = e.target.closest("[data-cjh-accion]");
  if (!b) return;
  const acciones = {
    "abrir": async () => { cjh.actual = Number(b.dataset.id); await cjhCargarDetalle(cjh.actual); cjhPintar(); window.scrollTo(0, 0); },
    "volver": () => { cjh.actual = null; cjh.det = null; cjhPintar(); },
    "actualizar": async () => { await cjhCargar(); cjhPintar(); },
    "imprimir": () => { const k = cjhCaja(cjh.actual); if (k) cjhImprimir(k); }
  };
  if (acciones[b.dataset.cjhAccion]) conBoton(b, async () => { await acciones[b.dataset.cjhAccion](); });
});
$("staffContenido").addEventListener("change", (e) => {
  if (stf.pestana !== "cajas") return;
  const t = e.target;
  if (t.id === "cjhMes") { if (t.value) cjh.mes = t.value; return cjhPintar(); }
  if (t.id === "cjhUsuario") { cjh.usuario = t.value; return cjhPintar(); }
});
