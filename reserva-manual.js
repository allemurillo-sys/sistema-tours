// =====================================================
// RESERVA MANUAL
// Para clientes que llegan a la oficina, llaman, escriben por WhatsApp o correo.
// El agente crea la solicitud desde el panel: queda en "Proceso" asignada a quien
// la atiende, y se completa con el mismo editor de itinerario y precios.
// Después se puede enviar al cliente o "Confirmar en nombre del cliente".
// Usa utilidades de panel.js.
// =====================================================

const ORIGENES = {
  web: "Formulario web",
  oficina: "Oficina (en persona)",
  telefono: "Llamada telefónica",
  whatsapp: "WhatsApp",
  correo: "Correo electrónico",
  otro: "Otro"
};
const ORIGEN_CORTO = { oficina: "Oficina", telefono: "Teléfono", whatsapp: "WhatsApp", correo: "Correo", otro: "Manual" };
// Las opciones reales vienen de la tabla origenes_reserva (el administrador las edita);
// las de arriba solo se usan si la tabla no se pudo leer.
let origenesLista = [];

async function cargarOrigenes() {
  const { data, error } = await db.from("origenes_reserva").select("*").order("orden").order("nombre");
  if (error) { console.error("Orígenes:", error); return; }
  origenesLista = data || [];
  // Se rellenan los mismos objetos para que el tablero y el detalle sigan funcionando igual
  Object.keys(ORIGENES).forEach((k) => delete ORIGENES[k]);
  Object.keys(ORIGEN_CORTO).forEach((k) => delete ORIGEN_CORTO[k]);
  origenesLista.forEach((o) => {
    ORIGENES[o.clave] = o.nombre;
    if (o.clave !== "web") ORIGEN_CORTO[o.clave] = o.corto || o.nombre;
  });
}

// Opciones que se pueden elegir en una reserva nueva (activas y sin "Formulario web")
function origenesElegibles() {
  const lista = origenesLista.length
    ? origenesLista.filter((o) => o.activo && o.clave !== "web")
    : Object.entries(ORIGENES).filter(([k]) => k !== "web").map(([clave, nombre]) => ({ clave, nombre }));
  return lista;
}

function htmlOpcionesOrigen(elegido) {
  const lista = origenesElegibles();
  const sel = lista.some((o) => o.clave === elegido) ? elegido : lista[0]?.clave;
  return lista.map((o) => `<option value="${escapar(o.clave)}" ${o.clave === sel ? "selected" : ""}>${escapar(o.nombre)}</option>`).join("");
}

// ---------- Editor de opciones de Origen (solo administrador) ----------
const esAdminPanel = () => app.yo?.rol === "administrador";

function htmlEditorOrigenes() {
  const lista = origenesLista.filter((o) => o.clave !== "web");
  const filas = lista.map((o, i) => `
    <div class="org-fila${o.activo ? "" : " org-inactiva"}" data-clave="${escapar(o.clave)}">
      <input data-org-nombre value="${escapar(o.nombre)}" maxlength="60" aria-label="Nombre de la opción">
      <input data-org-corto value="${escapar(o.corto || "")}" maxlength="20" placeholder="Etiqueta corta" aria-label="Etiqueta corta en el tablero">
      <span class="org-botones">
        <button type="button" class="btn chico" data-manual="org-subir" ${i === 0 ? "disabled" : ""} aria-label="Subir">▲</button>
        <button type="button" class="btn chico" data-manual="org-bajar" ${i === lista.length - 1 ? "disabled" : ""} aria-label="Bajar">▼</button>
        <button type="button" class="btn chico" data-manual="org-guardar">Guardar</button>
        ${o.activo
          ? `<button type="button" class="enlace peligro" data-manual="org-eliminar">Eliminar</button>`
          : `<span class="org-estado">Desactivada</span> <button type="button" class="enlace" data-manual="org-reactivar">Reactivar</button>`}
      </span>
    </div>`).join("");
  return `
    <p class="nota">Cambia el nombre y presiona <strong>Guardar</strong>. La etiqueta corta es la que se ve en el tablero (si la dejas vacía se usa el nombre). Una opción que ya se usó en reservas no se borra: se desactiva y deja de aparecer en reservas nuevas. "Formulario web" es fija.</p>
    ${filas || `<p class="nota">No hay opciones. Agrega al menos una.</p>`}
    <div class="org-fila org-nueva">
      <input id="orgNuevoNombre" maxlength="60" placeholder="Nueva opción (ej.: Recomendación de hotel)" aria-label="Nombre de la nueva opción">
      <input id="orgNuevoCorto" maxlength="20" placeholder="Etiqueta corta" aria-label="Etiqueta corta de la nueva opción">
      <span class="org-botones"><button type="button" class="btn" data-manual="org-agregar">+ Agregar</button></span>
    </div>
    <p><button type="button" class="btn" data-manual="origenes">Listo</button></p>`;
}

// Vuelve a pintar el editor y el selector (conserva lo elegido si sigue activo)
async function refrescarOrigenes() {
  const elegido = $("manOrigen")?.value;
  await cargarOrigenes();
  if ($("manOrigen")) $("manOrigen").innerHTML = htmlOpcionesOrigen(elegido);
  if ($("manOrigenesCaja") && !$("manOrigenesCaja").hidden) $("manOrigenesCaja").innerHTML = htmlEditorOrigenes();
}

function claveNueva(nombre) {
  const base = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "origen";
  let clave = base, n = 2;
  while (origenesLista.some((o) => o.clave === clave)) clave = `${base}_${n++}`;
  return clave;
}

const nombreRepetido = (nombre, salvo) => origenesLista.some((o) =>
  o.clave !== salvo && o.nombre.trim().toLowerCase() === nombre.trim().toLowerCase());

async function accionOrigen(accion, boton) {
  if (!esAdminPanel()) return avisar("Solo el administrador puede editar las opciones de Origen.", "error");
  const fila = boton.closest(".org-fila");
  const clave = fila?.dataset.clave;
  const o = origenesLista.find((x) => x.clave === clave);

  await conBoton(boton, async () => {
    if (accion === "org-agregar") {
      const nombre = $("orgNuevoNombre").value.trim();
      const corto = $("orgNuevoCorto").value.trim() || null;
      if (!nombre) { $("orgNuevoNombre").focus(); return avisar("Escribe el nombre de la nueva opción.", "error"); }
      if (nombreRepetido(nombre)) return avisar("Ya existe una opción con ese nombre.", "error");
      const orden = Math.max(0, ...origenesLista.map((x) => x.orden)) + 1;
      const { error } = await db.from("origenes_reserva").insert({ clave: claveNueva(nombre), nombre, corto, orden });
      if (error) return fallo(error, "No se pudo agregar la opción.");
      await refrescarOrigenes();
      return avisar(`Opción "${nombre}" agregada.`);
    }
    if (!o) return;

    if (accion === "org-guardar") {
      const nombre = fila.querySelector("[data-org-nombre]").value.trim();
      const corto = fila.querySelector("[data-org-corto]").value.trim() || null;
      if (!nombre) return avisar("El nombre no puede quedar vacío.", "error");
      if (nombreRepetido(nombre, clave)) return avisar("Ya existe una opción con ese nombre.", "error");
      const { error } = await db.from("origenes_reserva").update({ nombre, corto }).eq("clave", clave);
      if (error) return fallo(error, "No se pudo guardar la opción.");
      await refrescarOrigenes();
      return avisar("Opción guardada.");
    }

    if (accion === "org-subir" || accion === "org-bajar") {
      const lista = origenesLista.filter((x) => x.clave !== "web");
      const i = lista.findIndex((x) => x.clave === clave);
      const j = accion === "org-subir" ? i - 1 : i + 1;
      if (j < 0 || j >= lista.length) return;
      [lista[i], lista[j]] = [lista[j], lista[i]];
      const cambios = lista.map((x, k) => ({ clave: x.clave, orden: k + 1 })).filter((x) => origenesLista.find((y) => y.clave === x.clave).orden !== x.orden);
      for (const c of cambios) {
        const { error } = await db.from("origenes_reserva").update({ orden: c.orden }).eq("clave", c.clave);
        if (error) return fallo(error, "No se pudo cambiar el orden.");
      }
      return refrescarOrigenes();
    }

    if (accion === "org-reactivar") {
      const { error } = await db.from("origenes_reserva").update({ activo: true }).eq("clave", clave);
      if (error) return fallo(error, "No se pudo reactivar la opción.");
      await refrescarOrigenes();
      return avisar(`Opción "${o.nombre}" reactivada.`);
    }

    if (accion === "org-eliminar") {
      if (origenesElegibles().length <= 1) return avisar("Debe quedar al menos una opción activa.", "error");
      // ¿Ya se usó en alguna reserva? Entonces solo se puede desactivar
      const { count, error: e1 } = await db.from("cotizaciones").select("id", { count: "exact", head: true }).eq("origen", clave);
      if (e1) return fallo(e1, "No se pudo revisar si la opción está en uso.");
      if (count) {
        if (!confirm(`"${o.nombre}" ya se usó en ${count} ${count === 1 ? "reserva" : "reservas"}, así que no se puede borrar (esas reservas la siguen mostrando).\n\n¿Desactivarla para que no aparezca en reservas nuevas?`)) return;
        const { error } = await db.from("origenes_reserva").update({ activo: false }).eq("clave", clave);
        if (error) return fallo(error, "No se pudo desactivar la opción.");
        await refrescarOrigenes();
        return avisar(`Opción "${o.nombre}" desactivada.`);
      }
      if (!confirm(`¿Eliminar la opción "${o.nombre}"? No se ha usado en ninguna reserva.`)) return;
      const { error } = await db.from("origenes_reserva").delete().eq("clave", clave);
      if (error) return fallo(error, "No se pudo eliminar la opción.");
      await refrescarOrigenes();
      return avisar(`Opción "${o.nombre}" eliminada.`);
    }
  });
}
const CODIGOS_PAIS = [
  ["+506", "Costa Rica"], ["+1", "EE. UU. / Canadá"], ["+52", "México"], ["+507", "Panamá"],
  ["+57", "Colombia"], ["+54", "Argentina"], ["+55", "Brasil"], ["+56", "Chile"],
  ["+34", "España"], ["+33", "Francia"], ["+49", "Alemania"], ["+39", "Italia"],
  ["+44", "Reino Unido"], ["+31", "Países Bajos"], ["+41", "Suiza"], ["", "Otro"]
];

// Idioma que se sugiere según el código de país del teléfono (el agente lo puede cambiar)
const IDIOMA_PAIS = { "+506": "es", "+52": "es", "+507": "es", "+57": "es", "+54": "es", "+56": "es", "+34": "es",
  "+1": "en", "+44": "en", "+31": "en", "+55": "en", "+33": "fr", "+49": "de", "+41": "de", "+39": "it" };
const leerLocal = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardarLocal = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const sumarDia = (f, n) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return aTexto(d); };
const menos15 = (h) => {
  if (!h) return "";
  const [x, y] = h.split(":").map(Number);
  const t = (x * 60 + y - 15 + 1440) % 1440;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
};

// =====================================================
// NUEVA RESERVA MANUAL (rediseño dic 2026)
// Bloque 1 · Cliente  ·  Bloque 2 · Servicios  ·  Cierre: Cotización o Reserva
// Cada servicio guarda su estado en man.servs; el precio se calcula en vivo con el Tarifario.
// =====================================================
const man = { idiomaManual: false, servs: [], sec: 0, pintando: false };

function servVacio(fecha) {
  const c = manCliente();
  return { k: ++man.sec, operador: "", servicio_id: null, fecha, hora: "", otraHora: false,
    transporte: "", lugar_recogida: "", hora_recogida: "", recogidaManual: false, lugar_dejada: "", como_llega: "",
    adultos: c.adultos, ninos: c.ninos, menores: c.menores, pago: "", precioManual: "", _act: null, _cargando: false };
}

const manServicio = (s) => (s.servicio_id ? servicioPorId(s.servicio_id) : null);
const manModoTransporte = (s) => manServicio(s)?.transporte || "opcional";
const manLleva = (s) => manModoTransporte(s) !== "sin_transporte" && s.transporte === "si";

function manCliente() {
  const n = (id, def) => ($(id) ? Math.max(0, parseInt($(id).value, 10) || 0) : def);
  return { adultos: n("manAdultos", 2), ninos: n("manNinos", 0), menores: n("manMenores", 0) };
}

function manLugar() {
  const v = $("manPropiedad")?.value;
  if (!v) return "";
  if (v === "otro") return $("manOtro")?.value.trim() || "";
  return app.propiedades.find((p) => String(p.id) === v)?.nombre || "";
}

// Proveedores con actividades en el Tarifario final y sus servicios
function manProveedores() {
  return [...new Set((app.opcionesTarifario || []).filter((o) => o.servicio_id).map((o) => o.operador))].sort((a, b) => a.localeCompare(b));
}
function manOpcionesServicio(s) {
  const lista = (app.opcionesTarifario || []).filter((o) => o.servicio_id && (!s.operador || o.operador === s.operador));
  const vig = lista.filter((o) => o.hasta >= tarHoy());
  const ven = lista.filter((o) => !(o.hasta >= tarHoy()));
  const op = (o) => `<option value="${o.servicio_id}" ${o.servicio_id === s.servicio_id ? "selected" : ""}>${escapar(o.nombre)}${s.operador ? "" : " · " + escapar(o.operador)}</option>`;
  return `<option value="">${s.operador ? "Elige el servicio" : "Elige servicio (o primero el proveedor)"}</option>${vig.map(op).join("")}${ven.length ? `<optgroup label="Sin tarifa vigente">${ven.map(op).join("")}</optgroup>` : ""}`;
}

// Arma la actividad (mismo formato que el detalle) con los datos de la fila
function manActividad(s) {
  const serv = manServicio(s);
  const participantes = [];
  [["Adulto", s.adultos], ["Niño", s.ninos], ["Menor de 6 años", s.menores]].forEach(([nombre, cantidad]) => {
    const cat = categoriaPorNombre(nombre);
    if (cat && cantidad > 0) participantes.push({ categoria_id: cat.id, opcion: "", iva_pct: null, cantidad, precio_unitario: 0, neto_unitario: 0 });
  });
  const modo = serv?.transporte || "opcional";
  const lleva = manLleva(s);
  const a = {
    id: null, servicio_id: s.servicio_id, fecha: s.fecha,
    hora_inicio: s.hora, hora_fin: sumarMinutos(s.hora, serv?.duracion_min),
    lugar_recogida: lleva ? s.lugar_recogida : "", lugar_dejada: lleva ? s.lugar_dejada : "",
    hora_recogida: lleva ? s.hora_recogida : "",
    transporte_modo: modo, transporte_costo: 0,
    transporte_respuesta: modo === "sin_transporte" ? "" : s.transporte,
    transporte_neto: 0, como_llega: lleva ? "" : s.como_llega,
    operador_id: serv?.operador_id ?? null, notas: "", notas_proveedor: "",
    tarifa_tipo: "tc", operador_confirmado: false, operador_confirmacion: "", operador_confirmado_en: null,
    codigo_reserva: null, voucher_habilitado: false, voucher_habilitado_en: null,
    estado_servicio: "por_solicitar", forma_pago: "prepago", pago_limite: "",
    participantes, pago_cliente: s.pago, _pago_guardado: "", _pendiente: true
  };
  return a;
}

// Precio en vivo: carga la tarifa de esa fecha y la aplica (TC o Cash); sin tarifa, precio manual
async function manCalcular(s) {
  if (!s.servicio_id || !s.fecha) { s._act = null; return; }
  const a = manActividad(s);
  await cargarTarifas([a]);
  aplicarTarifa(a, "tc");
  if (a.tarifa_tipo === "pendiente") {
    const p = Math.max(0, parseFloat(s.precioManual) || 0);
    a.tarifa_tipo = "manual";
    a._sinTarifa = true;
    a.participantes.forEach((x) => { x.precio_unitario = p; });
  }
  s._act = a;
}

function manFaltas(s) {
  const f = [];
  if (!s.servicio_id) return ["elige el servicio"];
  if (!s.fecha) f.push("la fecha");
  if (!s.hora) f.push("la hora");
  if (!(s.adultos + s.ninos + s.menores)) f.push("las personas");
  if (manModoTransporte(s) !== "sin_transporte" && !s.transporte) f.push("si requiere transporte");
  if (manLleva(s) && !s.lugar_recogida.trim()) f.push("el pick up");
  if (manLleva(s) && !s.hora_recogida) f.push("la hora de recogida");
  if (!s.pago) f.push("la forma de pago");
  if (s._act?._sinTarifa && !(parseFloat(s.precioManual) > 0)) f.push("el precio (no hay tarifa para esa fecha)");
  return f;
}

function htmlServManual(s, i) {
  const serv = manServicio(s);
  const horarios = (serv?.horarios || []).map(hora);
  const modo = manModoTransporte(s);
  const faltas = manFaltas(s);
  const a = s._act;
  const total = a ? subtotal(a) : 0;
  const seg = (campo, val, opciones) => `<span class="mn-seg" role="group">${opciones.map(([v, t]) =>
    `<button type="button" class="${val === v ? "on" : ""}" data-mn="${campo}" data-v="${v}" aria-pressed="${val === v}">${t}</button>`).join("")}</span>`;
  const usarLista = horarios.length && !s.otraHora;
  return `
    <div class="mn-serv" data-k="${s.k}">
      <div class="mn-serv-cab">
        <strong>Servicio ${i + 1}</strong>
        <span>${faltas.length ? `<span class="mn-chip falta" title="Falta: ${escapar(faltas.join(", "))}">Falta ${faltas.length === 1 ? escapar(faltas[0]) : faltas.length + " datos"}</span>` : `<span class="mn-chip ok">Completo</span>`}
          <button type="button" class="enlace peligro" data-mn="quitar">Quitar</button></span>
      </div>
      <div class="mn-g mn-g5">
        <label class="mn-l">Proveedor<select data-mf="operador"><option value="">Todos</option>${manProveedores().map((p) => `<option ${p === s.operador ? "selected" : ""}>${escapar(p)}</option>`).join("")}</select></label>
        <label class="mn-l">Servicio<select data-mf="servicio_id">${manOpcionesServicio(s)}</select></label>
        <label class="mn-l">Fecha<input type="date" data-mf="fecha" value="${s.fecha}"></label>
        <label class="mn-l">Hora${usarLista
          ? `<select data-mf="hora_lista">${horarios.map((h) => `<option ${h === s.hora ? "selected" : ""}>${h}</option>`).join("")}<option value="otra">Otra hora…</option></select>`
          : `<input type="time" data-mf="hora" value="${s.hora}">`}</label>
        <span class="mn-l">Personas<span class="mn-pers">
          <input type="number" min="0" data-mf="adultos" value="${s.adultos}" aria-label="Adultos" title="Adultos"><input type="number" min="0" data-mf="ninos" value="${s.ninos}" aria-label="Niños" title="Niños"><input type="number" min="0" data-mf="menores" value="${s.menores}" aria-label="Menores de 6" title="Menores de 6"></span>
          <small>Adultos · Niños · &lt;6</small></span>
      </div>
      <div class="mn-fila">
        ${serv && modo !== "sin_transporte" ? `<span class="mn-l">Transporte *${seg("transporte", s.transporte, [["si", "Sí"], ["no", "No"]])}</span>` : ""}
        ${manLleva(s) ? `
          <label class="mn-l mn-crece">Pick up<input data-mf="lugar_recogida" value="${escapar(s.lugar_recogida)}"></label>
          <label class="mn-l mn-hora">Recogida<input type="time" data-mf="hora_recogida" value="${s.hora_recogida}"></label>
          <label class="mn-l mn-crece">Drop off<input data-mf="lugar_dejada" value="${escapar(s.lugar_dejada)}"></label>` : ""}
        ${serv && (modo === "sin_transporte" || s.transporte === "no") ? `
          <label class="mn-l mn-crece">¿Cómo llega?<input data-mf="como_llega" value="${escapar(s.como_llega)}" placeholder="Ej.: por su cuenta, carro propio"></label>` : ""}
        <span class="mn-l">Pago${seg("pago", s.pago, [["tc", "TC"], ["cash", "Cash"]])}</span>
        ${a?._sinTarifa ? `<label class="mn-l mn-hora mn-alerta">Precio p/p *<input type="number" min="0" step="0.01" data-mf="precioManual" value="${escapar(s.precioManual)}" placeholder="$"></label>` : ""}
        <span class="mn-total"><span class="mn-l">Total</span><strong>${s._cargando ? "…" : a ? dinero(total) : "—"}</strong></span>
      </div>
      <div class="mn-avisos">${a?._sinTarifa ? `<p class="mn-aviso">No hay tarifa para esa fecha: escribe el precio por persona.</p>` : ""}
      ${a && a.servicio_id ? htmlAlertasTarifario(a, true) : ""}</div>
    </div>`;
}

function htmlFormManual() {
  const hoy = aTexto(new Date());
  return `
    <form id="formManual" class="mn" novalidate>
      <div class="mn-cab">
        <h2 id="manualTitulo" tabindex="-1">Nueva reserva manual</h2>
        <button type="button" class="btn chico" data-manual="cerrar">Cerrar</button>
      </div>

      <section class="mn-card">
        <div class="mn-card-cab"><h3>1 · Cliente</h3><span class="nota">Atiende: ${escapar(app.yo.nombre)}</span></div>
        <div class="mn-g mn-g5">
          <label class="mn-l">Fecha reserva<input value="${escapar(fecha(hoy, { day: "2-digit", month: "2-digit", year: "numeric" }))}" readonly class="mn-ro"></label>
          <label class="mn-l">Origen<select id="manOrigen">${htmlOpcionesOrigen(leerLocal("thot.manOrigen") || "oficina")}</select>
            ${esAdminPanel() ? `<button type="button" class="enlace man-origen-editar" data-manual="origenes">Editar opciones</button>` : ""}</label>
          <label class="mn-l">Idioma<select id="manIdioma">${Object.entries(NOMBRE_IDIOMA).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
          <label class="mn-l">Nombre *<input id="manNombre" autocomplete="off"></label>
          <label class="mn-l">Apellido *<input id="manApellido" autocomplete="off"></label>
        </div>
        <div id="manOrigenesCaja" class="man-origenes" hidden></div>
        <div class="mn-g mn-g4">
          <span class="mn-l">Teléfono ¹<span class="mn-tel">
            <select id="manCodigo" aria-label="Código de país">${CODIGOS_PAIS.map(([c, n]) => `<option value="${c}" title="${escapar(n)}">${c || "Otro"}</option>`).join("")}</select>
            <input id="manTelefono" type="tel" autocomplete="off" aria-label="Número de teléfono"></span></span>
          <label class="mn-l">Correo ¹<input id="manCorreo" type="email" autocomplete="off"></label>
          <label class="mn-l">Propiedad *<input id="manPropBuscar" type="search" list="manPropLista" placeholder="Buscar propiedad…" autocomplete="off">
            <datalist id="manPropLista">${app.propiedades.filter((p) => p.activa !== false).map((p) => `<option value="${escapar(p.nombre)}">`).join("")}<option value="Otro lugar"></datalist>
            <input type="hidden" id="manPropiedad"></label>
          <span class="mn-l">Personas *<span class="mn-pers">
            <input id="manAdultos" type="number" min="1" value="2" aria-label="Adultos (12+)" title="Adultos (12+)"><input id="manNinos" type="number" min="0" value="0" aria-label="Niños (6 a 11)" title="Niños (6 a 11)"><input id="manMenores" type="number" min="0" value="0" aria-label="Menores de 6" title="Menores de 6"></span>
            <small>Adultos 12+ · Niños 6–11 · &lt;6</small></span>
        </div>
        <label class="mn-l" id="manOtroCaja" hidden>¿Dónde se hospeda?<input id="manOtro" autocomplete="off"></label>
        <span class="nota">¹ Teléfono o correo: al menos uno de los dos.</span>
      </section>

      <section class="mn-card">
        <div class="mn-card-cab"><h3 id="manServTit">2 · Servicios (1)</h3>
          <span class="mn-cab-der"><span class="nota" id="manViaje"></span><button type="button" class="btn chico mn-mas" data-mn="agregar">+ Agregar servicio</button></span></div>
        <div id="manServs"></div>
        <button type="button" class="btn chico mn-mas" data-mn="agregar">+ Agregar servicio</button>
      </section>

      <section class="mn-card">
        <label class="mn-l">Notas internas (opcional)<input id="manNotas" placeholder="Solo para la oficina"></label>
      </section>

      <div id="manErrores" class="mn-card man-errores" hidden></div>

      <section class="mn-card mn-cierre">
        <span>Total del cliente <strong id="manTotal">$0.00</strong></span>
        <span class="mn-botones">
          <button type="button" class="btn" data-mn="crear" data-modo="cotizacion" title="Propuesta para el cliente: no confirma servicios ni genera orden de compra">Cotización</button>
          <button type="button" class="btn primario" data-mn="crear" data-modo="reserva" title="Confirma en nombre del cliente y genera la orden de compra de cada servicio">Reserva</button>
        </span>
      </section>
    </form>`;
}

// Al repintar se quita antes el foco: si un campo tenía un cambio sin aplicar, su "change"
// se procesa primero (y no se repinta dos veces a la vez)
function soltarFoco() {
  const act = document.activeElement;
  if (act && act.closest?.("#manServs")) act.blur();
}

function pintarServsManual() {
  const caja = $("manServs");
  if (!caja || man.pintando) return;
  man.pintando = true;
  try {
    soltarFoco();
    caja.innerHTML = man.servs.map(htmlServManual).join("");
  } finally { man.pintando = false; }
  actualizarResumenManual();
}

// Firma de los campos de un servicio: si no cambia, solo se actualizan los textos (sin reemplazar
// los campos), así no se pierde el clic que el agente está dando ni lo que está escribiendo.
const firmaServ = (el) => [...el.querySelectorAll("[data-mf], [data-mn], option")]
  .map((x) => `${x.dataset.mf || x.dataset.mn || "o"}:${x.dataset.v || ""}:${x.tagName === "OPTION" ? x.value + (x.selected ? "*" : "") : ""}`).join("|");

function repintarServ(s) {
  if (man.pintando) return;
  const el = document.querySelector(`.mn-serv[data-k="${s.k}"]`);
  if (!el) return pintarServsManual();
  const tmp = document.createElement("div");
  tmp.innerHTML = htmlServManual(s, man.servs.indexOf(s));
  const nuevo = tmp.firstElementChild;
  if (firmaServ(el) === firmaServ(nuevo)) {
    el.querySelector(".mn-serv-cab").innerHTML = nuevo.querySelector(".mn-serv-cab").innerHTML;
    el.querySelector(".mn-total").innerHTML = nuevo.querySelector(".mn-total").innerHTML;
    el.querySelector(".mn-avisos").innerHTML = nuevo.querySelector(".mn-avisos").innerHTML;
    el.querySelectorAll(".mn-seg button").forEach((b, i) => {
      const n = nuevo.querySelectorAll(".mn-seg button")[i];
      b.className = n.className;
      b.setAttribute("aria-pressed", n.getAttribute("aria-pressed"));
    });
    // los campos que el sistema llena solo (p. ej. la hora de recogida) se actualizan si no se están editando
    el.querySelectorAll("[data-mf]").forEach((x) => {
      const n = nuevo.querySelector(`[data-mf="${x.dataset.mf}"]`);
      if (n && x !== document.activeElement && x.tagName === "INPUT" && x.value !== n.getAttribute("value")) x.value = n.getAttribute("value") ?? "";
    });
    return actualizarResumenManual();
  }
  const foco = document.activeElement?.closest?.(`.mn-serv[data-k="${s.k}"]`) ? document.activeElement.dataset.mf : null;
  man.pintando = true;
  try {
    soltarFoco();
    const actual = document.querySelector(`.mn-serv[data-k="${s.k}"]`);
    if (actual) actual.outerHTML = htmlServManual(s, man.servs.indexOf(s));
  } finally { man.pintando = false; }
  if (!document.querySelector(`.mn-serv[data-k="${s.k}"]`)) return pintarServsManual();
  if (foco) document.querySelector(`.mn-serv[data-k="${s.k}"] [data-mf="${foco}"]`)?.focus();
  actualizarResumenManual();
}

function actualizarResumenManual() {
  // Si la lista "Revisa lo siguiente" está a la vista, se actualiza mientras se corrige (y se oculta al quedar todo bien)
  const caja = $("manErrores");
  if (caja && !caja.hidden) {
    const errores = validarManual(leerManual());
    if (!errores.length) caja.hidden = true;
    else caja.innerHTML = `<p><strong>Revisa lo siguiente:</strong></p><ul>${errores.map((x) => `<li>${escapar(x)}</li>`).join("")}</ul>`;
  }
  const total = man.servs.reduce((t, s) => t + (s._act ? subtotal(s._act) : 0), 0);
  if ($("manTotal")) $("manTotal").textContent = dinero(total);
  if ($("manServTit")) $("manServTit").textContent = `2 · Servicios (${man.servs.length})`;
  const dias = man.servs.map((s) => s.fecha).filter(Boolean).sort();
  if ($("manViaje")) $("manViaje").textContent = dias.length
    ? `Viaje: ${fecha(dias[0])}${dias[dias.length - 1] !== dias[0] ? " – " + fecha(dias[dias.length - 1], { day: "numeric", month: "short", year: "numeric" }) : ""} (automático)` : "";
}

async function recalcularServ(s) {
  s._cargando = true;
  repintarServ(s);
  await manCalcular(s);
  s._cargando = false;
  repintarServ(s);
}

async function abrirManual() {
  await cargarOrigenes();   // por si el administrador cambió las opciones en otro equipo
  man.idiomaManual = false;
  man.servs = [];
  $("manualContenido").innerHTML = htmlFormManual();
  man.servs.push(servVacio(aTexto(new Date())));
  pintarServsManual();
  $("manual").hidden = false;
  document.body.classList.add("detalle-abierto");
  $("manNombre").focus();
}

function hayDatosManual() {
  return ["manNombre", "manApellido", "manTelefono", "manCorreo", "manNotas", "manPropBuscar"]
    .some((id) => $(id)?.value.trim()) || man.servs.some((s) => s.servicio_id);
}

function cerrarManual(preguntar = true) {
  if ($("manual").hidden) return;
  if (preguntar && hayDatosManual() && !confirm("Hay datos escritos en la reserva manual. ¿Cerrar sin guardar?")) return;
  $("manual").hidden = true;
  $("manualContenido").innerHTML = "";
  man.servs = [];
  if ($("detalle").hidden) document.body.classList.remove("detalle-abierto");
}

function leerManual() {
  const c = manCliente();
  const prop = $("manPropiedad").value;
  const numeroTel = $("manTelefono").value.trim();
  const dias = man.servs.map((s) => s.fecha).filter(Boolean).sort();
  return {
    origen: $("manOrigen").value,
    colaborador_id: app.yo.id,
    idioma: $("manIdioma").value,
    nombre: $("manNombre").value.trim(),
    apellido: $("manApellido").value.trim(),
    telefono: numeroTel ? `${$("manCodigo").value} ${numeroTel}`.trim() : "",
    correo: $("manCorreo").value.trim().toLowerCase(),
    fecha_inicio: dias[0] || aTexto(new Date()),
    fecha_fin: dias[dias.length - 1] || aTexto(new Date()),
    propiedad_id: prop && prop !== "otro" ? Number(prop) : null,
    propiedad_otro: prop === "otro" ? $("manOtro").value.trim() : null,
    _prop: prop,
    adultos: c.adultos, ninos: c.ninos, menores: c.menores,
    notas: $("manNotas").value.trim() || null
  };
}

function validarManual(d) {
  const e = [];
  if (!d.nombre) e.push("Escribe el nombre del cliente.");
  if (!d.apellido) e.push("Escribe el apellido del cliente.");
  const telOk = d.telefono.replace(/\D/g, "").length >= 6;
  const correoOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo);
  if (!d.telefono && !d.correo) e.push("Escribe el teléfono o el correo del cliente (al menos uno).");
  if (d.telefono && !telOk) e.push("El teléfono no es válido.");
  if (d.correo && !correoOk) e.push("El correo no es válido.");
  if (!d._prop) e.push("Elige la propiedad de la lista (o \"Otro lugar\").");
  if (d._prop === "otro" && !d.propiedad_otro) e.push("Escribe dónde se hospeda el cliente.");
  if (d.adultos < 1) e.push("Debe haber al menos un adulto.");
  if (!man.servs.length) e.push("Agrega al menos un servicio.");
  man.servs.forEach((s, i) => {
    const f = manFaltas(s);
    if (f.length) e.push(`Servicio ${i + 1}: falta ${f.join(", ")}.`);
  });
  return e;
}

async function crearManual(modo, boton) {
  const d = leerManual();
  const errores = validarManual(d);
  const caja = $("manErrores");
  if (errores.length) {
    caja.innerHTML = `<p><strong>Revisa lo siguiente:</strong></p><ul>${errores.map((x) => `<li>${escapar(x)}</li>`).join("")}</ul>`;
    caja.hidden = false;
    caja.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  caja.hidden = true;
  if (d.fecha_inicio < aTexto(new Date()) && !confirm("Hay servicios con fecha que ya pasó. ¿Continuar de todos modos?")) return;
  if (modo === "reserva" && !confirm("¿Confirmar la reserva en nombre del cliente? Se generará la orden de compra de cada servicio para su proveedor.")) return;

  const { _prop, ...fila } = d;
  guardarLocal("thot.manOrigen", d.origen);
  await conBoton(boton, async () => {
    // Las actividades se recalculan con la tarifa vigente justo antes de crear
    for (const s of man.servs) await manCalcular(s);
    const acts = man.servs.map((s) => s._act);
    const ahora = new Date().toISOString();
    const { data, error } = await db.from("cotizaciones")
      .insert({ ...fila, estado: "proceso", enviada_en: ahora }).select("id, numero").single();
    if (error) return fallo(error, "No se pudo crear la reserva manual.");
    await registrar(data.id, "creada manualmente", `${ORIGENES[d.origen]} · registrada por ${app.yo.nombre}`);

    cerrarManual(false);
    await cargarTablero();
    await abrirDetalle(data.id);
    app.actual.actividades.push(...acts);
    app.actual.actividades.sort(ordenActividad);
    const ok = await guardarTodo(null);
    if (!ok) return avisar(`${data.numero} creada, pero no se pudieron guardar los servicios. Revísalos y presiona Guardar cambios.`, "error");

    if (modo === "cotizacion") {
      await registrar(data.id, "cotización enviada al cliente", "Enlace activo: servicios sin confirmar, sin orden de compra.");
      await recargarDetalle(false);
      document.querySelector("#secEnvio")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return avisar(`Cotización ${data.numero} creada. Envíale el enlace al cliente (WhatsApp, correo o copiar).`);
    }

    // Reserva: se confirma en nombre del cliente y se crean las órdenes de compra (P) que se puedan
    const { error: e2 } = await db.from("cotizaciones").update({ estado: "reserva", confirmada_en: ahora }).eq("id", data.id);
    if (e2) return fallo(e2, "La reserva se creó, pero no se pudo confirmar. Usa \"Confirmar en nombre del cliente\".");
    await registrar(data.id, "confirmada", `Reserva confirmada por ${app.yo.nombre} en nombre del cliente al crearla.`);
    await recargarDetalle(false);
    if (typeof cargarContactosProveedores === "function") await cargarContactosProveedores(true);
    const listos = app.actual.actividades.filter((a) => typeof puedeSolicitar === "function" && puedeSolicitar(a)).map((a) => a.id);
    const pendientes = app.actual.actividades.length - listos.length;
    let creadas = 0;
    if (listos.length) {
      const { data: p, error: e3 } = await db.rpc("crear_solicitudes", { p_actividades: listos });
      if (e3) fallo(e3, "No se pudieron crear las órdenes de compra.");
      else creadas = (p || []).length;
    }
    await recargarDetalle(false);
    cargarTablero();
    // Siguiente paso: el pago (o reservar sin pago, quedando como responsable)
    document.querySelector("#secPagos")?.scrollIntoView({ behavior: "smooth", block: "start" });
    avisar(`Reserva ${data.numero} confirmada · ${creadas} ${creadas === 1 ? "orden de compra creada" : "órdenes de compra creadas"}.${pendientes ? ` ${pendientes} sin orden: su proveedor no tiene completos sus datos (avisa al administrador).` : ""} Ahora registra el pago o "Reservar sin pago".`, pendientes ? "error" : "ok");
  });
}

// La propiedad del cliente se propone como pick up y drop off de los servicios que aún no lo tienen
function ponerLugarServs() {
  const lugar = manLugar();
  man.servs.forEach((s) => {
    let cambio = false;
    if (!s.lugar_recogida && lugar) { s.lugar_recogida = lugar; cambio = true; }
    if (!s.lugar_dejada && lugar) { s.lugar_dejada = lugar; cambio = true; }
    if (cambio) repintarServ(s);
  });
}

// ---------- Botón y eventos ----------
$("btnNuevaManual").addEventListener("click", abrirManual);

$("manual").addEventListener("click", (e) => {
  if (e.target === $("manual") || e.target.closest("[data-manual='cerrar']")) cerrarManual();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("manual").hidden) { e.stopImmediatePropagation(); cerrarManual(); }
}, true);

const servDe = (el) => man.servs.find((s) => s.k === Number(el.closest(".mn-serv")?.dataset.k));

// Cambios del cliente y de cada servicio
$("manualContenido").addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "manIdioma") man.idiomaManual = true;
  if (t.id === "manCodigo" && !man.idiomaManual && IDIOMA_PAIS[t.value]) $("manIdioma").value = IDIOMA_PAIS[t.value];
  if (t.id === "manPropBuscar") {
    const txt = t.value.trim().toLowerCase();
    const p = app.propiedades.find((x) => x.activa !== false && x.nombre.toLowerCase() === txt);
    const otro = txt === "otro lugar";
    $("manPropiedad").value = p ? String(p.id) : otro ? "otro" : "";
    $("manOtroCaja").hidden = !otro;
    if (otro) $("manOtro").focus();
    ponerLugarServs();
  }
  if (t.id === "manOtro") ponerLugarServs();
  if (["manAdultos", "manNinos", "manMenores"].includes(t.id)) {
    // Las personas del cliente se copian a los servicios que todavía tienen las de antes
    const c = manCliente();
    man.servs.forEach((s) => { if (!s.servicio_id) { Object.assign(s, c); repintarServ(s); } });
  }

  const s = t.dataset.mf ? servDe(t) : null;
  if (!s) return actualizarResumenManual();
  const campo = t.dataset.mf;
  if (campo === "operador") {
    s.operador = t.value;
    const o = opcionTarifario(s.servicio_id);
    if (s.servicio_id && o && s.operador && o.operador !== s.operador) { s.servicio_id = null; s._act = null; }
    return repintarServ(s);
  }
  if (campo === "servicio_id") {
    s.servicio_id = Number(t.value) || null;
    const serv = manServicio(s);
    const o = opcionTarifario(s.servicio_id);
    if (o) s.operador = o.operador;
    const hs = (serv?.horarios || []).map(hora);
    s.otraHora = false;
    s.hora = hs[0] || "";
    s.transporte = "";
    if (!s.recogidaManual) s.hora_recogida = menos15(s.hora);
    const lugar = manLugar();
    s.lugar_recogida = s.lugar_recogida || lugar;
    s.lugar_dejada = s.lugar_dejada || lugar;
    return recalcularServ(s);
  }
  if (campo === "hora_lista") {
    if (t.value === "otra") { s.otraHora = true; s.hora = ""; repintarServ(s); document.querySelector(`.mn-serv[data-k="${s.k}"] [data-mf="hora"]`)?.focus(); return; }
    s.hora = t.value;
    if (!s.recogidaManual) s.hora_recogida = menos15(s.hora);
    return recalcularServ(s);
  }
  if (campo === "hora") {
    s.hora = t.value;
    if (!s.recogidaManual) s.hora_recogida = menos15(s.hora);
    return recalcularServ(s);
  }
  if (campo === "hora_recogida") { s.hora_recogida = t.value; s.recogidaManual = true; return repintarServ(s); }
  if (["adultos", "ninos", "menores"].includes(campo)) { s[campo] = Math.max(0, parseInt(t.value, 10) || 0); return recalcularServ(s); }
  if (campo === "fecha") { s.fecha = t.value; return recalcularServ(s); }
  if (campo === "precioManual") { s.precioManual = t.value; return recalcularServ(s); }
  if (["lugar_recogida", "lugar_dejada", "como_llega"].includes(campo)) { s[campo] = t.value; return repintarServ(s); }
});

// Botones del formulario
$("manualContenido").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mn], [data-manual]");
  if (!b) return;
  if (b.dataset.manual === "origenes") {
    e.preventDefault();
    const caja = $("manOrigenesCaja");
    caja.hidden = !caja.hidden;
    if (!caja.hidden) { caja.innerHTML = htmlEditorOrigenes(); $("orgNuevoNombre").focus(); }
    else caja.innerHTML = "";
    return;
  }
  if (b.dataset.manual?.startsWith("org-")) { e.preventDefault(); accionOrigen(b.dataset.manual, b); return; }
  const accion = b.dataset.mn;
  if (!accion) return;
  e.preventDefault();
  if (accion === "agregar") {
    const dias = man.servs.map((x) => x.fecha).filter(Boolean).sort();
    const nuevo = servVacio(dias.length ? sumarDia(dias[dias.length - 1], 1) : aTexto(new Date()));
    const ultimo = man.servs[man.servs.length - 1];
    if (ultimo?.pago) nuevo.pago = ultimo.pago;   // suele pagar todo igual: se propone la misma forma
    man.servs.push(nuevo);
    pintarServsManual();
    document.querySelector(`.mn-serv[data-k="${nuevo.k}"] [data-mf="operador"]`)?.focus();
    return;
  }
  if (accion === "crear") return crearManual(b.dataset.modo, b);
  const s = servDe(b);
  if (!s) return;
  if (accion === "quitar") {
    if (s.servicio_id && !confirm("¿Quitar este servicio?")) return;
    man.servs = man.servs.filter((x) => x !== s);
    if (!man.servs.length) man.servs.push(servVacio(aTexto(new Date())));
    return pintarServsManual();
  }
  if (accion === "transporte") {
    s.transporte = b.dataset.v;
    if (s.transporte === "si") {
      const lugar = manLugar();
      s.lugar_recogida = s.lugar_recogida || lugar;
      s.lugar_dejada = s.lugar_dejada || lugar;
      if (!s.hora_recogida) s.hora_recogida = menos15(s.hora);
    }
    return recalcularServ(s);
  }
  if (accion === "pago") { s.pago = b.dataset.v; return recalcularServ(s); }
});

// Enter en el editor de Origen: guarda esa fila (o agrega la nueva) en vez de enviar el formulario
$("manualContenido").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.closest("#manOrigenesCaja .org-fila")) {
    e.preventDefault();
    const fila = e.target.closest(".org-fila");
    const b = fila.querySelector("[data-manual='org-agregar'], [data-manual='org-guardar']");
    if (b) accionOrigen(b.dataset.manual, b);
    return;
  }
  if (e.target.closest("#formManual") && e.target.tagName === "INPUT") e.preventDefault();
});

$("manualContenido").addEventListener("submit", (e) => { if (e.target.id === "formManual") e.preventDefault(); });

// =====================================================
// ACTIVIDADES DE LAS RESERVAS (MANUALES Y DEL FORMULARIO WEB): SOLO DEL TARIFARIO FINAL
// La lista sale de las tarifas aprobadas (actividad + proveedor), aunque la
// actividad no sea visible para clientes: "Visible" solo decide lo que ve el
// cliente en el formulario. Las actividades nuevas se crean únicamente en el
// Tarifario (administrador).
// Avisa si la actividad no tiene tarifa vigente o le falta algo necesario.
// =====================================================
const esReservaManual = (c) => !!c && !!c.origen && c.origen !== "web";
const normTar = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const opcionTarifario = (servicioId) => (app.opcionesTarifario || []).find((o) => o.servicio_id === Number(servicioId));
const tarHoy = () => aTexto(new Date());

function htmlOpcionesTarifario(seleccionado, filtro = "") {
  const q = normTar(filtro).trim();
  const lista = (app.opcionesTarifario || []).filter((o) => !q || normTar(`${o.nombre} ${o.operador}`).includes(q));
  const etiqueta = (o) => `${o.nombre} · ${o.operador}`;
  const opcion = (o) => o.servicio_id
    ? `<option value="${o.servicio_id}" ${o.servicio_id === seleccionado ? "selected" : ""}>${escapar(etiqueta(o))}${o.sin_equivalencia?.length ? " ⚠" : ""}</option>`
    : `<option disabled>${escapar(etiqueta(o))} (falta enlazarla en el Catálogo)</option>`;
  const vigentes = lista.filter((o) => o.hasta >= tarHoy());
  const vencidas = lista.filter((o) => !(o.hasta >= tarHoy()));
  let h = "";
  // si la actividad ya guardada no está en el Tarifario final, se muestra igual para no perderla
  const actual = seleccionado && !opcionTarifario(seleccionado) ? servicioPorId(seleccionado) : null;
  if (actual) h += `<option value="${actual.id}" selected>${escapar(actual.nombre)} (no está en el Tarifario final)</option>`;
  h += vigentes.map(opcion).join("");
  if (vencidas.length) h += `<optgroup label="Sin tarifa vigente">${vencidas.map(opcion).join("")}</optgroup>`;
  if (!lista.length && !actual) h += `<option disabled>Ninguna actividad coincide con “${escapar(filtro)}”</option>`;
  return h;
}

function htmlSelectorTarifario(a) {
  const total = (app.opcionesTarifario || []).length;
  return `
    <label class="ancho">Actividad del Tarifario final
      <input type="search" class="tar-buscar" data-buscar-tarifario placeholder="Buscar actividad o proveedor (${total} disponibles)…" aria-label="Buscar actividad o proveedor">
      <select data-campo="servicio_id"><option value="">Elige una actividad</option>${htmlOpcionesTarifario(a.servicio_id)}</select>
    </label>`;
}

// Avisos de la actividad elegida: tarifa vigente, tarifa para la fecha y datos que faltan
function htmlAlertasTarifario(a, omitirFecha = false) {
  if (!a.servicio_id) return "";
  const admin = app.yo?.rol === "administrador";
  const donde = (lugar) => admin ? ` Corrígelo en <strong>Tarifario › ${lugar}</strong>.` : " Avísale al administrador para que lo corrija en el Tarifario.";
  const o = opcionTarifario(a.servicio_id);
  const avisos = [], notas = [];
  if (!o) {
    avisos.push(`Esta actividad no está en el Tarifario final (no tiene tarifas aprobadas).${donde("Procesar")}`);
  } else {
    if (!(o.hasta >= tarHoy())) avisos.push(`La tarifa venció el ${fecha(o.hasta, { day: "numeric", month: "short", year: "numeric" })}; falta cargar la nueva.${donde("Importar / Procesar")}`);
    if (a.fecha && !omitirFecha && !(o.temporadas || []).some((t) => a.fecha >= t.inicio && a.fecha <= t.fin)) {
      const temps = (o.temporadas || []).map((t) => `${fecha(t.inicio)} – ${fecha(t.fin, { day: "numeric", month: "short", year: "numeric" })}`).join(" · ");
      avisos.push(`No hay tarifa para el ${fecha(a.fecha, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}: queda como <strong>tarifa pendiente</strong>.${temps ? ` Temporadas cargadas: ${temps}.` : ""}`);
    }
    if (o.sin_equivalencia?.length) avisos.push(`Categorías del proveedor sin equivalencia con un tipo de cliente (${o.sin_equivalencia.map(escapar).join(", ")}): sus precios no se aplican.${donde("Ajustes")}`);
    if (o.sin_precio > 0) avisos.push(`Hay tarifas vigentes sin precio TC.${donde("Tarifario final")}`);
    if (!o.contacto) notas.push(`El proveedor no tiene correo ni WhatsApp de reservas: no se le podrá enviar la solicitud desde el sistema.${donde("Operadores")}`);
  }
  // tipos de cliente con personas pero sin precio en la tarifa de esa fecha
  const t = typeof tarifaDe === "function" ? tarifaDe(a) : null;
  if (t?.precios?.length) {
    const cats = [...new Set(t.precios.map((x) => x.categoria_id))];
    const soloGrupo = typeof esCategoriaGrupo === "function" && cats.every(esCategoriaGrupo);
    const btn = `<button type="button" class="btn chico" data-accion="aplicar-tarifa">Usar los precios del Tarifario</button>`;
    if (soloGrupo && !a.participantes.some((p) => p.cantidad > 0 && cats.includes(p.categoria_id))) {
      // Servicio guardado antes de este cambio: la tarifa es por vehículo o servicio y aún no tiene esa fila
      avisos.push(`El precio de esta actividad es por ${escapar(categoriaPorId(cats[0])?.nombre?.toLowerCase() ?? "grupo")}, no por persona. ${btn}`);
    } else if (!(typeof tieneFilaGrupo === "function" && tieneFilaGrupo(a))) {
      const sinPrecio = a.participantes.filter((p) => p.cantidad > 0 && !t.precios.some((x) => x.categoria_id === p.categoria_id && x.tc != null));
      if (sinPrecio.length) avisos.push(`La tarifa no tiene precio para: ${sinPrecio.map((p) => escapar(categoriaPorId(p.categoria_id)?.nombre ?? "")).join(", ")}. Escribe el precio a mano (Manual).`);
    }
  }
  if (!avisos.length && !notas.length) return "";
  return `<div class="tar-alertas">
    ${avisos.map((x) => `<p class="tar-alerta">⚠ ${x}</p>`).join("")}
    ${notas.map((x) => `<p class="tar-nota">ⓘ ${x}</p>`).join("")}
  </div>`;
}

// Buscador: filtra la lista sin marcar la actividad como modificada
$("detalleContenido").addEventListener("input", (e) => {
  if (!e.target.matches("[data-buscar-tarifario]")) return;
  e.stopImmediatePropagation();
  const sel = e.target.closest("label").querySelector('[data-campo="servicio_id"]');
  const actual = Number(sel.value) || null;
  sel.innerHTML = `<option value="">${e.target.value.trim() ? "Elige entre las que coinciden" : "Elige una actividad"}</option>${htmlOpcionesTarifario(actual, e.target.value)}`;
  if (actual) sel.value = String(actual);
}, true);
$("detalleContenido").addEventListener("change", (e) => {
  if (e.target.matches("[data-buscar-tarifario]")) e.stopImmediatePropagation();
}, true);
$("detalleContenido").addEventListener("keydown", (e) => {
  // Enter en el buscador: si queda una sola coincidencia, la elige
  if (!e.target.matches("[data-buscar-tarifario]") || e.key !== "Enter") return;
  e.preventDefault();
  const sel = e.target.closest("label").querySelector('[data-campo="servicio_id"]');
  const opciones = [...sel.options].filter((op) => op.value && !op.disabled);
  if (opciones.length === 1 && sel.value !== opciones[0].value) {
    sel.value = opciones[0].value;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  } else sel.focus();
});
