// =====================================================
// PANEL DE RESERVAS - COLABORADORES
// =====================================================

const $ = (id) => document.getElementById(id);
const db = supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);

const COLUMNAS = [
  { id: "cotizacion", nombre: "Cotizaciones", vacio: "No hay solicitudes nuevas." },
  { id: "proceso", nombre: "Proceso", vacio: "No hay cotizaciones en proceso." },
  { id: "reserva", nombre: "Reserva", vacio: "No hay reservas activas." },
  { id: "finalizado", nombre: "Finalizado", vacio: "No hay reservas finalizadas recientes." },
  { id: "cancelado", nombre: "Canceladas", vacio: "No hay cancelaciones recientes." }
];
const NOMBRE_ESTADO = { cotizacion: "Cotización", proceso: "Proceso", reserva: "Reserva", finalizado: "Finalizado", cancelado: "Cancelada" };
const MOTIVOS_CANCELACION = [
  "El cliente no respondió", "El cliente desistió", "Sin disponibilidad",
  "Precio", "Solicitud duplicada", "Otro"
];
const ROLES_AUTORIZADOS = ["administrador", "gerente", "jefatura"];
const METODOS_PAGO = ["Transferencia", "SINPE Móvil", "Tarjeta", "Efectivo", "Otro"];
const NOMBRE_IDIOMA = { es: "Español", en: "Inglés", fr: "Francés", de: "Alemán", it: "Italiano" };

// Mensajes que se envían al cliente, en su idioma
const MENSAJES = {
  es: {
    cot_asunto: (c) => `Tu cotización ${c.numero} | The House of Tours`,
    cot: (c, link) => `Hola ${c.nombre}, te enviamos tu cotización ${c.numero} de The House of Tours. Puedes revisarla y confirmarla aquí: ${link}`,
    res_asunto: (c) => `Confirmación de tu reserva ${c.numero} | The House of Tours`,
    res: (c, link, firma) =>
      `Hola ${c.nombre}:\n\nTu reserva ${c.numero} con The House of Tours está confirmada. ` +
      `En este enlace puedes ver tu itinerario completo, lo pagado y el saldo pendiente:\n\n${link}\n\n` +
      `Si necesitas cambiar algo, responde a este mensaje y con gusto te ayudamos.\n\nSaludos,\n${firma}\nThe House of Tours`
  },
  en: {
    cot_asunto: (c) => `Your quote ${c.numero} | The House of Tours`,
    cot: (c, link) => `Hi ${c.nombre}, here is your quote ${c.numero} from The House of Tours. You can review and confirm it here: ${link}`,
    res_asunto: (c) => `Your booking confirmation ${c.numero} | The House of Tours`,
    res: (c, link, firma) =>
      `Hi ${c.nombre},\n\nYour booking ${c.numero} with The House of Tours is confirmed. ` +
      `At this link you can see your full itinerary, the amount paid and the balance due:\n\n${link}\n\n` +
      `If you need to change anything, just reply to this message and we'll be happy to help.\n\nBest regards,\n${firma}\nThe House of Tours`
  },
  fr: {
    cot_asunto: (c) => `Votre devis ${c.numero} | The House of Tours`,
    cot: (c, link) => `Bonjour ${c.nombre}, voici votre devis ${c.numero} de The House of Tours. Vous pouvez le consulter et le confirmer ici : ${link}`,
    res_asunto: (c) => `Confirmation de votre réservation ${c.numero} | The House of Tours`,
    res: (c, link, firma) =>
      `Bonjour ${c.nombre},\n\nVotre réservation ${c.numero} avec The House of Tours est confirmée. ` +
      `Ce lien vous permet de consulter votre itinéraire complet, le montant payé et le solde restant :\n\n${link}\n\n` +
      `Si vous souhaitez modifier quelque chose, répondez simplement à ce message et nous vous aiderons avec plaisir.\n\nCordialement,\n${firma}\nThe House of Tours`
  },
  de: {
    cot_asunto: (c) => `Ihr Angebot ${c.numero} | The House of Tours`,
    cot: (c, link) => `Hallo ${c.nombre}, anbei Ihr Angebot ${c.numero} von The House of Tours. Hier können Sie es prüfen und bestätigen: ${link}`,
    res_asunto: (c) => `Bestätigung Ihrer Buchung ${c.numero} | The House of Tours`,
    res: (c, link, firma) =>
      `Hallo ${c.nombre},\n\nIhre Buchung ${c.numero} bei The House of Tours ist bestätigt. ` +
      `Unter diesem Link finden Sie Ihre vollständige Reiseroute, den bezahlten Betrag und den offenen Restbetrag:\n\n${link}\n\n` +
      `Wenn Sie etwas ändern möchten, antworten Sie einfach auf diese Nachricht – wir helfen Ihnen gerne.\n\nViele Grüße\n${firma}\nThe House of Tours`
  },
  it: {
    cot_asunto: (c) => `Il tuo preventivo ${c.numero} | The House of Tours`,
    cot: (c, link) => `Ciao ${c.nombre}, ecco il tuo preventivo ${c.numero} di The House of Tours. Puoi consultarlo e confermarlo qui: ${link}`,
    res_asunto: (c) => `Conferma della tua prenotazione ${c.numero} | The House of Tours`,
    res: (c, link, firma) =>
      `Ciao ${c.nombre},\n\nla tua prenotazione ${c.numero} con The House of Tours è confermata. ` +
      `A questo link puoi vedere il tuo itinerario completo, l'importo pagato e il saldo da versare:\n\n${link}\n\n` +
      `Se desideri modificare qualcosa, rispondi a questo messaggio e saremo felici di aiutarti.\n\nCordiali saluti,\n${firma}\nThe House of Tours`
  }
};
const mensajes = (c) => MENSAJES[c.idioma] || MENSAJES.es;
const MODOS_TRANSPORTE = {
  incluido: "Incluido en el servicio",
  opcional: "Opcional (se consulta al cliente)",
  sin_transporte: "Sin transporte"
};

const app = {
  yo: null,
  cotizaciones: [],
  servicios: [], tipos: [], propiedades: [], categorias: [], perfiles: [], operadores: [],
  permisos: new Set(),
  verCanceladas: false,
  actualizando: false,
  actual: null,            // { cot, solicitudes, actividades, pagos, bitacora }
  tarifas: new Map(),      // "servicio|fecha" → tarifa de la temporada (TC, Cash y neto por tipo de cliente) y otros proveedores
  codigos: [],             // códigos de reserva (R00001…) para buscar en el tablero
  codigosP: [],            // solicitudes al proveedor (P00001…) para buscar en el tablero
  editandoCliente: false,
  temporizador: null
};

// =====================================================
// UTILIDADES
// =====================================================
const pad = (n) => String(n).padStart(2, "0");
const aTexto = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function escapar(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function dinero(n) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n) || 0);
}
function fecha(t, opciones = { day: "numeric", month: "short" }) {
  if (!t) return "";
  return new Date(t.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CR", opciones);
}
const fechaLarga = (t) => fecha(t, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fechaHora = (ts) => new Date(ts).toLocaleString("es-CR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const hora = (h) => (h ? String(h).slice(0, 5) : "");

function sumarMinutos(h, minutos) {
  if (!h || !minutos) return "";
  const [a, b] = h.split(":").map(Number);
  const t = (a * 60 + b + minutos) % (24 * 60);
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

// Usados por el Calendario y el Tarifario (antes estaban en la sección Servicios)
const TRANSPORTE_TEXTO = { incluido: "Incluido", opcional: "Opcional", sin_transporte: "Sin transporte" };
const nombreTipo = (tp) => `${tp.icono ? tp.icono + " " : ""}${tp.nombre}`;
const puede = (permiso) => app.yo?.rol === "administrador" || app.permisos.has(permiso);
const esAutorizado = () => puede("reabrir_finalizadas");
const servicioPorId = (id) => app.servicios.find((s) => s.id === Number(id));
const categoriaPorId = (id) => app.categorias.find((c) => c.id === Number(id));
const categoriaPorNombre = (n) => app.categorias.find((c) => c.nombre === n);
const nombreCompleto = (c) => `${c.nombre} ${c.apellido}`;
const nombrePerfil = (id) => app.perfiles.find((p) => p.id === id)?.nombre ?? "";
const subtotalPersonas = (a) => a.participantes.reduce((s, p) => s + p.cantidad * p.precio_unitario, 0);
const transporteCobrado = (a) =>
  a.transporte_modo === "opcional" && a.transporte_respuesta === "si" ? Number(a.transporte_costo) || 0 : 0;
const transportePendiente = (a) => a.transporte_modo === "opcional" && !a.transporte_respuesta;
const subtotal = (a) => subtotalPersonas(a) + transporteCobrado(a);
// ¿El servicio lleva transporte? Incluido: sí, salvo que el cliente diga que no. Opcional: solo si dice que sí.
const llevaTransporte = (a) =>
  (a.transporte_modo === "incluido" && a.transporte_respuesta !== "no") || (a.transporte_modo === "opcional" && a.transporte_respuesta === "si");
const transporteNetoAplicado = (a) => (llevaTransporte(a) ? Number(a.transporte_neto) || 0 : 0);
const costoNeto = (a) =>
  a.participantes.reduce((s, p) => s + p.cantidad * (p.neto_unitario || 0), 0) + transporteNetoAplicado(a);
const nombreOperador = (id) => app.operadores.find((o) => o.id === Number(id))?.nombre ?? "";
const ordenActividad = (x, y) => (x.fecha + (x.hora_inicio || "")).localeCompare(y.fecha + (y.hora_inicio || ""));

// Lista de servicios agrupada por tipo de actividad (para los <select>)
function opcionesServicios(seleccionado) {
  const opcion = (s) => `<option value="${s.id}" ${s.id === seleccionado ? "selected" : ""}>${escapar(s.nombre)}</option>`;
  const usables = app.servicios.filter((s) => s.activo || s.id === seleccionado);
  const grupos = app.tipos
    .map((tp) => ({ tp, lista: usables.filter((s) => s.tipo_id === tp.id) }))
    .filter((g) => g.lista.length)
    .map((g) => `<optgroup label="${escapar(`${g.tp.icono ? g.tp.icono + " " : ""}${g.tp.nombre}`)}">${g.lista.map(opcion).join("")}</optgroup>`);
  const sinTipo = usables.filter((s) => !app.tipos.some((tp) => tp.id === s.tipo_id));
  if (sinTipo.length) grupos.push(grupos.length ? `<optgroup label="Sin tipo">${sinTipo.map(opcion).join("")}</optgroup>` : sinTipo.map(opcion).join(""));
  return grupos.join("");
}

// Los precios salen solo del Tarifario (tarifa de la temporada). Sin tarifa, el precio empieza en 0
// y el agente lo escribe (tarifa Manual).
const precioBase = () => 0;
const netoBase = () => 0;
// =====================================================
// TARIFAS DEL TARIFARIO SEGÚN LA FECHA DE LA ACTIVIDAD
// Precio TC o Cash de la temporada que cubre la fecha, neto del operador con IVA (en dólares)
// y los otros proveedores de la misma actividad. Si no hay tarifa: "tarifa pendiente".
// =====================================================
const TARIFA_TIPOS = { tc: "TC", cash: "Cash", manual: "Manual", pendiente: "Tarifa pendiente" };
const claveTarifa = (servicioId, f) => `${Number(servicioId)}|${f}`;
const tarifaDe = (a) => (a?.servicio_id && a.fecha ? app.tarifas.get(claveTarifa(a.servicio_id, a.fecha)) : null);
const tienePrecios = (t) => !!t?.precios?.some((p) => p.tc != null);
const tieneCash = (t) => !!t?.precios?.some((p) => p.cash != null);
// La tarifa trae un precio por OPCIÓN del Tarifario (Adulto; Sencillo / Doble / Triple; 1 - 6 Pax / 7 - 10 Pax…).
// Categorías "de grupo": precio por vehículo o por servicio (Transporte, Tipo Servicio), no por persona.
const esCategoriaGrupo = (id) => { const k = categoriaPorId(id); return !!k && (!!k.por_grupo || /tipo\s*servicio/i.test(k.nombre)); };
const opcionesDe = (t, categoriaId) => (t?.precios || []).filter((x) => x.categoria_id === Number(categoriaId));
const usaOpcion = (t, categoriaId) => opcionesDe(t, categoriaId).length > 1 || (esCategoriaGrupo(categoriaId) && opcionesDe(t, categoriaId).length > 0);
// Cuántas personas van (sin contar las filas de vehículo/grupo); si no hay filas de personas, las de la cotización
function personasAct(a) {
  const n = a.participantes.filter((p) => !esCategoriaGrupo(p.categoria_id)).reduce((s, p) => s + (p.cantidad || 0), 0);
  const c = app.actual?.cot;
  return n || (c ? (c.adultos || 0) + (c.ninos || 0) + (c.menores || 0) : 0);
}
// Opción que corresponde: la indicada; si es por rango de personas, la del rango; si no, la primera
function elegirOpcion(t, categoriaId, personas, opcion = "") {
  const lista = opcionesDe(t, categoriaId);
  if (!lista.length) return null;
  const exacta = opcion && lista.find((x) => x.opcion === opcion);
  if (exacta) return exacta;
  const rangos = lista.filter((x) => x.min != null && x.max != null);
  if (rangos.length && personas) {
    return rangos.find((x) => personas >= x.min && personas <= x.max)
      || [...rangos].sort((x, y) => y.max - x.max)[0];
  }
  return lista[0];
}
// Desglose de un neto con IVA incluido: "$52.00 + IVA 13% $6.76" (vacío si no trae IVA)
function textoIva(monto, pct) {
  const p = Number(pct) || 0;
  if (!p || !(Number(monto) > 0)) return "";
  const sin = Math.round((Number(monto) / (1 + p / 100)) * 100) / 100;
  return `${dinero(sin)} + IVA ${p} % ${dinero(Math.round((Number(monto) - sin) * 100) / 100)}`;
}
const precioTarifa = (t, categoriaId, tipo, opcion = "", personas = 0) => {
  const p = elegirOpcion(t, categoriaId, personas, opcion);
  return p ? (tipo === "cash" ? p.cash : p.tc) ?? null : null;
};
const netoTarifa = (t, categoriaId, opcion = "", personas = 0) => elegirOpcion(t, categoriaId, personas, opcion)?.neto ?? null;
// Hay una fila de vehículo/grupo con precio: las filas de personas solo informan cuántos van
const tieneFilaGrupo = (a) => a.participantes.some((p) => p.cantidad > 0 && esCategoriaGrupo(p.categoria_id) && p.precio_unitario > 0);

// Si la tarifa es solo por vehículo o por servicio y el servicio aún no tiene esa fila, se agrega sola
// (con la opción del rango de personas). Las filas de personas se conservan para saber cuántos van.
function agregarFilaGrupo(a, t) {
  const cats = [...new Set((t?.precios || []).map((x) => x.categoria_id))];
  if (!cats.length || !cats.every(esCategoriaGrupo)) return;
  if (a.participantes.some((p) => cats.includes(p.categoria_id) && p.cantidad > 0)) return;
  a.participantes = a.participantes.filter((p) => !cats.includes(p.categoria_id));
  const pers = personasAct(a);
  const op = elegirOpcion(t, cats[0], pers);
  const cantidad = op.max && pers > op.max ? Math.ceil(pers / op.max) : 1;
  a.participantes.push({ categoria_id: cats[0], opcion: op.opcion, cantidad, precio_unitario: 0, neto_unitario: 0 });
}

// Al cambiar cuántas personas van, la fila por rango (1 - 6 Pax / 7 - 10 Pax) se ajusta sola
function ajustarRangos(a) {
  const t = tarifaDe(a);
  const pers = personasAct(a);
  a.participantes.forEach((p) => {
    const lista = opcionesDe(t, p.categoria_id);
    if (!esCategoriaGrupo(p.categoria_id) || !lista.some((x) => x.min != null)) return;
    const op = elegirOpcion(t, p.categoria_id, pers);
    p.opcion = op.opcion;
    p.cantidad = op.max && pers > op.max ? Math.ceil(pers / op.max) : 1;
  });
}

async function cargarTarifas(lista) {
  const faltan = new Map();
  lista.forEach((x) => {
    const k = x.servicio_id && x.fecha ? claveTarifa(x.servicio_id, x.fecha) : null;
    if (k && !app.tarifas.has(k)) faltan.set(k, { servicio_id: Number(x.servicio_id), fecha: x.fecha });
  });
  if (!faltan.size) return;
  const { data, error } = await db.rpc("tarifas_actividades", { p_items: [...faltan.values()] });
  if (error) { console.error("Tarifas:", error); return; }   // sin tarifas se trabaja con precios manuales
  (data || []).forEach((t) => app.tarifas.set(claveTarifa(t.servicio_id, t.fecha), t));
}

// Pone en la actividad los precios de la temporada según el tipo de tarifa (TC, Cash o Manual).
// El neto siempre viene del tarifario. Sin tarifa para esa fecha queda como "tarifa pendiente".
function aplicarTarifa(a, tipo = a.tarifa_tipo) {
  const t = tarifaDe(a);
  if (!tienePrecios(t)) {
    if (tipo !== "manual") {
      a.tarifa_tipo = "pendiente";
      a.participantes.forEach((p) => { p.precio_unitario = 0; p.neto_unitario = 0; });
    }
    return a;
  }
  if (tipo !== "manual") tipo = a.pago_cliente === "cash" ? "cash" : "tc";
  if (tipo === "cash" && !tieneCash(t)) tipo = "tc";   // sin precio en efectivo: se cobra el precio TC
  a.tarifa_tipo = tipo;
  agregarFilaGrupo(a, t);
  // Cliente paga en efectivo y el proveedor acepta Cash (no factura): se le paga el neto SIN IVA
  const sinFactura = a.pago_cliente === "cash" && t?.acepta_cash === true;
  const pers = personasAct(a);
  const grupo = a.participantes.some((p) => esCategoriaGrupo(p.categoria_id) && opcionesDe(t, p.categoria_id).length);
  a.participantes.forEach((p) => {
    const op = elegirOpcion(t, p.categoria_id, pers, p.opcion);
    p.opcion = op && usaOpcion(t, p.categoria_id) ? op.opcion : "";
    if (op?.neto != null) {
      const pct = Number(op.iva_pct) || 0;
      p.neto_unitario = sinFactura && pct ? Math.round((op.neto / (1 + pct / 100)) * 100) / 100 : op.neto;
      p.iva_pct = sinFactura ? 0 : op.iva_pct ?? null;
    }
    else if (grupo) { p.neto_unitario = 0; p.iva_pct = null; }
    if (tipo !== "manual") p.precio_unitario = (op && (tipo === "cash" ? op.cash : op.tc)) ?? 0;
  });
  return a;
}

function nombrePropiedad(c) {
  if (c.propiedad_id) return app.propiedades.find((p) => p.id === c.propiedad_id)?.nombre ?? "";
  return c.propiedad_otro || "";
}
function personas(c) {
  const partes = [`${c.adultos} ${c.adultos === 1 ? "adulto" : "adultos"}`];
  if (c.ninos) partes.push(`${c.ninos} ${c.ninos === 1 ? "niño" : "niños"}`);
  if (c.menores) partes.push(`${c.menores} ${c.menores === 1 ? "menor" : "menores"} de 6 años`);
  return partes.join(", ");
}

function avisar(texto, tipo = "ok") {
  const t = $("aviso");
  t.textContent = texto;
  t.className = `toast ${tipo}`;
  t.hidden = false;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => (t.hidden = true), 5000);
}
function fallo(error, texto = "No se pudo guardar.") {
  console.error(error);
  avisar(`${texto} ${error?.message ?? ""}`.trim(), "error");
}
async function conBoton(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { if (btn.isConnected) btn.disabled = false; }
}
async function registrar(cotizacionId, accion, detalle = null) {
  await db.from("bitacora").insert({ cotizacion_id: cotizacionId, accion, detalle });
}

// =====================================================
// INICIO DE SESIÓN
// =====================================================
function mostrarLogin(mensaje = "") {
  $("vistaApp").hidden = true;
  $("detalle").hidden = true;
  $("vistaLogin").hidden = false;
  $("loginMensaje").hidden = !mensaje;
  $("loginMensaje").textContent = mensaje;
  clearInterval(app.temporizador);
}

$("formLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const correo = $("loginCorreo").value.trim();
  const clave = $("loginClave").value;
  if (!correo || !clave) return mostrarLogin("Escribe tu correo y tu clave.");

  await conBoton($("btnEntrar"), async () => {
    const { error } = await db.auth.signInWithPassword({ email: correo, password: clave });
    if (error) return mostrarLogin("El correo o la clave no son correctos.");
    $("loginClave").value = "";
    await entrar();
  });
});

// Vuelve a leer el usuario y sus permisos (por si un administrador los cambió)
async function recargarPerfil() {
  const { data: { user } } = await db.auth.getUser();
  if (!user) { mostrarLogin(); return false; }

  const { data: perfil } = await db.from("perfiles").select("*").eq("id", user.id).maybeSingle();
  if (!perfil || !perfil.activo) {
    await db.auth.signOut();
    mostrarLogin("Tu usuario no tiene acceso al panel. Si crees que es un error, habla con un administrador.");
    return false;
  }

  // Permisos efectivos (rol + excepciones de la persona), calculados en la base de datos
  const { data: permisos } = await db.rpc("mis_permisos");
  app.yo = perfil;
  app.permisos = new Set(permisos || []);
  // Sin acceso a reservas (personal de Ama de llaves): por ahora solo entra a Staff › Horarios
  app.soloHorario = perfil.rol !== "administrador" && !app.permisos.has("reservas_ver");
  document.body.classList.toggle("solo-horario", app.soloHorario);
  const NOMBRES_ROL = { mucama: "Mucama", supervisora: "Supervisora", ama_llaves: "Ama de llaves", operaciones: "Operaciones", administrador: "Administrador" };
  $("usuarioNombre").textContent = `${perfil.nombre} (${NOMBRES_ROL[perfil.rol] ?? perfil.rol})`;
  const admin = perfil.rol === "administrador";
  $("btnMenuPersonal").hidden = !(admin || app.permisos.has("ver_perfiles_staff"));
  $("btnMenuChat").hidden = !(admin || app.permisos.has("chat"));
  $("btnMenuMisComisiones").hidden = perfil.rol !== "operaciones" || !app.permisos.has("mis_comisiones");
  // Ama de llaves (sección limpieza/ del mismo sitio, misma sesión)
  const hv = typeof CONFIG !== "undefined" && CONFIG.moduloAmaLlaves;
  const hvTiene = (k) => admin || app.permisos.has(k);
  $("lnkHvReportes").hidden = !(hv && (hvTiene("crear_reportes") || hvTiene("panel")));
  $("lnkHvLimpieza").hidden = !(hv && hvTiene("ocupacion_ver"));
  $("lnkHvClaves").hidden = !(hv && hvTiene("claves_cambiar"));
  $("grupoAmaLlaves").hidden = !hv || [$("lnkHvReportes"), $("lnkHvLimpieza"), $("lnkHvClaves")].every((x) => x.hidden);
  if (typeof pintarMenuCaja === "function") pintarMenuCaja();   // botón Caja desde el primer momento
  return true;
}

// ---------- Versión nueva del sistema ----------
// La actualización automática solo trae datos; el programa queda como estaba cuando se abrió la página.
// Cada pocos minutos se compara la lista de archivos (con su ?v=) de panel.html con la de esta página;
// si cambió, aparece una franja para recargar (sin recargar solo, para no perder lo que se esté escribiendo).
// La lista de esta página se lee de las etiquetas ya cargadas en el momento de comparar.
// Para que la franja no aparezca una y otra vez:
//  - solo se muestra si la diferencia se ve en dos revisiones seguidas (GitHub Pages puede entregar por
//    unos minutos copias distintas de panel.html según el servidor que responda);
//  - "Actualizar ahora" abre panel.html con una dirección nueva (?act=…), que el navegador y GitHub no
//    tienen guardada, así llega de verdad la versión nueva (antes la recarga podía traer la copia vieja);
//  - si aun así, después de actualizar, sigue llegando la misma diferencia, no se vuelve a mostrar.
const scriptsDe = (html) => [...html.matchAll(/<script src="([a-z0-9-]+\.js\?v=[^"]+)"/gi)].map((m) => m[1]);
let versionPendiente = null;   // firma del servidor vista en la revisión anterior
(() => {   // quitar el ?act= de la barra de direcciones después de actualizar
  const u = new URL(location.href);
  if (u.searchParams.has("act")) { u.searchParams.delete("act"); history.replaceState(null, "", u.pathname + u.search + u.hash); }
})();
async function revisarVersionNueva() {
  if ($("avisoVersion")) return;
  let firma;
  try {
    const r = await fetch(`panel.html?r=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const delServidor = scriptsDe(await r.text());
    if (!delServidor.length) return;
    const cargados = new Set([...document.querySelectorAll("script[src]")].map((x) => x.getAttribute("src")));
    if (delServidor.every((src) => cargados.has(src))) { versionPendiente = null; return; }   // misma versión
    firma = delServidor.join("|");
  } catch { return; }
  if (versionPendiente !== firma) { versionPendiente = firma; return; }   // esperar a confirmarlo en la próxima revisión
  try { if (sessionStorage.getItem("thotActualizadoA") === firma) return; } catch { /* sin almacenamiento */ }
  const d = document.createElement("div");
  d.id = "avisoVersion";
  d.setAttribute("role", "status");
  d.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;background:#1f3a33;color:#fff;padding:10px 14px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.25);display:flex;gap:12px;align-items:center;font-size:.95rem;max-width:calc(100% - 24px)";
  d.innerHTML = `<span>Hay una versión nueva del sistema.</span><button type="button" style="background:#5FAF84;color:#fff;border:0;border-radius:8px;padding:6px 12px;font-weight:700;cursor:pointer">Actualizar ahora</button>`;
  d.querySelector("button").addEventListener("click", () => {
    try { sessionStorage.setItem("thotActualizadoA", firma); } catch { /* sin almacenamiento */ }
    const u = new URL(location.href);
    u.searchParams.set("act", Date.now());
    location.replace(u.pathname + u.search + u.hash);
  });
  document.body.appendChild(d);
}
setInterval(revisarVersionNueva, 3 * 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) revisarVersionNueva(); });

// ---------- Ventanas: no cerrar al seleccionar texto ----------
// Un clic en el fondo oscuro cierra la ventana. Pero si se presiona el botón del mouse dentro de la
// ventana (por ejemplo, para seleccionar el texto de un campo) y se suelta afuera, el navegador cuenta
// ese clic como hecho en el fondo y la ventana se cerraba, perdiendo lo escrito. Ahora el clic en el
// fondo solo cuenta si también EMPEZÓ en el fondo. Vale para todas las ventanas del panel.
(() => {
  let inicioClic = null;
  document.addEventListener("pointerdown", (e) => { inicioClic = e.target; }, true);
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (t instanceof Element && t.matches(".detalle-fondo, .chat-modal-fondo") && inicioClic !== t) {
      e.stopPropagation();
    }
  }, true);
})();

// Actualiza todo: usuario y permisos, reservas vencidas, catálogo y tablero.
// "silencioso" = actualización automática: no redibuja las secciones Servicios
// ni Mantenimiento, para no borrar un formulario que alguien esté llenando.
async function actualizarTodo(silencioso = false) {
  if (app.actualizando) return;
  app.actualizando = true;
  try {
    if (!(await recargarPerfil())) return;
    if (app.soloHorario) {
      if (!silencioso) document.dispatchEvent(new Event("datos-actualizados"));
      return;
    }
    await db.rpc("finalizar_vencidas");
    await cargarCatalogos();
    await cargarTablero();
    document.dispatchEvent(new Event("tablero-actualizado"));
    if (!silencioso) document.dispatchEvent(new Event("datos-actualizados"));
  } finally {
    app.actualizando = false;
  }
}

async function entrar() {
  if (!(await recargarPerfil())) return;
  $("vistaLogin").hidden = true;
  $("vistaApp").hidden = false;

  // El personal de Ama de llaves trabaja en la sección Limpieza; aquí solo viene a ver su horario
  if (app.soloHorario && CONFIG.moduloAmaLlaves && location.hash !== "#horarios") {
    location.href = "limpieza/";
    return;
  }
  if (location.hash === "#horarios" && typeof stf !== "undefined") stf.pestana = "horarios";

  if (app.soloHorario) {
    mostrarVista("staff");
  } else if (location.hash === "#horarios") {
    mostrarVista("staff", $("btnMenuHorarios"));
    await db.rpc("finalizar_vencidas");
    await cargarCatalogos();
    await cargarTablero();
  } else {
  await db.rpc("finalizar_vencidas");
  await cargarCatalogos();
  await cargarTablero();
  }

  // Actualización automática cada minuto
  clearInterval(app.temporizador);
  app.temporizador = setInterval(() => actualizarTodo(true), 60000);
}

// Al volver a la pestaña del panel después de un rato, se actualiza de inmediato
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && app.yo && !$("vistaApp").hidden) actualizarTodo(true);
});

$("btnSalir").addEventListener("click", async () => {
  await db.auth.signOut();
  mostrarLogin();
});

// =====================================================
// CATÁLOGOS Y TABLERO
// =====================================================
async function cargarCatalogos() {
  const [s, p, c, pf, op, tp] = await Promise.all([
    db.from("servicios").select("*").order("nombre"),
    db.from("propiedades").select("*").order("nombre"),
    db.from("categorias_cliente").select("*").order("orden"),
    db.from("perfiles").select("id, nombre, rol, activo"),
    db.from("operadores").select("*").order("nombre"),
    db.from("tipos_servicio").select("*").order("orden").order("nombre")
  ]);
  // Actividades del Tarifario final (para las reservas manuales); si falla, se sigue sin ellas
  const opc = await db.rpc("tarifario_opciones");
  if (!opc.error) app.opcionesTarifario = opc.data || [];
  else console.error("Tarifario final:", opc.error);
  // Opciones de "Origen" de las reservas (reserva-manual.js)
  if (typeof cargarOrigenes === "function") await cargarOrigenes();
  const error = s.error || p.error || c.error || pf.error || op.error || tp.error;
  if (error) return fallo(error, "No se pudieron cargar los catálogos.");
  app.operadores = op.data;
  app.tipos = tp.data;
  app.servicios = s.data;
  app.propiedades = p.data;
  app.categorias = c.data;
  app.perfiles = pf.data;
}

async function cargarTablero() {
  const d = new Date();
  d.setDate(d.getDate() - 90);

  const { data, error } = await db.from("resumen_cotizaciones")
    .select("id, numero, estado, nombre, apellido, fecha_inicio, fecha_fin, creado_en, colaborador_id, cambios_pendientes, enviada_en, total, balance, idioma, alerta_proveedor, origen, vence_en")
    .or(`and(estado.neq.finalizado,estado.neq.cancelado),fecha_fin.gte.${aTexto(d)}`)
    .order("creado_en", { ascending: true });

  if (error) return fallo(error, "No se pudo cargar el tablero.");
  app.cotizaciones = data;
  const limite = new Date(); limite.setDate(limite.getDate() + 3);
  const [cods, sols, prox] = await Promise.all([
    db.from("actividades").select("cotizacion_id, codigo_reserva").not("codigo_reserva", "is", null),
    db.from("solicitudes_proveedor").select("cotizacion_id, codigo, estado, aviso"),
    db.from("actividades").select("cotizacion_id, fecha, estado_servicio").lte("fecha", aTexto(limite)).gte("fecha", aTexto(new Date()))
  ]);
  app.codigos = cods.error ? [] : cods.data;
  app.codigosP = sols.error ? [] : sols.data;   // solicitudes al proveedor (P00001…)
  app.proximosSinConfirmar = prox.error ? [] : prox.data.filter((a) => !["confirmado", "cancelado"].includes(a.estado_servicio || "por_solicitar"));
  if (typeof cargarAvanceTablero === "function") await cargarAvanceTablero();
  pintarTablero();
  avisarVencimientos();
  $("ultimaActualizacion").textContent =
    `Actualizado a las ${new Date().toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" })}`;
}

function avisarVencimientos() {
  app.vencAvisadas ||= new Set();
  const pronto = app.cotizaciones.filter((c) => { const h = horasParaVencer(c); return h !== null && h >= 0 && h <= 24 && !app.vencAvisadas.has(c.id); });
  if (!pronto.length) return;
  pronto.forEach((c) => app.vencAvisadas.add(c.id));
  avisar(pronto.length === 1
    ? `La cotización ${pronto[0].numero} (${nombreCompleto(pronto[0])}) vence en menos de 24 horas.`
    : `${pronto.length} cotizaciones vencen en menos de 24 horas: ${pronto.map((c) => c.numero).join(", ")}.`, "error");
}

function pintarTablero() {
  const q = $("buscar").value.trim().toLowerCase();
  const lista = app.cotizaciones.filter((c) =>
    !q || nombreCompleto(c).toLowerCase().includes(q) || c.numero.toLowerCase().includes(q)
    || app.codigos.some((x) => x.cotizacion_id === c.id
      && (x.codigo_reserva.toLowerCase().includes(q) || `${c.numero}-${x.codigo_reserva}`.toLowerCase().includes(q)))
    || (app.codigosP || []).some((x) => x.cotizacion_id === c.id && x.codigo.toLowerCase().includes(q)))
    .filter((c) => typeof vistaRes === "undefined" || !vistaRes.soloAccion || requiereAccion(c));

  const columnas = COLUMNAS.filter((col) => col.id !== "cancelado" || app.verCanceladas);
  $("tablero").classList.toggle("con-canceladas", app.verCanceladas);

  $("tablero").innerHTML = columnas.map((col) => {
    let items = lista.filter((c) => c.estado === col.id);
    if (col.id === "finalizado" || col.id === "cancelado") items = items.sort((a, b) => b.fecha_fin.localeCompare(a.fecha_fin));

    return `
      <section class="columna col-${col.id}" aria-labelledby="t-${col.id}">
        <h2 id="t-${col.id}" class="col-titulo"><span>${col.nombre}</span><span class="col-cuenta">${items.length}</span></h2>
        ${items.length ? `<ul class="col-lista">${items.map(htmlItem).join("")}</ul>` : `<p class="col-vacia">${col.vacio}</p>`}
        ${col.id === "finalizado" || col.id === "cancelado" ? `<p class="col-nota">Se muestran las de los últimos 90 días.</p>` : ""}
      </section>`;
  }).join("");
}

function htmlItem(c) {
  const extra = [];
  if (c.origen && c.origen !== "web" && typeof ORIGEN_CORTO !== "undefined") {
    extra.push(`<span class="etiqueta manual" title="Reserva manual: ${escapar(ORIGENES[c.origen] || "")}">${ORIGEN_CORTO[c.origen] || "Manual"}</span>`);
  }
  if (c.idioma && c.idioma !== "es") extra.push(`<span class="etiqueta idioma" title="Idioma del cliente: ${NOMBRE_IDIOMA[c.idioma]}">${c.idioma.toUpperCase()}</span>`);
  if (c.cambios_pendientes) extra.push(`<span class="etiqueta alerta">Pidió cambios</span>`);
  if (c.alerta_proveedor === "urgente") extra.push(`<span class="etiqueta urgente">Proveedor: urgente</span>`);
  else if (c.alerta_proveedor) extra.push(`<span class="etiqueta alerta">Respuesta del proveedor</span>`);
  const hv = horasParaVencer(c);
  if (hv !== null && hv < 0) extra.push(`<span class="etiqueta urgente">Cotización vencida</span>`);
  else if (hv !== null && hv <= 24) extra.push(`<span class="etiqueta alerta">Vence en ${Math.max(1, Math.round(hv))} h</span>`);
  if (c.estado === "reserva") {
    const avisos = (app.codigosP || []).filter((x) => x.cotizacion_id === c.id && (x.aviso || x.estado === "borrador")).length;
    if (avisos) extra.push(`<span class="etiqueta alerta">${avisos} ${avisos === 1 ? "aviso pendiente" : "avisos pendientes"} a proveedores</span>`);
    if ((app.proximosSinConfirmar || []).some((a) => a.cotizacion_id === c.id)) extra.push(`<span class="etiqueta urgente">Servicio próximo sin confirmar</span>`);
  }
  // "Enviada/Sin enviar" y el balance ahora se ven en las barras de avance y el siguiente paso
  const avance = typeof htmlAvanceItem === "function" ? htmlAvanceItem(c) : "";
  const atiende = c.colaborador_id ? `<span>${escapar(nombrePerfil(c.colaborador_id))}</span>` : "";

  return `
    <li>
      <button type="button" class="item" data-id="${c.id}">
        <span class="item-nombre">${escapar(nombreCompleto(c))}</span>
        <span class="item-meta"><span>${c.numero}</span><span>${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}</span>${atiende}</span>
        ${extra.length ? `<span class="item-extra">${extra.join("")}</span>` : ""}
        ${avance}
      </button>
    </li>`;
}

$("tablero").addEventListener("click", (e) => {
  const item = e.target.closest(".item");
  if (item) abrirDetalle(Number(item.dataset.id));
});
$("buscar").addEventListener("input", pintarTablero);
$("verCanceladas").addEventListener("change", (e) => {
  app.verCanceladas = e.target.checked;
  pintarTablero();
});
$("btnActualizar").addEventListener("click", (e) => conBoton(e.currentTarget, async () => {
  // Si hay una actualización automática en curso, espera a que termine
  while (app.actualizando) await new Promise((r) => setTimeout(r, 200));
  await actualizarTodo(false);
  if (app.yo && !$("vistaApp").hidden) avisar("Datos actualizados.");
}));

// ---------- Menú de secciones ----------
const VISTAS = { reservas: "vistaReservas", calendario: "vistaCalendario", mantenimiento: "vistaMantenimiento" };
function mostrarVista(nombre, boton = null) {
  if (app.soloHorario && nombre !== "staff") nombre = "staff";
  Object.entries(VISTAS).forEach(([k, id]) => ($(id).hidden = k !== nombre));
  // Horarios y «Personal y planilla» abren la misma sección (Staff) en distinta pestaña
  const actual = boton || document.querySelector(`.menu-btn[data-vista="${nombre}"]${nombre === "staff" ? '[data-staff-tab="horarios"]' : ""}`);
  document.querySelectorAll(".menu-btn[data-vista]").forEach((b) => {
    if (b === actual) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  document.dispatchEvent(new CustomEvent("vista-abierta", { detail: nombre }));
}
document.querySelectorAll(".menu-btn[data-vista]").forEach((b) =>
  b.addEventListener("click", () => {
    if (b.dataset.staffTab && typeof stf !== "undefined") { stf.pestana = b.dataset.staffTab; stf.horario = null; stf.nuevo = null; }
    mostrarVista(b.dataset.vista, b);
  }));
$("btnImprimirTablero").addEventListener("click", () => window.print());

// =====================================================
// DETALLE: CARGA
// =====================================================
function normalizarActividad(a) {
  return {
    id: a.id,
    servicio_id: a.servicio_id,
    fecha: a.fecha,
    hora_inicio: hora(a.hora_inicio),
    hora_fin: hora(a.hora_fin),
    lugar_recogida: a.lugar_recogida ?? "",
    lugar_dejada: a.lugar_dejada ?? "",
    hora_recogida: hora(a.hora_recogida),
    transporte_modo: a.transporte_modo || "opcional",
    transporte_costo: Number(a.transporte_costo) || 0,
    transporte_respuesta: a.transporte_respuesta === true ? "si" : a.transporte_respuesta === false ? "no" : "",
    transporte_neto: Number(a.transporte_neto) || 0,
    operador_id: a.operador_id,
    notas: a.notas ?? "",
    tarifa_tipo: a.tarifa_tipo || "manual",
    pago_cliente: a.pago_cliente || "",
    _pago_guardado: a.pago_cliente || "",
    operador_confirmado: !!a.operador_confirmado,
    operador_confirmacion: a.operador_confirmacion ?? "",
    operador_confirmado_en: a.operador_confirmado_en ?? null,
    codigo_reserva: a.codigo_reserva ?? null,
    voucher_habilitado: !!a.voucher_habilitado,
    voucher_habilitado_en: a.voucher_habilitado_en ?? null,
    notas_proveedor: a.notas_proveedor ?? "",
    como_llega: a.como_llega ?? "",
    estado_servicio: a.estado_servicio || "por_solicitar",
    forma_pago: a.forma_pago || "prepago",
    pago_limite: a.pago_limite ?? "",
    participantes: (a.actividad_participantes || [])
      .map((p) => ({
        categoria_id: p.categoria_id,
        opcion: p.opcion || "",
        iva_pct: p.iva_pct == null ? null : Number(p.iva_pct),
        cantidad: p.cantidad,
        precio_unitario: Number(p.precio_unitario),
        neto_unitario: Number(p.neto_unitario) || 0
      }))
      .sort((x, y) => (categoriaPorId(x.categoria_id)?.orden ?? 0) - (categoriaPorId(y.categoria_id)?.orden ?? 0) || x.opcion.localeCompare(y.opcion)),
    _pendiente: false
  };
}

async function cargarDetalle(id) {
  const [c, s, a, p, b, m, sp] = await Promise.all([
    db.from("resumen_cotizaciones").select("*").eq("id", id).single(),
    db.from("solicitudes").select("*").eq("cotizacion_id", id).order("fecha"),
    db.from("actividades").select("*, actividad_participantes(*)").eq("cotizacion_id", id).order("fecha").order("hora_inicio"),
    db.from("pagos").select("*").eq("cotizacion_id", id).order("fecha"),
    db.from("bitacora").select("*").eq("cotizacion_id", id).order("creado_en", { ascending: false }),
    db.from("mensajes").select("*").eq("cotizacion_id", id).order("id"),
    db.from("solicitudes_proveedor").select("*").eq("cotizacion_id", id).order("id")
  ]);
  const [rc, tc] = await Promise.all([
    db.from("recibos").select("*").eq("cotizacion_id", id).order("id"),
    db.rpc("tipo_cambio_venta")
  ]);
  const error = c.error || s.error || a.error || p.error || b.error;
  if (error) { fallo(error, "No se pudo abrir la cotización."); return false; }

  app.actual = {
    cot: c.data,
    solicitudes: s.data,
    actividades: a.data.map(normalizarActividad),
    pagos: p.data.filter((x) => !x.anulado_en),   // los anulados no cuentan en el saldo
    pagosTodos: p.data,
    recibos: rc.error ? [] : rc.data,
    tcVenta: tc.error ? null : Number(tc.data) || null,
    bitacora: b.data,
    mensajes: m.error ? [] : m.data,   // correos y preguntas al cliente (etapa 6)
    solicitudesP: sp.error ? [] : sp.data, // solicitudes al proveedor P00001… (etapa 8)
    eventosP: []
  };
  app.actual.aplicaciones = [];
  if (p.data.length) {
    const ap = await db.from("pago_aplicaciones").select("*").in("pago_id", p.data.map((x) => x.id));
    app.actual.aplicaciones = ap.error ? [] : ap.data;
  }
  if (app.actual.solicitudesP.length) {
    const ev = await db.from("solicitud_eventos").select("*").in("solicitud_id", app.actual.solicitudesP.map((x) => x.id)).order("id");
    app.actual.eventosP = ev.error ? [] : ev.data;
  }
  return true;
}

async function abrirDetalle(id) {
  app.editandoCliente = false;
  if (!(await cargarDetalle(id))) return;
  if (["cotizacion", "proceso", "reserva"].includes(app.actual.cot.estado)) {
    await cargarTarifas([...app.actual.actividades, ...app.actual.solicitudes]);
  }
  $("detalle").hidden = false;
  document.body.classList.add("detalle-abierto");
  pintarDetalle();
  $("detalleTitulo")?.focus();
  document.dispatchEvent(new Event("detalle-abierto"));
}

async function recargarDetalle(mantenerCambios = true) {
  let actividades = null;
  if (mantenerCambios) { sincronizar(); actividades = app.actual.actividades; }
  if (!(await cargarDetalle(app.actual.cot.id))) return;
  if (mantenerCambios && actividades.some((a) => a._pendiente)) app.actual.actividades = actividades;
  pintarDetalle();
}

function hayPendientes() {
  sincronizar();
  return app.actual.actividades.some((a) => a._pendiente);
}

function cerrarDetalle() {
  if (app.actual && hayPendientes() &&
      !confirm("Hay cambios sin guardar en el itinerario. ¿Cerrar de todos modos?")) return;
  $("detalle").hidden = true;
  document.body.classList.remove("detalle-abierto");
  app.actual = null;
  document.dispatchEvent(new Event("detalle-cerrado"));
}

$("detalle").addEventListener("click", (e) => { if (e.target === $("detalle")) cerrarDetalle(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("detalle").hidden) cerrarDetalle(); });

// =====================================================
// DETALLE: DIBUJO
// =====================================================
function pintarDetalle() {
  const { cot: c, solicitudes, bitacora } = app.actual;
  const vencida = cotVencida(c);
  const editable = ["proceso", "reserva"].includes(c.estado) && !vencida;

  let h = `
    <div class="det-cabeza estado-${c.estado}">
      <div>
        <p class="det-numero">
          <span>${c.numero}</span>
          <span class="chip">${NOMBRE_ESTADO[c.estado]}</span>
          ${c.reabierta ? `<span class="chip claro">Reabierta</span>` : ""}
        </p>
        <h2 id="detalleTitulo" tabindex="-1">${escapar(nombreCompleto(c))}</h2>
      </div>
      <div class="det-acciones">
        ${typeof chatBotonCompartir === "function" ? chatBotonCompartir() : ""}
        <button type="button" class="btn" data-accion="imprimir">Imprimir</button>
        <button type="button" class="btn" data-accion="cerrar">Cerrar</button>
      </div>
    </div>`;

  // Cada parte va arriba (avisos), en la columna principal o en la lateral.
  // En pantallas anchas se ven en dos columnas; en las demás, en el orden de siempre.
  const partes = [];
  const poner = (zona, html) => { if (html) partes.push([zona, html]); };
  if (typeof htmlAvanceDetalle === "function") poner("arriba", htmlAvanceDetalle(c));
  poner("arriba", htmlCambiosCliente(c, bitacora));
  if (c.alerta_proveedor && typeof htmlAlertaProveedor === "function") poner("arriba", htmlAlertaProveedor(c));
  if (c.estado === "cancelado") poner("arriba", htmlCancelada(c));
  poner("arriba", htmlVencimiento(c));
  poner("lateral", htmlCliente(c));
  poner("principal", htmlSolicitud(solicitudes));

  if (c.estado === "cotizacion") {
    poner("principal", `
      <section class="det-seccion">
        <div class="llamado">
          <p>Esta solicitud todavía no tiene un colaborador asignado.</p>
          <button type="button" class="btn primario" data-accion="atender">Empezar a atender</button>
        </div>
      </section>`);
  }
  if (editable) poner("principal", htmlEditorActividades());
  if (c.estado === "finalizado" || c.estado === "cancelado" || vencida) poner("principal", htmlActividadesLectura());
  if (c.estado !== "cotizacion") poner("lateral", `<section class="det-seccion"><h3>Totales</h3><div id="totales"></div></section>`);
  if (c.estado === "proceso" && !vencida) poner("principal", htmlEnvio(c));
  if (c.estado === "reserva" && typeof htmlSolicitudes === "function") poner("principal", htmlSolicitudes(c));
  if (c.estado === "reserva") poner("principal", typeof htmlAvanceReserva === "function" ? htmlAvanceReserva(c) : htmlConfirmarReserva(c));
  if (c.estado === "reserva" && c.reserva_confirmada_en) poner("principal", htmlTiquetes(c));
  if (c.estado === "reserva") poner("lateral", htmlCompartirReserva(c));
  if (["proceso", "reserva", "finalizado"].includes(c.estado) && typeof htmlCorreo === "function") poner("principal", htmlCorreo(c));
  if (c.estado === "reserva" || c.estado === "finalizado" || (c.estado === "cancelado" && app.actual.pagos.length)) {
    poner("lateral", htmlPagos(c, c.estado === "reserva" && puede("registrar_pagos")));
  }
  if (c.estado === "finalizado") poner("principal", htmlReabrir());
  if (["cotizacion", "proceso", "reserva"].includes(c.estado)) poner("principal", htmlCancelar(c));
  poner("lateral", htmlNotas(c, c.estado !== "finalizado"));
  poner("lateral", htmlHistorial(bitacora));

  const ancho = window.matchMedia("(min-width: 1200px)").matches;
  $("detalle").classList.toggle("det-ancho", ancho);
  if (ancho) {
    const de = (zona) => partes.filter((p) => p[0] === zona).map((p) => p[1]).join("");
    h += de("arriba") + `
      <div class="det-columnas">
        <div class="det-col-principal">${de("principal")}</div>
        <aside class="det-col-lateral" aria-label="Cliente, totales y pagos">${de("lateral")}</aside>
      </div>`;
  } else {
    h += partes.map((p) => p[1]).join("");
  }

  $("detalleContenido").innerHTML = h;
  pintarTotales();
}

// ---------- Vigencia de la cotización (3 días desde que se envía) ----------
const cotVencida = (c) => ["cotizacion", "proceso"].includes(c?.estado) && c.vence_en && new Date(c.vence_en) < new Date();
const horasParaVencer = (c) => (["cotizacion", "proceso"].includes(c?.estado) && c.vence_en ? (new Date(c.vence_en) - Date.now()) / 36e5 : null);

function htmlVencimiento(c) {
  const h = horasParaVencer(c);
  if (h === null) return "";
  if (h < 0) {
    return `
      <section class="det-seccion cambios">
        <h3>Cotización vencida</h3>
        <p>Venció el ${fechaHora(c.vence_en)}. No se puede enviar, editar ni reservar hasta reabrirla.</p>
        <p class="nota">Al reabrirla tiene 3 días más. Revisa precios, horarios y disponibilidad antes de enviarla de nuevo.</p>
        <button type="button" class="btn primario" data-accion="reabrir-vencida">Reabrir y revisar todo</button>
      </section>`;
  }
  return `<p class="nota vence-nota${h <= 24 ? " pronto" : ""}">${h <= 24 ? "⚠ " : ""}Cotización vigente hasta el ${fechaHora(c.vence_en)}${h <= 24 ? " (vence en menos de 24 horas)" : ""}.</p>`;
}

function htmlCambiosCliente(c, bitacora) {
  if (!c.cambios_pendientes) return "";
  const ultimo = bitacora.find((b) => b.accion === "comentario del cliente" || b.accion === "respuesta del cliente");
  return `
    <section class="det-seccion cambios">
      <h3>El cliente pidió cambios</h3>
      ${ultimo ? `${ultimo.accion === "respuesta del cliente" ? `<p class="nota">Respondió una pregunta:</p>` : ""}<p class="cita">${escapar(ultimo.detalle)}</p><p class="nota">Recibido el ${fechaHora(ultimo.creado_en)}</p>` : ""}
      <button type="button" class="btn" data-accion="revisado">Marcar como revisado</button>
    </section>`;
}

function htmlCliente(c) {
  const bloqueado = c.estado === "finalizado" || c.estado === "cancelado";

  if (app.editandoCliente) {
    const opciones = app.propiedades.map((p) =>
      `<option value="${p.id}" ${p.id === c.propiedad_id ? "selected" : ""}>${escapar(p.nombre)}</option>`).join("");
    return `
      <section class="det-seccion">
        <h3>Datos del cliente</h3>
        <div class="fila">
          <label>Nombre <input id="cliNombre" value="${escapar(c.nombre)}"></label>
          <label>Apellido <input id="cliApellido" value="${escapar(c.apellido)}"></label>
        </div>
        <div class="fila">
          <label>Correo <input id="cliCorreo" type="email" value="${escapar(c.correo)}"></label>
          <label>Teléfono <input id="cliTelefono" value="${escapar(c.telefono)}"></label>
        </div>
        <div class="fila">
          <label>Desde <input id="cliInicio" type="date" value="${c.fecha_inicio}"></label>
          <label>Hasta <input id="cliFin" type="date" value="${c.fecha_fin}"></label>
        </div>
        <div class="fila">
          <label>Propiedad
            <select id="cliPropiedad">
              ${opciones}
              <option value="otro" ${c.propiedad_id ? "" : "selected"}>Otro lugar</option>
            </select>
          </label>
          <label>Otro lugar (si aplica) <input id="cliOtro" value="${escapar(c.propiedad_otro ?? "")}"></label>
        </div>
        <div class="fila">
          <label>Adultos <input id="cliAdultos" type="number" min="1" value="${c.adultos}"></label>
          <label>Niños (6 a 11) <input id="cliNinos" type="number" min="0" value="${c.ninos}"></label>
          <label>Menores de 6 <input id="cliMenores" type="number" min="0" value="${c.menores}"></label>
        </div>
        <div class="sec-botones">
          <button type="button" class="btn primario" data-accion="guardar-cliente">Guardar datos</button>
          <button type="button" class="btn" data-accion="cancelar-cliente">Cancelar</button>
        </div>
      </section>`;
  }

  return `
    <section class="det-seccion">
      <div class="sec-cabeza">
        <h3>Datos del cliente</h3>
        ${bloqueado ? "" : `<button type="button" class="enlace" data-accion="editar-cliente">Editar datos</button>`}
      </div>
      <dl class="datos-cliente">
        <div><dt>Correo</dt><dd>${c.correo ? `<a href="mailto:${escapar(c.correo)}">${escapar(c.correo)}</a>` : `<span class="nota">Sin correo</span>`}</dd></div>
        <div><dt>Teléfono</dt><dd>${escapar(c.telefono)}</dd></div>
        <div><dt>Propiedad</dt><dd>${escapar(nombrePropiedad(c)) || "Sin indicar"}${c.propiedad_id ? "" : " (otro lugar)"}</dd></div>
        <div><dt>Fechas del viaje</dt><dd>${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin, { day: "numeric", month: "short", year: "numeric" })}</dd></div>
        <div><dt>Personas</dt><dd>${personas(c)}</dd></div>
        <div><dt>Idioma del cliente</dt><dd>${bloqueado
          ? NOMBRE_IDIOMA[c.idioma] ?? "Español"
          : `<select id="cliIdioma" class="select-chico" aria-label="Idioma del cliente">
              ${Object.entries(NOMBRE_IDIOMA).map(([k, v]) => `<option value="${k}" ${k === (c.idioma || "es") ? "selected" : ""}>${v}</option>`).join("")}
            </select>`}</dd></div>
        <div><dt>${c.origen && c.origen !== "web" ? "Creada" : "Solicitud recibida"}</dt><dd>${fechaHora(c.creado_en)}</dd></div>
        <div><dt>Origen</dt><dd>${typeof ORIGENES !== "undefined" ? ORIGENES[c.origen || "web"] : "Formulario web"}</dd></div>
        <div><dt>Atiende</dt><dd>${escapar(nombrePerfil(c.colaborador_id)) || "Sin asignar"}</dd></div>
      </dl>
      ${bloqueado ? "" : `<p class="nota">El enlace del cliente y los mensajes de WhatsApp y correo salen en el idioma del cliente. Puedes cambiarlo si te conviene.</p>`}
    </section>`;
}

function htmlSolicitud(solicitudes) {
  if (!solicitudes.length) return "";
  const porDia = {};
  solicitudes.forEach((s) => {
    const t = tarifaDe(s);
    const pendiente = t && !tienePrecios(t);
    (porDia[s.fecha] ||= []).push(escapar(servicioPorId(s.servicio_id)?.nombre ?? "Servicio") + (pendiente ? ` <span class="act-sin-tarifa">tarifa pendiente</span>` : ""));
  });
  return `
    <section class="det-seccion">
      <h3>Lo que pidió el cliente</h3>
      ${Object.keys(porDia).sort().map((f) => `
        <div class="solicitud-dia">
          <span class="nota">${escapar(fecha(f, { weekday: "long", day: "numeric", month: "long" }))}</span>
          <span>${porDia[f].join(", ")}</span>
        </div>`).join("")}
    </section>`;
}

function htmlEditorActividades() {
  const { actividades, solicitudes } = app.actual;
  return `
    <section class="det-seccion" id="secItinerario">
      <div class="sec-cabeza">
        <h3>Itinerario y precios</h3>
        <div class="sec-botones">
          ${solicitudes.length ? `<button type="button" class="btn" data-accion="cargar-solicitud">Cargar lo que pidió el cliente</button>` : ""}
          <button type="button" class="btn" data-accion="agregar-actividad">+ Agregar servicio</button>
        </div>
      </div>
      ${actividades.length ? `<p class="nota">Toca un servicio para ver o cambiar sus datos.</p>` : `<p class="nota">Todavía no hay servicios. Usa "Cargar lo que pidió el cliente" para empezar con su solicitud, o agrégalos uno por uno.</p>`}
      <div id="listaActividades">${typeof htmlListaPorDia === "function" ? htmlListaPorDia(actividades) : actividades.map(htmlActividad).join("")}</div>
      <div class="barra-guardar">
        <button type="button" class="btn primario" data-accion="guardar-todo">Guardar cambios</button>
      </div>
    </section>`;
}

// Tarjeta de un servicio (rediseño nov 2026): fila compacta que se despliega en
// un resumen en palabras simples, lo que falta y cuatro secciones-pregunta.
// Los campos conservan sus data-campo / data-p, que leerTarjeta() usa al guardar.
function htmlActividad(a, idx) {
  const verNeto = puede("ver_utilidad");
  const serv = servicioPorId(a.servicio_id);
  // Todas las reservas (manuales y del formulario web) eligen la actividad del Tarifario final.
  // Si no se pudo cargar esa lista, se usa la lista de servicios visibles como antes.
  const manual = Array.isArray(app.opcionesTarifario) && typeof htmlSelectorTarifario === "function";
  const servicios = manual ? "" : opcionesServicios(a.servicio_id);
  const horarios = (serv?.horarios || []).map(hora);
  const cot = app.actual.cot;
  const vista = typeof htmlPasoAct === "function";
  const faltas = vista ? faltasServicio(a) : [];
  const abierta = vista ? actAbierta(a, idx) : true;
  const paso = (n, titulo, cuerpo) => vista ? htmlPasoAct(a, idx, n, titulo, cuerpo, faltas)
    : `<fieldset class="act-paso-simple"><legend>${titulo}</legend>${cuerpo}</fieldset>`;

  const tAct = tarifaDe(a);
  const grupoAct = tieneFilaGrupo(a);
  const filas = a.participantes.map((p) => `
    <tr data-cat="${p.categoria_id}" data-op="${escapar(p.opcion || "")}" data-iva="${p.iva_pct ?? ""}">
      <th scope="row">${escapar(categoriaPorId(p.categoria_id)?.nombre ?? "")}${htmlOpcionFila(tAct, p)}
        ${grupoAct && !esCategoriaGrupo(p.categoria_id) && !(p.precio_unitario > 0) ? `<span class="horarios-nota">Solo indica cuántos van: el precio va en la fila del vehículo o servicio.</span>` : ""}</th>
      <td><input data-p="cantidad" type="number" min="0" value="${p.cantidad}" aria-label="Cuántas personas"></td>
      <td><input data-p="precio" type="number" min="0" step="0.01" value="${p.precio_unitario}" aria-label="Precio al cliente por persona"></td>
      ${verNeto ? `<td class="celda-oficina"><input data-p="neto" type="number" min="0" step="0.01" value="${p.neto_unitario || 0}" aria-label="El proveedor nos cobra por persona">${textoIva(p.neto_unitario, p.iva_pct) ? `<span class="horarios-nota">Incluye IVA: ${textoIva(p.neto_unitario, p.iva_pct)}</span>` : ""}</td>` : ""}
      <td class="num celda-subtotal">${dinero(p.cantidad * p.precio_unitario)}</td>
      <td><button type="button" class="enlace" data-accion="quitar-cat" data-cat="${p.categoria_id}" data-op="${escapar(p.opcion || "")}">Quitar</button></td>
    </tr>`).join("");
  // Un tipo con varias opciones en el Tarifario (Sencillo, Doble…) se puede agregar otra vez con otra opción
  const faltantes = app.categorias.filter((c) => !a.participantes.some((p) => p.categoria_id === c.id)
    || opcionesDe(tAct, c.id).some((x) => !a.participantes.some((p) => p.categoria_id === c.id && p.opcion === x.opcion)));

  const paso1 = `
    <div class="act-campos">
      ${manual ? htmlSelectorTarifario(a) : `<label class="ancho">Actividad
        <select data-campo="servicio_id"><option value="">Elige un servicio</option>${servicios}</select>
      </label>`}
      <label>Día <input data-campo="fecha" type="date" value="${a.fecha}"></label>
      <label>Empieza
        <input data-campo="hora_inicio" type="time" value="${a.hora_inicio}" list="horarios-${idx}">
        <datalist id="horarios-${idx}">${horarios.map((x) => `<option value="${x}">`).join("")}</datalist>
        ${horarios.length ? `<span class="horarios-nota">Horarios de este tour: ${horarios.join(", ")}</span>` : ""}
      </label>
      <label>Termina <input data-campo="hora_fin" type="time" value="${a.hora_fin}">
        ${serv?.duracion_min ? `<span class="horarios-nota">Se calcula sola con la duración.</span>` : ""}
      </label>
    </div>
    ${manual ? htmlAlertasTarifario(a) : ""}
    <div class="caja-oficina">
      <p class="oficina-tit">Solo para la oficina · el cliente no lo ve</p>
      <label>¿Qué proveedor lo opera?
        <select data-campo="operador_id">
          <option value="">Sin proveedor</option>
          ${app.operadores.filter((o) => o.activo || o.id === a.operador_id)
            .map((o) => `<option value="${o.id}" ${o.id === a.operador_id ? "selected" : ""}>${escapar(o.nombre)}</option>`).join("")}
        </select>
      </label>
      ${htmlCambioProveedor(a)}
      ${cot.estado === "reserva" ? htmlConfirmacionOperador(a) : ""}
    </div>`;

  const paso2 = `
    ${htmlTarifa(a)}
    <div class="tabla-scroll">
      <table class="participantes">
        <thead><tr><th>Personas</th><th>Cuántas</th><th>Precio al cliente<br>por persona</th>${verNeto ? `<th class="celda-oficina">El proveedor nos cobra<br>por persona <span class="interno">oficina</span></th>` : ""}<th class="num">Total</th><th></th></tr></thead>
        <tbody>${filas}</tbody>
        <tfoot>
          <tr>
            <td colspan="${verNeto ? 4 : 3}">
              <select data-accion="agregar-cat" aria-label="Agregar otro tipo de persona">
                <option value="">+ Otro tipo de persona (estudiante, adulto mayor…)</option>
                ${faltantes.map((c) => `<option value="${c.id}">${escapar(c.nombre)}</option>`).join("")}
                <option value="nueva">Crear un tipo nuevo…</option>
              </select>
            </td>
            <td class="num act-subtotal">${dinero(subtotal(a))}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div class="act-costos">${typeof htmlCostosAct === "function" ? htmlCostosAct(a) : ""}</div>
    ${verNeto ? `<p class="horarios-nota">Lo gris es solo para la oficina.</p>` : ""}`;

  const paso4 = `
    <div class="fila-form act-pago">
      <label>¿Cuándo paga el cliente este servicio?
        <select data-campo="forma_pago">
          <option value="prepago" ${a.forma_pago !== "oficina" ? "selected" : ""}>Por adelantado (prepago)</option>
          <option value="oficina" ${a.forma_pago === "oficina" ? "selected" : ""}>En la oficina, antes del tour</option>
        </select></label>
      <label>Fecha límite para pagar (opcional) <input data-campo="pago_limite" type="date" value="${escapar(a.pago_limite || "")}"></label>
    </div>
    ${a.id && (cot.estado === "reserva" || cot.estado === "finalizado") ? `<p class="act-pagado">Pagado ${dinero(pagadoServicio(a))} · <strong>falta ${dinero(Math.max(0, saldoServicio(a)))}</strong></p>` : ""}
    <label>Mensaje para el cliente <span class="horarios-nota">Sale en su tiquete.</span>
      <input data-campo="notas" type="text" value="${escapar(a.notas)}" placeholder="Ej.: llevar ropa cómoda, bloqueador y repelente"></label>
    <label>Mensaje para el proveedor <span class="horarios-nota">Sale en la solicitud que le enviamos (P).</span>
      <input data-campo="notas_proveedor" type="text" value="${escapar(a.notas_proveedor)}" placeholder="Ej.: cliente vegetariano, llegan en carro propio"></label>`;

  return `
    <article class="actividad${a._pendiente ? " pendiente" : ""}${abierta ? " abierta" : ""}" data-idx="${idx}">
      ${vista ? htmlFilaActividad(a, idx, faltas) : ""}
      <div class="act-cuerpo" ${abierta ? "" : "hidden"}>
        <div class="act-cabeza">
          <p class="act-titulo">${escapar(serv?.nombre ?? "Servicio nuevo")}
            ${a.codigo_reserva ? `<span class="act-codigo" title="Código de reserva">${escapar(cot.numero)}-${escapar(a.codigo_reserva)}</span>` : ""}
            ${a.operador_confirmado ? `<span class="act-confirmada">Confirmada con el proveedor</span>` : ""}</p>
          <span class="act-estado">${a._pendiente ? "Cambios sin guardar" : ""}</span>
          ${htmlBotonQuitarServicio(a, cot)}
        </div>
        ${app.cancelandoServ && app.cancelandoServ === a.id ? htmlCancelarServicio(a, cot) : ""}
        ${vista ? `<div class="act-explica">${htmlExplicaServicio(a)}</div><div class="act-faltas-caja">${htmlFaltasServicio(faltas)}</div>` : ""}
        ${paso(1, "¿Qué actividad y cuándo?", paso1)}
        ${paso(2, "¿Quiénes van y cuánto cuesta?", paso2)}
        ${paso(3, "¿Cómo llegan?", htmlTransporte(a))}
        ${paso(4, "¿Cómo paga y qué hay que avisar?", paso4)}
      </div>
    </article>`;
}

// ¿Qué precio se usa? TC, Efectivo (Cash) o Manual, con la tarifa de la temporada
function htmlTarifa(a) {
  if (!a.servicio_id) return `<p class="nota">Primero elige la actividad en "¿Qué actividad y cuándo?".</p>`;
  const t = tarifaDe(a);
  const conPrecios = tienePrecios(t);
  const cash = tieneCash(t);
  const tipo = a.tarifa_tipo || "manual";
  const pago = a.pago_cliente || "";
  const pagos = [["", "Elige el método de pago…"], ["tc", "Tarjeta (TC)"], ["cash", "Efectivo (Cash)"]]
    .map(([v, txt]) => `<option value="${v}" ${v === pago ? "selected" : ""}>${txt}</option>`).join("");
  const opciones = [
    ["auto", "Del Tarifario", !conPrecios],
    ["manual", "Manual: tú escribes el precio", false]
  ].map(([v, txt, off]) => `<option value="${v}" ${(v === "auto" ? ["tc", "cash"].includes(tipo) : v === tipo) ? "selected" : ""} ${off ? "disabled" : ""}>${txt}</option>`).join("")
    + (tipo === "pendiente" ? `<option value="pendiente" selected>Sin tarifa (pendiente)</option>` : "");
  const sinCash = pago === "cash" && conPrecios && !cash && tipo !== "manual";
  const sinFacturaT = pago === "cash" && t?.acepta_cash === true;

  let info;
  if (!t) info = `<span class="nota">Consultando la tarifa…</span>`;
  else if (!t.tarifario) info = `<span class="act-aviso">Esta actividad no viene del Tarifario: escribe el precio a mano y deja "Manual".</span>`;
  else if (!conPrecios) info = `<span class="act-aviso"><strong>El Tarifario no tiene precio para el ${escapar(fecha(a.fecha, { day: "numeric", month: "long", year: "numeric" }))}.</strong> Pregúntale al proveedor, escribe el precio abajo y elige "Manual".</span>`;
  else {
    const temporadas = [...new Set(t.precios.map((p) => p.temporada).filter(Boolean))].join(", ");
    const lista = t.precios.map((p) => `${escapar(categoriaPorId(p.categoria_id)?.nombre ?? "")}${usaOpcion(t, p.categoria_id) ? ` · ${escapar(p.opcion)}` : ""}: tarjeta ${dinero(p.tc)}${p.cash != null ? ` · efectivo ${dinero(p.cash)}` : ""}${puede("ver_utilidad") ? ` <span class="interno">${sinFacturaT && Number(p.iva_pct)
      ? `en Cash sin factura nos cobra ${dinero(Math.round((p.neto / (1 + p.iva_pct / 100)) * 100) / 100)} (sin IVA)`
      : `nos cobra ${dinero(p.neto)}${textoIva(p.neto, p.iva_pct) ? ` (incluye IVA: ${textoIva(p.neto, p.iva_pct)})` : ""}`}</span>` : ""}`).join("<br>");
    info = `<span class="nota">Precios del Tarifario para esa fecha (temporada ${escapar(temporadas)})${t.precios.some((p) => p.colones) ? " · tarifa en colones convertida a dólares" : ""}:</span><br>${lista}`;
  }
  return `
    <div class="act-tarifa${tipo === "pendiente" ? " sin-tarifa" : ""}">
      <div class="act-tarifa-campos">
        <label${pago ? "" : ' class="falta-campo"'}>Método de pago <select data-campo="pago_cliente">${pagos}</select></label>
        <label>Precio <select data-campo="tarifa_tipo">${opciones}</select></label>
      </div>
      ${sinCash ? `<p class="nota">Este proveedor no tiene precio en efectivo: se cobra el precio TC.</p>` : ""}
      <p class="act-tarifa-info">${info}</p>
    </div>`;
}

// Opción del Tarifario de una fila (Sencillo / Doble / Triple, 1 - 6 Pax / 7 - 10 Pax…)
function htmlOpcionFila(t, p) {
  const lista = opcionesDe(t, p.categoria_id);
  if (lista.length > 1) {
    const extra = p.opcion && !lista.some((x) => x.opcion === p.opcion)
      ? `<option value="${escapar(p.opcion)}" selected>${escapar(p.opcion)} (no está en la tarifa de esta fecha)</option>` : "";
    return `<select data-p="opcion" class="act-opcion" aria-label="Opción del Tarifario">${extra}${lista.map((x) =>
      `<option value="${escapar(x.opcion)}" ${x.opcion === p.opcion ? "selected" : ""}>${escapar(x.opcion)}${x.tc != null ? ` · ${dinero(x.tc)}` : ""}</option>`).join("")}</select>`;
  }
  return p.opcion ? ` <span class="nota">· ${escapar(p.opcion)}</span>` : "";
}

// Otros proveedores que ofrecen la misma actividad (solo oficina)
function htmlCambioProveedor(a) {
  if (!a.servicio_id) return "";
  const alt = tarifaDe(a)?.alternativas || [];
  if (!alt.length) return "";
  return `
    <label>Cambiar a otro proveedor que también la ofrece
      <select data-accion="cambiar-proveedor">
        <option value="">${escapar(nombreOperador(a.operador_id)) || "Proveedor actual"} (actual)</option>
        ${alt.map((x) => `<option value="${x.servicio_id}">${escapar(x.operador)} · ${escapar(x.nombre)}${x.visible ? "" : " (oculto para clientes)"}</option>`).join("")}
      </select>
    </label>`;
}

// Confirmación de la actividad con el operador (solo en Reserva; el número es de uso interno)
// La confirmación del operador la registra la solicitud al proveedor (P): solo se muestra
function htmlConfirmacionOperador(a) {
  const sol = typeof solicitudDeActividad === "function" ? solicitudDeActividad(a.id) : null;
  return `
    <div class="act-confirmacion">
      ${a.operador_confirmado
        ? `<span class="act-confirmada">Confirmada con el proveedor${a.operador_confirmacion ? ` · N.º ${escapar(a.operador_confirmacion)}` : ""}</span>`
        : `<span class="act-sin-tarifa">Sin confirmar con el proveedor</span>`}
      ${sol ? `<span class="etiqueta">${escapar(sol.codigo)}</span>` : ""}
      <span class="nota">Se confirma en "Solicitudes a proveedores".</span>
    </div>`;
}

const TRANSPORTE_OPCIONES = {
  sin_transporte: "No: llegan por su cuenta",
  incluido: "Incluido: ya va en el precio",
  opcional: "Opcional: el cliente decide si lo quiere"
};

function htmlTransporte(a) {
  const modo = a.transporte_modo;
  const opciones = Object.entries(TRANSPORTE_OPCIONES)
    .map(([k, v]) => `<option value="${k}" ${k === modo ? "selected" : ""}>${v}</option>`).join("");

  let campos = "";
  const respuesta = (texto) => `
        <label class="ancho">${texto}
          <select data-campo="transporte_respuesta">
            <option value="" ${!a.transporte_respuesta ? "selected" : ""}>Todavía no ha dicho</option>
            <option value="si" ${a.transporte_respuesta === "si" ? "selected" : ""}>Sí lo requiere</option>
            <option value="no" ${a.transporte_respuesta === "no" ? "selected" : ""}>No lo requiere: llega por su cuenta</option>
          </select>
        </label>`;
  if (modo === "incluido") campos += `<div class="trans-campos">${respuesta("¿El cliente requiere el transporte?")}</div>`;
  if (modo === "opcional") {
    campos += `
      <div class="trans-campos">
        <label>Costo del transporte para el cliente (total) <input data-campo="transporte_costo" type="number" min="0" step="0.01" value="${a.transporte_costo}">
          <span class="horarios-nota">Deja 0 si es gratis.</span></label>
        ${respuesta("¿El cliente lo requiere?")}
      </div>`;
  }
  if (modo !== "sin_transporte" && a.transporte_respuesta !== "no") {
    campos += `
      <div class="trans-campos">
        <label class="ancho">¿Dónde lo recogen? <input data-campo="lugar_recogida" type="text" value="${escapar(a.lugar_recogida)}"></label>
        <label>¿A qué hora lo recogen? <input data-campo="hora_recogida" type="time" value="${a.hora_recogida}"></label>
        <label class="ancho">¿Dónde lo dejan? <input data-campo="lugar_dejada" type="text" value="${escapar(a.lugar_dejada)}"></label>
      </div>`;
  }
  if (modo === "sin_transporte" || a.transporte_respuesta === "no") {
    campos += `
      <div class="trans-campos">
        <label class="ancho">¿Cómo llega? <input data-campo="como_llega" type="text" value="${escapar(a.como_llega || "")}" placeholder="Ej.: por su cuenta, carro propio">
          <span class="horarios-nota">Sale en la orden de compra del proveedor.</span></label>
      </div>`;
  }
  if (modo !== "sin_transporte" && puede("ver_utilidad")) {
    campos += `
      <div class="caja-oficina">
        <p class="oficina-tit">Solo para la oficina</p>
        <label>El transporte nos cuesta
          <input data-campo="transporte_neto" type="number" min="0" step="0.01" value="${a.transporte_neto || 0}">
        </label>
      </div>`;
  }

  return `
    <div class="transporte">
      <label class="trans-modo">¿Lleva transporte? <select data-campo="transporte_modo">${opciones}</select></label>
      ${campos}
    </div>`;
}

// ---------- Quitar o cancelar un servicio ----------
// Ya pedido al proveedor (P enviada) o confirmado (R): solo un administrador lo cancela, con cargo opcional al responsable.
const MOTIVOS_CANCELAR_SERVICIO = ["El cliente desistió", "Sin disponibilidad del proveedor", "Cambio de servicio", "Error en la reserva", "Otro"];
function servicioSolicitado(a, cot) {
  if (cot.estado !== "reserva" || !a.id || a.estado_servicio === "cancelado") return false;
  if (a.codigo_reserva) return true;
  const sp = typeof solicitudDeActividad === "function" ? solicitudDeActividad(a.id) : null;
  return !!sp && ["enviada", "confirmada", "revisar"].includes(sp.estado);
}
function htmlBotonQuitarServicio(a, cot) {
  if (a.estado_servicio === "cancelado") return `<span class="act-cancelado">Servicio cancelado</span>`;
  if (!servicioSolicitado(a, cot)) return `<button type="button" class="enlace peligro" data-accion="eliminar-act">Eliminar servicio</button>`;
  if (app.yo?.rol !== "administrador") return `<span class="nota" title="Ya se pidió al proveedor">Solo un administrador puede cancelarlo</span>`;
  return `<button type="button" class="enlace peligro" data-accion="abrir-cancelar-servicio">Cancelar servicio</button>`;
}
function htmlCancelarServicio(a, cot) {
  const saldo = saldoServicio(a);
  const porDefecto = (saldo > 0.005 && cot.sin_pago_responsable) || cot.colaborador_id || app.yo?.id;
  const perfiles = (app.perfiles || []).filter((p) => p.activo !== false).sort((x, y) => x.nombre.localeCompare(y.nombre));
  return `
    <div class="cs-caja">
      <strong>Cancelar este servicio</strong>
      <p class="nota">Se avisa la cancelación al proveedor y el tiquete deja de verse. El código ${escapar(a.codigo_reserva || "")} no se reutiliza.${pagadoServicio(a) > 0.005 ? ` Tiene pagos por ${dinero(pagadoServicio(a))}: si corresponde devolución, anótala en las notas.` : ""}</p>
      <div class="cs-campos">
        <label>Motivo <select id="csMotivo">${MOTIVOS_CANCELAR_SERVICIO.map((m) => `<option>${m}</option>`).join("")}</select></label>
        <label>Detalle <input id="csDetalle" maxlength="300"></label>
      </div>
      <label class="check"><input type="checkbox" id="csCobra" onchange="document.getElementById('csCargo').hidden = !this.checked"> El proveedor cobra la cancelación (cargo al responsable)</label>
      <div id="csCargo" class="cs-campos" hidden>
        <label>Monto a cargo ($) <input id="csMonto" type="number" min="0" step="0.01"></label>
        <label>Responsable <select id="csResp">${perfiles.map((p) => `<option value="${p.id}" ${p.id === porDefecto ? "selected" : ""}>${escapar(p.nombre)}</option>`).join("")}</select></label>
        <p class="nota ancho">Queda en Entregas › Cargos al responsable (solo administradores) y se rebaja de sus comisiones.</p>
      </div>
      <div class="acciones-fila">
        <button type="button" class="btn peligro" data-accion="cancelar-servicio-ya">Cancelar servicio</button>
        <button type="button" class="btn" data-accion="cerrar-cancelar-servicio">No cancelar</button>
      </div>
    </div>`;
}

function htmlActividadesLectura() {
  const acts = [...app.actual.actividades].sort(ordenActividad);
  if (!acts.length) return `<section class="det-seccion"><h3>Itinerario</h3><p class="nota">Sin actividades registradas.</p></section>`;
  return `
    <section class="det-seccion">
      <h3>Itinerario</h3>
      <div class="tabla-scroll">${tablaItinerario(acts)}</div>
    </section>`;
}

function textoTransporte(a) {
  if (a.transporte_modo === "sin_transporte") return "Sin transporte";
  if (a.transporte_modo === "opcional" && a.transporte_respuesta === "no") return "Transporte: no requerido";
  const partes = [];
  if (a.transporte_modo === "opcional") {
    const costo = Number(a.transporte_costo) ? dinero(a.transporte_costo) : "sin costo";
    partes.push(a.transporte_respuesta === "si" ? `Transporte: sí (${costo})` : `Transporte opcional (${costo}), pendiente de respuesta`);
  } else {
    partes.push("Transporte incluido");
  }
  if (a.lugar_recogida) partes.push(`Pick up: ${escapar(a.lugar_recogida)}${a.hora_recogida ? " a las " + hora(a.hora_recogida) : ""}`);
  if (a.lugar_dejada) partes.push(`Drop off: ${escapar(a.lugar_dejada)}`);
  return partes.join("<br>");
}

function tablaItinerario(acts) {
  const filas = acts.map((a) => {
    const serv = servicioPorId(a.servicio_id);
    const part = a.participantes.filter((p) => p.cantidad > 0).map((p) =>
      `${p.cantidad} ${escapar(categoriaPorId(p.categoria_id)?.nombre ?? "")} × ${dinero(p.precio_unitario)}`).join("<br>");
    const lugares = textoTransporte(a);
    return `
      <tr>
        <td>${fecha(a.fecha, { weekday: "short", day: "numeric", month: "short" })}</td>
        <td>${hora(a.hora_inicio)}${a.hora_fin ? " a " + hora(a.hora_fin) : ""}</td>
        <td><strong>${escapar(serv?.nombre ?? "")}</strong>${a.codigo_reserva && app.actual ? `<br><small>Reserva ${escapar(app.actual.cot.numero)}-${escapar(a.codigo_reserva)}</small>` : ""}${lugares ? `<br><small>${lugares}</small>` : ""}</td>
        <td>${part}</td>
        <td class="num">${dinero(subtotal(a))}</td>
      </tr>`;
  }).join("");
  return `
    <table class="tabla">
      <thead><tr><th>Fecha</th><th>Horario</th><th>Servicio</th><th>Participantes</th><th class="num">Subtotal</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>`;
}

function pintarTotales() {
  const cont = $("totales");
  if (!cont) return;
  const { cot: c, actividades, pagos } = app.actual;
  const total = actividades.reduce((s, a) => s + subtotal(a), 0);
  const pagado = pagos.reduce((s, p) => s + Number(p.monto), 0);
  const prepago = Number(c.prepago_solicitado) || 0;

  let h = `<div class="totales-caja"><div class="fila-total grande"><span>Total</span><strong>${dinero(total)}</strong></div>`;
  if (c.estado === "reserva" || c.estado === "finalizado") {
    h += `
      ${prepago ? `<div class="fila-total"><span>Prepago solicitado</span><span>${dinero(prepago)}</span></div>` : ""}
      <div class="fila-total"><span>Pagado</span><span>${dinero(pagado)}</span></div>
      <div class="fila-total balance"><span>Balance</span><strong>${dinero(total - pagado)}</strong></div>`;
    if (prepago > pagado) h += `<p class="nota">Falta recibir ${dinero(prepago - pagado)} del prepago.</p>`;
  }
  const neto = actividades.reduce((s, a) => s + costoNeto(a), 0);
  if (puede("ver_utilidad")) h += `
    <div class="interno-caja">
      <p class="interno-titulo">Solo uso interno</p>
      <div class="fila-total"><span>Costo neto</span><span>${dinero(neto)}</span></div>
      <div class="fila-total"><span>Utilidad</span><strong>${dinero(total - neto)}</strong></div>
    </div>`;
  const pendientesTrans = actividades.filter(transportePendiente);
  if (pendientesTrans.length) {
    const monto = pendientesTrans.reduce((s, a) => s + (Number(a.transporte_costo) || 0), 0);
    h += `<p class="nota">${pendientesTrans.length} ${pendientesTrans.length === 1 ? "actividad tiene" : "actividades tienen"} transporte opcional sin respuesta del cliente${monto ? ` (hasta ${dinero(monto)} más)` : ""}.</p>`;
  }
  if (actividades.some((a) => a._pendiente)) h += `<p class="nota">Hay cambios sin guardar; el total ya los incluye.</p>`;
  cont.innerHTML = h + "</div>";
  if (typeof refrescarAvance === "function") refrescarAvance();
}

function enlaceCliente(c) {
  return new URL(`cotizacion.html?n=${encodeURIComponent(c.numero)}&t=${c.token}`, location.href).href;
}

function htmlEnvio(c) {
  let compartir = "";
  if (c.enviada_en) {
    const link = enlaceCliente(c);
    const m = mensajes(c);
    const texto = m.cot(c, link);
    const wa = `https://wa.me/${c.telefono.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`;
    const mail = `mailto:${encodeURIComponent(c.correo)}?subject=${encodeURIComponent(m.cot_asunto(c))}&body=${encodeURIComponent(texto)}`;
    compartir = `
      <div class="enlace-cliente">
        <input type="text" readonly value="${escapar(link)}" aria-label="Enlace para el cliente">
        <button type="button" class="btn" data-accion="copiar-enlace">Copiar enlace</button>
        ${c.telefono ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">Enviar por WhatsApp</a>` : ""}
        ${c.correo ? `<a class="btn" href="${mail}">Enviar por correo</a>` : ""}
      </div>
      <p class="nota">Los mensajes salen en ${NOMBRE_IDIOMA[c.idioma]?.toLowerCase() ?? "español"}.</p>`;
  }

  return `
    <section class="det-seccion" id="secEnvio">
      <h3>Enviar al cliente</h3>
      <p>${c.enviada_en
        ? `Lista para el cliente desde el ${fechaHora(c.enviada_en)}. El enlace siempre muestra la versión guardada más reciente; si hiciste cambios importantes, vuelve a avisarle.`
        : "Cuando el itinerario y los precios estén listos y guardados, prepárala para el cliente. Obtendrás un enlace donde él puede revisarla y marcar CONFIRMAR."}</p>
      <button type="button" class="btn primario" data-accion="enviar">${c.enviada_en ? "Actualizar envío" : "Preparar para el cliente"}</button>
      ${compartir}
      <div class="confirmar-manual">
        <p>Si el cliente aceptó por teléfono o WhatsApp, puedes confirmarla en su nombre.</p>
        <button type="button" class="btn" data-accion="confirmar-cliente">Confirmar en nombre del cliente</button>
      </div>
    </section>`;
}

// ===== Pagos (rediseño dic 2026): cobro en efectivo (USD/CRC, vuelto) o tarjeta/transferencia/SINPE,
// recibo RC-AA-00001, reservar sin pago (responsable) y anular (solo administrador) =====
const cobro = { cash: null, tc: null };   // servicios marcados en cada caja (Set de ids) mientras se cobra
const montoCRC = (n) => "₡" + Math.round(Number(n) || 0).toLocaleString("es-CR");
const nombreServ = (a) => servicioPorId(a.servicio_id)?.nombre ?? "Servicio";

function serviciosPorCobrar(tipo) {
  return app.actual.actividades.filter((a) => a.id && a.servicio_id && a.estado_servicio !== "cancelado"
    && a.pago_cliente === tipo && saldoServicio(a) > 0.005).slice().sort(ordenActividad);
}

function htmlCajaCobro(tipo, acts) {
  if (!acts.length) return "";
  if (!cobro[tipo]) cobro[tipo] = new Set(acts.map((a) => a.id));
  const marcados = acts.filter((a) => cobro[tipo].has(a.id));
  const due = Math.round(marcados.reduce((s, a) => s + saldoServicio(a), 0) * 100) / 100;
  const lista = acts.map((a) => `
    <label class="check-linea chico"><input type="checkbox" data-cobro-act="${tipo}" value="${a.id}" ${cobro[tipo].has(a.id) ? "checked" : ""}>
      ${escapar(nombreServ(a))} · ${fecha(a.fecha, { day: "numeric", month: "short" })} · ${dinero(saldoServicio(a))}</label>`).join("");
  if (tipo === "cash" && typeof caja !== "undefined" && !caja.actual) {
    return `
      <div class="cb-caja" data-caja-cerrada>
        <div class="cb-cab"><strong>Efectivo</strong><span>Por cobrar <strong>${dinero(due)}</strong></span></div>
        <div class="cb-lista">${lista}</div>
        <p class="cb-falta">Abre tu caja para cobrar en efectivo.</p>
        <div><button type="button" class="btn chico primario" data-accion="abrir-caja">Abrir caja</button></div>
      </div>`;
  }
  if (tipo === "cash") {
    const tc = app.actual.tcVenta;
    return `
      <div class="cb-caja" data-caja="cash" data-due="${due}">
        <div class="cb-cab"><strong>Efectivo</strong><span>Por cobrar <strong data-cb="due">${dinero(due)}</strong></span></div>
        <div class="cb-lista">${lista}</div>
        <p class="nota">Servicios Cash: se pagan completos en efectivo, en dólares, colones o ambos.</p>
        <div class="cb-g">
          <label>Recibe USD<input type="number" min="0" step="0.01" data-cb="usd" placeholder="0.00"></label>
          <label>Recibe CRC<input type="number" min="0" step="1" data-cb="crc" placeholder="0"></label>
          <label>Tipo de cambio (venta)<input value="${tc ? "₡" + tc : "Sin dato"}" readonly class="cb-ro"></label>
          <label>Total recibido<input data-cb="recibido" value="$0.00" readonly class="cb-ro"></label>
          <label>Vuelto<input data-cb="vuelto" value="—" readonly class="cb-ro"></label>
          <span class="cb-l">Vuelto en<span class="mn-seg"><button type="button" class="on" data-cb-vm="USD">USD</button><button type="button" data-cb-vm="CRC">CRC</button></span></span>
        </div>
        <p class="cb-falta" data-cb="falta" hidden></p>
      </div>`;
  }
  return `
    <div class="cb-caja" data-caja="tc" data-due="${due}">
      <div class="cb-cab"><strong>Tarjeta, transferencia o SINPE</strong><span>Por cobrar <strong data-cb="due">${dinero(due)}</strong></span></div>
      <div class="cb-lista">${lista}</div>
      <div class="cb-g">
        <span class="cb-l cb-ancho">Método<span class="mn-seg"><button type="button" class="on" data-cb-met="Tarjeta">Tarjeta</button><button type="button" data-cb-met="Transferencia">Transferencia</button><button type="button" data-cb-met="SINPE Móvil">SINPE Móvil</button></span></span>
        <label>N.º de autorización o comprobante<input data-cb="ref" autocomplete="off" placeholder="Del datáfono o del comprobante (nunca el n.º de la tarjeta)"></label>
      </div>
    </div>`;
}

function htmlRecibos() {
  const recibos = app.actual.recibos || [];
  const sueltos = (app.actual.pagosTodos || []).filter((p) => !p.recibo_id);
  if (!recibos.length && !sueltos.length) return `<p class="nota">Todavía no hay pagos registrados.</p>`;
  const admin = app.yo?.rol === "administrador";
  const filaRecibo = (r) => {
    const anulado = !!r.anulado_en;
    const pago = (app.actual.pagosTodos || []).find((p) => p.recibo_id === r.id);
    return `
      <li class="cb-recibo${anulado ? " anulado" : ""}">
        <div><strong>${escapar(r.numero)}</strong> ${anulado ? `<span class="rv-chip falta">ANULADO</span>` : ""}
          <small>${fechaHora(r.creado_en)} · cobró ${escapar(nombrePerfil(r.cobrado_por) || "—")}</small>
          <small>${escapar(textoRecibo(r))}</small>
          ${anulado ? `<small>Anulado por ${escapar(nombrePerfil(r.anulado_por) || "—")} · ${escapar(r.anulado_motivo || "")}</small>` : ""}</div>
        <strong class="num">${dinero(r.total_usd)}</strong>
        <span class="sec-botones">
          <button type="button" class="btn chico" data-accion="recibo-imprimir" data-id="${r.id}">Imprimir</button>
          ${!anulado && app.actual.cot.telefono ? `<button type="button" class="btn chico" data-accion="recibo-whatsapp" data-id="${r.id}">WhatsApp</button>` : ""}
          ${!anulado && app.actual.cot.correo ? `<button type="button" class="btn chico" data-accion="recibo-correo" data-id="${r.id}">Correo</button>` : ""}
          ${!anulado && admin && pago ? `<button type="button" class="enlace peligro" data-accion="anular-pago" data-id="${pago.id}">Anular</button>` : ""}
        </span>
      </li>`;
  };
  const filaSuelto = (p) => `
      <li class="cb-recibo${p.anulado_en ? " anulado" : ""}">
        <div><strong>Pago anterior</strong> ${p.anulado_en ? `<span class="rv-chip falta">ANULADO</span>` : ""}
          <small>${fecha(p.fecha, { day: "numeric", month: "short", year: "numeric" })} · ${escapar(p.metodo || "")}${p.referencia ? " · " + escapar(p.referencia) : ""}</small></div>
        <strong class="num">${dinero(p.monto)}</strong>
        <span class="sec-botones">${!p.anulado_en && admin ? `<button type="button" class="enlace peligro" data-accion="anular-pago" data-id="${p.id}">Anular</button>` : ""}</span>
      </li>`;
  return `<ul class="cb-recibos">${recibos.slice().reverse().map(filaRecibo).join("")}${sueltos.map(filaSuelto).join("")}</ul>`;
}

function textoRecibo(r) {
  const d = r.detalle || {};
  const partes = [];
  if (d.efectivo) {
    const e = d.efectivo;
    let t = `Efectivo ${dinero(e.monto)}`;
    if (Number(e.usd)) t += ` · recibió ${dinero(e.usd)}`;
    if (Number(e.crc)) t += ` · recibió ${montoCRC(e.crc)} (TC ₡${e.tipo_cambio})`;
    if (Number(e.vuelto)) t += ` · vuelto ${e.vuelto_moneda === "CRC" ? montoCRC(e.vuelto) : dinero(e.vuelto)}`;
    partes.push(t);
  }
  if (d.tarjeta) partes.push(`${d.tarjeta.metodo} ${dinero(d.tarjeta.monto)} · ref. ${d.tarjeta.referencia}`);
  return partes.join(" · ");
}

function htmlPagos(c, editable) {
  const total = app.actual.actividades.filter((a) => a.estado_servicio !== "cancelado").reduce((s, a) => s + subtotal(a), 0);
  const saldo = saldoActual();
  const sinForma = app.actual.actividades.filter((a) => a.id && a.servicio_id && a.estado_servicio !== "cancelado" && !a.pago_cliente && saldoServicio(a) > 0.005);
  const cash = serviciosPorCobrar("cash"), tc = serviciosPorCobrar("tc");
  const responsable = c.sin_pago_responsable ? nombrePerfil(c.sin_pago_responsable) : "";
  let cobrar = "";
  if (editable && saldo > 0.005) {
    cobrar = `
      ${htmlCajaCobro("cash", cash)}${htmlCajaCobro("tc", tc)}
      ${sinForma.length ? `<p class="aviso">Sin forma de pago (TC o Cash): ${sinForma.map((a) => escapar(nombreServ(a))).join(", ")}. Elígela en el servicio para poder cobrarlo.</p>` : ""}
      <div class="cb-acciones">
        ${cash.length || tc.length ? `<button type="button" class="btn primario" data-accion="cobrar">Cobrar y generar recibo</button>` : ""}
        ${!c.sin_pago_responsable ? `
          <label class="check-linea chico cb-resp"><input type="checkbox" id="cbResponsable"> Reservar sin pago: quedo como responsable si el proveedor cobra el servicio</label>
          <button type="button" class="btn" data-accion="sin-pago">Reservar sin pago</button>` : ""}
      </div>`;
  }
  return `
    <section class="det-seccion cb" id="secPagos">
      <div class="sec-cabeza"><h3>Pagos</h3>
        <span class="cb-resumen">Total ${dinero(total)} · Pagado ${dinero(total - saldo)} · <strong>${saldo > 0.005 ? "Saldo " + dinero(saldo) : "Pagado"}</strong></span></div>
      ${responsable ? `<p class="aviso suave">Reservada sin pago · responsable: <strong>${escapar(responsable)}</strong> (${fechaHora(c.sin_pago_en)}).</p>` : ""}
      ${htmlPagosPorServicio()}
      ${cobrar}
      <h4>Recibos</h4>
      ${htmlRecibos()}
    </section>`;
}

// Cálculo en vivo de la caja de efectivo (recibido, vuelto y faltante)
function refrescarCobro() {
  const caja = document.querySelector('#secPagos [data-caja="cash"]');
  if (!caja) return;
  const due = Number(caja.dataset.due) || 0;
  const usd = Math.max(0, parseFloat(caja.querySelector('[data-cb="usd"]').value) || 0);
  const crc = Math.max(0, parseFloat(caja.querySelector('[data-cb="crc"]').value) || 0);
  const tc = app.actual.tcVenta || 0;
  const rec = Math.round((usd + (crc && tc ? crc / tc : 0)) * 100) / 100;
  const vm = caja.querySelector("[data-cb-vm].on")?.dataset.cbVm || "USD";
  caja.querySelector('[data-cb="recibido"]').value = dinero(rec);
  const vuelto = Math.round((rec - due) * 100) / 100;
  caja.querySelector('[data-cb="vuelto"]').value = rec && vuelto >= 0 ? (vm === "CRC" ? montoCRC(vuelto * tc) : dinero(vuelto)) : "—";
  const falta = caja.querySelector('[data-cb="falta"]');
  falta.hidden = !(rec > 0 && vuelto < -0.005);
  falta.textContent = `Faltan ${dinero(-vuelto)}: los servicios en efectivo se pagan completos.`;
}

// Total, pagado y saldo de cada servicio
function htmlPagosPorServicio() {
  const acts = app.actual.actividades.filter((a) => a.id && a.servicio_id && a.estado_servicio !== "cancelado").slice().sort(ordenActividad);
  if (!acts.length) return "";
  const aplicado = (app.actual.aplicaciones || []).reduce((s, x) => s + Number(x.monto), 0);
  const pagado = app.actual.pagos.reduce((s, p) => s + Number(p.monto), 0);
  const sinAsignar = Math.round((pagado - aplicado) * 100) / 100;
  return `
    <h4>Pagos por servicio</h4>
    <div class="tabla-scroll">
      <table class="tabla">
        <thead><tr><th>Servicio</th><th>Forma de pago</th><th class="num">Total</th><th class="num">Pagado</th><th class="num">Saldo</th></tr></thead>
        <tbody>${acts.map((a) => {
          const saldo = saldoServicio(a);
          return `
          <tr>
            <td><strong>${escapar(servicioPorId(a.servicio_id)?.nombre ?? "")}</strong><br><small>${fecha(a.fecha, { weekday: "short", day: "numeric", month: "short" })}${a.codigo_reserva && a.estado_servicio === "confirmado" ? ` · ${escapar(app.actual.cot.numero)}-${escapar(a.codigo_reserva)}` : ""}</small></td>
            <td>${escapar(textoFormaPago(a))}</td>
            <td class="num">${dinero(subtotal(a))}</td>
            <td class="num">${dinero(pagadoServicio(a))}</td>
            <td class="num">${saldo > 0.005 ? `<strong>${dinero(saldo)}</strong>` : `<span class="act-confirmada">Pagado</span>`}</td>
          </tr>`; }).join("")}</tbody>
      </table>
    </div>
    ${sinAsignar > 0.005 ? `<p class="nota">Pago sin asignar a un servicio: ${dinero(sinAsignar)} (el pago supera lo que se debía en los servicios elegidos).</p>` : ""}`;
}

// Casillas para elegir a qué servicios se aplica el pago (sin marcar = automático)
function htmlAplicarPago() {
  const acts = app.actual.actividades.filter((a) => a.id && a.servicio_id && a.estado_servicio !== "cancelado" && saldoServicio(a) > 0.005).slice().sort(ordenActividad);
  if (!acts.length) return "";
  return `
    <fieldset class="aplicar-pago">
      <legend>Aplicar a los servicios (si no marcas ninguno, se aplica del más próximo al más lejano)</legend>
      ${acts.map((a) => `
        <label class="check-linea chico"><input type="checkbox" data-aplicar="${a.id}">
          ${escapar(servicioPorId(a.servicio_id)?.nombre ?? "")} · ${fecha(a.fecha, { day: "numeric", month: "short" })} · saldo ${dinero(saldoServicio(a))}</label>`).join("")}
    </fieldset>`;
}

// "Confirmar reserva": genera el código de reserva (R00001…) de cada servicio
function htmlConfirmarReserva(c) {
  const acts = [...app.actual.actividades].sort(ordenActividad);
  if (c.reserva_confirmada_en) {
    return `
      <section class="det-seccion">
        <h3>Reserva confirmada</h3>
        <p class="nota">Confirmada el ${fechaHora(c.reserva_confirmada_en)}${c.reserva_confirmada_por ? ` por ${escapar(nombrePerfil(c.reserva_confirmada_por))}` : ""}. Si agregas otro servicio, recibe su código al guardarlo.</p>
        <ul class="codigos-reserva">${acts.map((a) => `
          <li><strong>${a.codigo_reserva ? `${escapar(c.numero)}-${escapar(a.codigo_reserva)}` : "Sin código (guarda los cambios)"}</strong>
            <span>${escapar(servicioPorId(a.servicio_id)?.nombre ?? "")} · ${fecha(a.fecha, { weekday: "short", day: "numeric", month: "short" })}</span>
            ${a.operador_confirmado ? `<span class="act-confirmada">Confirmada con el operador</span>` : `<span class="act-sin-tarifa">Sin confirmar con el operador</span>`}</li>`).join("")}</ul>
      </section>`;
  }
  const sinConfirmar = acts.filter((a) => !a.operador_confirmado);
  return `
    <section class="det-seccion">
      <h3>Confirmar reserva</h3>
      <p>Cuando todo esté coordinado, confirma la reserva: cada servicio recibe su código de reserva (por ejemplo ${escapar(c.numero)}-R00001).</p>
      ${sinConfirmar.length
        ? `<p class="aviso">${sinConfirmar.length} de ${acts.length} servicio(s) todavía no están confirmados con el operador: ${sinConfirmar.map((a) => escapar(servicioPorId(a.servicio_id)?.nombre ?? "Actividad")).join(", ")}. Envía la solicitud a cada proveedor en "Solicitudes a proveedores" y espera su confirmación, o confirma de todos modos (quedará anotado en el historial).</p>`
        : `<p class="nota">Todos los servicios están confirmados con su operador.</p>`}
      <button type="button" class="btn primario" data-accion="confirmar-reserva">Confirmar reserva</button>
    </section>`;
}

// "Mis vouchers": el agente habilita el tiquete de cada servicio para que el cliente lo vea
function saldoActual() {
  const { actividades, pagos } = app.actual;
  const total = actividades.reduce((s, a) => s + subtotal(a), 0);
  const pagado = pagos.reduce((s, p) => s + Number(p.monto), 0);
  return Math.round((total - pagado) * 100) / 100;
}

// Pagos por servicio (etapa 10): cada pago se reparte entre servicios (tabla pago_aplicaciones)
const pagadoServicio = (a) => (app.actual?.aplicaciones || []).filter((x) => x.actividad_id === a.id).reduce((s, x) => s + Number(x.monto), 0);
const saldoServicio = (a) => Math.round((subtotal(a) - pagadoServicio(a)) * 100) / 100;
function textoFormaPago(a) {
  if (a.forma_pago === "oficina") return a.pago_limite ? `pagar en oficina antes del ${fecha(a.pago_limite, { day: "numeric", month: "short" })}` : "pagar en oficina antes del tour";
  return "prepago";
}

function htmlTiquetes(c) {
  const acts = [...app.actual.actividades].sort(ordenActividad);
  const saldo = saldoActual();
  const habilitados = acts.filter((a) => a.voucher_habilitado).length;
  return `
    <section class="det-seccion" id="secTiquetes">
      <h3>Tiquetes del cliente ("Mis vouchers")</h3>
      <p>Marca los servicios cuyo tiquete puede ver el cliente en su página. La sección "Mis vouchers" no aparece hasta que habilites al menos uno. Los tiquetes muestran el nombre del operador y las "Notas para el cliente" de cada actividad; no muestran precios.</p>
      ${saldo > 0 ? `<p class="aviso">Esta reserva tiene un saldo pendiente de ${dinero(saldo)}. Puedes habilitar los tiquetes; si el servicio tiene saldo, quedará anotado en el historial y su tiquete dirá "Saldo pendiente".</p>` : ""}
      <ul class="codigos-reserva tiquetes-lista">${acts.map((a) => `
        <li>
          <label class="check-linea chico">
            <input type="checkbox" data-voucher="${a.id ?? ""}" ${a.voucher_habilitado ? "checked" : ""} ${a.id && a.codigo_reserva && a.estado_servicio === "confirmado" ? "" : "disabled"}>
            <strong>${a.codigo_reserva && a.estado_servicio === "confirmado" ? `${escapar(c.numero)}-${escapar(a.codigo_reserva)}` : "Servicio sin confirmar"}</strong>
          </label>
          <span>${escapar(servicioPorId(a.servicio_id)?.nombre ?? "")} · ${fecha(a.fecha, { weekday: "short", day: "numeric", month: "short" })}</span>
          ${a.id && a.estado_servicio === "confirmado" ? (saldoServicio(a) > 0.005 ? `<span class="act-sin-tarifa">Saldo ${dinero(saldoServicio(a))}</span>` : `<span class="act-confirmada">Pagado</span>`) : ""}
          ${a.voucher_habilitado ? `<span class="act-confirmada">Visible para el cliente</span>` : ""}
        </li>`).join("")}</ul>
      <div class="sec-botones">
        ${acts.some((a) => a.id && a.codigo_reserva && a.estado_servicio === "confirmado" && !a.voucher_habilitado)
          ? `<button type="button" class="btn primario" data-accion="guardar-tiquetes" data-todos="1">Habilitar todos</button>` : ""}
        <button type="button" class="btn" data-accion="guardar-tiquetes">Guardar tiquetes</button>
        ${habilitados && c.enviada_en ? `<a class="btn" href="${escapar(enlaceCliente(c))}#vouchers" target="_blank" rel="noopener">Ver los tiquetes como el cliente</a>` : ""}
      </div>
      ${habilitados && !c.enviada_en ? `<p class="nota">Activa el enlace del cliente (abajo) para que pueda verlos.</p>` : ""}
    </section>`;
}

function htmlCompartirReserva(c) {
  if (!c.enviada_en) {
    return `
      <section class="det-seccion">
        <h3>Compartir la reserva con el cliente</h3>
        <p>Esta reserva se confirmó sin enviarle antes el enlace al cliente. Actívalo para poder compartírselo.</p>
        <button type="button" class="btn primario" data-accion="activar-enlace">Activar enlace del cliente</button>
      </section>`;
  }

  const link = enlaceCliente(c);
  const mensaje = mensajes(c).res(c, link, app.yo.nombre);
  const asunto = mensajes(c).res_asunto(c);
  const correo = `mailto:${encodeURIComponent(c.correo)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(mensaje)}`;
  const whatsapp = `https://wa.me/${c.telefono.replace(/\D/g, "")}?text=${encodeURIComponent(mensaje)}`;

  return `
    <section class="det-seccion">
      <h3>Compartir la reserva con el cliente</h3>
      <p>Envíale al cliente el enlace de su reserva. Siempre muestra la información actualizada, así que puedes reenviarlo cuando registres un pago o hagas un cambio.</p>
      <div class="enlace-cliente">
        <input type="text" readonly value="${escapar(link)}" aria-label="Enlace de la reserva">
        <button type="button" class="btn" data-accion="copiar-enlace">Copiar enlace</button>
        <button type="button" class="btn" data-accion="copiar-mensaje">Copiar mensaje completo</button>
      </div>
      <div class="sec-botones">
        ${c.correo ? `<a class="btn" href="${correo}">Enviar por correo</a>` : ""}
        ${c.telefono ? `<a class="btn" href="${whatsapp}" target="_blank" rel="noopener">Enviar por WhatsApp</a>` : ""}
      </div>
      <p class="nota">Los mensajes salen en ${NOMBRE_IDIOMA[c.idioma]?.toLowerCase() ?? "español"}. "Copiar mensaje completo" copia el saludo, el enlace y la despedida para pegarlos en Outlook u otro programa. "Enviar por correo" abre tu programa de correo predeterminado.</p>
    </section>`;
}

function htmlCancelar(c) {
  const esReserva = c.estado === "reserva";
  if (esReserva && !puede("cancelar_reservas")) {
    return `
      <section class="det-seccion">
        <h3>Cancelar reserva</h3>
        <p class="nota">Tu usuario no tiene autorización para cancelar reservas confirmadas.</p>
      </section>`;
  }
  const conPagos = esReserva && app.actual.pagos.length;
  return `
    <section class="det-seccion zona-cancelar">
      <h3>${esReserva ? "Cancelar reserva" : "Cancelar cotización"}</h3>
      <p class="nota">Úsalo cuando el cliente no respondió, desistió o la solicitud no se va a concretar. Saldrá del tablero y podrás consultarla marcando "Ver canceladas".</p>
      ${conPagos ? `<p class="aviso">Esta reserva tiene pagos registrados. Si corresponde una devolución, anótala en las notas internas antes de cancelar.</p>` : ""}
      <div class="fila-form">
        <label>Motivo
          <select id="motivoCancelacion">${MOTIVOS_CANCELACION.map((m) => `<option>${m}</option>`).join("")}</select>
        </label>
        <label>Detalle (opcional) <input id="detalleCancelacion" type="text" maxlength="300"></label>
        <button type="button" class="btn peligro" data-accion="cancelar">${esReserva ? "Cancelar reserva" : "Cancelar cotización"}</button>
      </div>
    </section>`;
}

function htmlCancelada(c) {
  const puedeReactivar = c.estado_previo !== "reserva" || puede("cancelar_reservas");
  return `
    <section class="det-seccion cancelada-info">
      <h3>Cotización cancelada</h3>
      <p><strong>Motivo:</strong> ${escapar(c.motivo_cancelacion ?? "Sin motivo indicado")}</p>
      <p class="nota">Cancelada el ${c.cancelada_en ? fechaHora(c.cancelada_en) : ""}. Antes estaba en: ${NOMBRE_ESTADO[c.estado_previo] ?? "Cotización"}.</p>
      ${puedeReactivar
        ? `<button type="button" class="btn" data-accion="reactivar">Reactivar y volver a ${NOMBRE_ESTADO[c.estado_previo] ?? "Cotización"}</button>`
        : `<p class="nota">Tu usuario no tiene autorización para reactivar reservas confirmadas.</p>`}
    </section>`;
}

function htmlReabrir() {
  return `
    <section class="det-seccion">
      <h3>Reserva finalizada</h3>
      ${esAutorizado()
        ? `<p>Puedes reabrirla para hacer revisiones. Volverá a la columna Reserva y quedará registrado en el historial.</p>
           <button type="button" class="btn" data-accion="reabrir">Reabrir reserva</button>`
        : `<p class="nota">Tu usuario no tiene autorización para reabrir reservas finalizadas.</p>`}
    </section>`;
}

function htmlNotas(c, editable) {
  return `
    <section class="det-seccion">
      <h3>Notas internas</h3>
      <p class="nota">El cliente no ve estas notas.</p>
      <textarea id="notasInternas" ${editable ? "" : "readonly"}>${escapar(c.notas ?? "")}</textarea>
      ${editable ? `<div class="sec-botones"><button type="button" class="btn" data-accion="guardar-notas">Guardar notas</button></div>` : ""}
    </section>`;
}

function htmlHistorial(bitacora) {
  if (!bitacora.length) return "";
  return `
    <section class="det-seccion">
      <h3>Historial</h3>
      <ul class="historial">
        ${bitacora.map((b) => `
          <li>
            <time>${fechaHora(b.creado_en)}</time>
            <strong>${escapar(b.accion)}</strong>${b.detalle ? `: ${escapar(b.detalle)}` : ""}
            ${b.usuario_id ? `<span class="nota">(${escapar(nombrePerfil(b.usuario_id))})</span>` : ""}
          </li>`).join("")}
      </ul>
    </section>`;
}

// =====================================================
// DETALLE: EDICIÓN DE ACTIVIDADES
// =====================================================
function leerTarjeta(card) {
  const previa = app.actual.actividades[Number(card.dataset.idx)];
  const v = (campo) => {
    const el = card.querySelector(`[data-campo="${campo}"]`);
    return el ? el.value : (previa[campo] ?? "");
  };
  return {
    ...previa,
    servicio_id: v("servicio_id") ? Number(v("servicio_id")) : null,
    fecha: v("fecha"),
    hora_inicio: v("hora_inicio"),
    hora_fin: v("hora_fin"),
    lugar_recogida: v("lugar_recogida"),
    lugar_dejada: v("lugar_dejada"),
    hora_recogida: v("hora_recogida"),
    transporte_modo: v("transporte_modo") || "opcional",
    transporte_costo: Math.max(0, parseFloat(v("transporte_costo")) || 0),
    transporte_respuesta: v("transporte_respuesta"),
    transporte_neto: Math.max(0, parseFloat(v("transporte_neto")) || 0),
    operador_id: v("operador_id") ? Number(v("operador_id")) : null,
    notas: v("notas"),
    notas_proveedor: v("notas_proveedor"),
    como_llega: v("como_llega"),
    forma_pago: v("forma_pago") || "prepago",
    pago_limite: v("pago_limite"),
    pago_cliente: v("pago_cliente") || "",
    tarifa_tipo: v("tarifa_tipo") === "auto"
      ? (["tc", "cash"].includes(previa.tarifa_tipo) ? previa.tarifa_tipo : "tc")
      : v("tarifa_tipo") || previa.tarifa_tipo || "manual",
    operador_confirmado: card.querySelector('[data-campo="operador_confirmado"]')
      ? card.querySelector('[data-campo="operador_confirmado"]').checked : !!previa.operador_confirmado,
    operador_confirmacion: v("operador_confirmacion"),
    participantes: [...card.querySelectorAll("tr[data-cat]")].map((tr) => ({
      categoria_id: Number(tr.dataset.cat),
      opcion: tr.querySelector('[data-p="opcion"]')?.value ?? tr.dataset.op ?? "",
      iva_pct: tr.dataset.iva === "" || tr.dataset.iva == null ? null : Number(tr.dataset.iva),
      cantidad: Math.max(0, parseInt(tr.querySelector('[data-p="cantidad"]').value, 10) || 0),
      precio_unitario: Math.max(0, parseFloat(tr.querySelector('[data-p="precio"]').value) || 0),
      neto_unitario: tr.querySelector('[data-p="neto"]')
        ? Math.max(0, parseFloat(tr.querySelector('[data-p="neto"]').value) || 0)
        : (previa.participantes.find((p) => p.categoria_id === Number(tr.dataset.cat) && (p.opcion || "") === (tr.dataset.op || ""))?.neto_unitario ?? 0)
    }))
  };
}

function sincronizar() {
  if (!app.actual) return;
  document.querySelectorAll(".actividad[data-idx]").forEach((card) => {
    app.actual.actividades[Number(card.dataset.idx)] = leerTarjeta(card);
  });
}

function repintarTarjeta(idx) {
  const card = document.querySelector(`.actividad[data-idx="${idx}"]`);
  if (card) card.outerHTML = htmlActividad(app.actual.actividades[idx], idx);
}

function marcarPendiente(card) {
  const idx = Number(card.dataset.idx);
  const a = leerTarjeta(card);
  a._pendiente = true;
  app.actual.actividades[idx] = a;
  card.classList.add("pendiente");
  card.querySelector(".act-estado").textContent = "Cambios sin guardar";
  card.querySelectorAll("tr[data-cat]").forEach((tr, i) => {
    const p = a.participantes[i];
    tr.querySelector(".celda-subtotal").textContent = dinero(p.cantidad * p.precio_unitario);
  });
  card.querySelector(".act-subtotal").textContent = dinero(subtotal(a));
  if (typeof refrescarActividad === "function") refrescarActividad(card, a);
  pintarTotales();
}

function nuevaActividad(servicioId = null, fechaActividad = "") {
  const c = app.actual.cot;
  const serv = servicioPorId(servicioId);
  const participantes = [];
  const agregar = (nombre, cantidad) => {
    const cat = categoriaPorNombre(nombre);
    if (cat && cantidad > 0) {
      participantes.push({
        categoria_id: cat.id,
        cantidad,
        precio_unitario: servicioId ? precioBase(servicioId, cat.id) : 0,
        neto_unitario: servicioId ? netoBase(servicioId, cat.id) : 0
      });
    }
  };
  agregar("Adulto", c.adultos);
  agregar("Niño", c.ninos);
  agregar("Menor de 6 años", c.menores);

  const inicio = serv?.horarios?.length ? hora(serv.horarios[0]) : "";
  return {
    id: null,
    servicio_id: servicioId,
    fecha: fechaActividad || c.fecha_inicio,
    hora_inicio: inicio,
    hora_fin: sumarMinutos(inicio, serv?.duracion_min),
    lugar_recogida: nombrePropiedad(c),
    lugar_dejada: nombrePropiedad(c),
    hora_recogida: "",
    transporte_modo: serv?.transporte || "opcional",
    transporte_costo: 0,
    transporte_respuesta: "",
    transporte_neto: 0,
    operador_id: serv?.operador_id ?? null,
    notas: "",
    tarifa_tipo: "tc",
    operador_confirmado: false,
    operador_confirmacion: "",
    operador_confirmado_en: null,
    codigo_reserva: null,
    voucher_habilitado: false,
    voucher_habilitado_en: null,
    notas_proveedor: "",
    como_llega: "",
    estado_servicio: "por_solicitar",
    forma_pago: "prepago",
    pago_limite: "",
    participantes,
    pago_cliente: app.actual?.pagoManual || "",   // reserva manual: "Método de pago" del formulario
    _pago_guardado: "",
    _pendiente: true
  };
}

// Devuelve true si quedó todo guardado. Sin botón (btn = null) se usa al guardar automáticamente.
async function guardarTodo(btn) {
  sincronizar();
  const pendientes = app.actual.actividades.filter((a) => a._pendiente);
  if (!pendientes.length) { if (btn) avisar("No hay cambios por guardar."); return true; }
  if (pendientes.some((a) => !a.servicio_id || !a.fecha)) {
    avisar("Cada actividad necesita un servicio y una fecha.", "error");
    return false;
  }

  const c = app.actual.cot;
  let ok = false;
  const correr = async () => {
    try {
      for (const a of pendientes) {
        const fila = {
          cotizacion_id: c.id,
          servicio_id: a.servicio_id,
          fecha: a.fecha,
          hora_inicio: a.hora_inicio || null,
          hora_fin: a.hora_fin || null,
          lugar_recogida: a.lugar_recogida || null,
          lugar_dejada: a.lugar_dejada || null,
          hora_recogida: a.hora_recogida || null,
          transporte_modo: a.transporte_modo,
          transporte_costo: a.transporte_modo === "opcional" ? a.transporte_costo : 0,
          transporte_respuesta: a.transporte_respuesta === "si" ? true : a.transporte_respuesta === "no" ? false : null,
          transporte_neto: a.transporte_modo === "sin_transporte" ? 0 : a.transporte_neto,
          operador_id: a.operador_id || null,
          notas: a.notas || null,
          notas_proveedor: a.notas_proveedor?.trim() || null,
          como_llega: a.como_llega?.trim() || null,
          forma_pago: a.forma_pago || "prepago",
          pago_limite: a.forma_pago === "oficina" && a.pago_limite ? a.pago_limite : null,
          tarifa_tipo: a.tarifa_tipo || "manual",
          pago_cliente: a.pago_cliente || null
          // La confirmación del operador ya no se escribe aquí: la registra la solicitud al proveedor (etapa 8)
        };
        if (a.id) {
          const { error } = await db.from("actividades").update(fila).eq("id", a.id);
          if (error) throw error;
        } else {
          const { data, error } = await db.from("actividades").insert(fila).select("id").single();
          if (error) throw error;
          a.id = data.id;
        }

        let r = await db.from("actividad_participantes").delete().eq("actividad_id", a.id);
        if (r.error) throw r.error;
        const filas = [];
        a.participantes.filter((p) => p.cantidad > 0).forEach((p) => {
          const igual = filas.find((f) => f.categoria_id === p.categoria_id && f.opcion === (p.opcion || ""));
          if (igual) { igual.cantidad += p.cantidad; return; }   // misma opción repetida: se suman
          filas.push({
            actividad_id: a.id, categoria_id: p.categoria_id, opcion: p.opcion || "", cantidad: p.cantidad, iva_pct: p.iva_pct ?? null,
            precio_unitario: p.precio_unitario, neto_unitario: p.neto_unitario || 0
          });
        });
        if (filas.length) {
          r = await db.from("actividad_participantes").insert(filas);
          if (r.error) throw r.error;
        }
        a._pendiente = false;
        // Método de pago del cliente: cada cambio queda en la bitácora
        if ((a.pago_cliente || "") !== (a._pago_guardado || "")) {
          const N = { tc: "TC", cash: "Cash", "": "sin definir" };
          await registrar(c.id, "método de pago",
            `${servicioPorId(a.servicio_id)?.nombre ?? "Servicio"} (${fecha(a.fecha, { day: "numeric", month: "short" })}): ${N[a._pago_guardado || ""]} → ${N[a.pago_cliente || ""]}`);
          a._pago_guardado = a.pago_cliente || "";
        }
        if (a.voucher_habilitado && a.codigo_reserva) {
          await registrar(c.id, "tiquete actualizado", `${c.numero}-${a.codigo_reserva}: el cliente ve el tiquete con los cambios.`);
        }
      }
      ok = true;
      avisar("Cambios guardados.");
      // Etapa 9: si cambió un servicio ya solicitado al proveedor, se prepara la MODIFICACIÓN (o la cancelación si cambió el proveedor)
      if (c.estado === "reserva" && typeof revisarCambiosSolicitudes === "function") await revisarCambiosSolicitudes(c);
      await recargarDetalle(false);
      cargarTablero();
    } catch (error) {
      fallo(error);
      pintarDetalle();
    }
  };
  if (btn) await conBoton(btn, correr); else await correr();
  return ok;
}

// Antes de enviar, confirmar, solicitar o habilitar tiquetes: si hay cambios sin guardar, se guardan solos
async function guardarSiHayCambios() {
  if (!hayPendientes()) return true;
  return guardarTodo(null);
}

// ---------- Eventos dentro de las tarjetas ----------
$("detalleContenido").addEventListener("input", (e) => {
  const card = e.target.closest(".actividad");
  if (!card || e.target.dataset.accion === "agregar-cat") return;

  if (e.target.dataset.p === "precio") {
    const sel = card.querySelector('[data-campo="tarifa_tipo"]');
    if (sel && sel.value !== "manual") { sel.value = "manual"; }
  }
  if (e.target.dataset.campo === "hora_inicio") {
    const serv = servicioPorId(card.querySelector('[data-campo="servicio_id"]').value);
    if (serv?.duracion_min && e.target.value) {
      card.querySelector('[data-campo="hora_fin"]').value = sumarMinutos(e.target.value, serv.duracion_min);
    }
  }
  marcarPendiente(card);
});

$("detalleContenido").addEventListener("change", async (e) => {
  if (e.target.id === "cliIdioma") return cambiarIdiomaCliente(e.target);
  const card = e.target.closest(".actividad");
  if (!card) return;
  const idx = Number(card.dataset.idx);

  const proveedor = e.target.dataset.accion === "cambiar-proveedor" ? Number(e.target.value) : null;
  if (e.target.dataset.campo === "servicio_id" || proveedor) {
    const a = leerTarjeta(card);
    if (proveedor) a.servicio_id = proveedor;
    a._pendiente = true;
    const serv = servicioPorId(a.servicio_id);
    if (serv) {
      a.participantes.forEach((p) => {
        p.precio_unitario = precioBase(serv.id, p.categoria_id);
        p.neto_unitario = netoBase(serv.id, p.categoria_id);
      });
      a.operador_id = serv.operador_id ?? null;
      if (!proveedor) {
        if (serv.horarios?.length) a.hora_inicio = hora(serv.horarios[0]);
        if (a.hora_inicio && serv.duracion_min) a.hora_fin = sumarMinutos(a.hora_inicio, serv.duracion_min);
        if (serv.transporte) a.transporte_modo = serv.transporte;
      }
      await cargarTarifas([a]);
      aplicarTarifa(a, a.tarifa_tipo === "cash" ? "cash" : "tc");
    }
    app.actual.actividades[idx] = a;
    repintarTarjeta(idx);
    pintarTotales();
    if (proveedor) avisar(`Proveedor cambiado a ${nombreOperador(a.operador_id) || "otro proveedor"}. Revisa los precios.`);
    return;
  }

  // Otra fecha → la tarifa de la temporada de esa fecha. Otro tipo de tarifa → sus precios.
  if (e.target.dataset.campo === "fecha" || e.target.dataset.campo === "tarifa_tipo" || e.target.dataset.campo === "pago_cliente") {
    const a = leerTarjeta(card);
    a._pendiente = true;
    if (a.servicio_id && a.fecha) {
      await cargarTarifas([a]);
      aplicarTarifa(a, a.tarifa_tipo);
    }
    app.actual.actividades[idx] = a;
    repintarTarjeta(idx);
    pintarTotales();
    if (e.target.dataset.campo === "fecha" && a.tarifa_tipo === "pendiente") avisar("No hay tarifa aprobada para esa fecha: quedó como tarifa pendiente.", "error");
    return;
  }

  // Otra opción del Tarifario en una fila (Sencillo → Doble, 1 - 6 Pax → 7 - 10 Pax): su precio
  // Otra cantidad de personas: la fila por rango de personas se ajusta sola
  if (e.target.dataset.p === "opcion" || e.target.dataset.p === "cantidad") {
    const a = leerTarjeta(card);
    a._pendiente = true;
    const t = tarifaDe(a);
    if (e.target.dataset.p === "cantidad") {
      const fila = e.target.closest("tr[data-cat]");
      if (fila && esCategoriaGrupo(fila.dataset.cat)) return;   // cambió la cantidad de vehículos: se respeta
      ajustarRangos(a);
    }
    if (tienePrecios(t)) aplicarTarifa(a, a.tarifa_tipo);   // con precio Manual solo se actualiza el neto
    app.actual.actividades[idx] = a;
    repintarTarjeta(idx);
    pintarTotales();
    return;
  }

  if (e.target.dataset.campo === "transporte_modo" || e.target.dataset.campo === "transporte_respuesta") {
    const a = leerTarjeta(card);
    a._pendiente = true;
    app.actual.actividades[idx] = a;
    repintarTarjeta(idx);
    pintarTotales();
    return;
  }

  if (e.target.dataset.accion === "agregar-cat") {
    const valor = e.target.value;
    if (!valor) return;
    const a = leerTarjeta(card);
    let categoriaId = Number(valor);

    if (valor === "nueva") {
      const nombre = prompt("Nombre del nuevo tipo de cliente (por ejemplo: Estudiante con carné):")?.trim();
      if (!nombre) { e.target.value = ""; return; }
      const orden = Math.max(0, ...app.categorias.map((c) => c.orden)) + 1;
      const { data, error } = await db.from("categorias_cliente").insert({ nombre, orden }).select().single();
      if (error) { e.target.value = ""; return fallo(error, "No se pudo crear el tipo de cliente."); }
      app.categorias.push(data);
      categoriaId = data.id;
    }

    const t = tarifaDe(a);
    // Si el tipo tiene opciones, la primera que aún no está (o la del rango de personas)
    const libres = opcionesDe(t, categoriaId).filter((x) => !a.participantes.some((p) => p.categoria_id === categoriaId && p.opcion === x.opcion));
    const op = libres.length > 1 ? (elegirOpcion({ precios: libres }, categoriaId, personasAct(a)) || libres[0]) : libres[0] || null;
    const opcion = op && usaOpcion(t, categoriaId) ? op.opcion : "";
    a.participantes.push({
      categoria_id: categoriaId,
      opcion,
      iva_pct: op?.iva_pct ?? null,
      cantidad: 1,
      precio_unitario: ["tc", "cash"].includes(a.tarifa_tipo) ? precioTarifa(t, categoriaId, a.tarifa_tipo, opcion) ?? 0
        : a.servicio_id && a.tarifa_tipo === "manual" ? precioBase(a.servicio_id, categoriaId) : 0,
      neto_unitario: netoTarifa(t, categoriaId, opcion) ?? (a.servicio_id ? netoBase(a.servicio_id, categoriaId) : 0)
    });
    a._pendiente = true;
    app.actual.actividades[idx] = a;
    repintarTarjeta(idx);
    pintarTotales();
  }
});

async function cambiarIdiomaCliente(sel) {
  const c = app.actual.cot;
  const anterior = c.idioma || "es";
  const nuevo = sel.value;
  if (nuevo === anterior) return;
  sel.disabled = true;
  const { error } = await db.from("cotizaciones").update({ idioma: nuevo }).eq("id", c.id);
  if (error) { sel.value = anterior; sel.disabled = false; return fallo(error, "No se pudo cambiar el idioma."); }
  await registrar(c.id, "idioma cambiado", `${NOMBRE_IDIOMA[anterior]} → ${NOMBRE_IDIOMA[nuevo]}`);
  await recargarDetalle();
  const item = app.cotizaciones.find((x) => x.id === c.id);
  if (item) { item.idioma = nuevo; pintarTablero(); }
  avisar(`Idioma del cliente: ${NOMBRE_IDIOMA[nuevo]}.`);
}

// Prepago: se guarda solo al cambiar el monto (antes tenía su botón "Guardar monto")
$("detalleContenido").addEventListener("change", async (e) => {
  if (e.target.id !== "prepago" || !app.actual) return;
  const c = app.actual.cot;
  const monto = Math.max(0, parseFloat(e.target.value) || 0);
  if (monto === (Number(c.prepago_solicitado) || 0)) return;
  const { error } = await db.from("cotizaciones").update({ prepago_solicitado: monto }).eq("id", c.id);
  if (error) return fallo(error);
  await registrar(c.id, "prepago solicitado", dinero(monto));
  c.prepago_solicitado = monto;
  pintarTotales();
  avisar("Monto del prepago guardado.");
});

// ---------- Botones del detalle ----------
$("detalleContenido").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-accion]");
  if (!btn || btn.tagName === "SELECT") return;
  const c = app.actual.cot;
  const card = btn.closest(".actividad");

  switch (btn.dataset.accion) {
    case "cerrar":
      cerrarDetalle();
      break;

    case "imprimir":
      imprimirDetalle();
      break;

    case "atender":
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones").update({ estado: "proceso", colaborador_id: app.yo.id }).eq("id", c.id);
        if (error) return fallo(error);
        await registrar(c.id, "pasó a proceso", `Atendida por ${app.yo.nombre}`);
        await recargarDetalle(false);
        cargarTablero();
      });
      break;

    case "aplicar-tarifa": {
      // Servicio guardado antes: se le ponen los precios del Tarifario (agrega la fila del vehículo o servicio)
      const idx = Number(card.dataset.idx);
      const a = leerTarjeta(card);
      await cargarTarifas([a]);
      aplicarTarifa(a, a.tarifa_tipo === "cash" ? "cash" : "tc");
      a._pendiente = true;
      app.actual.actividades[idx] = a;
      repintarTarjeta(idx);
      pintarTotales();
      avisar("Precios del Tarifario aplicados. Revisa y presiona Guardar cambios.");
      break;
    }

    case "agregar-actividad":
      sincronizar();
      app.actual.actividades.push(nuevaActividad());
      pintarDetalle();
      document.querySelector(`.actividad[data-idx="${app.actual.actividades.length - 1}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      break;

    case "cargar-solicitud": {
      sincronizar();
      const acts = app.actual.actividades;
      const nuevas = app.actual.solicitudes.filter((s) =>
        !acts.some((a) => a.servicio_id === s.servicio_id && a.fecha === s.fecha));
      if (!nuevas.length) return avisar("Todo lo que pidió el cliente ya está en el itinerario.");
      const creadas = nuevas.map((s) => nuevaActividad(s.servicio_id, s.fecha));
      await cargarTarifas(creadas);
      creadas.forEach((a) => { aplicarTarifa(a, "tc"); acts.push(a); });
      acts.sort(ordenActividad);
      pintarDetalle();
      const sinTarifa = creadas.filter((a) => a.tarifa_tipo === "pendiente").length;
      avisar(`Se agregaron ${nuevas.length} actividades con la tarifa TC de su temporada.${sinTarifa ? ` ${sinTarifa} quedaron con tarifa pendiente.` : ""} Revisa horarios y precios, y presiona Guardar cambios.`);
      break;
    }

    case "quitar-cat": {
      const idx = Number(card.dataset.idx);
      const a = leerTarjeta(card);
      a.participantes = a.participantes.filter((p) => !(p.categoria_id === Number(btn.dataset.cat) && (p.opcion || "") === (btn.dataset.op || "")));
      a._pendiente = true;
      app.actual.actividades[idx] = a;
      repintarTarjeta(idx);
      pintarTotales();
      break;
    }

    case "abrir-cancelar-servicio":
      app.cancelandoServ = app.actual.actividades[Number(card.dataset.idx)]?.id || null;
      pintarDetalle();
      break;

    case "cerrar-cancelar-servicio":
      app.cancelandoServ = null;
      pintarDetalle();
      break;

    case "cancelar-servicio-ya": {
      const a = app.actual.actividades[Number(card.dataset.idx)];
      const motivo = $("csMotivo").value;
      const detalle = $("csDetalle").value.trim();
      if (motivo === "Otro" && !detalle) return avisar("Escribe el detalle del motivo.", "error");
      let cargo = null;
      if ($("csCobra").checked) {
        const monto = Number($("csMonto").value);
        if (!(monto > 0)) return avisar("Escribe el monto que cobra el proveedor.", "error");
        cargo = { monto, responsable: $("csResp").value, detalle: detalle || motivo };
      }
      const nombre = servicioPorId(a.servicio_id)?.nombre ?? "este servicio";
      if (!confirm(`¿Cancelar ${nombre} del ${fecha(a.fecha)}?${cargo ? `\n\nCargo de ${dinero(cargo.monto)} a ${nombrePerfil(cargo.responsable)}.` : ""}\n\nNo se puede deshacer.`)) return;
      await conBoton(btn, async () => {
        const { error } = await db.rpc("cancelar_servicio", { p_actividad: a.id, p_motivo: detalle ? `${motivo}: ${detalle}` : motivo, p_cargo: cargo });
        if (error) return fallo(error, "No se pudo cancelar el servicio.");
        app.cancelandoServ = null;
        await recargarDetalle(false);
        cargarTablero();
        avisar(`Servicio cancelado.${cargo ? " El cargo quedó en Entregas." : ""} Envía el aviso de cancelación al proveedor desde Solicitudes.`);
      });
      break;
    }

    case "reabrir-vencida":
      if (!confirm("¿Reabrir la cotización por 3 días más?\n\nAntes de enviarla de nuevo revisa precios, horarios y disponibilidad.")) return;
      await conBoton(btn, async () => {
        const { error } = await db.rpc("reabrir_vencida", { p_id: c.id });
        if (error) return fallo(error, "No se pudo reabrir.");
        await recargarDetalle(false);
        cargarTablero();
        avisar("Cotización reabierta: revisa todo antes de enviarla.");
      });
      break;

    case "eliminar-act": {
      sincronizar();
      const idx = Number(card.dataset.idx);
      const a = app.actual.actividades[idx];
      if (!confirm("¿Eliminar esta actividad del itinerario?")) return;
      if (a.id) {
        const { error } = await db.from("actividades").delete().eq("id", a.id);
        if (error) return fallo(error, "No se pudo eliminar.");
        if (a.codigo_reserva) {
          await registrar(app.actual.cot.id, "servicio eliminado",
            `${app.actual.cot.numero}-${a.codigo_reserva} (${servicioPorId(a.servicio_id)?.nombre ?? "actividad"})${a.voucher_habilitado ? "; su tiquete ya no aparece para el cliente" : ""}.`);
        }
      }
      app.actual.actividades.splice(idx, 1);
      if (typeof recargarSoloSolicitudes === "function") await recargarSoloSolicitudes();
      pintarDetalle();
      cargarTablero();
      break;
    }

    case "guardar-todo":
      await guardarTodo(btn);
      break;

    case "enviar":
      if (!(await guardarSiHayCambios())) return;
      if (!app.actual.actividades.some((a) => a.id)) return avisar("Agrega y guarda al menos una actividad.", "error");
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones")
          .update({ enviada_en: new Date().toISOString(), cambios_pendientes: false }).eq("id", c.id);
        if (error) return fallo(error);
        await registrar(c.id, "preparada para el cliente");
        await recargarDetalle(false);
        cargarTablero();
        avisar("Lista. Comparte el enlace por WhatsApp o correo.");
      });
      break;

    case "confirmar-reserva": {
      if (!(await guardarSiHayCambios())) return;
      const acts = app.actual.actividades;
      if (!acts.length) return avisar("La reserva no tiene actividades.", "error");
      const sinConfirmar = acts.filter((a) => !a.operador_confirmado);
      const nombres = sinConfirmar.map((a) => servicioPorId(a.servicio_id)?.nombre ?? "Actividad");
      const texto = sinConfirmar.length
        ? `Atención: ${sinConfirmar.length} servicio(s) todavía no están confirmados con el operador:\n\n${nombres.map((n) => "· " + n).join("\n")}\n\n¿Confirmar la reserva de todos modos? Quedará anotado en el historial.`
        : `¿Confirmar la reserva? Cada servicio recibirá su código de reserva.`;
      if (!confirm(texto)) return;
      const nota = sinConfirmar.length ? `Advertencia mostrada: ${sinConfirmar.length} servicio(s) sin confirmar con el operador (${nombres.join(", ")}); se confirmó de todos modos.` : null;
      await conBoton(btn, async () => {
        const { data, error } = await db.rpc("confirmar_reserva", { p_cotizacion: c.id, p_nota: nota });
        if (error) return fallo(error, "No se pudo confirmar la reserva.");
        await recargarDetalle(false);
        cargarTablero();
        avisar(`Reserva confirmada: ${data?.codigos ?? 0} código(s) de reserva generados.`);
      });
      break;
    }

    case "guardar-tiquetes": {
      const marcadas = [...document.querySelectorAll("#secTiquetes [data-voucher]")]
        .filter((el) => el.dataset.voucher).map((el) => ({ id: el.dataset.voucher, on: btn.dataset.todos ? !el.disabled || el.checked : el.checked }));
      if (!(await guardarSiHayCambios())) return;
      const cambios = marcadas
        .map((x) => ({ a: app.actual.actividades.find((y) => String(y.id) === x.id), on: x.on }))
        .filter((x) => x.a && x.a.voucher_habilitado !== x.on);
      if (!cambios.length) return avisar("No hay cambios en los tiquetes.");
      const nuevos = cambios.filter((x) => x.on);
      const conSaldo = nuevos.filter((x) => saldoServicio(x.a) > 0.005);
      const saldo = Math.round(conSaldo.reduce((s, x) => s + saldoServicio(x.a), 0) * 100) / 100;
      const detalleSaldo = conSaldo.map((x) => `${servicioPorId(x.a.servicio_id)?.nombre ?? ""}: ${dinero(saldoServicio(x.a))} (${textoFormaPago(x.a)})`);
      if (conSaldo.length && !confirm(
        `Atención: ${conSaldo.length === 1 ? "este servicio tiene" : "estos servicios tienen"} saldo pendiente:\n\n${detalleSaldo.map((t) => "· " + t).join("\n")}\n\nHabilitar tiquetes con saldo pendiente puede causar un inconveniente operativo (por ejemplo, que el cliente se presente sin haber pagado). Quedará anotado en el historial.\n\n¿Habilitar de todos modos?`)) return;
      const codigo = (a) => `${c.numero}-${a.codigo_reserva}`;
      await conBoton(btn, async () => {
        const ahora = new Date().toISOString();
        for (const { a, on } of cambios) {
          const { error } = await db.from("actividades")
            .update({ voucher_habilitado: on, voucher_habilitado_en: on ? ahora : null }).eq("id", a.id);
          if (error) return fallo(error, "No se pudieron guardar los tiquetes.");
        }
        const quitados = cambios.filter((x) => !x.on);
        if (nuevos.length) {
          await registrar(c.id, "tiquetes habilitados", nuevos.map((x) => codigo(x.a)).join(", ") +
            (saldo > 0 ? `. Advertencia mostrada: saldo pendiente de ${dinero(saldo)} (${detalleSaldo.join("; ")}); se habilitó de todos modos.` : "."));
        }
        if (quitados.length) await registrar(c.id, "tiquetes ocultados", quitados.map((x) => codigo(x.a)).join(", ") + ".");
        await recargarDetalle(false);
        avisar("Tiquetes guardados.");
      });
      break;
    }

    case "copiar-enlace":
      try {
        await navigator.clipboard.writeText(enlaceCliente(c));
        avisar("Enlace copiado.");
      } catch {
        avisar("No se pudo copiar automáticamente. Selecciona el enlace y cópialo.", "error");
      }
      break;

    case "confirmar-cliente":
      if (!(await guardarSiHayCambios())) return;
      if (!app.actual.actividades.length) return avisar("La cotización no tiene actividades.", "error");
      if (app.actual.actividades.some(transportePendiente)) {
        return avisar("Falta la respuesta del cliente sobre el transporte en alguna actividad. Anótala en la sección Transporte y guarda.", "error");
      }
      if (!confirm("¿Confirmar esta cotización en nombre del cliente? Pasará a Reserva y su enlace quedará activo.")) return;
      await conBoton(btn, async () => {
        // El enlace del cliente queda activo de una vez (antes había que tocar "Activar enlace" después)
        const ahora = new Date().toISOString();
        const { error } = await db.from("cotizaciones")
          .update({ estado: "reserva", confirmada_en: ahora, ...(c.enviada_en ? {} : { enviada_en: ahora }) }).eq("id", c.id);
        if (error) return fallo(error);
        await registrar(c.id, "confirmada", `Confirmada por ${app.yo.nombre} en nombre del cliente${c.enviada_en ? "" : " · enlace del cliente activado"}`);
        await recargarDetalle(false);
        cargarTablero();
      });
      break;

    case "revisado":
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones").update({ cambios_pendientes: false }).eq("id", c.id);
        if (error) return fallo(error);
        await recargarDetalle();
        cargarTablero();
      });
      break;

    case "cobrar": {
      const cobroDatos = {};
      const cajaE = document.querySelector('#secPagos [data-caja="cash"]');
      const cajaT = document.querySelector('#secPagos [data-caja="tc"]');
      const ids = (tipo) => [...document.querySelectorAll(`[data-cobro-act="${tipo}"]:checked`)].map((x) => Number(x.value));
      if (cajaE) {
        const usd = parseFloat(cajaE.querySelector('[data-cb="usd"]').value) || 0;
        const crc = parseFloat(cajaE.querySelector('[data-cb="crc"]').value) || 0;
        if (usd > 0 || crc > 0) {
          if (!ids("cash").length) return avisar("Marca los servicios que se pagan en efectivo.", "error");
          cobroDatos.efectivo = { actividades: ids("cash"), usd, crc, vuelto_moneda: cajaE.querySelector("[data-cb-vm].on")?.dataset.cbVm || "USD" };
        }
      }
      if (cajaT) {
        const ref = cajaT.querySelector('[data-cb="ref"]').value.trim();
        if (ref) {
          if (!ids("tc").length) return avisar("Marca los servicios que se pagan con tarjeta.", "error");
          cobroDatos.tarjeta = { actividades: ids("tc"), metodo: cajaT.querySelector("[data-cb-met].on")?.dataset.cbMet || "Tarjeta", referencia: ref };
        }
      }
      if (!cobroDatos.efectivo && !cobroDatos.tarjeta) {
        return avisar(cajaE && cajaT ? "Escribe lo que recibe en efectivo y/o el n.º de autorización de la tarjeta."
          : cajaE ? "Escribe cuánto recibe en dólares o en colones." : "Escribe el número de autorización o de comprobante.", "error");
      }
      if (!(await guardarSiHayCambios())) return;
      await conBoton(btn, async () => {
        const { data, error } = await db.rpc("registrar_cobro", { p_cotizacion: c.id, p_cobro: cobroDatos });
        if (error) return fallo(error, "No se pudo registrar el pago.");
        cobro.cash = null; cobro.tc = null;
        await recargarDetalle();
        cargarTablero();
        const e = data?.detalle?.efectivo;
        const vuelto = e && Number(e.vuelto) ? ` Vuelto: ${e.vuelto_moneda === "CRC" ? montoCRC(e.vuelto) : dinero(e.vuelto)}.` : "";
        avisar(`Pago registrado · recibo ${data.numero} por ${dinero(data.total)}.${vuelto}`);
        document.querySelector("#secPagos .cb-recibos")?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      break;
    }

    case "abrir-caja":
      if (typeof abrirVentanaCaja === "function") abrirVentanaCaja();
      break;

    case "sin-pago": {
      if (!$("cbResponsable")?.checked) return avisar("Marca la casilla: quedas como responsable si el proveedor cobra el servicio.", "error");
      await conBoton(btn, async () => {
        const { error } = await db.rpc("reservar_sin_pago", { p_cotizacion: c.id });
        if (error) return fallo(error, "No se pudo registrar.");
        await recargarDetalle();
        cargarTablero();
        avisar("Reserva sin pago: quedaste como responsable (anotado en la bitácora).");
      });
      break;
    }

    case "anular-pago": {
      const motivo = prompt("Anular el pago (su recibo completo queda ANULADO y el monto deja de contar en el saldo).\n\nMotivo de la anulación:")?.trim();
      if (!motivo) return;
      await conBoton(btn, async () => {
        const { data, error } = await db.rpc("anular_pago", { p_pago: Number(btn.dataset.id), p_motivo: motivo });
        if (error) return fallo(error, "No se pudo anular.");
        await recargarDetalle();
        cargarTablero();
        avisar(data?.recibo ? `Recibo ${data.recibo} anulado.` : "Pago anulado.");
      });
      break;
    }

    case "recibo-imprimir":
    case "recibo-whatsapp":
    case "recibo-correo": {
      const r = (app.actual.recibos || []).find((x) => x.id === Number(btn.dataset.id));
      if (!r) return;
      if (btn.dataset.accion === "recibo-imprimir") return imprimirRecibo(r);
      const texto = textoReciboCliente(r);
      if (btn.dataset.accion === "recibo-whatsapp") {
        window.open(`https://wa.me/${c.telefono.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
        await registrar(c.id, "recibo enviado", `${r.numero} por WhatsApp`);
        return;
      }
      await conBoton(btn, async () => {
        const { data, error } = await db.functions.invoke("correo", { body: {
          accion: "enviar", tipo: "mensaje", cotizacion_id: c.id, asunto: `Recibo de pago ${r.numero} · ${c.numero} | The House of Tours`,
          texto, enlace: c.enviada_en ? enlaceCliente(c) : "" } });
        if (error || data?.error) return avisar(data?.error || "No se pudo enviar el correo.", "error");
        await registrar(c.id, "recibo enviado", `${r.numero} por correo a ${c.correo}`);
        avisar(`Recibo enviado a ${c.correo}.`);
      });
      break;
    }

    case "activar-enlace":
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones").update({ enviada_en: new Date().toISOString() }).eq("id", c.id);
        if (error) return fallo(error);
        await registrar(c.id, "enlace del cliente activado");
        await recargarDetalle();
        avisar("Enlace activado. Ya puedes compartirlo con el cliente.");
      });
      break;

    case "copiar-mensaje": {
      const texto = mensajes(c).res(c, enlaceCliente(c), app.yo.nombre);
      try {
        await navigator.clipboard.writeText(texto);
        avisar("Mensaje copiado. Pégalo en un correo nuevo de Outlook con Ctrl + V.");
      } catch {
        avisar("No se pudo copiar automáticamente. Usa Copiar enlace.", "error");
      }
      break;
    }

    case "cancelar": {
      const motivo = $("motivoCancelacion").value;
      const detalle = $("detalleCancelacion").value.trim();
      if (hayPendientes() && !confirm("Hay cambios sin guardar en el itinerario y se perderán. ¿Continuar?")) return;
      const que = c.estado === "reserva" ? "esta reserva" : "esta cotización";
      if (!confirm(`¿Cancelar ${que}? Motivo: ${motivo}.`)) return;
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones")
          .update({ estado: "cancelado", motivo_cancelacion: detalle ? `${motivo}: ${detalle}` : motivo })
          .eq("id", c.id);
        if (error) return fallo(error, "No se pudo cancelar.");
        await recargarDetalle(false);
        cargarTablero();
        avisar("Cancelada. Puedes verla marcando \"Ver canceladas\" en el tablero.");
      });
      break;
    }

    case "reactivar": {
      const destino = c.estado_previo || "cotizacion";
      if (!confirm(`¿Reactivar y devolver a ${NOMBRE_ESTADO[destino]}?`)) return;
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones").update({ estado: destino }).eq("id", c.id);
        if (error) return fallo(error, "No se pudo reactivar.");
        await recargarDetalle(false);
        cargarTablero();
        avisar("Reactivada.");
      });
      break;
    }

    case "reabrir":
      if (!confirm("¿Reabrir esta reserva? Volverá a la columna Reserva.")) return;
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones").update({ estado: "reserva" }).eq("id", c.id);
        if (error) return fallo(error, "No se pudo reabrir.");
        await recargarDetalle(false);
        cargarTablero();
      });
      break;

    case "editar-cliente":
      sincronizar();
      app.editandoCliente = true;
      pintarDetalle();
      break;

    case "cancelar-cliente":
      sincronizar();
      app.editandoCliente = false;
      pintarDetalle();
      break;

    case "guardar-cliente": {
      const prop = $("cliPropiedad").value;
      const datos = {
        nombre: $("cliNombre").value.trim(),
        apellido: $("cliApellido").value.trim(),
        correo: $("cliCorreo").value.trim().toLowerCase(),
        telefono: $("cliTelefono").value.trim(),
        fecha_inicio: $("cliInicio").value,
        fecha_fin: $("cliFin").value,
        propiedad_id: prop === "otro" ? null : Number(prop),
        propiedad_otro: prop === "otro" ? $("cliOtro").value.trim() : null,
        adultos: Math.max(1, parseInt($("cliAdultos").value, 10) || 1),
        ninos: Math.max(0, parseInt($("cliNinos").value, 10) || 0),
        menores: Math.max(0, parseInt($("cliMenores").value, 10) || 0)
      };
      if (!datos.nombre || !datos.apellido || (!datos.telefono && !datos.correo) || (!datos.correo && (c.origen || "web") === "web")) {
        return avisar((c.origen || "web") === "web"
          ? "Nombre, apellido, correo y teléfono son obligatorios."
          : "Nombre, apellido y el teléfono o el correo (al menos uno) son obligatorios.", "error");
      }
      if (datos.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.correo)) return avisar("El correo no es válido.", "error");
      if (!datos.fecha_inicio || !datos.fecha_fin || datos.fecha_fin < datos.fecha_inicio) {
        return avisar("Revisa las fechas del viaje.", "error");
      }
      if (prop === "otro" && !datos.propiedad_otro) return avisar("Escribe el lugar de hospedaje.", "error");

      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones").update(datos).eq("id", c.id);
        if (error) return fallo(error);
        await registrar(c.id, "datos del cliente modificados");
        app.editandoCliente = false;
        await recargarDetalle();
        cargarTablero();
        avisar("Datos del cliente guardados.");
      });
      break;
    }

    case "guardar-notas":
      await conBoton(btn, async () => {
        const { error } = await db.from("cotizaciones").update({ notas: $("notasInternas").value.trim() || null }).eq("id", c.id);
        if (error) return fallo(error);
        await recargarDetalle();
        avisar("Notas guardadas.");
      });
      break;
  }
});

// =====================================================
// IMPRESIÓN (TAMAÑO CARTA)
// =====================================================
function imprimirDetalle() {
  sincronizar();
  const { cot: c, actividades, pagos, solicitudes } = app.actual;
  const acts = [...actividades].sort(ordenActividad);
  const total = acts.reduce((s, a) => s + subtotal(a), 0);
  const pagado = pagos.reduce((s, p) => s + Number(p.monto), 0);
  const esReserva = c.estado === "reserva" || c.estado === "finalizado";

  let cuerpo;
  if (acts.length) {
    cuerpo = tablaItinerario(acts) + `
      <div class="imp-totales">
        <p><span>Total</span><strong>${dinero(total)}</strong></p>
        ${esReserva ? `
          <p><span>Prepago solicitado</span><span>${dinero(c.prepago_solicitado)}</span></p>
          <p><span>Pagado</span><span>${dinero(pagado)}</span></p>
          <p><span>Balance</span><strong>${dinero(total - pagado)}</strong></p>` : ""}
      </div>`;
  } else {
    const porDia = {};
    solicitudes.forEach((s) => (porDia[s.fecha] ||= []).push(servicioPorId(s.servicio_id)?.nombre ?? ""));
    cuerpo = `<h3>Servicios solicitados</h3>` + Object.keys(porDia).sort().map((f) =>
      `<p><strong>${escapar(fechaLarga(f))}:</strong> ${porDia[f].map(escapar).join(", ")}</p>`).join("");
  }

  $("impresion").innerHTML = `
    <div class="imp-cabeza">
      <p class="imp-marca">The House of Tours</p>
      <p class="imp-titulo">${c.estado === "cancelado" ? "Cotización cancelada" : esReserva ? "Reserva" : "Cotización"} ${c.numero}</p>
    </div>
    <dl class="imp-datos">
      <div><dt>Cliente</dt><dd>${escapar(nombreCompleto(c))}</dd></div>
      <div><dt>Correo</dt><dd>${escapar(c.correo)}</dd></div>
      <div><dt>Teléfono</dt><dd>${escapar(c.telefono)}</dd></div>
      <div><dt>Propiedad</dt><dd>${escapar(nombrePropiedad(c))}</dd></div>
      <div><dt>Fechas</dt><dd>${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin, { day: "numeric", month: "short", year: "numeric" })}</dd></div>
      <div><dt>Personas</dt><dd>${personas(c)}</dd></div>
    </dl>
    ${cuerpo}
    <p class="imp-pie">Impreso el ${fechaHora(new Date())} por ${escapar(app.yo.nombre)}</p>`;

  document.body.classList.add("imprimiendo");
  window.print();
}
window.addEventListener("afterprint", () => document.body.classList.remove("imprimiendo"));

// =====================================================
// ARRANQUE
// =====================================================
db.auth.onAuthStateChange((evento) => {
  if (evento === "SIGNED_OUT") mostrarLogin();
});

(async () => {
  const { data } = await db.auth.getSession();
  if (data.session) await entrar();
  else mostrarLogin();
})();

// =====================================================
// RECIBO DE PAGO (comprobante, no es factura electrónica)
// =====================================================
let empresaDatos = null;
async function cargarEmpresa() {
  if (empresaDatos) return empresaDatos;
  const { data } = await db.from("empresa").select("*").eq("id", 1).maybeSingle();
  empresaDatos = data || {};
  return empresaDatos;
}

function lineasRecibo(r) {
  const d = r.detalle || {};
  const ids = [...(d.efectivo?.actividades || []), ...(d.tarjeta?.actividades || [])].map(Number);
  return app.actual.actividades.filter((a) => ids.includes(a.id)).sort(ordenActividad)
    .map((a) => ({ a, forma: (d.efectivo?.actividades || []).map(Number).includes(a.id) ? "Efectivo" : d.tarjeta?.metodo }));
}

function textoReciboCliente(r) {
  const c = app.actual.cot;
  const lineas = lineasRecibo(r).map(({ a }) => `- ${nombreServ(a)} · ${fecha(a.fecha, { day: "numeric", month: "short", year: "numeric" })}${a.codigo_reserva ? ` · ${c.numero}-${a.codigo_reserva}` : ""}`);
  return [
    `Recibo de pago / Payment receipt ${r.numero}`,
    `The House of Tours · Reserva ${c.numero}`,
    `Cliente: ${c.nombre} ${c.apellido}`,
    `Fecha: ${fechaHora(r.creado_en)}`,
    "", ...lineas, "",
    textoRecibo(r),
    `Total pagado / Total paid: ${dinero(r.total_usd)}`,
    `Saldo pendiente / Balance due: ${dinero(r.detalle?.saldo_despues ?? saldoActual())}`,
    "", "Comprobante de pago, no es factura electrónica.",
    c.enviada_en ? `Su reserva / Your booking: ${enlaceCliente(c)}` : ""
  ].filter((x, i, arr) => x !== "" || (arr[i - 1] !== "")).join("\n");
}

async function imprimirRecibo(r) {
  const emp = await cargarEmpresa();
  const c = app.actual.cot;
  const v = window.open("", "_blank");
  if (!v) return avisar("El navegador bloqueó la ventana. Permite las ventanas emergentes para imprimir.", "error");
  const filas = lineasRecibo(r).map(({ a, forma }) => `<tr><td>${escapar(nombreServ(a))}<br><small>${fecha(a.fecha, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}${a.codigo_reserva ? ` · ${escapar(c.numero)}-${escapar(a.codigo_reserva)}` : ""}</small></td><td>${escapar(forma || "")}</td><td class="n">${dinero(subtotal(a))}</td></tr>`).join("");
  const pie = [emp.nombre_legal, emp.cedula && `Céd. ${emp.cedula}`, emp.direccion, emp.movil, emp.correo].filter(Boolean).map(escapar).join(" · ");
  v.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapar(r.numero)}</title>
    <style>body{font-family:Arial,sans-serif;color:#1d2a24;font-size:12px;margin:24px}h1{font-size:16px;margin:0}table{width:100%;border-collapse:collapse;margin:10px 0}
    td,th{padding:5px 6px;border-bottom:1px solid #ddd;text-align:left}.n{text-align:right}.cab{display:flex;justify-content:space-between;border-bottom:2px solid #2f6e4f;padding-bottom:8px;margin-bottom:10px}
    .anulado{color:#b3261e;font-weight:bold;font-size:18px;border:2px solid #b3261e;display:inline-block;padding:2px 10px;transform:rotate(-4deg)}small{color:#555}@page{size:letter;margin:14mm}</style></head><body>
    <div class="cab"><div><h1>${escapar(emp.nombre_legal || "The House of Tours")}</h1><small>${pie}</small></div>
      <div style="text-align:right"><small>RECIBO DE PAGO / PAYMENT RECEIPT</small><h1>${escapar(r.numero)}</h1><small>${fechaHora(r.creado_en)}</small></div></div>
    ${r.anulado_en ? `<p class="anulado">ANULADO</p><p><small>${escapar(r.anulado_motivo || "")}</small></p>` : ""}
    <p><strong>Cliente:</strong> ${escapar(c.nombre)} ${escapar(c.apellido)} · <strong>Reserva:</strong> ${escapar(c.numero)}</p>
    <table><thead><tr><th>Servicio</th><th>Forma de pago</th><th class="n">Monto</th></tr></thead><tbody>${filas}</tbody></table>
    <p>${escapar(textoRecibo(r))}</p>
    <p style="font-size:14px"><strong>Total pagado: ${dinero(r.total_usd)}</strong> · Saldo pendiente: ${dinero(r.detalle?.saldo_despues ?? 0)}</p>
    <p><small>Cobró: ${escapar(nombrePerfil(r.cobrado_por) || "")} · Comprobante de pago, no es factura electrónica.</small></p>
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  v.document.close();
}

// Caja de cobro: marcar servicios, montos en vivo, vuelto y método
$("detalleContenido").addEventListener("input", (e) => {
  if (e.target.closest?.('#secPagos [data-caja="cash"]') && e.target.dataset.cb) { e.stopImmediatePropagation(); refrescarCobro(); }
}, true);
$("detalleContenido").addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset?.cb) { e.stopImmediatePropagation(); return; }
  if (!t.dataset?.cobroAct) return;
  e.stopImmediatePropagation();
  const tipo = t.dataset.cobroAct;
  if (!cobro[tipo]) cobro[tipo] = new Set();
  if (t.checked) cobro[tipo].add(Number(t.value)); else cobro[tipo].delete(Number(t.value));
  const caja = t.closest(".cb-caja");
  const acts = serviciosPorCobrar(tipo);
  const due = Math.round(acts.filter((a) => cobro[tipo].has(a.id)).reduce((s, a) => s + saldoServicio(a), 0) * 100) / 100;
  caja.dataset.due = due;
  caja.querySelector('[data-cb="due"]').textContent = dinero(due);
  refrescarCobro();
}, true);
$("detalleContenido").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cb-vm], [data-cb-met]");
  if (!b) return;
  b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  refrescarCobro();
});
document.addEventListener("detalle-abierto", () => { cobro.cash = null; cobro.tc = null; });
