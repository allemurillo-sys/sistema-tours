// =====================================================
// ITINERARIOS MANUALES (Reservas › Itinerarios)
// Documento "Itinerario de servicios" que el usuario arma para el cliente mientras
// THOT no es el sistema de reservas. Toma servicios, proveedores y tarifas del
// Tarifario final y la lista de Propiedades, pero NO los cambia: lo escrito a mano
// (servicio, proveedor, propiedad, precios) se queda solo en el itinerario.
// Lo ven, editan y eliminan (con justificación) Operaciones y Administración
// (permiso «itinerarios»). Cada cambio queda en la bitácora (lo arma la base de datos).
// Usa utilidades de panel.js y el documento de itinerario-doc.js.
// =====================================================

VISTAS.itinerarios = "vistaItinerarios";
const itn = {
  lista: [],
  filtro: { q: "", estado: "", usuario: "", desde: "" },
  verEliminados: false,
  ed: null,          // itinerario en edición
  sucio: false,
  sec: 0,
  tarifas: new Map() // "servicio|fecha" → precios TC en dólares por tipo de persona
};
const itnPuede = () => app.yo?.rol === "administrador" || app.permisos?.has("itinerarios");
const itnAdmin = () => app.yo?.rol === "administrador";
const ITN_ESTADOS = [["cotizado", "Cotizado"], ["proceso", "Proceso"], ["confirmado", "Confirmado"]];
const ITN_TIPOS = [
  ["ninos", "precio_nino", "Niños", "Niño"],
  ["estudiantes", "precio_estudiante", "Estudiantes", "Estudiante"],
  ["senior", "precio_senior", "Senior", "Senior"]
];
const ITN_CATEGORIA = { 1: "precio_adulto", 2: "precio_nino", 3: "precio_estudiante", 4: "precio_senior" };
const itnHoy = () => aTexto(new Date());
const itnNum = (v) => Math.max(0, Number(String(v ?? "").replace(",", ".")) || 0);
const itnEnt = (v) => Math.max(0, parseInt(v, 10) || 0);
const itnFechaCorta = (f) => (f ? fecha(f, { day: "2-digit", month: "short", year: "numeric" }) : "—");

function itnRevisarAcceso() {
  $("btnMenuItinerarios").hidden = !itnPuede();
  if (!itnPuede() && !$("vistaItinerarios").hidden) mostrarVista("reservas");
}
new MutationObserver(itnRevisarAcceso).observe($("usuarioNombre"), { childList: true, characterData: true, subtree: true });
itnRevisarAcceso();

document.addEventListener("vista-abierta", (e) => {
  if (e.detail !== "itinerarios") return;
  if (!itnPuede()) return mostrarVista("reservas");
  if (!itn.ed) itnAbrirLista();
});
document.addEventListener("datos-actualizados", () => {
  if (!$("vistaItinerarios").hidden && !itn.ed && $("itnModal").hidden) itnAbrirLista();
});
window.addEventListener("beforeunload", (e) => { if (itn.ed && itn.sucio) { e.preventDefault(); e.returnValue = ""; } });

// =====================================================
// LISTA
// =====================================================
async function itnCargarLista() {
  let q = db.from("itinerarios")
    .select("id, numero, cliente, propiedad_id, propiedad_texto, fecha_inicio, creado_por, creado_en, actualizado_por, actualizado_en, eliminado_en, eliminado_motivo, enlace_activo, prepago_usd, prepago_crc, itinerario_servicios(estado, moneda, subtotal, orden_p, componentes)")
    .order("fecha_inicio", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(500);
  if (!itn.verEliminados) q = q.is("eliminado_en", null);
  const { data, error } = await q;
  if (error) { fallo(error, "No se pudieron cargar los itinerarios."); return false; }
  itn.lista = data || [];
  return true;
}

async function itnAbrirLista() {
  itn.ed = null; itn.sucio = false;
  if (!(await itnCargarLista())) return;
  itnPintarLista();
}

const itnPropiedad = (x) => x.propiedad_id ? (app.propiedades.find((p) => p.id === x.propiedad_id)?.nombre ?? "") : (x.propiedad_texto ? `Otro: ${x.propiedad_texto}` : "—");

function itnTotalesFila(x) {
  const t = { USD: 0, CRC: 0, cot: 0, pro: 0, con: 0 };
  (x.itinerario_servicios || []).forEach((s) => {
    t[s.moneda === "CRC" ? "CRC" : "USD"] += Number(s.subtotal) || 0;
    t[s.estado === "confirmado" ? "con" : s.estado === "proceso" ? "pro" : "cot"]++;
  });
  return t;
}

function itnFiltrada() {
  const f = itn.filtro;
  const q = normTar(f.q).trim();
  return itn.lista.filter((x) => {
    if (q) {
      const texto = normTar(`${x.numero} ${x.cliente} ${itnPropiedad(x)} ${(x.itinerario_servicios || []).flatMap((s) => [s.orden_p, ...(s.componentes || []).map((c) => c.orden_p)]).filter(Boolean).join(" ")}`);
      if (!texto.includes(q)) return false;
    }
    if (f.usuario && x.creado_por !== f.usuario) return false;
    if (f.desde && !(x.fecha_inicio >= f.desde)) return false;
    if (f.estado) {
      const t = itnTotalesFila(x);
      if (f.estado === "cotizado" && !t.cot) return false;
      if (f.estado === "proceso" && !t.pro) return false;
      if (f.estado === "confirmado" && (t.cot || t.pro || !t.con)) return false;
    }
    return true;
  });
}

function itnPintarLista() {
  const usuarios = [...new Set(itn.lista.map((x) => x.creado_por))].map((id) => ({ id, n: nombrePerfil(id) || "—" })).sort((a, b) => a.n.localeCompare(b.n));
  const f = itn.filtro;
  const filas = itnFiltrada();
  $("itnContenido").innerHTML = `
    <div class="itn-barra">
      <p class="nota">Documentos para el cliente. La fecha de cada itinerario es la de su primer servicio.</p>
      <button type="button" class="btn primario" data-itn="nuevo">+ Nuevo itinerario</button>
    </div>
    <div class="itn-filtros">
      <label class="itn-f-buscar">Buscar<input type="search" data-itn-f="q" value="${escapar(f.q)}" placeholder="Cliente, propiedad, IT-… o P…"></label>
      <label>Estado de servicios<select data-itn-f="estado">
        <option value="">Todos</option>
        <option value="cotizado" ${f.estado === "cotizado" ? "selected" : ""}>Con cotizados</option>
        <option value="proceso" ${f.estado === "proceso" ? "selected" : ""}>Con proceso</option>
        <option value="confirmado" ${f.estado === "confirmado" ? "selected" : ""}>Todo confirmado</option>
      </select></label>
      <label>Creado por<select data-itn-f="usuario"><option value="">Todos los usuarios</option>${usuarios.map((u) => `<option value="${u.id}" ${f.usuario === u.id ? "selected" : ""}>${escapar(u.n)}</option>`).join("")}</select></label>
      <label>Primer servicio desde<input type="date" data-itn-f="desde" value="${escapar(f.desde)}"></label>
      ${itnAdmin() ? `<label class="check-linea chico"><input type="checkbox" data-itn-f="eliminados" ${itn.verEliminados ? "checked" : ""}> Ver eliminados</label>` : ""}
    </div>
    ${filas.length ? `
    <div class="tabla-scroll">
      <table class="tabla itn-tabla">
        <thead><tr>
          <th scope="col">Itinerario</th><th scope="col">Cliente</th><th scope="col">Propiedad</th><th scope="col">Primer servicio</th>
          <th scope="col">Servicios</th><th scope="col" class="num">Total</th><th scope="col">Modificado</th><th scope="col">Acciones</th>
        </tr></thead>
        <tbody>${filas.map((x) => {
          const t = itnTotalesFila(x);
          const chips = [t.con ? `<span class="itd-chip itd-con">${t.con} Conf.</span>` : "", t.pro ? `<span class="itd-chip itd-pro">${t.pro} Proc.</span>` : "", t.cot ? `<span class="itd-chip itd-cot">${t.cot} Cot.</span>` : ""].join("");
          const total = `${t.USD || !t.CRC ? `<strong>${itdUSD(t.USD)}</strong>` : ""}${t.CRC ? `<div class="${t.USD ? "nota" : ""}">${t.USD ? "+ " : ""}${itdCRC(t.CRC)}</div>` : ""}`;
          const elim = !!x.eliminado_en;
          return `<tr class="${elim ? "inactivo" : ""}" data-id="${x.id}">
            <th scope="row">${escapar(x.numero)}${x.enlace_activo ? ` <span class="etiqueta" title="El cliente tiene un enlace activo">Enlace</span>` : ""}${elim ? `<div class="nota">Eliminado: ${escapar(x.eliminado_motivo || "")}</div>` : ""}</th>
            <td>${escapar(x.cliente)}</td>
            <td>${escapar(itnPropiedad(x))}</td>
            <td>${itnFechaCorta(x.fecha_inicio)}</td>
            <td><div class="itn-chips">${chips}</div></td>
            <td class="num">${total}</td>
            <td>${fechaHora(x.actualizado_en)}<div class="nota">${escapar(nombrePerfil(x.actualizado_por || x.creado_por))}</div></td>
            <td><div class="itn-acciones">
              <button type="button" class="enlace" data-itn="ver">Ver</button>
              ${elim ? `<button type="button" class="enlace" data-itn="bitacora">Bitácora</button>` : `
              <button type="button" class="enlace" data-itn="editar">Editar</button>
              <button type="button" class="enlace" data-itn="compartir">Imprimir / Enviar</button>
              <button type="button" class="enlace peligro" data-itn="eliminar">Eliminar</button>`}
            </div></td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>` : `<p class="itn-vacio">${itn.lista.length ? "Ningún itinerario coincide con la búsqueda." : "Todavía no hay itinerarios. Crea el primero con «+ Nuevo itinerario»."}</p>`}`;
}

// =====================================================
// EDITOR
// =====================================================
function itnServVacio(base) {
  return {
    k: ++itn.sec, id: null, orden: "", fecha: base?.fecha || "", hora: "", estado: "cotizado",
    servicio_id: null, servicio_nombre: "", manual: false, buscar: "",
    operador_nombre: "", operador_manual: false,
    tarifa_modo: "persona", moneda: "USD",
    adultos: base?.adultos ?? 2, ninos: base?.ninos ?? null, estudiantes: base?.estudiantes ?? null, senior: base?.senior ?? null,
    precio_adulto: 0, precio_nino: 0, precio_estudiante: 0, precio_senior: 0, precio_servicio: 0,
    transporte: false, pickup_lugar: "", pickup_hora: "", dropoff_lugar: "", notas: "", notaAbierta: false,
    paquete_id: null, incluye: "", componentes: [], compAbierto: false,   // paquetes.js
    tar: null, editados: new Set(), fechaGuardada: null, pLibre: null
  };
}

function itnDesdeBD(x, servicios) {
  return {
    id: x.id, numero: x.numero, creado_en: x.creado_en, creado_por: x.creado_por,
    cliente: x.cliente, propiedad_id: x.propiedad_id, propiedad_texto: x.propiedad_texto || "",
    propOtra: !x.propiedad_id && !!x.propiedad_texto,
    prepago_usd: Number(x.prepago_usd) || 0, prepago_crc: Number(x.prepago_crc) || 0,
    inicioGuardado: x.fecha_inicio, enlace_activo: x.enlace_activo,
    servicios: servicios.map((s) => ({
      ...itnServVacio(),
      id: s.id, orden: (s.orden_p || "").slice(1), fecha: s.fecha, hora: hora(s.hora), estado: s.estado,
      servicio_id: s.servicio_id, servicio_nombre: s.servicio_nombre, manual: !s.servicio_id && !s.paquete_id,
      paquete_id: s.paquete_id, incluye: s.incluye || "", componentes: (s.componentes || []).map((c) => ({ ...c, orden: (c.orden_p || "").slice(1) })),
      operador_nombre: s.operador_nombre || "", operador_manual: !!s.operador_manual,
      tarifa_modo: s.tarifa_modo, moneda: s.moneda,
      adultos: s.adultos, ninos: s.ninos, estudiantes: s.estudiantes, senior: s.senior,
      precio_adulto: Number(s.precio_adulto), precio_nino: Number(s.precio_nino), precio_estudiante: Number(s.precio_estudiante),
      precio_senior: Number(s.precio_senior), precio_servicio: Number(s.precio_servicio),
      transporte: s.transporte, pickup_lugar: s.pickup_lugar || "", pickup_hora: hora(s.pickup_hora), dropoff_lugar: s.dropoff_lugar || "",
      notas: s.notas || "", notaAbierta: !!s.notas, fechaGuardada: s.fecha,
      editados: new Set(["precio_adulto", "precio_nino", "precio_estudiante", "precio_senior", "precio_servicio"])  // lo guardado no se pisa
    }))
  };
}

async function itnNuevo() {
  await paqCargarLista();
  itn.ed = {
    id: null, numero: null, creado_en: new Date().toISOString(), creado_por: app.yo?.id,
    cliente: "", propiedad_id: null, propiedad_texto: "", propOtra: false,
    prepago_usd: 0, prepago_crc: 0, inicioGuardado: null, enlace_activo: false,
    servicios: [itnServVacio({ fecha: itnHoy() })]
  };
  itn.sucio = false;
  itnPintarEditor();
}

async function itnEditar(id) {
  const [a, b] = await Promise.all([
    db.from("itinerarios").select("*").eq("id", id).single(),
    db.from("itinerario_servicios").select("*").eq("itinerario_id", id).order("fecha").order("hora", { nullsFirst: false }).order("orden_p")
  ]);
  if (a.error || b.error) return fallo(a.error || b.error, "No se pudo abrir el itinerario.");
  if (a.data.eliminado_en) return avisar("Ese itinerario fue eliminado.", "error");
  itn.ed = itnDesdeBD(a.data, b.data || []);
  itn.sucio = false;
  await paqCargarLista();
  await itnCargarTarifas(itn.ed.servicios);
  itn.ed.servicios.forEach((s) => {
    if (s.paquete_id) {   // el precio guardado que sigue igual al del paquete se recalcula si cambia el grupo
      const ref = paqPrecio(paqPorId(s.paquete_id), paqTotalPersonas(s), s.fecha);
      if (ref) s.editados = new Set([...s.editados].filter((c) => Math.abs(itnNum(s[c]) - Number(ref[c] ?? 0)) > 0.004));
    }
    itnAplicarTarifa(s);
  });
  itnPintarEditor();
}

const itnServ = (k) => itn.ed?.servicios.find((s) => s.k === Number(k));
const itnOrdenar = () => itn.ed.servicios.sort((a, b) =>
  (a.fecha || "9999").localeCompare(b.fecha || "9999") || (a.hora || "99").localeCompare(b.hora || "99") || a.k - b.k);

// ---------- Tarifario ----------
// Servicios del Tarifario final agrupados por nombre (un mismo servicio puede tener varios proveedores)
function itnCatalogo() {
  const m = new Map();
  (app.opcionesTarifario || []).filter((o) => o.servicio_id).forEach((o) => {
    if (!m.has(o.nombre)) m.set(o.nombre, []);
    m.get(o.nombre).push(o);
  });
  return [...m.entries()].map(([nombre, ops]) => ({ nombre, ops: ops.sort((a, b) => a.operador.localeCompare(b.operador)) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

async function itnCargarTarifas(lista) {
  for (const s of lista) if (s.paquete_id && s.fecha) await paqCargarCostos(itnIdsPaquete(s), s.fecha);
  const faltan = new Map();
  lista.forEach((s) => {
    if (!s.servicio_id || !s.fecha) return;
    const k = `${s.servicio_id}|${s.fecha}`;
    if (!itn.tarifas.has(k)) faltan.set(k, { servicio_id: Number(s.servicio_id), fecha: s.fecha });
  });
  if (!faltan.size) return;
  const { data, error } = await db.rpc("tarifas_actividades", { p_items: [...faltan.values()] });
  if (error) { console.error("Tarifas:", error); return; }
  (data || []).forEach((t) => {
    const r = { precio_adulto: null, precio_nino: null, precio_estudiante: null, precio_senior: null, precio_servicio: null };
    (t.precios || []).forEach((p) => {
      if (p.tc == null) return;
      const campo = ITN_CATEGORIA[p.categoria_id];
      if (campo) { if (r[campo] == null) r[campo] = Number(p.tc); }
      else if (r.precio_servicio == null) r.precio_servicio = Number(p.tc);   // transporte / tipo de servicio: por servicio
    });
    itn.tarifas.set(`${t.servicio_id}|${t.fecha}`, Object.values(r).some((v) => v != null) ? r : null);
  });
}

// Pone las tarifas TC del Tarifario en los precios que el usuario no ha cambiado (solo en dólares)
function itnAplicarTarifa(s, forzar = false) {
  if (s.paquete_id) {
    s.tar = paqPrecio(paqPorId(s.paquete_id), paqTotalPersonas(s), s.fecha);
    if (s.moneda !== "USD") return;
    if (forzar) s.editados.clear();
    ["precio_adulto", "precio_nino", "precio_estudiante", "precio_senior"].forEach((c) => { if (!s.editados.has(c)) s[c] = s.tar?.[c] ?? 0; });
    return;
  }
  s.tar = s.servicio_id && s.fecha ? itn.tarifas.get(`${s.servicio_id}|${s.fecha}`) ?? null : null;
  if (!s.tar || s.moneda !== "USD") return;
  if (!s.id && !s.editados.size && s.tar.precio_adulto == null && s.tar.precio_servicio != null) s.tarifa_modo = "servicio";
  Object.keys(s.tar).forEach((campo) => {
    if (s.tar[campo] == null) return;
    if (forzar || !s.editados.has(campo)) { s[campo] = s.tar[campo]; if (forzar) s.editados.delete(campo); }
  });
}

// ---------- Paquetes (Tarifario › Paquetes) ----------
// El cliente ve el paquete como un solo servicio; el operador de cada parte es solo para el personal.
const itnIdsPaquete = (s) => [...s.componentes.map((c) => c.servicio_id),
  ...(paqPorId(s.paquete_id)?.componentes || []).flatMap((c) => (c.opciones || []).map((o) => o.servicio_id))];
function itnElegirPaquete(s, p) {
  s.paquete_id = p.id; s.orden = ""; s.pLibre = null; s.servicio_id = null; s.servicio_nombre = p.nombre; s.operador_nombre = p.proveedor; s.operador_manual = false;
  s.incluye = p.incluye || ""; s.tarifa_modo = "persona"; s.compAbierto = false; s.editados = new Set();
  s.componentes = p.componentes.map((c) => ({ etiqueta: c.etiqueta, orden: "", ...paqOpcion(c.opciones?.[0]) }));
  if (p.componentes.some((c) => normTar(c.etiqueta).includes("transporte"))) itnActivarTransporte(s);
}
function itnQuitarPaquete(s) { s.paquete_id = null; s.incluye = ""; s.componentes = []; }
// Texto «Incluye» según las partes; se rehace solo mientras nadie lo haya escrito distinto
function itnIncluyeAuto(s) {
  const l = s.componentes.map((c) => c.etiqueta.trim()).filter(Boolean).map((t) => (/^.[A-ZÁÉÍÓÚÑ]/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1)));
  if (l.length < 2) return l.join("");
  const ult = l.at(-1);
  return `${l.slice(0, -1).join(", ")} ${/^h?i(?!e)/i.test(ult) ? "e" : "y"} ${ult}`.slice(0, 300);
}
function itnCambiarPartes(s, cambio) {
  const solo = !s.incluye || s.incluye === itnIncluyeAuto(s) || s.incluye === paqPorId(s.paquete_id)?.incluye;
  cambio();
  if (solo) s.incluye = itnIncluyeAuto(s);
  else avisar("Revisa el texto «Incluye»: lo habías escrito a mano y no se cambió.");
}
function itnPartesCambiadas(s) {
  const n = (l) => l.map((c) => c.etiqueta).sort().join("|");
  return n(s.componentes) !== n(paqPorId(s.paquete_id)?.componentes || []);
}
function itnHtmlComp(s) {
  if (!s.paquete_id) return "";
  const conCosto = tarTieneAcceso();   // los netos solo los ve quien puede ver el Tarifario
  const r = paqCostoTotal(s.componentes, s, s.fecha);
  const def = paqPorId(s.paquete_id)?.componentes || [];
  const filas = r.partes.map(({ c, total, nota }, i) => {
    const ops = (def.find((d) => d.etiqueta === c.etiqueta)?.opciones || []).map(paqOpcion);
    const igual = (o) => (c.servicio_id ? o.servicio_id === c.servicio_id : !o.servicio_id && o.operador === c.operador);
    const sel = c.mano ? -1 : ops.findIndex(igual);
    const fija = def.some((d) => d.etiqueta === c.etiqueta) && !c.nueva;   // las agregadas aquí llevan nombre propio
    const mano = !fija || c.mano || (sel < 0 && !!c.operador);
    const fuente = c.servicio_id ? `${c.servicio} · ${c.operador}` : c.operador || "";
    const nombre = escapar(c.etiqueta || "servicio agregado");
    return `<div class="itn-comp-f" data-c="${i}">
      ${fija ? `<strong>${escapar(c.etiqueta)}</strong>` : `<input class="itn-comp-nom" data-itn-comp="etiqueta" value="${escapar(c.etiqueta)}" maxlength="60" placeholder="Ej.: Termales" aria-label="Nombre del servicio agregado">`}
      <span class="itn-p-caja ${itnErrorPComp(c) ? "itn-error" : ""}" title="${escapar(itnErrorPComp(c))}"><span>P</span><input inputmode="numeric" maxlength="5" data-itn-comp="orden" value="${escapar(c.orden || "")}" placeholder="Pendiente" aria-label="Número de orden de ${nombre}"></span>
      ${fija ? `<select data-itn-comp="op" aria-label="Operador de ${nombre}">
        ${sel < 0 && !mano ? `<option value="" selected>Por definir</option>` : ""}
        ${ops.map((o, j) => `<option value="${j}" ${!mano && j === sel ? "selected" : ""}>${escapar(o.operador)}${o.servicio ? ` · ${escapar(o.servicio)}` : ""}</option>`).join("")}
        <option value="otro" ${mano ? "selected" : ""}>Otro (buscar o escribir)</option>
      </select>` : ""}
      ${mano ? `<input data-itn-comp="fuente" list="itnTarifarioLista" value="${escapar(fuente)}" maxlength="320" placeholder="Busca en el Tarifario o escribe el operador" aria-label="Servicio del Tarifario u operador de ${nombre}">` : ""}
      ${conCosto ? `<span class="itn-comp-costo" data-vivo>${total == null ? "" : itdUSD(total)} ${nota ? `<span class="itn-ayuda ${nota === "cambiado" ? "itn-aviso" : ""}">${escapar(nota)}</span>` : ""}</span>
      <button type="button" class="enlace" data-itn-acc="comp-costo" aria-expanded="${!!c.editCosto}" aria-label="Cambiar la tarifa de ${nombre}">Cambiar</button>` : ""}
      <button type="button" class="enlace peligro" data-itn-acc="comp-quitar" aria-label="Quitar ${nombre}">Quitar</button>
      ${conCosto && c.editCosto ? `<div class="itn-comp-edit"><span>Tarifa que cobra el operador, con IVA si aplica:</span>
        <span class="itn-monto"><span>$</span><input inputmode="decimal" data-itn-comp="costo" value="${c.costo ?? ""}" placeholder="0" aria-label="Tarifa de ${nombre} en dólares"></span>
        <select data-itn-comp="cobro" aria-label="Cómo cobra ${nombre}"><option value="persona" ${c.cobro !== "grupo" ? "selected" : ""}>por persona</option><option value="grupo" ${c.cobro === "grupo" ? "selected" : ""}>por todo el grupo</option></select>
        ${c.servicio_id ? `<button type="button" class="enlace" data-itn-acc="comp-tarifario">↺ Usar la del Tarifario</button>` : ""}</div>` : ""}
    </div>`;
  }).join("");
  const venta = itnSubtotal(s);
  return `<details class="itn-comp" ${s.compAbierto ? "open" : ""}>
    <summary><strong>Operadores (${s.componentes.length})</strong> <span class="itn-ayuda">Solo personal, el cliente no los ve</span><span class="itn-aviso" data-itn-pend>${itnPendComp(s)}</span></summary>
    <div class="itn-comp-cuerpo">${filas}
      <div class="itn-comp-mas">
        ${def.filter((d) => !s.componentes.some((c) => c.etiqueta === d.etiqueta)).map((d) => `<button type="button" class="enlace" data-itn-acc="comp-volver" data-etiqueta="${escapar(d.etiqueta)}">+ ${escapar(d.etiqueta)}</button>`).join("")}
        <button type="button" class="enlace" data-itn-acc="comp-agregar">+ Agregar otro servicio (termales, etc.)</button>
      </div>
      <label class="itn-comp-inc">Incluye (lo ve el cliente)<input data-itn-s="incluye" value="${escapar(s.incluye)}" maxlength="300"></label>
      <div data-vivo>${itnPartesCambiadas(s) ? `<span class="itn-aviso">Cambiaste los servicios de este paquete: revisa el precio por persona.</span>` : ""}</div>
      ${conCosto ? `<div class="itn-comp-tot" data-vivo><span>Costo${r.faltan.length ? " parcial" : ""} (con IVA): <strong>${itdUSD(r.total)}</strong></span>
        ${s.moneda === "USD" && venta ? `<span class="${venta - r.total <= 0 ? "itn-aviso-rojo" : ""}">Ganancia${r.faltan.length ? " sin contar lo que falta" : ""}: <strong>${itdUSD(venta - r.total)}</strong></span>` : ""}
        ${r.faltan.length ? `<span class="itn-aviso">Falta costo: ${escapar(r.faltan.join(", "))}</span>` : ""}</div>` : ""}
    </div></details>`;
}
const itnPendComp = (s) => {
  const op = s.componentes.filter((c) => !c.operador).length, p = s.componentes.filter((c) => !c.orden).length;
  return [op ? `${op} por definir` : "", p ? `${p} sin Nº de orden` : ""].filter(Boolean).join(" · ");
};
// Avisos de los operadores sin redibujar (para pasar de un número a otro con Tab)
function itnAvisosComp(s) {
  const el = document.querySelector(`.itn-serv[data-k="${s.k}"] .itn-comp`);
  if (!el) return;
  el.querySelector("[data-itn-pend]").textContent = itnPendComp(s);
  el.querySelectorAll("[data-c]").forEach((f) => {
    const e = itnErrorPComp(s.componentes[f.dataset.c]), caja = f.querySelector(".itn-p-caja");
    caja.classList.toggle("itn-error", !!e); caja.title = e;
  });
  // Costos, totales e «Incluye», sin tocar los campos ni los botones
  const t = document.createElement("template");
  t.innerHTML = itnHtmlComp(s);
  const nuevos = t.content.querySelectorAll("[data-vivo]");
  el.querySelectorAll("[data-vivo]").forEach((v, i) => v.replaceWith(nuevos[i].cloneNode(true)));
  const inc = el.querySelector('[data-itn-s="incluye"]');
  if (inc !== document.activeElement) inc.value = s.incluye;
  itnRefrescarServ(s);
}
// Nº del itinerario donde ya se usa ese P (servicio u operador de un paquete), o vacío
async function itnPUsado(orden, servicioId) {
  const { data, error } = await db.rpc("itinerario_p_usado", { p_orden: "P" + orden.padStart(5, "0"), p_servicio: servicioId });
  if (error) console.error("Nº de orden:", error);
  return data || "";
}
// Redibuja solo tarifa y operadores (al cambiar las personas o el precio no se pierde el foco)
function itnRefrescarPaquete(s, conTarifa) {
  const el = document.querySelector(`.itn-serv[data-k="${s.k}"]`);
  if (!el || !s.paquete_id) return;
  const t = document.createElement("template");
  t.innerHTML = itnHtmlServ(s);
  (conTarifa ? [".itn-tarifa", ".itn-comp"] : [".itn-comp"]).forEach((c) => el.querySelector(c)?.replaceWith(t.content.querySelector(c)));
}
function itnActivarTransporte(s) {
  s.transporte = true;
  const lugar = itnLugarCliente();
  if (!s.pickup_lugar) s.pickup_lugar = lugar;
  if (!s.dropoff_lugar) s.dropoff_lugar = lugar;
  if (!s.pickup_hora && s.hora) s.pickup_hora = menos15(s.hora);
}

// ---------- Cálculos ----------
function itnSubtotal(s) {
  if (s.tarifa_modo === "servicio") return itnNum(s.precio_servicio);
  return Math.round((itnEnt(s.adultos) * itnNum(s.precio_adulto) + itnEnt(s.ninos) * itnNum(s.precio_nino)
    + itnEnt(s.estudiantes) * itnNum(s.precio_estudiante) + itnEnt(s.senior) * itnNum(s.precio_senior)) * 100) / 100;
}
function itnTotales() {
  const t = { USD: 0, CRC: 0, con: 0, pro: 0, cot: 0 };
  itn.ed.servicios.forEach((s) => {
    t[s.moneda] += itnSubtotal(s);
    t[s.estado === "confirmado" ? "con" : s.estado === "proceso" ? "pro" : "cot"]++;
  });
  t.saldoUSD = Math.max(0, Math.round((t.USD - itnNum(itn.ed.prepago_usd)) * 100) / 100);
  t.saldoCRC = Math.max(0, Math.round((t.CRC - itnNum(itn.ed.prepago_crc)) * 100) / 100);
  return t;
}

// Cuántas veces aparece un Nº P en este itinerario (servicios y operadores de los paquetes)
const itnVecesP = (n) => itn.ed.servicios.flatMap((x) => x.paquete_id ? x.componentes.map((c) => c.orden) : [x.orden])
  .filter((o) => o && o.padStart(5, "0") === n.padStart(5, "0")).length;
const itnErrorPComp = (c) => !c.orden ? "" : itnVecesP(c.orden) > 1 ? "Nº de orden repetido en este itinerario" : c.pLibre === false ? "Nº de orden ya usado en otro itinerario" : "";

// Problemas que impiden guardar (por servicio y generales)
function itnProblemas(s) {
  const f = [];
  const ed = itn.ed;
  if (s.paquete_id) {   // un paquete no tiene P propio: lo lleva cada operador (puede quedar pendiente)
    s.componentes.forEach((c) => { const e = itnErrorPComp(c); if (e) f.push(`${c.etiqueta || "Servicio agregado"}: ${e}`); });
    if (s.componentes.some((c) => !c.etiqueta.trim())) f.push("escribe el nombre del servicio agregado en «Operadores»");
  }
  else if (!/^\d{1,5}$/.test(s.orden)) f.push("Nº de orden: escribe los números después de la P");
  else if (itnVecesP(s.orden) > 1) f.push("Nº de orden repetido en este itinerario");
  else if (s.pLibre === false) f.push("Nº de orden ya usado en otro itinerario");
  if (!s.fecha) f.push("la fecha");
  else if (!s.id || s.fecha !== s.fechaGuardada) {
    if (s.fecha < itnHoy()) f.push("la fecha no puede ser anterior a hoy");
    else if (!s.id && ed.inicioGuardado && s.fecha < ed.inicioGuardado) f.push(`la fecha no puede ser anterior al primer servicio (${itnFechaCorta(ed.inicioGuardado)})`);
  }
  if (!s.servicio_nombre.trim()) f.push("el servicio");
  if (itnEnt(s.adultos) + itnEnt(s.ninos) + itnEnt(s.estudiantes) + itnEnt(s.senior) === 0) f.push("las personas");
  return f;
}
function itnProblemasGenerales() {
  const f = [];
  if (!itn.ed.cliente.trim()) f.push("Nombre del cliente");
  if (!itn.ed.propiedad_id && !itn.ed.propiedad_texto.trim()) f.push("Propiedad donde se hospeda");
  if (!itn.ed.servicios.length) f.push("Agrega al menos un servicio");
  return f;
}

// ---------- Pintar ----------
function itnPintarEditor() {
  const ed = itn.ed;
  const creador = nombrePerfil(ed.creado_por) || app.yo?.nombre || "";
  const props = (app.propiedades || []).filter((p) => p.activa !== false || p.id === ed.propiedad_id);
  $("itnContenido").innerHTML = `
    <datalist id="itnTarifarioLista">${(app.opcionesTarifario || []).filter((o) => o.servicio_id).map((o) => `<option value="${escapar(`${o.nombre} · ${o.operador}`)}"></option>`).join("")}</datalist>
    <div class="itn-ed-cab">
      <div>
        <button type="button" class="enlace" data-itn="volver">← Itinerarios</button>
        <h2 class="itn-ed-titulo">${ed.id ? `Editar itinerario <span>${escapar(ed.numero)}</span>` : "Nuevo itinerario"}</h2>
      </div>
      <div class="itn-ed-botones">
        <button type="button" class="btn" data-itn="vista">Vista previa</button>
        ${ed.id ? `<button type="button" class="btn" data-itn="compartir">Imprimir / Enviar</button>` : ""}
        <button type="button" class="btn primario" data-itn="guardar">Guardar</button>
      </div>
    </div>
    <div class="itn-ed">
      <div class="itn-ed-principal">
        <section class="itn-card">
          <h3>Encabezado</h3>
          <div class="itn-fila">
            <label>Fecha de creación<input value="${escapar(itdFechaCreacion(ed.creado_en))}" disabled><span class="itn-ayuda">Automática, no se puede editar</span></label>
            <label>Nombre del cliente<input data-itn-c="cliente" value="${escapar(ed.cliente)}" maxlength="120" autocomplete="off"></label>
            <label>Propiedad donde se hospeda
              <select data-itn-c="propiedad">
                <option value="">Elige la propiedad</option>
                ${props.map((p) => `<option value="${p.id}" ${!ed.propOtra && ed.propiedad_id === p.id ? "selected" : ""}>${escapar(p.nombre)}</option>`).join("")}
                <option value="otra" ${ed.propOtra ? "selected" : ""}>Otra (escribirla)</option>
              </select>
              ${ed.propOtra ? `<input data-itn-c="propiedad_texto" value="${escapar(ed.propiedad_texto)}" maxlength="120" placeholder="Nombre de la propiedad u hotel" aria-label="Propiedad escrita a mano"><span class="itn-ayuda">Se usa solo en este itinerario; no se agrega a la lista de propiedades</span>` : ""}
            </label>
          </div>
        </section>
        <div class="itn-serv-cab">
          <div><h3>Servicios (<span id="itnCuenta">${ed.servicios.length}</span>)</h3><span class="itn-ayuda">Se ordenan solos por fecha y hora</span></div>
          <button type="button" class="btn" data-itn="agregar">+ Agregar servicio</button>
        </div>
        <div id="itnServicios">${ed.servicios.map(itnHtmlServ).join("")}</div>
        ${ed.servicios.length > 1 ? `<div class="itn-serv-pie"><button type="button" class="btn" data-itn="agregar">+ Agregar servicio</button></div>` : ""}
      </div>
      <aside class="itn-ed-lado">
        <section class="itn-card" id="itnResumen"></section>
        ${ed.id ? `<section class="itn-card"><h3>Bitácora</h3><div id="itnBitCorta" class="nota">Cargando…</div><button type="button" class="enlace" data-itn="bitacora">Ver bitácora completa</button></section>` : ""}
        <p class="nota">Nada de este itinerario cambia el Tarifario, la lista de propiedades ni las reservas del sistema.</p>
        <p class="nota">Elaborado por: <strong>${escapar(creador)}</strong></p>
      </aside>
    </div>`;
  itnPintarResumen();
  if (ed.id) itnBitacoraCorta();
}

function itnOpcionesServicio(s) {
  const q = normTar(s.buscar).trim();
  const cat = itnCatalogo().filter((c) => !q || normTar(`${c.nombre} ${c.ops.map((o) => o.operador).join(" ")}`).includes(q));
  const sel = s.manual ? "" : s.servicio_nombre;
  const vig = (c) => c.ops.some((o) => o.hasta >= itnHoy());
  const op = (c) => `<option value="${escapar(c.nombre)}" ${c.nombre === sel ? "selected" : ""}>${escapar(c.nombre)}${c.ops.length > 1 ? ` (${c.ops.length} proveedores)` : ` · ${escapar(c.ops[0].operador)}`}</option>`;
  const actualFuera = sel && !s.paquete_id && !itnCatalogo().some((c) => c.nombre === sel);
  const paqs = paq.lista.filter((p) => p.id === s.paquete_id || (p.activo && (!q || normTar(`${p.nombre} ${p.proveedor} ${p.incluye || ""}`).includes(q))));
  return `<option value="">Elige el servicio</option>
    ${actualFuera ? `<option value="${escapar(sel)}" selected>${escapar(sel)} (ya no está en el Tarifario)</option>` : ""}
    ${paqs.length ? `<optgroup label="Paquetes">${paqs.map((p) => `<option value="paq:${p.id}" ${p.id === s.paquete_id ? "selected" : ""}>${escapar(p.nombre)} · ${escapar(p.proveedor)}</option>`).join("")}</optgroup>` : ""}
    ${cat.filter(vig).map(op).join("")}
    ${cat.some((c) => !vig(c)) ? `<optgroup label="Sin tarifa vigente">${cat.filter((c) => !vig(c)).map(op).join("")}</optgroup>` : ""}
    ${!cat.length && !paqs.length && q ? `<option disabled>Ninguno coincide con “${escapar(s.buscar)}”</option>` : ""}`;
}

function itnHtmlServ(s) {
  const probs = itnProblemas(s);
  const cat = !s.manual && !s.paquete_id && s.servicio_nombre ? itnCatalogo().find((c) => c.nombre === s.servicio_nombre) : null;
  const variosProv = cat && cat.ops.length > 1;
  const seg = (campo, val, opciones, etiqueta) => `<span class="itn-seg" role="group" aria-label="${etiqueta}">${opciones.map(([v, t]) =>
    `<button type="button" class="${val === v ? "on" : ""} ${campo === "estado" ? "est-" + v : ""}" data-itn-seg="${campo}" data-v="${v}" aria-pressed="${val === v}">${val === v && campo === "estado" ? "✓ " : ""}${t}</button>`).join("")}</span>`;
  const sim = s.moneda === "CRC" ? "₡" : "$";
  const precio = (campo, nombre, n) => {
    const ref = s.tar && s.moneda === "USD" && s.tar[campo] != null ? Number(s.tar[campo]) : null;
    const cambiado = ref != null && Math.abs(itnNum(s[campo]) - ref) > 0.004;
    return `<label>${nombre}${n != null ? ` (× ${n})` : ""}
      <span class="itn-monto ${cambiado ? "itn-cambiado" : ""}"><span>${sim}</span><input inputmode="decimal" data-itn-s="${campo}" value="${s[campo] || s[campo] === 0 ? s[campo] : ""}" aria-label="Precio ${nombre}"></span>
      ${ref != null ? `<span class="itn-ayuda ${cambiado ? "itn-aviso" : ""}">${cambiado ? "Cambiado · " : ""}${s.paquete_id ? "Precio del paquete" : "Tarifario TC"}: ${itdUSD(ref)}${cambiado ? " (no se modifica)" : ""}</span>` : ""}
    </label>`;
  };
  const tipos = ITN_TIPOS.map(([k, , nom]) => `
    <span class="itn-tipo">
      <label class="check-linea chico"><input type="checkbox" data-itn-tipo="${k}" ${s[k] != null ? "checked" : ""}> ${nom}</label>
      ${s[k] != null ? `<input type="number" min="0" max="99" data-itn-s="${k}" value="${s[k]}" aria-label="Cantidad de ${nom.toLowerCase()}">` : ""}
    </span>`).join("");
  const precios = s.tarifa_modo === "servicio"
    ? `<div class="itn-fila">${precio("precio_servicio", "Monto del servicio", null)}</div>`
    : `<div class="itn-fila">${precio("precio_adulto", "Adulto", itnEnt(s.adultos))}${ITN_TIPOS.filter(([k]) => s[k] != null).map(([k, pk, , uno]) => precio(pk, uno, itnEnt(s[k]))).join("")}</div>`;
  const hayRef = s.tar && s.moneda === "USD";
  const estadoClase = s.estado === "confirmado" ? "itn-b-con" : s.estado === "proceso" ? "itn-b-pro" : "itn-b-cot";
  return `
  <section class="itn-card itn-serv ${estadoClase}" data-k="${s.k}">
    <div class="itn-fila itn-fila-cab">
      ${s.paquete_id ? `<div class="itn-campo itn-p"><span>Nº de orden</span><span class="itn-ayuda">Uno por operador: se escriben abajo, en «Operadores»</span></div>` : `<label class="itn-p">Nº de orden
        <span class="itn-p-caja ${s.orden && (probs.some((p) => p.startsWith("Nº")) ) ? "itn-error" : ""}"><span>P</span><input inputmode="numeric" maxlength="5" data-itn-s="orden" value="${escapar(s.orden)}" placeholder="Ej.: 01234" aria-label="Número de orden: hasta 5 números, se completa con ceros"></span>
        <span class="itn-ayuda" data-itn-pmsg>${s.pLibre === true ? "✓ Disponible" : ""}</span>
      </label>`}
      <label class="itn-fecha">Fecha del servicio<input type="date" data-itn-s="fecha" value="${escapar(s.fecha)}" min="${s.id && s.fecha === s.fechaGuardada ? "" : (itn.ed.inicioGuardado && !s.id && itn.ed.inicioGuardado > itnHoy() ? itn.ed.inicioGuardado : itnHoy())}"></label>
      <div class="itn-campo">Estado ${seg("estado", s.estado, ITN_ESTADOS, "Estado del servicio")}</div>
    </div>
    <div class="itn-fila">
      <div class="itn-campo itn-ancho">
        <span>Servicio ${s.manual ? `<span class="itn-tag itn-tag-mano">Escrito a mano · no se guarda en el Tarifario</span>` : s.servicio_nombre ? `<span class="itn-tag">${s.paquete_id ? "Paquete" : "Del Tarifario"}</span>` : ""}</span>
        ${s.manual
          ? `<input data-itn-s="servicio_nombre" value="${escapar(s.servicio_nombre)}" maxlength="150" placeholder="Nombre del servicio" aria-label="Servicio escrito a mano">
             <button type="button" class="enlace" data-itn-acc="del-tarifario">Elegir del Tarifario</button>`
          : `<div class="itn-buscar"><input type="search" data-itn-s="buscar" value="${escapar(s.buscar)}" placeholder="Buscar servicio o proveedor…" aria-label="Buscar servicio"><select data-itn-sel="servicio" aria-label="Servicio del Tarifario">${itnOpcionesServicio(s)}</select></div>
             <button type="button" class="enlace" data-itn-acc="a-mano">No está en el Tarifario: escribirlo a mano</button>`}
      </div>
      <div class="itn-campo">
        <span>Proveedor ${s.operador_manual ? `<span class="itn-tag itn-tag-mano">Escrito a mano</span>` : ""}</span>
        ${variosProv && !s.operador_manual
          ? `<select data-itn-sel="proveedor">${cat.ops.map((o) => `<option value="${o.servicio_id}" ${o.servicio_id === s.servicio_id ? "selected" : ""}>${escapar(o.operador)}</option>`).join("")}<option value="otro">Otro (escribirlo)</option></select><span class="itn-ayuda">${cat.ops.length} proveedores ofrecen este servicio</span>`
          : `<input data-itn-s="operador_nombre" value="${escapar(s.operador_nombre)}" maxlength="120" placeholder="${s.manual ? "Proveedor (opcional)" : ""}" ${!s.manual && !s.operador_manual && s.servicio_nombre ? "readonly" : ""} aria-label="Proveedor">
             ${!s.manual && !s.paquete_id && s.servicio_nombre ? (s.operador_manual ? `<button type="button" class="enlace" data-itn-acc="prov-tarifario">Usar el del Tarifario</button>` : `<button type="button" class="enlace" data-itn-acc="prov-mano">Otro proveedor (escribirlo)</button>`) : ""}`}
      </div>
    </div>
    <div class="itn-fila itn-personas">
      <label class="itn-chico">Adultos<input type="number" min="0" max="99" data-itn-s="adultos" value="${itnEnt(s.adultos)}"></label>
      <div class="itn-tipos">${tipos}</div>
    </div>
    <div class="itn-tarifa">
      <div class="itn-tarifa-cab">
        <div class="itn-tarifa-opc"><strong>Tarifa</strong>
          ${seg("tarifa_modo", s.tarifa_modo, [["persona", "Por persona"], ["servicio", "Por servicio"]], "Tipo de tarifa")}
          ${seg("moneda", s.moneda, [["USD", "USD"], ["CRC", "CRC"]], "Moneda")}
        </div>
        ${hayRef ? `<button type="button" class="enlace" data-itn-acc="restablecer">↺ Volver a la tarifa del Tarifario</button>` : s.paquete_id ? `<span class="itn-ayuda itn-aviso">${s.moneda === "CRC" ? "El precio del paquete está en dólares; escribe el precio en colones." : `El paquete no tiene precio para ${paqTotalPersonas(s)} personas en esa fecha: escríbelo aquí.`}</span>` : s.servicio_id && s.fecha && !s.manual ? `<span class="itn-ayuda">${s.moneda === "CRC" ? "Las tarifas del Tarifario están en dólares; escribe el precio en colones." : "Sin tarifa en el Tarifario para esa fecha: escribe el precio."}</span>` : ""}
      </div>
      ${precios}
    </div>
    ${itnHtmlComp(s)}
    <div class="itn-fila itn-transp">
      <label class="itn-chico">Hora del servicio<input type="time" data-itn-s="hora" value="${escapar(s.hora)}"></label>
      <label class="check-linea chico itn-check"><input type="checkbox" data-itn-chk="transporte" ${s.transporte ? "checked" : ""}> Lleva transporte (pick up / drop off)</label>
      ${s.transporte ? `
        <label>Pick up · lugar<input data-itn-s="pickup_lugar" value="${escapar(s.pickup_lugar)}" maxlength="150" placeholder="${escapar(itnLugarCliente())}"></label>
        <label class="itn-chico">Hora de pick up<input type="time" data-itn-s="pickup_hora" value="${escapar(s.pickup_hora)}"></label>
        <label>Drop off<input data-itn-s="dropoff_lugar" value="${escapar(s.dropoff_lugar)}" maxlength="150" placeholder="${escapar(itnLugarCliente())}"></label>` : ""}
    </div>
    ${s.notaAbierta ? `<label>Notas<textarea rows="2" data-itn-s="notas" maxlength="600">${escapar(s.notas)}</textarea></label>` : ""}
    <div class="itn-serv-pie2">
      <div>${s.notaAbierta ? `<button type="button" class="enlace" data-itn-acc="quitar-nota">Quitar nota</button>` : `<button type="button" class="enlace" data-itn-acc="nota">+ Agregar nota</button>`}</div>
      <div class="itn-serv-der">
        <button type="button" class="enlace" data-itn-acc="duplicar">Duplicar</button>
        <button type="button" class="enlace peligro" data-itn-acc="quitar">Quitar</button>
        <span class="itn-subtotal">Subtotal <strong data-itn-sub>${itdMonto(s.moneda, itnSubtotal(s))}</strong></span>
      </div>
    </div>
    <div class="itn-faltas" data-itn-faltas ${probs.length ? "" : "hidden"}>Revisa: ${escapar(probs.join(" · "))}</div>
  </section>`;
}

function itnLugarCliente() {
  const ed = itn.ed;
  return ed.propiedad_id ? (app.propiedades.find((p) => p.id === ed.propiedad_id)?.nombre ?? "") : ed.propiedad_texto;
}

function itnPintarResumen() {
  const ed = itn.ed;
  const caja = $("itnResumen");
  if (!caja) return;
  if (!caja.dataset.listo) {   // los campos de prepago se dibujan una sola vez (no pierden el foco al escribir)
    caja.dataset.listo = "1";
    caja.innerHTML = `
      <h3>Resumen</h3>
      <div id="itnResDin"></div>
      <label>Prepago USD<span class="itn-monto"><span>$</span><input inputmode="decimal" data-itn-c="prepago_usd" value="${ed.prepago_usd || ""}" placeholder="0"></span></label>
      <label>Prepago CRC<span class="itn-monto"><span>₡</span><input inputmode="decimal" data-itn-c="prepago_crc" value="${ed.prepago_crc || ""}" placeholder="0"></span></label>
      <div id="itnResSaldo"></div>`;
  }
  const t = itnTotales();
  const gen = itnProblemasGenerales();
  const conProb = ed.servicios.filter((s) => itnProblemas(s).length).length;
  $("itnResDin").innerHTML = `
    <div class="itn-res-l"><span>Servicios</span><strong>${ed.servicios.length}</strong></div>
    <div class="itn-chips">${t.con ? `<span class="itd-chip itd-con">${t.con} Confirmado${t.con > 1 ? "s" : ""}</span>` : ""}${t.pro ? `<span class="itd-chip itd-pro">${t.pro} Proceso</span>` : ""}${t.cot ? `<span class="itd-chip itd-cot">${t.cot} Cotizado${t.cot > 1 ? "s" : ""}</span>` : ""}</div>
    <div class="itn-res-totales">
      <div class="itn-res-l"><span>Total USD</span><strong>${itdUSD(t.USD)}</strong></div>
      <div class="itn-res-l"><span>Total CRC</span><strong>${itdCRC(t.CRC)}</strong></div>
    </div>`;
  $("itnResSaldo").innerHTML = `
    <div class="itn-saldo ${t.saldoUSD || t.saldoCRC ? "" : "itn-sin-saldo"}"><span>Saldo pendiente</span><strong>${[t.saldoUSD ? itdUSD(t.saldoUSD) : "", t.saldoCRC ? itdCRC(t.saldoCRC) : ""].filter(Boolean).join(" · ") || "Sin saldo"}</strong></div>
    ${gen.length || conProb ? `<div class="itn-faltas">Antes de guardar: ${escapar([...gen, conProb ? `${conProb} servicio${conProb > 1 ? "s" : ""} con datos por revisar` : ""].filter(Boolean).join(" · "))}</div>` : ""}`;
}

// Actualiza subtotal, avisos y resumen de un servicio sin redibujar (no se pierde el foco)
function itnRefrescarServ(s) {
  const el = document.querySelector(`.itn-serv[data-k="${s.k}"]`);
  if (!el) return;
  el.querySelector("[data-itn-sub]").textContent = itdMonto(s.moneda, itnSubtotal(s));
  const probs = itnProblemas(s);
  const f = el.querySelector("[data-itn-faltas]");
  f.hidden = !probs.length;
  f.textContent = `Revisa: ${probs.join(" · ")}`;
  el.querySelector(".itn-fila-cab .itn-p-caja")?.classList.toggle("itn-error", !!s.orden && probs.some((p) => p.startsWith("Nº")));
  itnPintarResumen();
}
function itnRepintarServ(s, enfocar = null) {
  const el = document.querySelector(`.itn-serv[data-k="${s.k}"]`);
  if (!el) return;
  el.outerHTML = itnHtmlServ(s);
  if (enfocar) document.querySelector(`.itn-serv[data-k="${s.k}"] ${enfocar}`)?.focus();
  itnPintarResumen();
}
function itnRepintarServicios() {
  itnOrdenar();
  $("itnServicios").innerHTML = itn.ed.servicios.map(itnHtmlServ).join("");
  $("itnCuenta").textContent = itn.ed.servicios.length;
  itnPintarResumen();
}

async function itnBitacoraCorta() {
  const { data } = await db.from("itinerario_bitacora").select("en, usuario_id, detalle").eq("itinerario_id", itn.ed.id).order("en", { ascending: false }).limit(4);
  const el = $("itnBitCorta");
  if (!el) return;
  el.innerHTML = (data || []).map((b) => `<div>${fechaHora(b.en)} · ${escapar(nombrePerfil(b.usuario_id))}: ${escapar(b.detalle)}</div>`).join("") || "Sin movimientos.";
}

// Marca el precio como cambiado frente al Tarifario mientras se escribe
function itnMarcarCambio(s, campo, input) {
  const ref = s.tar && s.moneda === "USD" && s.tar[campo] != null ? Number(s.tar[campo]) : null;
  if (ref == null) return;
  const cambiado = Math.abs(itnNum(s[campo]) - ref) > 0.004;
  const caja = input.closest(".itn-monto");
  caja.classList.toggle("itn-cambiado", cambiado);
  const ayuda = caja.nextElementSibling;
  if (ayuda?.classList.contains("itn-ayuda")) {
    ayuda.classList.toggle("itn-aviso", cambiado);
    ayuda.textContent = `${cambiado ? "Cambiado · " : ""}${s.paquete_id ? "Precio del paquete" : "Tarifario TC"}: ${itdUSD(ref)}${cambiado ? " (no se modifica)" : ""}`;
  }
}

// Verifica en la base que el Nº P no esté usado en otro itinerario
async function itnRevisarP(s) {
  s.pLibre = null;
  if (!/^\d{1,5}$/.test(s.orden)) return;
  const orden = s.orden, usado = await itnPUsado(orden, s.id);
  if (s.orden !== orden) return;   // siguió escribiendo
  s.pLibre = !usado;
  const el = document.querySelector(`.itn-serv[data-k="${s.k}"] [data-itn-pmsg]`);
  if (el) { el.textContent = s.pLibre ? "✓ Disponible" : ""; el.classList.toggle("itn-aviso-rojo", !s.pLibre); }
  itnRefrescarServ(s);
}

// ---------- Guardar ----------
function itnPayload() {
  const ed = itn.ed;
  return {
    id: ed.id, cliente: ed.cliente.trim(),
    propiedad_id: ed.propOtra ? null : ed.propiedad_id, propiedad_texto: ed.propOtra ? ed.propiedad_texto.trim() : null,
    prepago_usd: itnNum(ed.prepago_usd), prepago_crc: itnNum(ed.prepago_crc),
    servicios: ed.servicios.map((s) => ({
      id: s.id, orden_p: s.paquete_id ? null : "P" + String(s.orden).padStart(5, "0"), fecha: s.fecha, hora: s.hora || null, estado: s.estado,
      servicio_id: s.manual ? null : s.servicio_id, servicio_nombre: s.servicio_nombre.trim(),
      operador_nombre: s.operador_nombre.trim() || null, operador_manual: s.manual || s.operador_manual,
      tarifa_modo: s.tarifa_modo, moneda: s.moneda,
      adultos: itnEnt(s.adultos),
      ninos: s.ninos == null ? null : itnEnt(s.ninos), estudiantes: s.estudiantes == null ? null : itnEnt(s.estudiantes), senior: s.senior == null ? null : itnEnt(s.senior),
      precio_adulto: itnNum(s.precio_adulto), precio_nino: s.ninos == null ? 0 : itnNum(s.precio_nino),
      precio_estudiante: s.estudiantes == null ? 0 : itnNum(s.precio_estudiante), precio_senior: s.senior == null ? 0 : itnNum(s.precio_senior),
      precio_servicio: itnNum(s.precio_servicio),
      paquete_id: s.paquete_id || null, incluye: s.paquete_id ? s.incluye : null,
      componentes: s.paquete_id ? s.componentes.map((c) => ({ etiqueta: c.etiqueta, orden_p: c.orden ? "P" + c.orden.padStart(5, "0") : null, servicio_id: c.servicio_id || null, servicio: c.servicio || null, operador: (c.operador || "").trim() || null, costo: c.costo ?? null, cobro: c.cobro || null })) : null,
      transporte: !!s.transporte, pickup_lugar: s.transporte ? s.pickup_lugar : null, pickup_hora: s.transporte ? s.pickup_hora || null : null,
      dropoff_lugar: s.transporte ? s.dropoff_lugar : null, notas: s.notaAbierta ? s.notas : null
    }))
  };
}

async function itnGuardar() {
  const gen = itnProblemasGenerales();
  const conProb = itn.ed.servicios.filter((s) => itnProblemas(s).length);
  if (gen.length || conProb.length) {
    itnRepintarServicios();
    avisar(`Revisa antes de guardar: ${[...gen, conProb.length ? `servicios ${conProb.map((s) => s.paquete_id ? s.servicio_nombre : "P" + (s.orden || "?")).join(", ")}` : ""].filter(Boolean).join(" · ")}`, "error");
    document.querySelector(".itn-serv .itn-faltas:not([hidden])")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return false;
  }
  const { data, error } = await db.rpc("itinerario_guardar", { p: itnPayload() });
  if (error) { fallo(error, "No se pudo guardar."); return false; }
  const nuevo = !itn.ed.id;
  await itnEditar(data.id);
  avisar(nuevo ? `Itinerario ${data.numero} creado.` : data.cambios ? `Cambios guardados (${data.cambios} en la bitácora).` : "Sin cambios que guardar.");
  return true;
}

function itnSalirEditor() {
  if (itn.sucio && !confirm("Hay cambios sin guardar. ¿Salir sin guardar?")) return;
  itnAbrirLista();
}

// =====================================================
// VENTANAS: vista previa, descargar / enlace, eliminar, bitácora
// (no se cierran con un clic en el fondo: solo con sus botones o Escape)
// =====================================================
function itnModal(html, ancho = "") {
  $("itnModal").innerHTML = `<div class="itn-modal ${ancho}" role="dialog" aria-modal="true">${html}</div>`;
  $("itnModal").hidden = false;
  document.body.classList.add("detalle-abierto");
  $("itnModal").querySelector("input, textarea, button")?.focus();
}
function itnCerrarModal() {
  $("itnModal").hidden = true;
  $("itnModal").innerHTML = "";
  document.body.classList.remove("detalle-abierto");
}

async function itnDocumento(id) {
  const { data, error } = await db.rpc("itinerario_ver", { p_id: id });
  if (error || !data) { fallo(error, "No se pudo leer el itinerario."); return null; }
  return data;
}

// Vista previa desde lo que está en pantalla (aunque no esté guardado)
function itnDocDesdeEditor() {
  const ed = itn.ed;
  const p = itnPayload();
  return {
    numero: ed.numero || "(sin guardar)", cliente: p.cliente, propiedad: p.propiedad_texto || itnLugarCliente(),
    creado_en: ed.creado_en, prepago_usd: p.prepago_usd, prepago_crc: p.prepago_crc,
    elaborado_por: nombrePerfil(ed.creado_por) || app.yo?.nombre, empresa: itn.empresa || null,
    servicios: [...p.servicios].sort((a, b) => (a.fecha || "").localeCompare(b.fecha || "") || (a.hora || "99").localeCompare(b.hora || "99"))
      .map((s) => ({ ...s, servicio: s.servicio_nombre, proveedor: s.operador_nombre, subtotal: itnSubtotal({ ...s }) }))
  };
}

async function itnVistaPrevia(doc, idioma = "es", volver = null) {
  itnModal(`
    <div class="itn-modal-cab"><h2>Vista previa${volver ? ` en ${idioma === "en" ? "inglés" : "español"}` : ""}</h2>${volver ? `<button type="button" class="btn" data-itn-m="idioma" data-id="${volver}" data-idioma="${idioma}">← Volver</button>` : `<button type="button" class="btn" data-itn-m="cerrar">Cerrar</button>`}</div>
    <div class="itn-previa itd-pantalla">${itdHTML(doc, idioma)}</div>`, "itn-ancho");
}

// ---------- Descargar / Imprimir / Enlace: primero el idioma ----------
const ITN_CAMPOS_EN = [["servicio", "servicio_nombre", "Servicio"], ["incluye", "incluye", "Incluye"], ["notas", "notas", "Nota"]];

// Textos del itinerario con su inglés: el revisado, el del Tarifario o una propuesta por revisar
async function itnTextosEn(id) {
  const [a, b] = await Promise.all([
    db.from("itinerario_servicios").select("id, servicio_id, servicio_nombre, incluye, notas, traduccion_en").eq("itinerario_id", id).order("fecha").order("hora", { nullsFirst: false }).order("orden_p"),
    db.from("itinerario_servicios").select("traduccion_en").not("traduccion_en", "is", null).order("id", { ascending: false }).limit(300)
  ]);
  if (a.error) { fallo(a.error, "No se pudieron leer los textos."); return null; }
  const usados = new Map();   // lo que ya se tradujo en otros itinerarios
  (b.data || []).forEach((x) => Object.values(x.traduccion_en || {}).forEach((t) => { if (t?.es && !usados.has(t.es)) usados.set(t.es, t.en); }));
  const lista = [];
  (a.data || []).forEach((s) => ITN_CAMPOS_EN.forEach(([campo, col, nombre]) => {
    const es = s[col];
    if (!es) return;
    const g = s.traduccion_en?.[campo];
    const serv = campo === "servicio" && s.servicio_id ? servicioPorId(s.servicio_id) : null;
    const tar = serv?.nombre === es ? serv.traducciones?.en?.nombre?.trim() : "";
    const listo = g?.es === es ? g.en : tar;
    lista.push({ id: s.id, campo, nombre, es, en: listo || usados.get(es) || itnProponerIngles(es), listo: !!listo });
  }));
  return lista;
}

async function itnCompartir(id, idioma = null, editar = false) {
  const x = itn.lista.find((i) => i.id === id) || (itn.ed?.id === id ? itn.ed : null);
  const { data: it, error } = await db.from("itinerarios").select("id, numero, cliente, token, enlace_activo").eq("id", id).single();
  if (error) return fallo(error, "No se pudo abrir.");
  const en = idioma === "en";
  const textos = en ? await itnTextosEn(id) : [];
  if (!textos) return;
  const revisar = en && (editar || textos.some((t) => !t.listo));
  const enlace = itnEnlace(it, idioma);
  const saludo = en ? `Hi ${it.cliente}, here is your service itinerary from The House of Tours: ${enlace}` : `Hola ${it.cliente}, este es tu itinerario de servicios de The House of Tours: ${enlace}`;
  const asunto = en ? `Service itinerary ${it.numero} | The House of Tours` : `Itinerario de servicios ${it.numero} | The House of Tours`;
  const cuerpo = en ? `Hi ${it.cliente},\n\nYou can view your service itinerary at this link:\n${enlace}\n\nKind regards,\nThe House of Tours` : `Hola ${it.cliente}:\n\nEn este enlace puedes ver tu itinerario de servicios:\n${enlace}\n\nSaludos,\nThe House of Tours`;
  const datos = `data-id="${id}" data-idioma="${idioma || ""}"`;
  itnModal(`
    <div class="itn-modal-cab"><h2>Imprimir, descargar o enviar</h2><button type="button" class="btn" data-itn-m="cerrar">Cerrar</button></div>
    <p class="nota">${escapar(it.numero)} · ${escapar(it.cliente || x?.cliente || "")}</p>
    ${itn.ed?.id === id && itn.sucio ? `<p class="itn-faltas">Hay cambios sin guardar: el documento y el enlace muestran lo último guardado.</p>` : ""}
    <div class="itn-campo"><strong>¿En qué idioma?</strong>
      <span class="itn-seg" role="group" aria-label="Idioma del documento">${[["es", "Español"], ["en", "Inglés"]].map(([v, t]) => `<button type="button" class="${idioma === v ? "on" : ""}" aria-pressed="${idioma === v}" data-itn-m="idioma" data-id="${id}" data-idioma="${v}">${t}</button>`).join("")}</span>
    </div>
    ${!idioma ? `<p class="nota">Elige el idioma para ver las opciones.</p>` : revisar ? `
    <div class="itn-en">
      <p>Revisa los textos en inglés. Los marcados son una propuesta del sistema: corrígelos si hace falta. Se guardan para este itinerario y no cambian el español.</p>
      ${textos.map((t, i) => `<label>${t.nombre}: ${escapar(t.es)}${t.listo ? "" : ` <span class="itn-aviso">Por revisar</span>`}
        ${t.campo === "servicio" ? `<input data-itn-en="${i}" value="${escapar(t.en)}" maxlength="200">` : `<textarea rows="2" data-itn-en="${i}" maxlength="600">${escapar(t.en)}</textarea>`}</label>`).join("")}
      <button type="button" class="btn primario itn-ancho-btn" data-itn-m="guardar-en" ${datos}>Usar estos textos</button>
    </div>` : `
    ${en ? `<button type="button" class="enlace itn-en-editar" data-itn-m="editar-en" ${datos}>Editar los textos en inglés</button>` : ""}
    <fieldset class="itn-formato"><legend>Formato de descarga</legend>
      <label class="itn-opcion"><input type="radio" name="itnFormato" value="pdf" checked><span><strong>PDF</strong><br><span class="nota">Tamaño carta, varias páginas si hace falta</span></span></label>
      <label class="itn-opcion"><input type="radio" name="itnFormato" value="jpg"><span><strong>JPG</strong><br><span class="nota">Una imagen por página, ideal para WhatsApp</span></span></label>
    </fieldset>
    <div class="itn-doc-botones">
      <button type="button" class="btn primario" data-itn-m="descargar" ${datos}>Descargar</button>
      <button type="button" class="btn" data-itn-m="imprimir" ${datos}>Imprimir</button>
      <button type="button" class="btn" data-itn-m="previa" ${datos}>Vista previa</button>
    </div>
    <div class="itn-enlace">
      <h3>Enlace para el cliente en ${en ? "inglés" : "español"} (solo lectura)</h3>
      <label class="check-linea"><input type="checkbox" data-itn-m="enlace-activo" data-id="${id}" ${it.enlace_activo ? "checked" : ""}> Enlace activo</label>
      <div class="itn-enlace-fila" ${it.enlace_activo ? "" : "hidden"} id="itnEnlaceFila">
        <input readonly value="${escapar(enlace)}" id="itnEnlaceTxt" aria-label="Enlace del itinerario">
        <button type="button" class="btn" data-itn-m="copiar" ${datos}>Copiar</button>
        <a class="btn" href="https://wa.me/?text=${encodeURIComponent(saludo)}" target="_blank" rel="noopener" data-itn-m="whatsapp" ${datos}>WhatsApp</a>
        <a class="btn" href="mailto:?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}" data-itn-m="correo" ${datos}>Correo</a>
      </div>
      <p class="nota">El cliente ve el itinerario siempre actualizado. No puede editar ni responder. Puedes desactivar el enlace en cualquier momento.</p>
    </div>`}`);
  itn.textosEn = textos;
  if (idioma) $("itnModal").querySelector(revisar ? "[data-itn-en]" : `[data-itn-m="idioma"].on`)?.focus();
}
const itnEnlace = (it, idioma) => new URL(`itinerario.html?n=${encodeURIComponent(it.numero)}&t=${it.token}${idioma === "en" ? "&l=en" : ""}`, location.href.split(/[?#]/)[0]).href;

function itnEliminar(id) {
  const x = itn.lista.find((i) => i.id === id);
  const total = x ? itnTotalesFila(x) : null;
  itnModal(`
    <div class="itn-modal-cab"><h2 class="itn-rojo">Eliminar itinerario</h2></div>
    <p>Vas a eliminar <strong>${escapar(x?.numero || "")}</strong> de ${escapar(x?.cliente || "")}${total ? ` (${(x.itinerario_servicios || []).length} servicios, ${[itdUSD(total.USD), total.CRC ? itdCRC(total.CRC) : ""].filter(Boolean).join(" + ")})` : ""}.</p>
    <p class="itn-alerta">El enlace del cliente dejará de funcionar. Los números P quedan usados y no se pueden repetir. El itinerario no se borra: queda oculto con tu justificación (los administradores pueden verlo).</p>
    <label>Justificación (obligatoria)<textarea id="itnMotivo" rows="4" maxlength="500" placeholder="Ej.: el cliente canceló el viaje"></textarea><span class="itn-ayuda">Mínimo 10 caracteres · queda en la bitácora con tu usuario</span></label>
    <div class="itn-modal-pie"><button type="button" class="btn" data-itn-m="cerrar">Cancelar</button><button type="button" class="btn peligro-lleno" data-itn-m="eliminar" data-id="${id}">Eliminar</button></div>`);
}

async function itnBitacora(id) {
  const [{ data: it }, { data, error }] = await Promise.all([
    db.from("itinerarios").select("numero").eq("id", id).single(),
    db.from("itinerario_bitacora").select("en, usuario_id, detalle").eq("itinerario_id", id).order("en", { ascending: false }).order("id", { ascending: false })
  ]);
  if (error) return fallo(error, "No se pudo leer la bitácora.");
  itnModal(`
    <div class="itn-modal-cab"><h2>Bitácora · ${escapar(it?.numero || "")}</h2><button type="button" class="btn" data-itn-m="cerrar">Cerrar</button></div>
    <ul class="itn-bit">${(data || []).map((b) => `<li><strong>${fechaHora(b.en)} · ${escapar(nombrePerfil(b.usuario_id) || "—")}</strong><span>${escapar(b.detalle)}</span></li>`).join("") || "<li>Sin movimientos.</li>"}</ul>
    <p class="nota">Cada cambio guarda quién, cuándo, el valor anterior y el nuevo.</p>`);
}

// =====================================================
// EVENTOS
// =====================================================
$("itnContenido").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-itn]");
  if (b) {
    const accion = b.dataset.itn;
    const id = Number(b.closest("tr")?.dataset.id) || itn.ed?.id;
    if (accion === "nuevo") return itnNuevo();
    if (accion === "editar") return conBoton(b, () => itnEditar(id));
    if (accion === "volver") return itnSalirEditor();
    if (accion === "guardar") return conBoton(b, itnGuardar);
    if (accion === "agregar") {
      const ult = itn.ed.servicios[itn.ed.servicios.length - 1];
      const n = itnServVacio(ult ? { fecha: ult.fecha, adultos: itnEnt(ult.adultos), ninos: ult.ninos, estudiantes: ult.estudiantes, senior: ult.senior } : { fecha: itn.ed.inicioGuardado || itnHoy() });
      itn.ed.servicios.push(n);
      itn.sucio = true;
      itnPintarEditor();
      document.querySelector(`.itn-serv[data-k="${n.k}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.querySelector(`.itn-serv[data-k="${n.k}"] [data-itn-s="orden"]`)?.focus();
      return;
    }
    if (accion === "vista") {
      if (!itn.empresa) { const { data } = await db.from("empresa").select("*").limit(1).maybeSingle(); itn.empresa = data; }
      return itnVistaPrevia(itnDocDesdeEditor());
    }
    if (accion === "ver") return conBoton(b, async () => { const d = await itnDocumento(id); if (d) itnVistaPrevia(d); });
    if (accion === "compartir") return conBoton(b, () => itnCompartir(id));
    if (accion === "eliminar") return itnEliminar(id);
    if (accion === "bitacora") return conBoton(b, () => itnBitacora(id));
    return;
  }
  const a = e.target.closest("[data-itn-acc]");
  if (a) {
    const s = itnServ(a.closest(".itn-serv")?.dataset.k);
    if (!s) return;
    const acc = a.dataset.itnAcc;
    itn.sucio = true;
    if (acc.startsWith("comp-")) {   // servicios de un paquete: tarifa, quitar y agregar (solo en este itinerario)
      const i = Number(a.closest("[data-c]")?.dataset.c), c = s.componentes[i];
      const foco = (sel) => document.querySelector(`.itn-serv[data-k="${s.k}"] ${sel}`)?.focus();
      if (acc === "comp-costo") {
        c.editCosto = !c.editCosto;
        itnRefrescarPaquete(s, false);
        return foco(`[data-c="${i}"] ${c.editCosto ? '[data-itn-comp="costo"]' : '[data-itn-acc="comp-costo"]'}`);
      }
      if (acc === "comp-tarifario") { c.costo = null; c.cobro = null; c.editCosto = false; return itnRefrescarPaquete(s, false); }
      if (acc === "comp-agregar") {
        s.componentes.push({ etiqueta: "", orden: "", nueva: true, ...paqOpcion(null) });
        itnRefrescarPaquete(s, false); itnRefrescarServ(s);
        return foco(`[data-c="${s.componentes.length - 1}"] [data-itn-comp="fuente"]`);
      }
      if (acc === "comp-volver") {
        const def = paqPorId(s.paquete_id).componentes, d = def.find((x) => x.etiqueta === a.dataset.etiqueta);
        const lugar = (x) => { const n = def.findIndex((y) => y.etiqueta === x.etiqueta); return n < 0 ? 99 : n; };
        itnCambiarPartes(s, () => {
          s.componentes.push({ etiqueta: d.etiqueta, orden: "", ...paqOpcion(d.opciones?.[0]) });
          s.componentes.sort((x, y) => lugar(x) - lugar(y));
        });
        if (normTar(d.etiqueta).includes("transporte")) itnActivarTransporte(s);
        await itnCargarTarifas([s]);
        return itnRepintarServ(s);
      }
      if (acc === "comp-quitar") {
        if (s.componentes.length === 1) return avisar("El paquete necesita al menos un servicio. Para eliminarlo, usa «Quitar» abajo.", "error");
        if (c.orden && !confirm(`¿Quitar ${c.etiqueta || "este servicio"} (P${c.orden.padStart(5, "0")}) de este itinerario?`)) return;
        itnCambiarPartes(s, () => s.componentes.splice(i, 1));
        if (normTar(c.etiqueta).includes("transporte") && !s.componentes.some((x) => normTar(x.etiqueta).includes("transporte"))) s.transporte = false;
        return itnRepintarServ(s);
      }
    }
    if (acc === "a-mano") { itnQuitarPaquete(s); s.manual = true; s.servicio_id = null; s.servicio_nombre = s.buscar.trim(); s.operador_manual = true; s.operador_nombre = ""; s.tar = null; return itnRepintarServ(s, '[data-itn-s="servicio_nombre"]'); }
    if (acc === "del-tarifario") { s.manual = false; s.servicio_nombre = ""; s.servicio_id = null; s.operador_manual = false; s.operador_nombre = ""; return itnRepintarServ(s, '[data-itn-s="buscar"]'); }
    if (acc === "prov-mano") { s.operador_manual = true; s.operador_nombre = ""; return itnRepintarServ(s, '[data-itn-s="operador_nombre"]'); }
    if (acc === "prov-tarifario") {
      s.operador_manual = false;
      s.operador_nombre = (app.opcionesTarifario || []).find((o) => o.servicio_id === s.servicio_id)?.operador || "";
      return itnRepintarServ(s);
    }
    if (acc === "restablecer") { itnAplicarTarifa(s, true); return itnRepintarServ(s); }
    if (acc === "nota") { s.notaAbierta = true; return itnRepintarServ(s, "textarea"); }
    if (acc === "quitar-nota") { s.notaAbierta = false; s.notas = ""; return itnRepintarServ(s); }
    if (acc === "duplicar") {
      const c = { ...s, k: ++itn.sec, id: null, orden: "", pLibre: null, fechaGuardada: null, editados: new Set(s.editados), componentes: s.componentes.map((x) => ({ ...x, orden: "", pLibre: null })) };
      if (c.fecha && c.fecha < itnHoy()) c.fecha = itnHoy();
      itn.ed.servicios.splice(itn.ed.servicios.indexOf(s) + 1, 0, c);
      itnRepintarServicios();
      document.querySelector(`.itn-serv[data-k="${c.k}"] [data-itn-s="orden"]`)?.focus();
      return;
    }
    if (acc === "quitar") {
      if (itn.ed.servicios.length === 1) return avisar("El itinerario necesita al menos un servicio.", "error");
      if (!confirm(`¿Quitar ${s.orden ? "P" + s.orden : "este servicio"} (${s.servicio_nombre || "sin servicio"})?${s.id ? " Al guardar quedará en la bitácora." : ""}`)) return;
      itn.ed.servicios.splice(itn.ed.servicios.indexOf(s), 1);
      return itnRepintarServicios();
    }
  }
  const g = e.target.closest("[data-itn-seg]");
  if (g) {
    const s = itnServ(g.closest(".itn-serv")?.dataset.k);
    if (!s) return;
    const campo = g.dataset.itnSeg;
    if (s[campo] === g.dataset.v) return;
    s[campo] = g.dataset.v;
    itn.sucio = true;
    if (campo === "moneda") {
      if (s.moneda === "USD") itnAplicarTarifa(s);
      else s.tar = null;
    }
    return itnRepintarServ(s);
  }
});

$("itnContenido").addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.itnF) {
    if (t.dataset.itnF === "eliminados") return;
    itn.filtro[t.dataset.itnF] = t.value;
    const pos = t.selectionStart;
    itnPintarLista();
    const n = document.querySelector(`[data-itn-f="${t.dataset.itnF}"]`);
    if (n && t.type === "search") { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* */ } }
    return;
  }
  if (!itn.ed) return;
  if (t.dataset.itnC) {
    const c = t.dataset.itnC;
    if (c === "propiedad") return;
    itn.ed[c] = t.value;
    itn.sucio = true;
    itnPintarResumen();
    return;
  }
  if (t.dataset.itnComp === "orden") {
    const s = itnServ(t.closest(".itn-serv").dataset.k), c = s.componentes[t.closest("[data-c]").dataset.c];
    t.value = t.value.replace(/\D/g, "").slice(0, 5);
    c.orden = t.value; c.pLibre = null; itn.sucio = true;
    return itnAvisosComp(s);
  }
  if (["etiqueta", "costo"].includes(t.dataset.itnComp)) {
    const s = itnServ(t.closest(".itn-serv").dataset.k), c = s.componentes[t.closest("[data-c]").dataset.c];
    itn.sucio = true;
    if (t.dataset.itnComp === "costo") {
      const v = paqNumero(t.value);
      c.costo = v == null ? null : Math.max(0, v);
      c.cobro = v == null ? null : t.closest(".itn-comp-edit").querySelector('[data-itn-comp="cobro"]').value;
    } else {
      const solo = !s.incluye || s.incluye === itnIncluyeAuto(s) || s.incluye === paqPorId(s.paquete_id)?.incluye;
      c.etiqueta = t.value;
      if (solo) s.incluye = itnIncluyeAuto(s);
    }
    return itnAvisosComp(s);
  }
  if (t.dataset.itnS) {
    const s = itnServ(t.closest(".itn-serv")?.dataset.k);
    if (!s) return;
    const campo = t.dataset.itnS;
    itn.sucio = true;
    if (campo === "buscar") {
      s.buscar = t.value;
      const sel = t.closest(".itn-serv").querySelector('[data-itn-sel="servicio"]');
      if (sel) sel.innerHTML = itnOpcionesServicio(s);
      return;
    }
    if (campo === "orden") {
      const limpio = t.value.replace(/\D/g, "").slice(0, 5);
      if (limpio !== t.value) t.value = limpio;
      s.orden = limpio; s.pLibre = null;
      const msg = t.closest(".itn-serv").querySelector("[data-itn-pmsg]");
      if (msg) msg.textContent = "";
      if (limpio.length === 5) itnRevisarP(s);
      return itnRefrescarServ(s);
    }
    if (campo === "fecha" || campo === "hora") return;   // se ordena al terminar de escribir (change)
    if (campo.startsWith("precio_")) s.editados.add(campo);
    s[campo] = t.value;
    if (campo.startsWith("precio_")) { itnMarcarCambio(s, campo, t); itnRefrescarPaquete(s, false); }
    if (s.paquete_id && ["adultos", "ninos", "estudiantes", "senior"].includes(campo)) { itnAplicarTarifa(s); itnRefrescarPaquete(s, true); }
    return itnRefrescarServ(s);
  }
});

$("itnContenido").addEventListener("toggle", (e) => {   // recuerda si «Operadores» está abierto
  if (!e.target.classList?.contains("itn-comp") || !e.target.isConnected) return;
  const s = itnServ(e.target.closest(".itn-serv")?.dataset.k);
  if (s) s.compAbierto = e.target.open;
}, true);

$("itnContenido").addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.itnF === "eliminados") {
    itn.verEliminados = t.checked;
    if (await itnCargarLista()) itnPintarLista();
    return;
  }
  if (t.dataset.itnF && t.tagName === "SELECT") return;   // ya lo atendió "input"
  if (!itn.ed) return;
  if (t.dataset.itnC === "propiedad") {
    itn.sucio = true;
    if (t.value === "otra") { itn.ed.propOtra = true; itn.ed.propiedad_id = null; }
    else { itn.ed.propOtra = false; itn.ed.propiedad_id = t.value ? Number(t.value) : null; itn.ed.propiedad_texto = ""; }
    itnPintarEditor();
    if (itn.ed.propOtra) document.querySelector('[data-itn-c="propiedad_texto"]')?.focus();
    return;
  }
  const s = itnServ(t.closest(".itn-serv")?.dataset.k);
  if (!s) return;
  itn.sucio = true;
  if (t.dataset.itnComp) {   // operador de una parte del paquete
    const c = s.componentes[Number(t.closest("[data-c]").dataset.c)];
    if (t.dataset.itnComp === "etiqueta" || t.dataset.itnComp === "costo") return;   // ya lo atendió "input"
    if (t.dataset.itnComp === "cobro") { if (c.costo != null) c.cobro = t.value; return itnAvisosComp(s); }
    if (t.dataset.itnComp === "fuente") {   // «Servicio · Operador» del Tarifario, o un operador escrito
      const txt = t.value.trim();
      const o = (app.opcionesTarifario || []).find((x) => x.servicio_id && `${x.nombre} · ${x.operador}` === txt);
      const habia = c.editCosto;
      if (o) {
        Object.assign(c, paqOpcion(o), { mano: true, editCosto: false });
        if (!c.etiqueta.trim()) itnCambiarPartes(s, () => { c.etiqueta = o.nombre.slice(0, 60); });
        const nom = t.closest("[data-c]").querySelector('[data-itn-comp="etiqueta"]');
        if (nom) nom.value = c.etiqueta;
        await itnCargarTarifas([s]);
      } else if (c.servicio_id) Object.assign(c, paqOpcion(null), { operador: txt, mano: true });
      else c.operador = txt;
      return habia ? itnRefrescarPaquete(s, false) : itnAvisosComp(s);
    }
    if (t.dataset.itnComp === "orden") {   // 1236 → 01236 y se revisa que no esté usado
      if (c.orden) {
        t.value = c.orden = c.orden.padStart(5, "0");
        const orden = c.orden, usado = await itnPUsado(orden, s.id);
        if (c.orden === orden) c.pLibre = !usado;
      }
      return itnAvisosComp(s);
    }
    if (t.value === "otro") Object.assign(c, paqOpcion(null), { mano: true, editCosto: false });
    else {
      const o = paqPorId(s.paquete_id)?.componentes.find((d) => d.etiqueta === c.etiqueta)?.opciones[Number(t.value)];
      if (o) Object.assign(c, paqOpcion(o), { mano: false, editCosto: false });
    }
    return itnRefrescarPaquete(s, false);
  }
  if (t.dataset.itnSel === "servicio") {
    if (t.value.startsWith("paq:")) {
      itnElegirPaquete(s, paqPorId(t.value.slice(4)));
      await itnCargarTarifas([s]); itnAplicarTarifa(s);
      return itnRepintarServ(s);
    }
    itnQuitarPaquete(s);
    const cat = itnCatalogo().find((c) => c.nombre === t.value);
    if (!cat) { s.servicio_nombre = ""; s.servicio_id = null; s.operador_nombre = ""; s.tar = null; return itnRepintarServ(s); }
    const op = cat.ops.find((o) => o.hasta >= itnHoy()) || cat.ops[0];
    s.servicio_nombre = cat.nombre; s.servicio_id = op.servicio_id; s.operador_nombre = op.operador; s.operador_manual = false;
    s.editados = new Set();
    const serv = servicioPorId(op.servicio_id);
    if (!s.hora && serv?.horarios?.length) s.hora = hora(serv.horarios[0]);
    if (serv?.transporte === "incluido") s.transporte = true;
    await itnCargarTarifas([s]); itnAplicarTarifa(s);
    return itnRepintarServ(s);
  }
  if (t.dataset.itnSel === "proveedor") {
    if (t.value === "otro") { s.operador_manual = true; s.operador_nombre = ""; return itnRepintarServ(s, '[data-itn-s="operador_nombre"]'); }
    const o = (app.opcionesTarifario || []).find((x) => x.servicio_id === Number(t.value));
    s.servicio_id = Number(t.value); s.operador_nombre = o?.operador || ""; s.editados = new Set();
    await itnCargarTarifas([s]); itnAplicarTarifa(s);
    return itnRepintarServ(s);
  }
  if (t.dataset.itnTipo) {
    const k = t.dataset.itnTipo;
    s[k] = t.checked ? 1 : null;
    if (t.checked) itnAplicarTarifa(s);
    return itnRepintarServ(s, t.checked ? `[data-itn-s="${k}"]` : null);
  }
  if (t.dataset.itnChk === "transporte") {
    s.transporte = t.checked;
    if (s.transporte) itnActivarTransporte(s);
    return itnRepintarServ(s);
  }
  if (t.dataset.itnS === "orden") {
    // Se completa con ceros a la izquierda hasta 5 dígitos: 123 → 00123
    if (/^\d{1,4}$/.test(s.orden)) { s.orden = s.orden.padStart(5, "0"); t.value = s.orden; itnRevisarP(s); }
    return itnRefrescarServ(s);
  }
  if (t.dataset.itnS === "fecha" || t.dataset.itnS === "hora") {
    s[t.dataset.itnS] = t.value;
    if (t.dataset.itnS === "fecha" && (s.servicio_id || s.paquete_id)) { await itnCargarTarifas([s]); itnAplicarTarifa(s); }
    if (t.dataset.itnS === "hora" && s.transporte && !s.pickup_hora && s.hora) s.pickup_hora = menos15(s.hora);
    itnRepintarServicios();
    document.querySelector(`.itn-serv[data-k="${s.k}"] [data-itn-s="${t.dataset.itnS}"]`)?.focus();
    return;
  }
  // En un paquete ya se actualizó al escribir (redibujar aquí se comería el siguiente clic)
  if (["adultos", "ninos", "estudiantes", "senior"].includes(t.dataset.itnS) && !s.paquete_id) return itnRepintarServ(s);
});

// Ventanas
$("itnModal").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-itn-m]");
  if (!b) return;
  const accion = b.dataset.itnM;
  const id = Number(b.dataset.id);
  const idioma = b.dataset.idioma === "en" ? "en" : "es", enIdioma = idioma === "en" ? " en inglés" : " en español";
  if (accion === "cerrar") return itnCerrarModal();
  if (accion === "idioma") return conBoton(b, () => itnCompartir(id, idioma));
  if (accion === "editar-en") return conBoton(b, () => itnCompartir(id, "en", true));
  if (accion === "guardar-en") {
    const campos = [...$("itnModal").querySelectorAll("[data-itn-en]")];
    const vacio = campos.find((c) => !c.value.trim());
    if (vacio) { avisar("Falta un texto en inglés.", "error"); return vacio.focus(); }
    const porServ = new Map();
    campos.forEach((c) => { const t = itn.textosEn[c.dataset.itnEn]; porServ.set(t.id, { ...(porServ.get(t.id) || { id: t.id }), [t.campo]: { es: t.es, en: c.value.trim() } }); });
    return conBoton(b, async () => {
      const { error } = await db.rpc("itinerario_traducir", { p_id: id, p_textos: [...porServ.values()] });
      if (error) return fallo(error, "No se pudieron guardar los textos en inglés.");
      await itnCompartir(id, "en");
    });
  }
  if (accion === "previa") return conBoton(b, async () => { const d = await itnDocumento(id); if (d) itnVistaPrevia(d, idioma, id); });
  if (accion === "imprimir") return conBoton(b, async () => {
    const doc = await itnDocumento(id);
    if (!doc) return;
    try { await itdImprimir(doc, idioma); db.rpc("itinerario_registrar", { p_id: id, p_detalle: `Imprimió${enIdioma}` }).then(() => {}); }
    catch (err) { fallo(err, "No se pudo preparar la impresión."); }
  });
  if (accion === "descargar") {
    const formato = $("itnModal").querySelector('input[name="itnFormato"]:checked')?.value || "pdf";
    return conBoton(b, async () => {
      const doc = await itnDocumento(id);
      if (!doc) return;
      b.textContent = "Preparando…";
      try {
        const n = await itdExportar(doc, formato, idioma);
        await db.rpc("itinerario_registrar", { p_id: id, p_detalle: `Descargó ${formato.toUpperCase()}${formato === "jpg" && n > 1 ? ` (${n} imágenes)` : ""}${enIdioma}` });
        avisar(formato === "pdf" ? "PDF descargado." : n > 1 ? `${n} imágenes descargadas.` : "Imagen descargada.");
      } catch (err) { fallo(err, "No se pudo generar el archivo."); }
      finally { b.textContent = "Descargar"; }
    });
  }
  if (accion === "copiar") {
    try { await navigator.clipboard.writeText($("itnEnlaceTxt").value); avisar("Enlace copiado."); }
    catch { $("itnEnlaceTxt").select(); avisar("Selecciona el enlace y cópialo con Ctrl+C.", "error"); }
    db.rpc("itinerario_registrar", { p_id: id, p_detalle: `Copió el enlace para el cliente${enIdioma}` });
    return;
  }
  if (accion === "whatsapp" || accion === "correo") {
    db.rpc("itinerario_registrar", { p_id: id, p_detalle: `Abrió ${accion === "whatsapp" ? "WhatsApp" : "el correo"} para enviar el enlace${enIdioma}` });
    return;
  }
  if (accion === "eliminar") {
    const motivo = $("itnMotivo").value.trim();
    if (motivo.length < 10) { avisar("Escribe una justificación de al menos 10 caracteres.", "error"); $("itnMotivo").focus(); return; }
    return conBoton(b, async () => {
      const { error } = await db.rpc("itinerario_eliminar", { p_id: id, p_motivo: motivo });
      if (error) return fallo(error, "No se pudo eliminar.");
      itnCerrarModal();
      avisar("Itinerario eliminado.");
      itnAbrirLista();
    });
  }
});
$("itnModal").addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.itnM !== "enlace-activo") return;
  t.disabled = true;
  const { error } = await db.rpc("itinerario_enlace", { p_id: Number(t.dataset.id), p_activo: t.checked });
  t.disabled = false;
  if (error) { t.checked = !t.checked; return fallo(error, "No se pudo cambiar el enlace."); }
  $("itnEnlaceFila").hidden = !t.checked;
  avisar(t.checked ? "Enlace activado." : "Enlace desactivado: el cliente ya no puede abrirlo.");
  const x = itn.lista.find((i) => i.id === Number(t.dataset.id));
  if (x) x.enlace_activo = t.checked;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("itnModal").hidden) { e.stopImmediatePropagation(); itnCerrarModal(); }
});
