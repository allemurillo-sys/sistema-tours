// =====================================================
// PIZARRA DE INGRESOS (Reservas › Pizarra de ingresos)
// Check-in de la semana, para Operaciones y administradores.
// Fecha, casa, noches y personas llegan solas del Reporte de Limpieza; el usuario
// completa huésped, hora, $$ y nota, y puede modificar todo.
// Orden de cada día: hay que ir (sin hora, luego por hora) → completados
// (en el orden en que se completaron) → ingreso autónomo.
// Aquí también está Configuración › Pantallas (equipos que muestran la pizarra sin usuario).
// (usa las utilidades y datos de panel.js; reglas en sql/2026-12-30-pizarra-ingresos.sql)
// =====================================================

VISTAS.pizarra = "vistaPizarra";
const piz = {
  lunes: null,        // lunes de la semana que se ve (AAAA-MM-DD)
  v: null,            // versión de los datos que se tienen
  datos: null, casas: [],
  abierto: null,      // ingreso con los botones a la vista
  dia: null,          // día elegido en el celular
  firmas: new Map(),  // para resaltar lo que cambió
  pendiente: false, cargando: false, reloj: null,
  form: null
};
const PIZ_DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const pizPuede = () => app.yo?.rol === "administrador" || app.permisos?.has("pizarra_ingresos");
const pizFecha = (t) => new Date(t + "T12:00:00");
const pizSumar = (t, n) => { const d = pizFecha(t); d.setDate(d.getDate() + n); return aTexto(d); };
const pizLunes = (t) => pizSumar(t, -((pizFecha(t).getDay() + 6) % 7));
const pizHoy = () => piz.datos?.hoy || new Date().toLocaleDateString("en-CA", { timeZone: "America/Costa_Rica" });
function pizHora(h, corta = false) {
  if (!h) return "";
  const [a, b] = h.split(":").map(Number);
  return `${a % 12 || 12}:${pad(b)}${corta ? "" : a < 12 ? " a. m." : " p. m."}`;
}
const pizHoraTexto = (i) => i.modo === "fija" ? pizHora(i.h) : i.modo === "rango" ? `${pizHora(i.h, (i.h < "12:00") === (i.h2 < "12:00"))} – ${pizHora(i.h2)}` : "Sin hora";
const pizHoraDe = (ts) => new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/Costa_Rica" });
// En los días que no son hoy la columna es angosta: "Villa Graceland" se ve "Graceland"
const pizCorto = (i) => (i.f === piz.datos.hoy ? i.casa : i.casa.replace(/^Villas? /, ""));
const pizPN = (i) => `${i.p ?? "—"}P-${i.n ?? "—"}N`;
const pizOrden = (a, b) =>
  !!a.ok - !!b.ok || (a.ok ? a.ok.localeCompare(b.ok) : (a.h || "").localeCompare(b.h || "") || a.casa.localeCompare(b.casa));

function pizRevisarAcceso() {
  $("btnMenuPizarra").hidden = !pizPuede();
  if (!pizPuede() && !$("vistaPizarra").hidden) mostrarVista("reservas");
}
new MutationObserver(pizRevisarAcceso).observe($("usuarioNombre"), { childList: true, characterData: true, subtree: true });
pizRevisarAcceso();

document.addEventListener("vista-abierta", (e) => {
  clearInterval(piz.reloj);
  if (e.detail !== "pizarra") return;
  if (!pizPuede()) return mostrarVista("reservas");
  piz.lunes = pizLunes(pizHoy());
  piz.dia = pizHoy();
  pizCargar(true);
  piz.reloj = setInterval(() => { if (!document.hidden) pizCargar(); }, 10000);   // solo pregunta si hubo cambios
});
document.addEventListener("datos-actualizados", () => { if (!$("vistaPizarra").hidden) pizCargar(true); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && app.yo && !$("vistaPizarra").hidden) pizCargar(); });

// ---------- Datos ----------
async function pizCargar(todo = false) {
  if (piz.cargando && !todo) return;
  piz.cargando = true;
  const lunes = piz.lunes;
  const { data, error } = await db.rpc("ing_semana", { p_lunes: lunes, p_v: todo ? null : piz.v });
  piz.cargando = false;
  if (lunes !== piz.lunes) return;
  if (error) {
    if (todo) fallo(error, "No se pudo cargar la pizarra.");
    $("pizEstado").textContent = "Sin conexión: los datos pueden estar atrasados";
    $("pizEstado").classList.add("mal");
    return;
  }
  $("pizEstado").textContent = "";
  $("pizEstado").classList.remove("mal");
  if (!data.ingresos) return;                 // nada cambió
  const mismaSemana = piz.datos && piz.datos.lunes === lunes;
  piz.v = data.v;
  piz.datos = { ...data, lunes };
  const nuevas = new Map(data.ingresos.map((i) => [i.id, JSON.stringify(i)]));
  piz.cambiados = new Set(mismaSemana ? data.ingresos.filter((i) => piz.firmas.get(i.id) !== nuevas.get(i.id)).map((i) => i.id) : []);
  piz.firmas = nuevas;
  // No redibujar mientras se escribe una nota; se hace al terminar
  if ($("pizContenido").contains(document.activeElement) && document.activeElement.matches("input")) { piz.pendiente = true; return; }
  pizPintar();
}

async function pizHacer(btn, fn, texto) {
  await conBoton(btn, async () => {
    const { error } = await fn();
    if (error) return avisar(error.message || "No se pudo guardar.", "error");
    if (texto) avisar(texto);
    await pizCargar(true);
  });
}

// ---------- Pintar ----------
function pizPintar() {
  const d = piz.datos;
  if (!d) return;
  piz.pendiente = false;
  const dias = PIZ_DIAS.map((nombre, k) => {
    const f = pizSumar(piz.lunes, k);
    const del = d.ingresos.filter((i) => i.f === f);
    return { nombre, f, hoy: f === d.hoy, faltan: (d.faltan || []).filter((i) => i.f === f), revisar: del.filter((i) => i.al).length + (d.faltan || []).filter((i) => i.f === f).length, ir: del.filter((i) => i.tipo === "ir").sort(pizOrden),
      auto: del.filter((i) => i.tipo === "auto").sort((a, b) => a.casa.localeCompare(b.casa, "es", { numeric: true })) };
  });
  if (!dias.some((x) => x.f === piz.dia)) piz.dia = dias.find((x) => x.hoy)?.f || piz.lunes;
  const foco = dias.find((x) => x.hoy);
  const suma = (fn) => (foco ? [foco] : dias).reduce((s, x) => s + fn(x), 0);
  const porRevisar = dias.reduce((s, x) => s + x.revisar, 0);
  $("pizCuentas").innerHTML = `
    <span class="piz-cuenta va">${foco ? "Por atender hoy" : "Por atender"}: ${suma((x) => x.ir.filter((i) => !i.ok).length)}</span>
    <span class="piz-cuenta ok">Completados: ${suma((x) => x.ir.filter((i) => i.ok).length)}</span>
    <span class="piz-cuenta auto">Ingreso autónomo: ${suma((x) => x.auto.length)}</span>${porRevisar ? `
    <span class="piz-cuenta rev" title="No coinciden con el Reporte de Limpieza">⚠ Por revisar en la semana: ${porRevisar}</span>` : ""}`;
  $("pizRango").textContent = `${fecha(piz.lunes)} – ${fecha(pizSumar(piz.lunes, 6))}`;
  $("pizDias").innerHTML = dias.map((x) => `
    <button type="button" data-piz-dia="${x.f}" aria-pressed="${x.f === piz.dia}" class="${x.hoy ? "hoy" : ""}">${x.nombre.slice(0, 3)}<b>${pizFecha(x.f).getDate()}</b>${x.revisar ? `<i title="Por revisar">⚠</i>` : ""}</button>`).join("");
  $("pizContenido").style.setProperty("--piz-cols", dias.map((x) => (x.hoy ? "minmax(0,1.6fr)" : "minmax(0,1fr)")).join(" "));
  $("pizContenido").innerHTML = dias.map((x) => `
    <section class="piz-dia${x.hoy ? " hoy" : ""}${x.f === piz.dia ? " elegido" : ""}" aria-label="${x.nombre} ${pizFecha(x.f).getDate()}">
      <h2>${x.hoy ? "Hoy, " + x.nombre.toLowerCase() : x.nombre} ${pizFecha(x.f).getDate()}</h2>
      <div class="piz-lista">
        ${x.faltan.map(pizFalta).join("")}${x.ir.map(pizTarjeta).join("")}
        ${x.auto.length ? `<p class="piz-sep">Ingreso autónomo</p>${x.auto.map(pizLinea).join("")}` : ""}
        ${x.ir.length || x.auto.length || x.faltan.length ? "" : `<p class="piz-vacio">Sin ingresos</p>`}
      </div>
    </section>`).join("");
  $("pizNotas").innerHTML = `<div class="piz-notas-lista"><strong>Notas:</strong> ${d.notas.length ? d.notas.map((n) => `
      <span class="piz-nota">${escapar(n.texto)} <button type="button" data-piz="quitar-nota" data-id="${n.id}" aria-label="Quitar nota">×</button></span>`).join("") : `<span class="nota">No hay notas.</span>`}</div>
    <button type="button" class="btn" data-piz="nota">+ Nota</button>`;
  piz.cambiados = new Set();
  pizCaber();
}

// En pantallas de computadora la letra se reduce un poco (hasta 78 %) si así cabe la semana completa
// sin bajar. Si ni así cabe, la página se desplaza hacia abajo: nunca se corta nada.
function pizCaber() {
  const c = $("pizContenido");
  c.style.removeProperty("--k");
  if ($("vistaPizarra").hidden || innerWidth <= 1200) return;
  const sobra = () => document.documentElement.scrollHeight > innerHeight + 1;
  let k = 1;
  while (sobra() && k > 0.78) { k -= 0.02; c.style.setProperty("--k", k.toFixed(2)); }
  if (sobra()) c.style.setProperty("--k", "0.9");
}
window.addEventListener("resize", () => { clearTimeout(piz.medir); piz.medir = setTimeout(pizCaber, 120); });

// Diferencias con el Reporte de Limpieza (las calcula la base; se quitan solas al corregir en cualquiera de los dos)
const pizAvisos = (i) => (i.al?.t || []).map((t) => `<span class="piz-dif">⚠ ${escapar(t)}</span>`).join("");
const pizUsar = (i) => i.al && (i.al.p !== undefined || i.al.n !== undefined)
  ? `<button type="button" class="btn piz-ancho" data-piz="usar" data-id="${i.id}">Usar ${pizPN({ p: i.al.p ?? i.p, n: i.al.n ?? i.n })} de Limpieza</button>` : "";
const pizFalta = (x) => `<button type="button" class="piz-dif piz-falta" data-piz="traer" data-casa="${x.casa_id}" data-f="${x.f}">⚠ Limpieza: entra ${escapar(x.casa)} ${pizPN(x)} y no está aquí. <u>Agregar</u></button>`;

function pizTarjeta(i) {
  const clase = i.ok ? "ok" : i.modo === "pendiente" ? "falta" : "va";
  const abierta = piz.abierto === i.id;
  return `
    <article class="piz-caso ${clase}${piz.cambiados.has(i.id) ? " cambio" : ""}">
      <button type="button" class="piz-abrir" data-piz="abrir" data-id="${i.id}" aria-expanded="${abierta}">
        <span class="piz-fila"><strong class="piz-casa" title="${escapar(i.casa)}">${escapar(pizCorto(i))}</strong><strong>${pizPN(i)}</strong></span>
        <span class="piz-fila"><span class="piz-huesped">${i.huesped ? escapar(i.huesped) : "<em>Falta huésped</em>"}${i.cobro ? ' <strong class="piz-cobro">$$</strong>' : ""}${i.nota && !abierta ? ' <span class="piz-hay-nota" title="Tiene nota">✎</span>' : ""}</span>
          <strong class="piz-hora">${i.ok ? "✓ " + pizHora(pizHoraDe(i.ok), i.f !== piz.datos.hoy) : pizHoraTexto(i)}</strong></span>
      </button>
      ${pizAvisos(i)}
      ${abierta ? `<div class="piz-mas">
        ${i.ok ? `<p>Completado por ${escapar(i.ok_por || "")}. Hora prevista: ${pizHoraTexto(i).toLowerCase()}.</p>` : ""}
        ${i.nota ? `<p>${escapar(i.nota)}</p>` : ""}
        <div class="piz-botones">${pizUsar(i)}
          <button type="button" class="btn ${i.ok ? "" : "primario"} piz-ancho" data-piz="completar" data-id="${i.id}">${i.ok ? "↩ Deshacer" : "✓ Completar"}</button>
          <button type="button" class="btn" data-piz="editar" data-id="${i.id}">Editar</button>
          ${i.mapa ? `<a class="btn piz-mapa" href="${escapar(i.mapa)}" target="_blank" rel="noopener">Ubicación</a>` : ""}
          <button type="button" class="btn peligro piz-borrar" data-piz="eliminar" data-id="${i.id}">Eliminar</button>
        </div></div>` : ""}
    </article>`;
}

function pizLinea(i) {
  const abierta = piz.abierto === i.id;
  return `
    <article class="piz-auto${piz.cambiados.has(i.id) ? " cambio" : ""}">
      <button type="button" class="piz-abrir" data-piz="abrir" data-id="${i.id}" aria-expanded="${abierta}">
        <span class="piz-fila"><span class="piz-huesped"><span class="piz-flecha">➜</span> <strong>${escapar(i.casa)}</strong> ${escapar(i.huesped || "")}${i.cobro ? ' <strong class="piz-cobro">$$</strong>' : ""}</span><strong>${pizPN(i)}</strong></span>
        ${i.nota && !abierta ? `<span class="piz-nota-auto">${escapar(i.nota)}</span>` : ""}
      </button>
      ${pizAvisos(i)}
      ${abierta ? `<div class="piz-mas">
        <input type="text" maxlength="60" data-piz-nota="${i.id}" value="${escapar(i.nota || "")}" placeholder="Nota corta (opcional)" aria-label="Nota de ${escapar(i.casa)}">
        <div class="piz-botones">${pizUsar(i)}
          <button type="button" class="btn primario piz-ancho" data-piz="guardar-nota" data-id="${i.id}">Guardar nota</button>
          <button type="button" class="btn" data-piz="editar" data-id="${i.id}">Editar</button>
        </div></div>` : ""}
    </article>`;
}

// ---------- Acciones ----------
$("vistaPizarra").addEventListener("click", async (e) => {
  const dia = e.target.closest("[data-piz-dia]");
  if (dia) { piz.dia = dia.dataset.pizDia; return pizPintar(); }
  const b = e.target.closest("[data-piz]");
  if (!b) return;
  const id = Number(b.dataset.id) || null;
  const i = id && piz.datos?.ingresos.find((x) => x.id === id);
  switch (b.dataset.piz) {
    case "semana": {
      const n = Number(b.dataset.n);
      piz.lunes = n ? pizSumar(piz.lunes, n * 7) : pizLunes(pizHoy());
      piz.dia = n ? piz.lunes : pizHoy();
      piz.abierto = null;
      return pizCargar(true);
    }
    case "abrir": piz.abierto = piz.abierto === id ? null : id; return pizPintar();
    case "completar": piz.abierto = null;
      return pizHacer(b, () => db.rpc("ing_completar", { p_id: id, p_si: !i.ok }), i.ok ? `${i.casa}: vuelve a pendientes.` : `${i.casa}: check-in completado.`);
    case "eliminar":
      if (!confirm(`¿Eliminar el ingreso de ${i.casa} del ${fecha(i.f)}? Solo se quita de la pizarra, no de Limpieza.`)) return;
      return pizHacer(b, () => db.rpc("ing_eliminar", { p_id: id }), "Ingreso eliminado.");
    case "guardar-nota": return pizGuardarNota(b, id);
    case "editar": return pizFormulario(i);
    case "nuevo": return pizFormulario(null);
    case "usar": return pizHacer(b, () => db.rpc("ing_guardar", { p: { id, ...(i.al.p !== undefined && { personas: i.al.p }), ...(i.al.n !== undefined && { noches: i.al.n }) } }), `${i.casa}: corregido con los datos de Limpieza.`);
    case "traer": return pizFormulario(null, { ...piz.datos.faltan.find((x) => x.casa_id === Number(b.dataset.casa) && x.f === b.dataset.f), modo: "pendiente" });
    case "casas": return pizCasas();
    case "nota": {
      const t = prompt("Nota para el equipo (se ve también en la pantalla de la oficina):")?.trim();
      if (!t) return;
      return pizHacer(b, () => db.rpc("ing_nota_guardar", { p_texto: t.slice(0, 300) }), "Nota agregada.");
    }
    case "quitar-nota":
      if (!confirm("¿Quitar esta nota?")) return;
      return pizHacer(b, () => db.rpc("ing_nota_eliminar", { p_id: id }), "Nota quitada.");
  }
});
function pizGuardarNota(b, id) {
  const t = document.querySelector(`[data-piz-nota="${id}"]`).value.trim();
  document.activeElement?.blur();
  piz.abierto = null;
  return pizHacer(b, () => db.rpc("ing_guardar", { p: { id, nota: t } }), t ? "Nota guardada." : "Nota quitada.");
}
$("pizContenido").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset.pizNota) pizGuardarNota(e.target.closest(".piz-mas").querySelector("button"), Number(e.target.dataset.pizNota));
});
$("pizContenido").addEventListener("focusout", () => setTimeout(() => {
  if (piz.pendiente && !$("pizContenido").contains(document.activeElement)) pizPintar();
}, 150));

// ---------- Ventana: agregar o editar ----------
async function pizCargarCasas() {
  const { data, error } = await db.rpc("ing_casas_lista");
  if (error) { fallo(error, "No se pudieron cargar las propiedades."); return false; }
  piz.casas = data;
  return true;
}
const pizCerrar = () => { $("pizModal").hidden = true; $("pizModal").innerHTML = ""; piz.form = null; };

async function pizFormulario(i, previo) {
  if (!(await pizCargarCasas())) return;
  piz.form = i ? { ...i } : previo || { f: piz.dia >= piz.lunes ? (piz.datos.hoy >= piz.lunes && piz.datos.hoy <= pizSumar(piz.lunes, 6) ? piz.datos.hoy : piz.dia) : piz.lunes, modo: "pendiente", tipo: null };
  const x = piz.form;
  const casas = piz.casas.filter((c) => c.activa || c.id === x.casa_id);
  const opc = (t) => casas.filter((c) => c.tipo === t).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }))
    .map((c) => `<option value="${c.id}" ${c.id === x.casa_id ? "selected" : ""}>${escapar(c.nombre)}</option>`).join("");
  $("pizModal").innerHTML = `
    <form class="piz-ventana" role="dialog" aria-modal="true" aria-labelledby="pizTitulo" novalidate>
      <div class="piz-cab"><h2 id="pizTitulo">${i ? `${escapar(i.casa)} · ${fecha(i.f)}` : "Agregar ingreso"}</h2><button type="button" class="btn-icono grande" data-piz-m="cerrar" aria-label="Cerrar">×</button></div>
      <fieldset class="piz-grupo"><legend>${i?.hv ? "Viene de Limpieza (se puede modificar)" : "Propiedad y estadía"}</legend>
        <div class="piz-dos">
          <label>Propiedad <select name="casa_id" required><option value="">Elige…</option><optgroup label="Hay que ir">${opc("ir")}</optgroup><optgroup label="Ingreso autónomo">${opc("auto")}</optgroup></select></label>
          <label>Personas <input name="personas" type="number" min="0" max="99" inputmode="numeric" value="${x.p ?? ""}"></label>
          <label>Entra <input name="fecha" type="date" value="${x.f}" required></label>
          <label><span>Sale <span id="pizNoches" class="nota"></span></span> <input name="sale" type="date" value="${x.n ? pizSumar(x.f, x.n) : ""}"></label>
        </div>
        ${x.al ? `<div class="piz-limp">${x.al.t.map((t) => `<div>⚠ ${escapar(t)}</div>`).join("")}<div class="nota">Verifica cuál es el correcto y corrige aquí o en Limpieza. La pizarra no cambia Limpieza.</div></div>` : ""}
      </fieldset>
      <div class="piz-dos">
        <label>Huésped <input name="huesped" type="text" maxlength="80" value="${escapar(x.huesped || "")}" autocomplete="off"></label>
        <label>Tipo de ingreso <select name="tipo"><option value="ir">Hay que ir</option><option value="auto">Ingreso autónomo</option></select></label>
      </div>
      <div class="piz-solo-ir">
        <p class="piz-etq">Hora de ingreso</p>
        <div class="piz-modos">${[["pendiente", "Sin hora"], ["fija", "Hora fija"], ["rango", "Entre dos horas"]].map(([v, t]) => `<label><input type="radio" name="hora_modo" value="${v}" ${x.modo === v ? "checked" : ""}><span>${t}</span></label>`).join("")}</div>
        <div class="piz-dos" id="pizHoras">
          <label><span id="pizEtqHora">Hora</span> <input name="hora" type="time" value="${x.h || ""}"></label>
          <label id="pizHasta">Hasta <input name="hora_fin" type="time" value="${x.h2 || ""}"></label>
        </div>
      </div>
      <label class="check-linea"><input name="cobro" type="checkbox" ${x.cobro ? "checked" : ""}> $$ Venta por cobrar</label>
      <label>Nota (opcional) <input name="nota" type="text" maxlength="160" value="${escapar(x.nota || "")}"></label>
      <p id="pizError" class="aviso" role="alert" hidden></p>
      <div class="sec-botones piz-pie">
        ${i ? `<button type="button" class="btn peligro" data-piz-m="eliminar">Eliminar</button>` : ""}
        <button type="button" class="btn" data-piz-m="cerrar">Cancelar</button><button type="submit" class="btn primario">Guardar</button></div>
      ${i ? `<details class="piz-bitacora"><summary>Bitácora</summary><div id="pizHistorial" class="nota">Cargando…</div></details>` : ""}
    </form>`;
  $("pizModal").hidden = false;
  const f = $("pizModal").querySelector("form");
  f.tipo.value = x.tipo || "ir";
  pizAjustar(f);
  (i ? f.huesped : f.casa_id).focus();
}

const pizNochesDe = (f) => f.sale.value && f.fecha.value ? Math.round((pizFecha(f.sale.value) - pizFecha(f.fecha.value)) / 86400000) : null;
function pizAjustar(f) {
  const n = pizNochesDe(f);
  $("pizNoches").textContent = n === null ? "" : n > 0 ? `(${n} ${n === 1 ? "noche" : "noches"})` : "";
  const auto = f.tipo.value === "auto";
  f.querySelector(".piz-solo-ir").hidden = auto;
  f.nota.maxLength = auto ? 60 : 160;
  const modo = f.hora_modo.value;
  $("pizHoras").hidden = modo === "pendiente";
  $("pizHasta").hidden = modo !== "rango";
  $("pizEtqHora").textContent = modo === "rango" ? "Desde" : "Hora";
}
$("pizModal").addEventListener("input", (e) => { const f = e.target.closest("form.piz-ventana"); if (f?.casa_id) pizAjustar(f); });
$("pizModal").addEventListener("change", (e) => {
  const f = e.target.closest("form.piz-ventana");
  if (!f?.casa_id) return;
  if (e.target.name === "casa_id") { const c = piz.casas.find((k) => k.id === Number(f.casa_id.value)); if (c) f.tipo.value = c.tipo; }
  if (e.target.name === "fecha" && piz.form?.n && f.fecha.value) f.sale.value = pizSumar(f.fecha.value, piz.form.n);
  pizAjustar(f);
});
$("pizModal").addEventListener("toggle", async (e) => {
  if (!e.target.matches?.(".piz-bitacora") || !e.target.open) return;
  const { data, error } = await db.rpc("ing_historial", { p_id: piz.form.id });
  $("pizHistorial").innerHTML = error ? "No se pudo cargar." : data.map((b) => `<p>${fechaHora(b.en)} · <strong>${escapar(b.quien)}</strong> · ${escapar(b.detalle || "")}</p>`).join("");
}, true);

$("pizModal").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.casa_id) return;
  const mal = (t) => { $("pizError").textContent = t; $("pizError").hidden = false; };
  $("pizError").hidden = true;
  const n = pizNochesDe(f);
  if (!f.casa_id.value) return mal("Elige la propiedad.");
  if (!f.fecha.value) return mal("Indica la fecha de ingreso.");
  if (n !== null && n < 1) return mal("La fecha de salida debe ser después de la de ingreso.");
  const ir = f.tipo.value === "ir";
  const modo = ir ? f.hora_modo.value : "pendiente";
  if (modo !== "pendiente" && !f.hora.value) return mal("Indica la hora de ingreso.");
  if (modo === "rango" && !(f.hora_fin.value > f.hora.value)) return mal('La hora "Desde" debe ser anterior a la hora "Hasta".');
  const x = piz.form;
  const todo = {
    casa_id: Number(f.casa_id.value), fecha: f.fecha.value, tipo: f.tipo.value, huesped: f.huesped.value.trim(),
    personas: f.personas.value === "" ? null : Number(f.personas.value), noches: n, cobro: f.cobro.checked, nota: f.nota.value.trim(),
    hora_modo: modo, hora: modo === "pendiente" ? null : f.hora.value, hora_fin: modo === "rango" ? f.hora_fin.value : null
  };
  // Al editar solo se envía lo que cambió, para no pisar lo que otra persona haya guardado mientras tanto
  let p = todo;
  if (x.id) {
    const antes = { casa_id: x.casa_id, fecha: x.f, tipo: x.tipo, huesped: x.huesped || "", personas: x.p ?? null, noches: x.n ?? null, cobro: !!x.cobro, nota: x.nota || "" };
    p = { id: x.id };
    Object.keys(antes).forEach((k) => { if (todo[k] !== antes[k]) p[k] = todo[k]; });
    if (todo.hora_modo !== x.modo || (todo.hora || "") !== (x.h || "") || (todo.hora_fin || "") !== (x.h2 || "")) Object.assign(p, { hora_modo: todo.hora_modo, hora: todo.hora, hora_fin: todo.hora_fin });
    if (Object.keys(p).length === 1) return pizCerrar();
  }
  await conBoton(f.querySelector('[type="submit"]'), async () => {
    const { error } = await db.rpc("ing_guardar", { p });
    if (error) return mal(error.message || "No se pudo guardar.");
    pizCerrar();
    piz.abierto = null;
    avisar("Ingreso guardado.");
    if (p.fecha && (p.fecha < piz.lunes || p.fecha > pizSumar(piz.lunes, 6))) piz.lunes = pizLunes(p.fecha);
    if (p.fecha) piz.dia = p.fecha;
    await pizCargar(true);
  });
});

// ---------- Ventana: propiedades de la pizarra ----------
async function pizCasas() {
  if (!(await pizCargarCasas())) return;
  $("pizModal").innerHTML = `
    <div class="piz-ventana" role="dialog" aria-modal="true" aria-labelledby="pizTitulo">
      <div class="piz-cab"><h2 id="pizTitulo">Propiedades de la pizarra</h2><button type="button" class="btn-icono grande" data-piz-m="cerrar" aria-label="Cerrar">×</button></div>
      <p class="nota">El tipo es el habitual de cada casa; en un ingreso puntual se puede cambiar. Las marcadas «Limpieza» llegan solas del Reporte de Limpieza; las demás se agregan a mano.</p>
      <div class="piz-nueva"><input id="pizNuevaCasa" type="text" maxlength="40" placeholder="Nueva propiedad" aria-label="Nueva propiedad"><button type="button" class="btn primario" data-piz-m="casa-nueva">Agregar</button></div>
      <div class="piz-casas">${piz.casas.slice().sort((a, b) => b.activa - a.activa || a.nombre.localeCompare(b.nombre, "es", { numeric: true })).map((c) => `
        <div class="piz-casa-fila${c.activa ? "" : " inactiva"}" data-casa="${c.id}">
          <input type="text" maxlength="40" value="${escapar(c.nombre)}" aria-label="Nombre">
          <select aria-label="Tipo de ${escapar(c.nombre)}"><option value="ir" ${c.tipo === "ir" ? "selected" : ""}>Hay que ir</option><option value="auto" ${c.tipo === "auto" ? "selected" : ""}>Autónomo</option></select>
          <span class="chip-p ${c.hv ? "ok" : ""}">${c.hv ? "Limpieza" : "A mano"}</span>
          <button type="button" class="enlace" data-piz-m="casa-alternar">${c.activa ? "Ocultar" : "Mostrar"}</button>
        </div>`).join("")}</div>
    </div>`;
  $("pizModal").hidden = false;
}
async function pizCasaGuardar(fila, cambio = {}) {
  const c = piz.casas.find((x) => x.id === Number(fila.dataset.casa));
  const n = { nombre: fila.querySelector("input").value.trim(), tipo: fila.querySelector("select").value, activa: c.activa, ...cambio };
  const { error } = await db.rpc("ing_casa_guardar", { p_id: c.id, p_nombre: n.nombre, p_tipo: n.tipo, p_activa: n.activa });
  if (error) { avisar(error.message, "error"); fila.querySelector("input").value = c.nombre; return; }
  Object.assign(c, n);
  avisar(`${n.nombre}: guardado.`);
  pizCargar(true);
}
$("pizModal").addEventListener("change", (e) => { const fila = e.target.closest("[data-casa]"); if (fila) pizCasaGuardar(fila); });

$("pizModal").addEventListener("click", async (e) => {
  if (e.target === $("pizModal")) { if (!piz.form) pizCerrar(); return; }   // con un formulario abierto no se pierde lo escrito
  const b = e.target.closest("[data-piz-m]");
  if (!b) return;
  if (b.dataset.pizM === "cerrar") return pizCerrar();
  if (b.dataset.pizM === "eliminar") {
    const i = piz.form;
    if (!confirm(`¿Eliminar el ingreso de ${i.casa} del ${fecha(i.f)}? Solo se quita de la pizarra, no de Limpieza.`)) return;
    return pizHacer(b, async () => { const r = await db.rpc("ing_eliminar", { p_id: i.id }); if (!r.error) pizCerrar(); return r; }, "Ingreso eliminado.");
  }
  if (b.dataset.pizM === "casa-alternar") {
    const fila = b.closest("[data-casa]");
    await pizCasaGuardar(fila, { activa: fila.classList.contains("inactiva") });
    return pizCasas();
  }
  if (b.dataset.pizM === "casa-nueva") {
    const nombre = $("pizNuevaCasa").value.trim();
    if (!nombre) return avisar("Escribe el nombre de la propiedad.", "error");
    const { error } = await db.rpc("ing_casa_guardar", { p_id: null, p_nombre: nombre, p_tipo: "ir", p_activa: true });
    if (error) return avisar(error.message, "error");
    avisar("Propiedad agregada.");
    return pizCasas();
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("pizModal").hidden) pizCerrar(); });

// =====================================================
// CONFIGURACIÓN › PANTALLAS (solo administradores)
// =====================================================
const pant = { lista: [] };
const pantDireccion = () => new URL("pantalla.html", location.href).href.split("#")[0];
async function cargarPantallas() {
  const { data, error } = await db.rpc("pantallas_lista");
  if (error) return fallo(error, "No se pudieron cargar las pantallas.");
  pant.lista = data;
}
function htmlPantallas() {
  return `
    <div class="det-seccion sin-margen">
      <h3>Autorizar una pantalla</h3>
      <p class="nota">Sirve para mostrar la Pizarra de ingresos en un televisor o monitor de la oficina sin iniciar sesión. En ese equipo abre <strong>${escapar(pantDireccion())}</strong>
        <button type="button" class="enlace" data-pant="copiar">Copiar dirección</button> y escribe aquí el código de 6 números que aparece.</p>
      <div class="fila-form pant-form">
        <label>Código <input id="pantCodigo" type="text" inputmode="numeric" maxlength="7" autocomplete="off" placeholder="000 000"></label>
        <label>Nombre de la pantalla <input id="pantNombre" type="text" maxlength="60" value="Pantalla oficina"></label>
        <label>Nombre del huésped <select id="pantCompleto"><option value="1">Nombre completo</option><option value="0">Nombre e inicial (Ana S.)</option></select></label>
        <button type="button" class="btn primario" data-pant="autorizar">Autorizar</button>
      </div>
      <p class="nota">La pantalla solo puede ver la pizarra: no edita ni abre otras secciones.</p>
    </div>
    <div class="det-seccion sin-margen">
      <h3>Pantallas autorizadas</h3>
      ${pant.lista.length ? pant.lista.map((s) => `
        <div class="pant-fila"><div><strong>${escapar(s.nombre)}</strong> <span class="chip-p ${s.conectada ? "ok" : "aviso"}">${s.conectada ? "Conectada" : `Sin señal desde ${fechaHora(s.ultima_senal)}`}</span>
          <span class="nota">Autorizada por ${escapar(s.autorizada_por || "")} el ${fechaHora(s.autorizada_en)} · ${s.nombre_completo ? "nombre completo" : "nombre e inicial"}</span></div>
          <button type="button" class="btn peligro chico" data-pant="desconectar" data-id="${s.id}">Desconectar</button></div>`).join("") : `<p class="nota">Todavía no hay pantallas autorizadas.</p>`}
    </div>`;
}
$("mantContenido").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-pant]");
  if (!b) return;
  if (b.dataset.pant === "copiar") {
    try { await navigator.clipboard.writeText(pantDireccion()); avisar("Dirección copiada."); } catch { prompt("Copia la dirección:", pantDireccion()); }
    return;
  }
  const repintar = async () => { await cargarPantallas(); if (mant.pestana === "pantallas") pintarMantenimiento(); };
  if (b.dataset.pant === "autorizar") {
    const codigo = $("pantCodigo").value.replace(/\D/g, "");
    if (codigo.length !== 6) return avisar("Escribe los 6 números que se ven en la pantalla.", "error");
    return conBoton(b, async () => {
      const { error } = await db.rpc("pantalla_autorizar", { p_codigo: codigo, p_nombre: $("pantNombre").value, p_completo: $("pantCompleto").value === "1" });
      if (error) return avisar(error.message, "error");
      avisar("Pantalla autorizada. La pizarra aparecerá sola en unos segundos.");
      await repintar();
    });
  }
  if (b.dataset.pant === "desconectar") {
    if (!confirm("¿Desconectar esta pantalla? Dejará de mostrar la pizarra y pedirá un código nuevo.")) return;
    const { error } = await db.rpc("pantalla_desconectar", { p_id: Number(b.dataset.id) });
    if (error) return avisar(error.message, "error");
    avisar("Pantalla desconectada.");
    return repintar();
  }
});
