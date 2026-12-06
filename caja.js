// =====================================================
// CAJA POR TURNO (rediseño de la reserva manual, etapa 3)
// · Cada usuario abre su caja con un fondo en USD y CRC; sin caja abierta no se cobra en efectivo.
// · Los cobros del turno (efectivo, tarjeta, transferencia, SINPE) quedan ligados a su caja.
// · Al cerrar: conteo físico, diferencia (nota obligatoria si no cuadra), a quién se entrega,
//   y se crea solo el documento en Personal y horarios › Cierres (CI-AA-00001).
// (usa utilidades de panel.js)
// =====================================================

const caja = { actual: null, pagos: [], totales: null };

async function cargarCaja() {
  if (!app.yo || !puede("registrar_pagos")) { caja.actual = null; return pintarMenuCaja(); }
  const { data, error } = await db.from("cajas").select("*").eq("usuario_id", app.yo.id).eq("estado", "abierta").maybeSingle();
  caja.actual = error ? null : data;
  pintarMenuCaja();
}

function pintarMenuCaja() {
  const b = $("btnMenuCaja");
  if (!b) return;
  b.hidden = !(app.yo && puede("registrar_pagos"));
  $("cajaMenuEstado").hidden = !caja.actual;
}

const cajaUSD = (n) => dinero(n);
const cajaCRC = (n) => "₡" + Math.round(Number(n) || 0).toLocaleString("es-CR");

async function cargarMovimientosCaja() {
  caja.pagos = []; caja.totales = null;
  if (!caja.actual) return;
  const [p, t] = await Promise.all([
    db.from("pagos").select("*, recibos(numero), cotizaciones(numero, nombre, apellido)").eq("caja_id", caja.actual.id).order("id"),
    db.rpc("caja_totales", { p_caja: caja.actual.id })
  ]);
  caja.pagos = p.error ? [] : p.data;
  caja.totales = t.error ? null : t.data;
}

function htmlAperturaCaja() {
  return `
    <section class="mn-card">
      <div class="mn-card-cab"><h3>Apertura del turno</h3><span class="nota">Sin caja abierta no se cobra en efectivo</span></div>
      <div class="cj-g">
        <label class="mn-l">Fondo inicial USD<input id="cjFondoUsd" type="number" min="0" step="0.01" value="0"></label>
        <label class="mn-l">Fondo inicial CRC<input id="cjFondoCrc" type="number" min="0" step="1" value="0"></label>
        <label class="mn-l">Abre<input value="${escapar(app.yo.nombre)} · ${escapar(fechaHora(new Date().toISOString()))}" readonly class="mn-ro"></label>
        <button type="button" class="btn primario" data-caja="abrir">Abrir caja</button>
      </div>
    </section>`;
}

function htmlTurnoCaja() {
  const k = caja.actual, t = caja.totales || {};
  const n = (x) => Number(x) || 0;
  const espUsd = n(k.fondo_usd) + n(t.usd_recibido) - n(t.usd_vuelto);
  const espCrc = n(k.fondo_crc) + n(t.crc_recibido) - n(t.crc_vuelto);
  const admins = app.perfiles.filter((p) => p.rol === "administrador" && p.activo !== false).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const filas = caja.pagos.map((p) => `
    <tr class="${p.anulado_en ? "cj-anulado" : ""}">
      <td>${escapar(p.recibos?.numero || "")}</td>
      <td>${new Date(p.creado_en).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" })}</td>
      <td>${escapar(p.cotizaciones?.numero || "")}<br><small>${escapar(`${p.cotizaciones?.nombre ?? ""} ${p.cotizaciones?.apellido ?? ""}`)}</small></td>
      <td>${escapar(p.metodo)}${p.metodo === "Efectivo" ? " " + p.moneda : ""}${p.anulado_en ? " · ANULADO" : ""}</td>
      <td class="num">${p.metodo === "Efectivo" && p.moneda === "CRC" ? cajaCRC(p.recibido) : cajaUSD(p.recibido ?? p.monto)}</td>
      <td class="num">${Number(p.vuelto) ? (p.vuelto_moneda === "CRC" ? cajaCRC(p.vuelto) : cajaUSD(p.vuelto)) : "—"}</td>
      <td>${escapar(p.referencia || "")}</td>
    </tr>`).join("");
  return `
    <section class="mn-card">
      <div class="mn-card-cab"><h3>Movimientos del turno</h3><span class="nota">${caja.pagos.length} ${caja.pagos.length === 1 ? "pago" : "pagos"}</span></div>
      ${caja.pagos.length ? `<div class="tabla-scroll"><table class="tabla cj-tabla">
        <thead><tr><th>Recibo</th><th>Hora</th><th>Reserva</th><th>Método</th><th class="num">Recibido</th><th class="num">Vuelto</th><th>Ref.</th></tr></thead>
        <tbody>${filas}</tbody></table></div>` : `<p class="nota">Todavía no hay cobros en este turno.</p>`}
    </section>

    <section class="mn-card">
      <div class="mn-card-cab"><h3>Cierre del turno</h3><span class="nota">Se agrega a Cierres (administración)</span></div>
      <div class="tabla-scroll"><table class="tabla cj-tabla">
        <thead><tr><th></th><th class="num">Fondo</th><th class="num">Cobrado</th><th class="num">Vueltos</th><th class="num">Debe haber</th><th class="num">Conteo físico</th><th class="num">Diferencia</th></tr></thead>
        <tbody>
          <tr><td><strong>Efectivo USD</strong></td><td class="num">${cajaUSD(k.fondo_usd)}</td><td class="num">${cajaUSD(t.usd_recibido)}</td><td class="num">${cajaUSD(t.usd_vuelto)}</td>
            <td class="num"><strong>${cajaUSD(espUsd)}</strong></td><td class="num"><input id="cjConteoUsd" type="number" min="0" step="0.01" data-esperado="${espUsd}" placeholder="0.00"></td><td class="num" id="cjDifUsd">—</td></tr>
          <tr><td><strong>Efectivo CRC</strong></td><td class="num">${cajaCRC(k.fondo_crc)}</td><td class="num">${cajaCRC(t.crc_recibido)}</td><td class="num">${cajaCRC(t.crc_vuelto)}</td>
            <td class="num"><strong>${cajaCRC(espCrc)}</strong></td><td class="num"><input id="cjConteoCrc" type="number" min="0" step="1" data-esperado="${espCrc}" placeholder="0"></td><td class="num" id="cjDifCrc">—</td></tr>
          <tr><td>Tarjeta</td><td></td><td class="num">${cajaUSD(t.tarjeta)}</td><td></td><td class="nota" colspan="3">Según el cierre del datáfono</td></tr>
          <tr><td>Transferencia</td><td></td><td class="num">${cajaUSD(t.transferencia)}</td><td></td><td class="nota" colspan="3">Según los comprobantes</td></tr>
          <tr><td>SINPE Móvil</td><td></td><td class="num">${cajaUSD(t.sinpe)}</td><td></td><td class="nota" colspan="3">Según los comprobantes</td></tr>
        </tbody></table></div>
      <div class="cj-g">
        <label class="mn-l cj-nota">Nota <span id="cjNotaReq" hidden>(obligatoria: hay diferencia)</span><input id="cjNota" placeholder="Explica cualquier diferencia"></label>
        <label class="mn-l">Entrega a<select id="cjEntrega"><option value="">Elige el administrador</option>${admins.map((a) => `<option value="${a.id}">${escapar(a.nombre)}</option>`).join("")}</select></label>
        <button type="button" class="btn primario" data-caja="cerrar">Cerrar caja y entregar</button>
      </div>
    </section>`;
}

function htmlCaja() {
  const k = caja.actual;
  return `
    <div class="mn">
      <div class="mn-cab">
        <h2 id="cajaTitulo" tabindex="-1">Caja · ${escapar(app.yo.nombre)}${k ? ` · ${escapar(k.numero)}` : ""}</h2>
        <span class="sec-botones">${k ? `<span class="rv-chip ok">Abierta desde ${escapar(fechaHora(k.abierta_en))}</span>` : `<span class="rv-chip neutro">Cerrada</span>`}
          <button type="button" class="btn chico" data-caja="salir">Cerrar ventana</button></span>
      </div>
      ${k ? htmlTurnoCaja() : htmlAperturaCaja()}
    </div>`;
}

async function abrirVentanaCaja() {
  await cargarCaja();
  await cargarMovimientosCaja();
  $("cajaContenido").innerHTML = htmlCaja();
  $("caja").hidden = false;
  document.body.classList.add("detalle-abierto");
  $("cajaTitulo").focus();
}

function cerrarVentanaCaja() {
  $("caja").hidden = true;
  $("cajaContenido").innerHTML = "";
  if ($("detalle").hidden && $("manual").hidden) document.body.classList.remove("detalle-abierto");
}

function refrescarDiferencias() {
  let hay = false;
  [["cjConteoUsd", "cjDifUsd", cajaUSD], ["cjConteoCrc", "cjDifCrc", cajaCRC]].forEach(([inp, out, fmt]) => {
    const el = $(inp);
    if (!el) return;
    if (el.value === "") { $(out).textContent = "—"; $(out).className = "num"; return; }
    const dif = Math.round(((parseFloat(el.value) || 0) - Number(el.dataset.esperado)) * 100) / 100;
    if (Math.abs(dif) > 0.004) hay = true;
    $(out).textContent = (dif > 0 ? "+" : "") + fmt(dif).replace("$-", "-$").replace("₡-", "-₡");
    $(out).className = `num ${Math.abs(dif) > 0.004 ? "cj-dif" : "cj-ok"}`;
  });
  if ($("cjNotaReq")) $("cjNotaReq").hidden = !hay;
}

$("btnMenuCaja")?.addEventListener("click", abrirVentanaCaja);
$("caja").addEventListener("click", async (e) => {
  if (e.target === $("caja")) return cerrarVentanaCaja();
  const b = e.target.closest("[data-caja]");
  if (!b) return;
  if (b.dataset.caja === "salir") return cerrarVentanaCaja();
  if (b.dataset.caja === "abrir") {
    await conBoton(b, async () => {
      const { data, error } = await db.rpc("abrir_caja", { p_fondo_usd: parseFloat($("cjFondoUsd").value) || 0, p_fondo_crc: parseFloat($("cjFondoCrc").value) || 0 });
      if (error) return fallo(error, "No se pudo abrir la caja.");
      avisar(`Caja ${data.numero} abierta.`);
      await abrirVentanaCaja();
      if (app.actual && typeof pintarDetalle === "function" && !$("detalle").hidden) pintarDetalle();
    });
  }
  if (b.dataset.caja === "cerrar") {
    if ($("cjConteoUsd").value === "" || $("cjConteoCrc").value === "") return avisar("Escribe el conteo físico en dólares y en colones (0 si no hay).", "error");
    if (!$("cjEntrega").value) return avisar("Elige el administrador que recibe la caja.", "error");
    if (!$("cjNotaReq").hidden && !$("cjNota").value.trim()) { $("cjNota").focus(); return avisar("Hay diferencia: escribe una nota que la explique.", "error"); }
    if (!confirm("¿Cerrar la caja y entregarla? Se creará el documento en Cierres y ya no podrás cobrar en efectivo hasta abrir otra.")) return;
    await conBoton(b, async () => {
      const { data, error } = await db.rpc("cerrar_caja", {
        p_caja: caja.actual.id, p_conteo_usd: parseFloat($("cjConteoUsd").value) || 0, p_conteo_crc: parseFloat($("cjConteoCrc").value) || 0,
        p_nota: $("cjNota").value.trim() || null, p_entrega: $("cjEntrega").value });
      if (error) return fallo(error, "No se pudo cerrar la caja.");
      avisar(`Caja cerrada · documento ${data.cierre} enviado a Cierres.`);
      await abrirVentanaCaja();
      if (app.actual && !$("detalle").hidden) pintarDetalle();
    });
  }
});
$("caja").addEventListener("input", (e) => { if (["cjConteoUsd", "cjConteoCrc"].includes(e.target.id)) refrescarDiferencias(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("caja").hidden) { e.stopImmediatePropagation(); cerrarVentanaCaja(); } }, true);
document.addEventListener("datos-actualizados", cargarCaja);
document.addEventListener("tablero-actualizado", () => { if (!caja.actual && app.yo) cargarCaja(); });
if (app.yo) cargarCaja();
