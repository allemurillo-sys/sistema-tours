// =====================================================
// CAJA POR TURNO (rediseño de la reserva manual, etapa 3)
// · Cada usuario abre su caja con un fondo en USD y CRC; sin caja abierta no se cobra en efectivo.
// · Los cobros del turno (efectivo, tarjeta, transferencia, SINPE) quedan ligados a su caja.
// · Al cerrar: conteo físico, diferencia (nota obligatoria si no cuadra), a quién se entrega,
//   y se crea solo el documento en Personal y horarios › Cierres (CI-AA-00001).
// (usa utilidades de panel.js)
// =====================================================

const caja = { actual: null, pagos: [], totales: null, ap: null };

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

// ---------- Apertura por denominación (11-dic-2026) ----------
const CJ_DEN = {
  CRC: { titulo: "Colones (₡)", corto: "colones", billetes: [50000, 20000, 10000, 5000, 2000, 1000], monedas: [500, 100, 50, 25, 10, 5] },
  USD: { titulo: "Dólares ($)", corto: "dólares", billetes: [100, 50, 20, 10, 5, 2, 1], monedas: [0.25, 0.1, 0.05, 0.01] }
};
const CJ_TIPOS = ["Factura pendiente de entregar", "Vale o adelanto", "Otro documento con valor"];
const cjEtq = (mon, v) => mon === "CRC" ? cajaCRC(v) : v >= 1 ? `$${v}` : `${Math.round(v * 100)}¢`;
const cjFmt = (mon, n) => mon === "CRC" ? cajaCRC(n) : cajaUSD(n);
const cjTotal = (mon) => Object.entries(caja.ap.det[mon] || {}).reduce((s, [d, c]) => s + Number(d) * (Number(c) || 0), 0);
const cjRed = (mon, n) => mon === "CRC" ? Math.round(n) : Math.round(n * 100) / 100;

// Precarga: la distribución de su apertura anterior
async function prepararApertura() {
  caja.ap = { det: { CRC: {}, USD: {} }, otros: [], prev: null };
  const { data } = await db.from("cajas").select("numero, fondo_detalle").eq("usuario_id", app.yo.id)
    .not("fondo_detalle", "is", null).order("id", { ascending: false }).limit(1).maybeSingle();
  if (data?.fondo_detalle) {
    ["CRC", "USD"].forEach((m) => Object.entries(data.fondo_detalle[m] || {}).forEach(([d, c]) => { caja.ap.det[m][String(Number(d))] = Number(c) || 0; }));
    caja.ap.prev = data.numero;
  }
}

function htmlTablaDen(mon) {
  const c = CJ_DEN[mon];
  const fila = (v, tipo) => {
    const cant = caja.ap.det[mon][String(v)] || 0;
    return `<label class="cj-den-fila"><span class="cj-den-etq">${cjEtq(mon, v)}</span>
      <input type="number" min="0" step="1" inputmode="numeric" value="${cant || ""}" placeholder="0" data-den="${v}" data-mon="${mon}" aria-label="Cantidad de ${tipo} de ${cjEtq(mon, v)}">
      <span class="cj-den-sub${cant ? "" : " cero"}" id="cjSub-${mon}-${String(v).replace(".", "_")}">${cjFmt(mon, cant * v)}</span></label>`;
  };
  return `<div class="cj-den-caja">
    <div class="cj-den-cab"><strong>${c.titulo}</strong><span>Cantidad</span></div>
    <div class="cj-den-grupo">Billetes</div>${c.billetes.map((v) => fila(v, "billetes")).join("")}
    <div class="cj-den-grupo">Monedas</div>${c.monedas.map((v) => fila(v, "monedas")).join("")}
    <div class="cj-den-total"><strong>Total ${c.corto}</strong><strong id="cjTot-${mon}">${cjFmt(mon, cjTotal(mon))}</strong></div>
  </div>`;
}

function htmlOtrosValores() {
  const o = caja.ap.otros;
  const sum = (m) => o.filter((x) => x.moneda === m).reduce((s, x) => s + (Number(x.monto) || 0), 0);
  return `${o.length ? `<div class="cj-otro cj-otro-cab"><span>Tipo</span><span>Descripción / referencia</span><span>Moneda</span><span>Monto</span><span></span></div>` : `<p class="nota">Sin otros valores. Agréguelos solo si los tiene en caja.</p>`}
    ${o.map((x, i) => `<div class="cj-otro">
      <select data-otro="${i}" data-campo="tipo" aria-label="Tipo de valor">${CJ_TIPOS.map((t) => `<option${t === x.tipo ? " selected" : ""}>${t}</option>`).join("")}</select>
      <input data-otro="${i}" data-campo="descripcion" value="${escapar(x.descripcion)}" placeholder="N.º de factura, a nombre de quién…" aria-label="Descripción o referencia">
      <select data-otro="${i}" data-campo="moneda" aria-label="Moneda"><option value="CRC"${x.moneda === "CRC" ? " selected" : ""}>₡ CRC</option><option value="USD"${x.moneda === "USD" ? " selected" : ""}>$ USD</option></select>
      <input data-otro="${i}" data-campo="monto" type="number" min="0" step="0.01" value="${x.monto ?? ""}" placeholder="0" aria-label="Monto">
      <button type="button" class="cj-quitar" data-caja="quitar-otro" data-i="${i}" aria-label="Quitar este valor">×</button>
    </div>`).join("")}
    <div class="cj-otros-pie"><button type="button" class="btn chico" data-caja="agregar-otro">+ Agregar valor</button>
      ${o.length ? `<span class="nota">Total otros valores: <strong>${cajaCRC(sum("CRC"))}</strong> · <strong>${cajaUSD(sum("USD"))}</strong></span>` : ""}</div>`;
}

function htmlAperturaCaja() {
  return `
    <section class="mn-card">
      <div class="mn-card-cab"><h3>Apertura del turno · fondo en efectivo</h3>
        <span class="nota">${caja.ap.prev ? `Precargado con la distribución de su apertura anterior (${escapar(caja.ap.prev)}). Corrija solo lo que cambió.` : "Escriba la cantidad de billetes y monedas de cada denominación."}</span></div>
      <div class="cj-den">${htmlTablaDen("CRC")}${htmlTablaDen("USD")}</div>
    </section>
    <section class="mn-card">
      <div class="mn-card-cab"><h3>Otros valores en caja</h3><span class="nota">No se suman al efectivo</span></div>
      <div id="cjOtros">${htmlOtrosValores()}</div>
    </section>
    <section class="mn-card cj-abrir">
      <label class="mn-l">Abre<input value="${escapar(app.yo.nombre)} · ${escapar(fechaHora(new Date().toISOString()))}" readonly class="mn-ro"></label>
      <div class="mn-l">Fondo en efectivo<strong class="cj-fondo" id="cjFondoTotal">${cajaCRC(cjTotal("CRC"))} · ${cajaUSD(cjTotal("USD"))}</strong></div>
      <button type="button" class="btn primario" data-caja="abrir">Abrir caja</button>
    </section>`;
}

function refrescarTotalesApertura(mon, den) {
  if (den != null) {
    const cant = caja.ap.det[mon][String(den)] || 0;
    const el = $(`cjSub-${mon}-${String(den).replace(".", "_")}`);
    if (el) { el.textContent = cjFmt(mon, cant * den); el.classList.toggle("cero", !cant); }
  }
  $(`cjTot-${mon}`).textContent = cjFmt(mon, cjTotal(mon));
  $("cjFondoTotal").textContent = `${cajaCRC(cjTotal("CRC"))} · ${cajaUSD(cjTotal("USD"))}`;
}

// Detalle de la apertura (se ve durante el turno)
function htmlDetalleApertura(k) {
  const det = k.fondo_detalle;
  const otros = k.otros_valores || [];
  if (!det && !otros.length && !k.aviso_apertura) return "";
  const lista = (mon) => {
    const filas = Object.entries(det?.[mon] || {}).map(([d, c]) => [Number(d), Number(c)]).filter(([, c]) => c > 0).sort((a, b) => b[0] - a[0]);
    return filas.length ? filas.map(([d, c]) => `<span class="cj-chip">${c} × ${cjEtq(mon, d)}</span>`).join("") : `<span class="nota">—</span>`;
  };
  return `
    <section class="mn-card">
      <details><summary><strong>Apertura</strong> · fondo ${cajaCRC(k.fondo_crc)} · ${cajaUSD(k.fondo_usd)}${otros.length ? ` · ${otros.length} ${otros.length === 1 ? "otro valor" : "otros valores"}` : ""}</summary>
        <div class="cj-ap-det">
          ${det ? `<div><span class="mn-l">Colones</span><div class="cj-chips">${lista("CRC")}</div></div>
          <div><span class="mn-l">Dólares</span><div class="cj-chips">${lista("USD")}</div></div>` : ""}
          ${otros.length ? `<div><span class="mn-l">Otros valores en caja</span><ul class="cj-otros-lista">${otros.map((o) => `<li>${escapar(o.tipo)} · ${escapar(o.descripcion)} · <strong>${o.moneda === "CRC" ? cajaCRC(o.monto) : cajaUSD(o.monto)}</strong></li>`).join("")}</ul></div>` : ""}
        </div>
      </details>
      ${k.aviso_apertura ? `<p class="nota cj-aviso">⚠ ${escapar(k.aviso_apertura)}</p>` : ""}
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
  return `${htmlDetalleApertura(k)}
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
  if (!caja.actual) await prepararApertura();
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
  if (b.dataset.caja === "agregar-otro") {
    caja.ap.otros.push({ tipo: CJ_TIPOS[0], descripcion: "", moneda: "CRC", monto: "" });
    $("cjOtros").innerHTML = htmlOtrosValores();
    return $("cjOtros").querySelector(`[data-otro="${caja.ap.otros.length - 1}"][data-campo="descripcion"]`)?.focus();
  }
  if (b.dataset.caja === "quitar-otro") { caja.ap.otros.splice(Number(b.dataset.i), 1); $("cjOtros").innerHTML = htmlOtrosValores(); return; }
  if (b.dataset.caja === "abrir") {
    await conBoton(b, async () => {
      const otros = caja.ap.otros.map((x) => ({ ...x, descripcion: (x.descripcion || "").trim(), monto: Number(x.monto) || 0 }));
      const mal = otros.findIndex((x) => !x.descripcion || x.monto <= 0);
      if (mal >= 0) {
        $("cjOtros").querySelector(`[data-otro="${mal}"][data-campo="${otros[mal].descripcion ? "monto" : "descripcion"}"]`)?.focus();
        return avisar("En otros valores, cada fila necesita descripción y un monto mayor que cero (o quítela).", "error");
      }
      if (!cjTotal("CRC") && !cjTotal("USD") && !confirm("El fondo en efectivo está en cero. ¿Abrir la caja así?")) return;
      const det = { CRC: {}, USD: {} };
      ["CRC", "USD"].forEach((m) => Object.entries(caja.ap.det[m]).forEach(([d, c]) => { if (c > 0) det[m][d] = c; }));
      const { data, error } = await db.rpc("abrir_caja_detalle", { p_detalle: det, p_otros: otros });
      if (error) return fallo(error, "No se pudo abrir la caja.");
      avisar(data.aviso ? `Caja ${data.numero} abierta. Aviso: ${data.aviso}` : `Caja ${data.numero} abierta.`, data.aviso ? "error" : "ok");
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
$("caja").addEventListener("input", (e) => {
  const t = e.target;
  if (["cjConteoUsd", "cjConteoCrc"].includes(t.id)) return refrescarDiferencias();
  if (t.dataset.den && caja.ap) {
    const n = Math.max(0, Math.floor(Number(t.value) || 0));
    caja.ap.det[t.dataset.mon][String(Number(t.dataset.den))] = n;
    return refrescarTotalesApertura(t.dataset.mon, Number(t.dataset.den));
  }
  if (t.dataset.otro != null && caja.ap) {
    const x = caja.ap.otros[Number(t.dataset.otro)];
    if (!x) return;
    x[t.dataset.campo] = t.value;
    if (t.dataset.campo === "monto" || t.dataset.campo === "moneda") {
      const pie = $("cjOtros").querySelector(".cj-otros-pie .nota");
      const sum = (m) => caja.ap.otros.filter((o) => o.moneda === m).reduce((s, o) => s + (Number(o.monto) || 0), 0);
      if (pie) pie.innerHTML = `Total otros valores: <strong>${cajaCRC(sum("CRC"))}</strong> · <strong>${cajaUSD(sum("USD"))}</strong>`;
    }
  }
});
$("caja").addEventListener("change", (e) => { if (e.target.dataset.otro != null && e.target.tagName === "SELECT") e.target.dispatchEvent(new Event("input", { bubbles: true })); });
// Enter en una cantidad pasa a la siguiente
$("caja").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.dataset.den) return;
  e.preventDefault();
  const todos = [...$("caja").querySelectorAll("input[data-den]")];
  todos[todos.indexOf(e.target) + 1]?.focus();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("caja").hidden) { e.stopImmediatePropagation(); cerrarVentanaCaja(); } }, true);
document.addEventListener("datos-actualizados", cargarCaja);
document.addEventListener("tablero-actualizado", () => { if (!caja.actual && app.yo) cargarCaja(); });
if (app.yo) cargarCaja();
