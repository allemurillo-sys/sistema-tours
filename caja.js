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

// ---------- Denominaciones (apertura, conteo del cierre y lo que queda) ----------
// 18-dic-2026: precarga del cierre anterior, confirmación de conteo, fondo fijo,
// tiquetes La Catarata, y cierre por denominación con "queda en caja" y "a entregar".
const CJ_DEN = {
  CRC: { titulo: "Colones (₡)", corto: "colones", billetes: [50000, 20000, 10000, 5000, 2000, 1000], monedas: [500, 100, 50, 25, 10, 5] },
  USD: { titulo: "Dólares ($)", corto: "dólares", billetes: [100, 50, 20, 10, 5, 2, 1], monedas: [0.25, 0.1, 0.05, 0.01] }
};
const CJ_CFG_BASE = { fondo: { CRC: 75000, USD: 100 }, tiquete: { nombre: "Tiquetes La Catarata", valor: 14.4, max: 10 } };
const CJ_TIPOS = ["Factura pendiente de entregar", "Vale o adelanto", "Otro documento con valor"];
const cjEtq = (mon, v) => mon === "CRC" ? cajaCRC(v) : v >= 1 ? `$${v}` : `${Math.round(v * 100)}¢`;
const cjFmt = (mon, n) => mon === "CRC" ? cajaCRC(n) : cajaUSD(n);
const cjR2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cjRed = (mon, n) => mon === "CRC" ? Math.round(n) : cjR2(n);
const cjVacio = () => ({ CRC: {}, USD: {} });
const cjCopia = (det) => { const r = cjVacio(); ["CRC", "USD"].forEach((m) => Object.entries(det?.[m] || {}).forEach(([d, c]) => { r[m][String(Number(d))] = Number(c) || 0; })); return r; };
const cjTotal = (g, mon) => cjRed(mon, Object.entries(caja.den[g]?.det[mon] || {}).reduce((s, [d, c]) => s + Number(d) * (Number(c) || 0), 0));
const cjLimpio = (det) => { const r = cjVacio(); ["CRC", "USD"].forEach((m) => Object.entries(det[m]).forEach(([d, c]) => { if (c > 0) r[m][d] = c; })); return r; };
const cjEntero = (id) => { const v = $(id)?.value; return v === "" || v == null ? null : Math.max(0, Math.floor(Number(v) || 0)); };
const cjNum = (id) => Math.max(0, Number($(id)?.value) || 0);
// "+₡1 000" / "-$5.00"
const cjSigno = (mon, n) => (n > 0 ? "+" : n < 0 ? "-" : "") + cjFmt(mon, Math.abs(n));
const cjSobraFalta = (crc, usd) => {
  const p = [];
  if (crc) p.push(`${crc > 0 ? "sobran" : "faltan"} ${cajaCRC(Math.abs(crc))}`);
  if (usd) p.push(`${usd > 0 ? "sobran" : "faltan"} ${cajaUSD(Math.abs(usd))}`);
  return p.join(" y ");
};

// caja.den[g] = { det, orig } · g: "ap" (apertura), "conteo" y "queda" (cierre)
caja.den = {};
caja.cfg = CJ_CFG_BASE;

function htmlTablaDen(g, mon) {
  const c = CJ_DEN[mon], st = caja.den[g];
  const fila = (v, tipo) => {
    const cant = st.det[mon][String(v)] || 0;
    const o = st.orig ? (st.orig[mon][String(v)] || 0) : null;
    const cls = o == null ? "" : cant === o ? "cj-pre" : "cj-cambio";
    return `<label class="cj-den-fila"><span class="cj-den-etq">${cjEtq(mon, v)}</span>
      <input type="number" min="0" step="1" inputmode="numeric" class="${cls}" value="${cant || ""}" placeholder="0" data-den="${v}" data-mon="${mon}" data-g="${g}" aria-label="Cantidad de ${tipo} de ${cjEtq(mon, v)}">
      <span class="cj-den-sub${cant ? "" : " cero"}" id="cjSub-${g}-${mon}-${String(v).replace(".", "_")}">${cjFmt(mon, cant * v)}</span></label>`;
  };
  return `<div class="cj-den-caja">
    <div class="cj-den-cab"><strong>${c.titulo}</strong><span>Cantidad</span></div>
    <div class="cj-den-grupo">Billetes</div>${c.billetes.map((v) => fila(v, "billetes")).join("")}
    <div class="cj-den-grupo">Monedas</div>${c.monedas.map((v) => fila(v, "monedas")).join("")}
    <div class="cj-den-total"><strong>Total ${c.corto}</strong><strong id="cjTot-${g}-${mon}">${cjFmt(mon, cjTotal(g, mon))}</strong></div>
  </div>`;
}
const htmlDen = (g) => `<div class="cj-den">${htmlTablaDen(g, "CRC")}${htmlTablaDen(g, "USD")}</div>`;

function refrescarFilaDen(g, mon, den, input) {
  const st = caja.den[g];
  const cant = st.det[mon][String(den)] || 0;
  const el = $(`cjSub-${g}-${mon}-${String(den).replace(".", "_")}`);
  if (el) { el.textContent = cjFmt(mon, cant * den); el.classList.toggle("cero", !cant); }
  if (input && st.orig) {
    const o = st.orig[mon][String(den)] || 0;
    input.classList.toggle("cj-pre", cant === o);
    input.classList.toggle("cj-cambio", cant !== o);
  }
  const t = $(`cjTot-${g}-${mon}`);
  if (t) t.textContent = cjFmt(mon, cjTotal(g, mon));
}

// ---------- Otros valores (sin cambios) ----------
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

// =====================================================
// APERTURA
// =====================================================
async function prepararApertura() {
  caja.ap = { otros: [], prev: null };
  caja.den.ap = { det: cjVacio(), orig: null };
  const { data, error } = await db.rpc("caja_precarga");
  if (error) return;
  caja.cfg = data?.config || CJ_CFG_BASE;
  caja.ap.prev = data?.prev || null;
  if (data?.detalle) {
    caja.den.ap.det = cjCopia(data.detalle);
    caja.den.ap.orig = cjCopia(data.detalle);
  }
}

function htmlAperturaCaja() {
  const p = caja.ap.prev, cfg = caja.cfg, tq = cfg.tiquete;
  const origen = !caja.den.ap.orig ? "Escriba la cantidad de billetes y monedas de cada denominación."
    : p?.de_cierre ? `Precargado con lo que quedó al cerrar ${escapar(p.numero)}${p.cerrada_en ? ` (${escapar(fechaHora(p.cerrada_en))})` : ""}. Cuente el efectivo y corrija solo lo que cambió.`
    : `Precargado con su apertura anterior${p ? ` (${escapar(p.numero)})` : ""}. Cuente el efectivo y corrija solo lo que cambió.`;
  return `
    <section class="mn-card">
      <div class="mn-card-cab"><h3>Apertura del turno · fondo en efectivo</h3>
        <span class="nota">Fondo fijo: <strong>${cajaCRC(cfg.fondo.CRC)} · ${cajaUSD(cfg.fondo.USD)}</strong></span></div>
      <p class="nota cj-origen">${caja.den.ap.orig ? `<span class="cj-muestra cj-pre">azul</span> ` : ""}${origen}</p>
      ${htmlDen("ap")}
    </section>
    <section class="mn-card">
      <div class="mn-card-cab"><h3>${escapar(tq.nombre)}</h3><span class="nota">Inventario aparte: no se suma al efectivo · ${cajaUSD(tq.valor)} c/u · máximo ${tq.max}</span></div>
      <div class="cj-tiq">
        <label class="mn-l">En caja ahora<input id="cjTiqAp" type="number" min="0" max="${tq.max}" step="1" inputmode="numeric" class="${p?.tiquetes != null ? "cj-pre" : ""}" value="${p?.tiquetes ?? ""}" placeholder="0"></label>
        <label class="mn-l">Recibidos al abrir<small>Reposición entregada hoy</small><input id="cjTiqRecAp" type="number" min="0" step="1" inputmode="numeric" value="" placeholder="0"></label>
        <div class="mn-l">Cierre anterior<strong class="cj-fondo">${p?.tiquetes != null ? `${p.tiquetes} tiquete(s)` : "—"}</strong></div>
        <div class="mn-l">Valor en caja<strong class="cj-fondo" id="cjTiqValorAp">${cajaUSD((p?.tiquetes || 0) * tq.valor)}</strong></div>
      </div>
    </section>
    <section class="mn-card">
      <div class="mn-card-cab"><h3>Otros valores en caja</h3><span class="nota">No se suman al efectivo</span></div>
      <div id="cjOtros">${htmlOtrosValores()}</div>
    </section>
    <section class="mn-card">
      <div class="mn-card-cab"><h3>Revisión</h3></div>
      <div id="cjChequeos"></div>
      <label class="mn-l" id="cjNotaApWrap" hidden>Justificación (obligatoria)<textarea id="cjNotaAp" rows="2" placeholder="Explique por qué no coincide"></textarea></label>
      <div class="cj-abrir">
        <label class="mn-l">Abre<input value="${escapar(app.yo.nombre)} · ${escapar(fechaHora(new Date().toISOString()))}" readonly class="mn-ro"></label>
        <div class="mn-l">Fondo en efectivo<strong class="cj-fondo" id="cjFondoTotal"></strong></div>
        <label class="cj-confirmo"><input type="checkbox" id="cjConfirmo"> Confirmo que conté el efectivo</label>
        <button type="button" class="btn primario" data-caja="abrir">Abrir caja</button>
      </div>
    </section>`;
}

function chequeosApertura() {
  const p = caja.ap.prev, f = caja.cfg.fondo;
  const crc = cjTotal("ap", "CRC"), usd = cjTotal("ap", "USD");
  const a = [];
  if (p?.de_cierre && (crc !== Math.round(Number(p.crc)) || usd !== cjR2(p.usd)))
    a.push(`El efectivo no coincide con lo que quedó al cerrar ${escapar(p.numero)} (${cajaCRC(p.crc)} · ${cajaUSD(p.usd)}): ${cjSobraFalta(crc - Math.round(Number(p.crc)), cjR2(usd - Number(p.usd)))}.`);
  if (crc !== f.CRC || usd !== f.USD)
    a.push(`El fondo no es el fijo (${cajaCRC(f.CRC)} · ${cajaUSD(f.USD)}): ${cjSobraFalta(crc - f.CRC, cjR2(usd - f.USD))}.`);
  const tiq = cjEntero("cjTiqAp"), rec = cjEntero("cjTiqRecAp") || 0;
  if (p?.tiquetes != null && tiq != null && tiq !== p.tiquetes + rec)
    a.push(`Tiquetes: hay ${tiq} y deberían ser ${p.tiquetes + rec} (${p.tiquetes} del cierre anterior${rec ? ` + ${rec} recibidos` : ""}).`);
  return a;
}

function refrescarApertura() {
  if (!$("cjChequeos")) return;
  $("cjFondoTotal").textContent = `${cajaCRC(cjTotal("ap", "CRC"))} · ${cajaUSD(cjTotal("ap", "USD"))}`;
  const tiq = cjEntero("cjTiqAp") || 0;
  $("cjTiqValorAp").textContent = cajaUSD(tiq * caja.cfg.tiquete.valor);
  const a = chequeosApertura();
  $("cjChequeos").innerHTML = a.length
    ? `<ul class="cj-alertas">${a.map((x) => `<li>⚠ ${x}</li>`).join("")}</ul>`
    : `<p class="cj-ok">✔ Todo coincide con el cierre anterior y con el fondo fijo.</p>`;
  $("cjNotaApWrap").hidden = !a.length;
}

async function accionAbrir(b) {
  const otros = caja.ap.otros.map((x) => ({ ...x, descripcion: (x.descripcion || "").trim(), monto: Number(x.monto) || 0 }));
  const mal = otros.findIndex((x) => !x.descripcion || x.monto <= 0);
  if (mal >= 0) {
    $("cjOtros").querySelector(`[data-otro="${mal}"][data-campo="${otros[mal].descripcion ? "monto" : "descripcion"}"]`)?.focus();
    return avisar("En otros valores, cada fila necesita descripción y un monto mayor que cero (o quítela).", "error");
  }
  const tiq = cjEntero("cjTiqAp");
  if (tiq == null) { $("cjTiqAp").focus(); return avisar("Escriba cuántos tiquetes tiene en caja (0 si no tiene).", "error"); }
  if (tiq > caja.cfg.tiquete.max) { $("cjTiqAp").focus(); return avisar(`Los tiquetes en caja son máximo ${caja.cfg.tiquete.max}.`, "error"); }
  const nota = $("cjNotaAp").value.trim();
  if (chequeosApertura().length && !nota) { $("cjNotaAp").focus(); return avisar("Hay diferencias: escriba la justificación antes de abrir.", "error"); }
  if (!$("cjConfirmo").checked) { $("cjConfirmo").focus(); return avisar("Marque «Confirmo que conté el efectivo» para abrir la caja.", "error"); }
  await conBoton(b, async () => {
    const { data, error } = await db.rpc("abrir_caja_v2", {
      p_detalle: cjLimpio(caja.den.ap.det), p_otros: otros, p_tiquetes: tiq, p_tiq_recibidos: cjEntero("cjTiqRecAp") || 0,
      p_confirmo: true, p_nota: nota || null });
    if (error) return fallo(error, "No se pudo abrir la caja.");
    avisar(data.aviso ? `Caja ${data.numero} abierta. Las diferencias quedaron registradas con su justificación.` : `Caja ${data.numero} abierta.`, "ok");
    await abrirVentanaCaja();
    if (app.actual && typeof pintarDetalle === "function" && !$("detalle").hidden) pintarDetalle();
  });
}

// Detalle de la apertura (se ve durante el turno)
function htmlDetalleApertura(k) {
  const det = k.fondo_detalle;
  const otros = k.otros_valores || [];
  const lista = (mon) => {
    const filas = Object.entries(det?.[mon] || {}).map(([d, c]) => [Number(d), Number(c)]).filter(([, c]) => c > 0).sort((a, b) => b[0] - a[0]);
    return filas.length ? filas.map(([d, c]) => `<span class="cj-chip">${c} × ${cjEtq(mon, d)}</span>`).join("") : `<span class="nota">—</span>`;
  };
  return `
    <section class="mn-card">
      <details><summary><strong>Apertura</strong> · fondo ${cajaCRC(k.fondo_crc)} · ${cajaUSD(k.fondo_usd)}${k.tiq_apertura != null ? ` · ${k.tiq_apertura} tiquete(s)` : ""}${otros.length ? ` · ${otros.length} ${otros.length === 1 ? "otro valor" : "otros valores"}` : ""}</summary>
        <div class="cj-ap-det">
          ${det ? `<div><span class="mn-l">Colones</span><div class="cj-chips">${lista("CRC")}</div></div>
          <div><span class="mn-l">Dólares</span><div class="cj-chips">${lista("USD")}</div></div>` : ""}
          ${otros.length ? `<div><span class="mn-l">Otros valores en caja</span><ul class="cj-otros-lista">${otros.map((o) => `<li>${escapar(o.tipo)} · ${escapar(o.descripcion)} · <strong>${o.moneda === "CRC" ? cajaCRC(o.monto) : cajaUSD(o.monto)}</strong></li>`).join("")}</ul></div>` : ""}
        </div>
      </details>
      ${k.aviso_apertura ? `<p class="nota cj-aviso">⚠ ${escapar(k.aviso_apertura)}</p>` : ""}
      ${k.nota_apertura ? `<p class="nota">Justificación: ${escapar(k.nota_apertura)}</p>` : ""}
    </section>`;
}

// =====================================================
// TURNO Y CIERRE
// =====================================================
function prepararCierre() {
  const k = caja.actual;
  caja.den.conteo = { det: cjVacio(), orig: null };
  const base = k.fondo_detalle ? cjCopia(k.fondo_detalle) : cjVacio();
  caja.den.queda = { det: base, orig: cjCopia(base) };
}

function htmlTurnoCaja() {
  const k = caja.actual, t = caja.totales || {}, tq = caja.cfg.tiquete, f = caja.cfg.fondo;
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

    <h3 class="cj-paso-titulo">Cierre del turno <span class="nota">· se agrega a Cierres (administración)</span></h3>

    <section class="mn-card">
      <div class="mn-card-cab"><h3>1 · ${escapar(tq.nombre)}</h3><span class="nota">No se suman al efectivo · ${cajaUSD(tq.valor)} c/u</span></div>
      <div class="cj-tiq">
        <div class="mn-l">Al abrir<strong class="cj-fondo">${k.tiq_apertura != null ? k.tiq_apertura : "No registrado"}</strong></div>
        <label class="mn-l">Recibidos en el turno<input id="cjTiqRec" type="number" min="0" step="1" inputmode="numeric" placeholder="0"></label>
        <label class="mn-l">En caja ahora<input id="cjTiq" type="number" min="0" max="${tq.max}" step="1" inputmode="numeric" placeholder="0"></label>
        <div class="mn-l">Vendidos<strong class="cj-fondo" id="cjTiqVend">—</strong></div>
      </div>
      <div class="cj-tiq">
        <label class="mn-l">Efectivo cobrado por tiquetes $<small>Solo si no se cobraron en una reserva</small><input id="cjTiqCobUsd" type="number" min="0" step="0.01" placeholder="0.00"></label>
        <label class="mn-l">Efectivo cobrado por tiquetes ₡<small>&nbsp;</small><input id="cjTiqCobCrc" type="number" min="0" step="1" placeholder="0"></label>
        <p class="nota" id="cjTiqSug"></p>
      </div>
    </section>

    <section class="mn-card">
      <div class="mn-card-cab"><h3>2 · Conteo físico de todo el efectivo</h3><span class="nota">Cuente todo lo que hay en la gaveta</span></div>
      ${htmlDen("conteo")}
      <div class="tabla-scroll"><table class="tabla cj-tabla">
        <thead><tr><th></th><th class="num">Fondo</th><th class="num">Cobrado</th><th class="num">Vueltos</th><th class="num">Tiquetes</th><th class="num">Debe haber</th><th class="num">Conteo</th><th class="num">Diferencia</th></tr></thead>
        <tbody>
          <tr><td><strong>Efectivo USD</strong></td><td class="num">${cajaUSD(k.fondo_usd)}</td><td class="num">${cajaUSD(t.usd_recibido)}</td><td class="num">${cajaUSD(t.usd_vuelto)}</td>
            <td class="num" id="cjTqUsd">—</td><td class="num"><strong id="cjEspUsd"></strong></td><td class="num" id="cjCntUsd"></td><td class="num" id="cjDifUsd">—</td></tr>
          <tr><td><strong>Efectivo CRC</strong></td><td class="num">${cajaCRC(k.fondo_crc)}</td><td class="num">${cajaCRC(t.crc_recibido)}</td><td class="num">${cajaCRC(t.crc_vuelto)}</td>
            <td class="num" id="cjTqCrc">—</td><td class="num"><strong id="cjEspCrc"></strong></td><td class="num" id="cjCntCrc"></td><td class="num" id="cjDifCrc">—</td></tr>
          <tr><td>Tarjeta</td><td></td><td class="num">${cajaUSD(t.tarjeta)}</td><td></td><td></td><td class="nota" colspan="3">Según el cierre del datáfono</td></tr>
          <tr><td>Transferencia</td><td></td><td class="num">${cajaUSD(t.transferencia)}</td><td></td><td></td><td class="nota" colspan="3">Según los comprobantes</td></tr>
          <tr><td>SINPE Móvil</td><td></td><td class="num">${cajaUSD(t.sinpe)}</td><td></td><td></td><td class="nota" colspan="3">Según los comprobantes</td></tr>
        </tbody></table></div>
      <label class="mn-l" id="cjNotaWrap" hidden>Explique la diferencia del conteo (obligatoria)<input id="cjNota" placeholder="Por qué sobra o falta dinero"></label>
    </section>

    <section class="mn-card">
      <div class="mn-card-cab"><h3>3 · Queda en caja para mañana</h3><span class="nota">Debe ser el fondo fijo: <strong>${cajaCRC(f.CRC)} · ${cajaUSD(f.USD)}</strong></span></div>
      <p class="nota"><span class="cj-muestra cj-pre">azul</span> Precargado con la distribución de su apertura. Ajústelo a los billetes y monedas que de verdad dejan en la gaveta.</p>
      ${htmlDen("queda")}
      <div id="cjQuedaEstado"></div>
      <label class="mn-l" id="cjNotaQuedaWrap" hidden>Justificación: por qué no queda el fondo fijo (obligatoria)<input id="cjNotaQueda" placeholder="Ej.: faltó cambio, se dejó una factura pendiente…"></label>
    </section>

    <section class="mn-card cj-entrega-card">
      <div class="mn-card-cab"><h3>4 · Entrega</h3></div>
      <div class="cj-entrega">
        <div class="mn-l">A entregar<strong class="cj-grande" id="cjEntregaTotal"></strong></div>
        <div class="mn-l">Desglose<div class="cj-chips" id="cjEntregaDesglose"></div></div>
      </div>
      <div class="cj-g">
        <label class="mn-l">Entrega a<select id="cjEntrega"><option value="">Elige el administrador</option>${admins.map((a) => `<option value="${a.id}">${escapar(a.nombre)}</option>`).join("")}</select></label>
        <button type="button" class="btn primario" data-caja="cerrar">Cerrar caja y entregar</button>
      </div>
    </section>`;
}

function datosCierre() {
  const k = caja.actual, t = caja.totales || {}, n = (x) => Number(x) || 0;
  const tq = caja.cfg.tiquete, f = caja.cfg.fondo;
  const cobUsd = cjR2(cjNum("cjTiqCobUsd")), cobCrc = Math.round(cjNum("cjTiqCobCrc"));
  const esp = { USD: cjR2(n(k.fondo_usd) + n(t.usd_recibido) - n(t.usd_vuelto) + cobUsd), CRC: Math.round(n(k.fondo_crc) + n(t.crc_recibido) - n(t.crc_vuelto) + cobCrc) };
  const cnt = { USD: cjTotal("conteo", "USD"), CRC: cjTotal("conteo", "CRC") };
  const dif = { USD: cjR2(cnt.USD - esp.USD), CRC: cnt.CRC - esp.CRC };
  const qd = { USD: cjTotal("queda", "USD"), CRC: cjTotal("queda", "CRC") };
  const ent = { USD: cjR2(cnt.USD - qd.USD), CRC: cnt.CRC - qd.CRC };
  const excede = [];
  ["CRC", "USD"].forEach((m) => Object.entries(caja.den.queda.det[m]).forEach(([d, c]) => {
    if (c > (caja.den.conteo.det[m][d] || 0)) excede.push(`${cjEtq(m, Number(d))} (queda ${c}, contó ${caja.den.conteo.det[m][d] || 0})`);
  }));
  const desglose = [];
  ["CRC", "USD"].forEach((m) => [...CJ_DEN[m].billetes, ...CJ_DEN[m].monedas].forEach((d) => {
    const x = (caja.den.conteo.det[m][String(d)] || 0) - (caja.den.queda.det[m][String(d)] || 0);
    if (x > 0) desglose.push(`${x} × ${cjEtq(m, d)}`);
  }));
  const tiqRec = cjEntero("cjTiqRec") || 0, tiq = cjEntero("cjTiq");
  const vend = k.tiq_apertura != null && tiq != null ? k.tiq_apertura + tiqRec - tiq : null;
  return { esp, cnt, dif, qd, ent, excede, desglose, cobUsd, cobCrc, tiq, tiqRec, vend, tq, f,
    hayDif: dif.USD !== 0 || dif.CRC !== 0, noFijo: qd.USD !== f.USD || qd.CRC !== f.CRC };
}

function refrescarCierre() {
  if (!$("cjEspUsd")) return;
  const d = datosCierre();
  $("cjTqUsd").textContent = d.cobUsd ? cajaUSD(d.cobUsd) : "—";
  $("cjTqCrc").textContent = d.cobCrc ? cajaCRC(d.cobCrc) : "—";
  $("cjEspUsd").textContent = cajaUSD(d.esp.USD);
  $("cjEspCrc").textContent = cajaCRC(d.esp.CRC);
  $("cjCntUsd").textContent = cajaUSD(d.cnt.USD);
  $("cjCntCrc").textContent = cajaCRC(d.cnt.CRC);
  [["cjDifUsd", "USD"], ["cjDifCrc", "CRC"]].forEach(([id, m]) => {
    $(id).textContent = d.dif[m] ? cjSigno(m, d.dif[m]) : "✔ 0";
    $(id).className = `num ${d.dif[m] ? "cj-dif" : "cj-ok"}`;
  });
  $("cjNotaWrap").hidden = !d.hayDif;
  // Tiquetes
  $("cjTiqVend").textContent = d.vend == null ? "—" : d.vend < 0 ? `${d.vend} ⚠ revise` : String(d.vend);
  $("cjTiqVend").className = `cj-fondo${d.vend != null && d.vend < 0 ? " cj-dif" : ""}`;
  $("cjTiqSug").innerHTML = d.vend > 0 ? `${d.vend} vendido(s) × ${cajaUSD(d.tq.valor)} = <strong>${cajaUSD(d.vend * d.tq.valor)}</strong> (referencia)` : "";
  // Queda en caja
  const est = [];
  if (d.excede.length) est.push(`<li>⚠ Queda más de lo que contó en: ${d.excede.join(", ")}.</li>`);
  if (d.noFijo) est.push(`<li>⚠ Lo que queda (${cajaCRC(d.qd.CRC)} · ${cajaUSD(d.qd.USD)}) no es el fondo fijo: ${cjSobraFalta(d.qd.CRC - d.f.CRC, cjR2(d.qd.USD - d.f.USD))}.</li>`);
  $("cjQuedaEstado").innerHTML = est.length ? `<ul class="cj-alertas">${est.join("")}</ul>` : `<p class="cj-ok">✔ Queda exactamente el fondo fijo.</p>`;
  $("cjNotaQuedaWrap").hidden = !d.noFijo;
  // Entrega
  $("cjEntregaTotal").textContent = `${cajaCRC(d.ent.CRC)} · ${cajaUSD(d.ent.USD)}`;
  $("cjEntregaTotal").classList.toggle("cj-dif", d.ent.CRC < 0 || d.ent.USD < 0);
  $("cjEntregaDesglose").innerHTML = d.desglose.length ? d.desglose.map((x) => `<span class="cj-chip">${x}</span>`).join("") : `<span class="nota">Nada por entregar</span>`;
}

async function accionCerrar(b) {
  const d = datosCierre();
  if (!d.cnt.USD && !d.cnt.CRC && !confirm("El conteo físico está en cero. ¿Seguro que no hay efectivo en la caja?")) return;
  if (d.tiq == null) { $("cjTiq").focus(); return avisar("Escriba cuántos tiquetes le quedan en caja (0 si no tiene).", "error"); }
  if (d.tiq > d.tq.max) { $("cjTiq").focus(); return avisar(`Los tiquetes en caja son máximo ${d.tq.max}.`, "error"); }
  if (d.vend != null && d.vend < 0) { $("cjTiqRec").focus(); return avisar("Los tiquetes no cuadran: tiene más de los que abrió. Anote los recibidos en el turno.", "error"); }
  if (d.hayDif && !$("cjNota").value.trim()) { $("cjNota").focus(); return avisar("Hay diferencia en el conteo: escriba la explicación.", "error"); }
  if (d.excede.length) return avisar("En «Queda en caja» no puede dejar más billetes o monedas de los que contó.", "error");
  if (d.noFijo && !$("cjNotaQueda").value.trim()) { $("cjNotaQueda").focus(); return avisar("No queda el fondo fijo: escriba la justificación.", "error"); }
  if (!$("cjEntrega").value) { $("cjEntrega").focus(); return avisar("Elige el administrador que recibe la caja.", "error"); }
  const quien = $("cjEntrega").selectedOptions[0]?.textContent || "";
  if (!confirm(`¿Cerrar la caja y entregar ${cajaCRC(d.ent.CRC)} y ${cajaUSD(d.ent.USD)} a ${quien}?\nSe creará el documento en Cierres y ya no podrá cobrar en efectivo hasta abrir otra.`)) return;
  await conBoton(b, async () => {
    const { data, error } = await db.rpc("cerrar_caja_v2", {
      p_caja: caja.actual.id, p_conteo: cjLimpio(caja.den.conteo.det), p_queda: cjLimpio(caja.den.queda.det),
      p_tiquetes: d.tiq, p_tiq_recibidos: d.tiqRec, p_tiq_cobro_usd: d.cobUsd, p_tiq_cobro_crc: d.cobCrc,
      p_nota: $("cjNota").value.trim() || null, p_nota_queda: $("cjNotaQueda").value.trim() || null, p_entrega: $("cjEntrega").value });
    if (error) return fallo(error, "No se pudo cerrar la caja.");
    avisar(`Caja cerrada · documento ${data.cierre} enviado a Cierres.`);
    await abrirVentanaCaja();
    if (app.actual && !$("detalle").hidden) pintarDetalle();
  });
}

// =====================================================
// VENTANA
// =====================================================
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
  if (caja.actual) {
    const { data } = await db.rpc("caja_precarga");
    caja.cfg = data?.config || CJ_CFG_BASE;
    prepararCierre();
  } else await prepararApertura();
  $("cajaContenido").innerHTML = htmlCaja();
  $("caja").hidden = false;
  document.body.classList.add("detalle-abierto");
  if (caja.actual) refrescarCierre(); else refrescarApertura();
  $("cajaTitulo").focus();
}

function cerrarVentanaCaja() {
  $("caja").hidden = true;
  $("cajaContenido").innerHTML = "";
  if ($("detalle").hidden && $("manual").hidden) document.body.classList.remove("detalle-abierto");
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
  if (b.dataset.caja === "abrir") return accionAbrir(b);
  if (b.dataset.caja === "cerrar") return accionCerrar(b);
});
$("caja").addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.den && t.dataset.g && caja.den[t.dataset.g]) {
    const n = Math.max(0, Math.floor(Number(t.value) || 0));
    caja.den[t.dataset.g].det[t.dataset.mon][String(Number(t.dataset.den))] = n;
    refrescarFilaDen(t.dataset.g, t.dataset.mon, Number(t.dataset.den), t);
    return t.dataset.g === "ap" ? refrescarApertura() : refrescarCierre();
  }
  if (["cjTiqAp", "cjTiqRecAp"].includes(t.id)) { t.classList.remove("cj-pre"); return refrescarApertura(); }
  if (["cjTiq", "cjTiqRec", "cjTiqCobUsd", "cjTiqCobCrc"].includes(t.id)) return refrescarCierre();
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
// Enter en una cantidad pasa a la siguiente de la misma tabla
$("caja").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.dataset.den) return;
  e.preventDefault();
  const todos = [...$("caja").querySelectorAll(`input[data-den][data-g="${e.target.dataset.g}"]`)];
  todos[todos.indexOf(e.target) + 1]?.focus();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("caja").hidden) { e.stopImmediatePropagation(); cerrarVentanaCaja(); } }, true);
document.addEventListener("datos-actualizados", cargarCaja);
document.addEventListener("tablero-actualizado", () => { if (!caja.actual && app.yo) cargarCaja(); });
if (app.yo) cargarCaja();

// =====================================================
// HISTORIAL DE CAJAS (administración › Cierres › Cajas)
// =====================================================
const cjh = { usuario: "", mes: "" };
async function cjhCargar() {
  const { data, error } = await db.from("cajas").select("*").order("id", { ascending: false }).limit(1000);
  if (error) throw error;
  return data;
}
function htmlCjhLista(cajas) {
  if (!cjh.mes) { const d = new Date(); cjh.mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
  const mesDe = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const lista = cajas.filter((k) => (!cjh.usuario || k.usuario_id === cjh.usuario) && (k.estado === "abierta" || mesDe(k.abierta_en) === cjh.mes));
  const usuarios = [...new Set(cajas.map((k) => k.usuario_id))].map((id) => [id, nombrePerfil(id) || "—"]).sort((a, b) => a[1].localeCompare(b[1], "es"));
  const dif = (k) => {
    if (k.estado === "abierta") return `<span class="rv-chip ok">Abierta</span>`;
    const u = Number(k.dif_usd) || 0, c = Number(k.dif_crc) || 0;
    return u || c ? `<span class="cj-dif">${c ? cjSigno("CRC", c) : ""}${c && u ? "<br>" : ""}${u ? cjSigno("USD", u) : ""}</span>` : `<span class="cj-ok">✔ Cuadra</span>`;
  };
  const filas = lista.map((k) => {
    const notas = [
      k.aviso_apertura ? `⚠ Apertura: ${escapar(k.aviso_apertura)}` : "",
      k.nota_apertura ? `Justificación apertura: ${escapar(k.nota_apertura)}` : "",
      k.nota ? `Nota del conteo: ${escapar(k.nota)}` : "",
      k.nota_queda ? `Fondo: ${escapar(k.nota_queda)}` : ""
    ].filter(Boolean);
    return `<tr>
      <td><strong>${escapar(k.numero)}</strong></td>
      <td>${escapar(nombrePerfil(k.usuario_id))}</td>
      <td>${escapar(fechaHora(k.abierta_en))}<br><small>${cajaCRC(k.fondo_crc)} · ${cajaUSD(k.fondo_usd)}</small></td>
      <td>${k.cerrada_en ? escapar(fechaHora(k.cerrada_en)) : "—"}</td>
      <td class="num">${k.esperado_crc != null ? `${cajaCRC(k.esperado_crc)}<br>${cajaUSD(k.esperado_usd)}` : "—"}</td>
      <td class="num">${k.conteo_crc != null ? `${cajaCRC(k.conteo_crc)}<br>${cajaUSD(k.conteo_usd)}` : "—"}</td>
      <td class="num">${dif(k)}</td>
      <td class="num">${k.entrega_crc != null ? `${cajaCRC(k.entrega_crc)}<br>${cajaUSD(k.entrega_usd)}` : "—"}</td>
      <td class="num">${k.queda_crc != null ? `${cajaCRC(k.queda_crc)}<br>${cajaUSD(k.queda_usd)}` : "—"}</td>
      <td class="num">${k.tiq_apertura != null ? k.tiq_apertura : "—"} → ${k.tiq_cierre != null ? k.tiq_cierre : "—"}${k.tiq_vendidos != null ? `<br><small>${k.tiq_vendidos} vendido(s)</small>` : ""}</td>
      <td class="cjh-notas">${notas.length ? notas.map((x) => `<div>${x}</div>`).join("") : `<span class="nota">—</span>`}</td>
      <td>${k.cierre_id ? `<button type="button" class="enlace" data-cie-accion="abrir" data-id="${k.cierre_id}">Ver cierre</button>` : ""}</td>
    </tr>`;
  }).join("");
  const conDif = lista.filter((k) => k.estado === "cerrada" && (Number(k.dif_usd) || Number(k.dif_crc))).length;
  const conAviso = lista.filter((k) => k.aviso_apertura || k.nota_queda).length;
  return `
    <p class="nota">Cada turno de caja: apertura, cierre, sobrantes o faltantes y justificaciones. Las cajas abiertas siempre aparecen.</p>
    <div class="pla-nav no-imprimir cie-filtros">
      <label>Mes <input type="month" id="cjhMes" value="${cjh.mes}"></label>
      <label>Usuario <select id="cjhUsuario"><option value="">Todos</option>${usuarios.map(([id, n]) => `<option value="${id}"${cjh.usuario === id ? " selected" : ""}>${escapar(n)}</option>`).join("")}</select></label>
      <span class="nota">${lista.length} caja(s) · ${conDif} con diferencia en el conteo · ${conAviso} con avisos de fondo</span>
    </div>
    <div class="det-seccion sin-margen">
      <div class="tabla-scroll"><table class="tabla pla-tabla cjh-tabla">
        <thead><tr><th>Caja</th><th>Usuario</th><th>Apertura · fondo</th><th>Cierre</th><th class="num">Debe haber</th><th class="num">Conteo</th><th class="num">Diferencia</th><th class="num">Entregó</th><th class="num">Quedó</th><th class="num">Tiquetes</th><th>Avisos y justificaciones</th><th></th></tr></thead>
        <tbody>${filas || `<tr><td colspan="12" class="nota">No hay cajas en este periodo.</td></tr>`}</tbody>
      </table></div>
    </div>`;
}
