// =====================================================
// PÁGINA DEL PROVEEDOR CON VARIOS SERVICIOS (?g=token)
// Un solo enlace por proveedor y reserva: cada servicio conserva su número P y se responde por separado,
// o todos juntos con "Confirmar todos". Usa las funciones de proveedor.js (htmlContenido, fechaLarga…).
// =====================================================
const grupoToken = params.get("g");
let grupo = null;
let grupoMsg = null;
const notaAbierta = {};   // codigo → "revisar" | "sin_disponibilidad"

const ESTADO_G = {
  enviada: ["Por responder", ""], confirmada: ["Confirmado", "ok"], revisar: ["Revisar", "alerta"],
  sin_disponibilidad: ["Sin disponibilidad", "alerta"], cancelada: ["Cancelado", "alerta"], borrador: ["Sin enviar", ""]
};

async function cargarGrupo() {
  const { data, error } = await db.rpc("ver_grupo_solicitudes", { p_token: grupoToken });
  if (error || !data) return fallar("No encontramos esta solicitud. Revise el enlace o comuníquese con The House of Tours.");
  grupo = data;
  pintarGrupo();
}

function pintarGrupo() {
  const e = grupo.empresa || {};
  const lista = grupo.solicitudes || [];
  const pendientes = lista.filter((s) => s.estado === "enviada");
  const titular = lista[0]?.contenido?.titular || "";
  const pie = [e.nombre_legal, e.cedula && `Céd. ${e.cedula}`, e.direccion, e.movil, e.correo].filter(Boolean).map(escapar).join(" · ");
  const tarjeta = (s) => {
    const [txt, cls] = ESTADO_G[s.estado] || [s.estado, ""];
    const enlace = `proveedor.html?p=${encodeURIComponent(s.codigo)}&t=${s.token}${vistaPrevia ? "&vista=1" : ""}`;
    const nota = notaAbierta[s.codigo];
    return `
      <div class="grp-serv">
        <div class="grp-cab"><strong>${escapar(s.codigo)}${s.version > 1 ? ` · versión ${s.version}` : ""} · ${escapar(s.contenido?.servicio || "")}</strong>
          <span class="grp-chip ${cls}">${txt}${s.codigo_cliente ? " · " + escapar(s.codigo_cliente) : ""}</span></div>
        ${s.aviso === "modificacion" ? `<p class="banner alerta"><strong>MODIFICACIÓN</strong>Hubo cambios: por favor confirme de nuevo.</p>` : ""}
        ${htmlContenido(s.contenido || {})}
        ${s.respuesta_nombre && s.estado !== "enviada" ? `<p class="ayuda">Respondió: ${escapar(s.respuesta_nombre)}${s.respuesta_en ? " · " + escapar(fechaHora(s.respuesta_en)) : ""}</p>` : ""}
        ${s.estado === "enviada" ? `
          <div class="grp-botones">
            <button type="button" class="si" data-g="confirmar" data-c="${escapar(s.codigo)}">Confirmar</button>
            <button type="button" data-g="abrir-revisar" data-c="${escapar(s.codigo)}">Revisar</button>
            <button type="button" data-g="abrir-sin" data-c="${escapar(s.codigo)}">Sin disponibilidad</button>
          </div>
          ${nota ? `<div class="campos" style="margin-top:10px">
            <label>${nota === "revisar" ? "¿Qué hay que revisar? *" : "Nota (opcional)"}<input data-gnota="${escapar(s.codigo)}"></label>
            <div class="grp-botones"><button type="button" class="si" data-g="enviar-nota" data-c="${escapar(s.codigo)}">Enviar: ${nota === "revisar" ? "Revisar" : "Sin disponibilidad"}</button></div></div>` : ""}` : ""}
        <p class="ayuda"><a href="${enlace}">Ver detalle, mensajes y respuestas de ${escapar(s.codigo)}</a></p>
      </div>`;
  };
  $("contenido").innerHTML = `
    ${vistaPrevia ? `<p class="vista-previa">Vista previa para el agente: así verá el proveedor esta página. Los botones no envían nada.</p>` : ""}
    <div class="caja">
      <div class="sol-cab">
        <div>${e.logo ? `<img class="sol-logo" src="${escapar(e.logo)}" alt="${escapar(e.nombre_legal || "The House of Tours")}">` : `<span class="sol-marca">The House of Tours</span>`}</div>
        <div class="sol-num"><p>Solicitud de servicios</p><strong>${lista.length} ${lista.length === 1 ? "servicio" : "servicios"}</strong><p>${escapar(grupo.operador || "")}</p></div>
      </div>
      <p class="ayuda">Titular: <strong>${escapar(titular)}</strong>. Responda cada servicio por separado o todos juntos.</p>
      <div class="campos"><label>Su nombre (quien responde) *<input id="gNombre" autocomplete="name"></label></div>
      ${grupoMsg ? `<p class="${grupoMsg.tipo}">${escapar(grupoMsg.texto)}</p>` : ""}
      ${pendientes.length > 1 ? `<div class="grp-botones"><button type="button" class="si" data-g="todos">Confirmar todos los pendientes (${pendientes.length})</button></div>` : ""}
      ${lista.map(tarjeta).join("") || `<p class="ayuda">No hay servicios en esta solicitud.</p>`}
    </div>
    ${pie ? `<p class="pie">${pie}</p>` : ""}`;
  $("cargando").hidden = true;
  $("contenido").hidden = false;
}

async function responderServicio(s, respuesta, nombre, nota = "") {
  const { data, error } = await db.functions.invoke("correo", { body: { accion: "proveedor_responder", codigo: s.codigo, token: s.token, respuesta, nombre, numero: "", nota, enlace_base: location.href } });
  if (error || data?.error) {
    let m = data?.error;
    try { m ||= (await error.context.json())?.error; } catch { /* sin detalle */ }
    throw new Error(m || "No pudimos enviar. Intente de nuevo.");
  }
}

if (grupoToken) {
  $("contenido").addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-g]");
    if (!b || !grupo) return;
    const accion = b.dataset.g;
    const s = (grupo.solicitudes || []).find((x) => x.codigo === b.dataset.c);
    if (accion === "abrir-revisar" || accion === "abrir-sin") { notaAbierta[s.codigo] = accion === "abrir-revisar" ? "revisar" : "sin_disponibilidad"; return pintarGrupo(); }
    if (vistaPrevia) { alert("Esto es una vista previa: el botón no envía nada."); return; }
    const nombreEl = $("gNombre");
    const nombre = nombreEl.value.trim();
    if (!nombre) { grupoMsg = { texto: "Escriba su nombre arriba.", tipo: "error-texto" }; pintarGrupo(); $("gNombre").focus(); return; }
    const lista = accion === "todos" ? grupo.solicitudes.filter((x) => x.estado === "enviada") : [s];
    let respuesta = "confirmar", nota = "";
    if (accion === "enviar-nota") {
      respuesta = notaAbierta[s.codigo];
      nota = document.querySelector(`[data-gnota="${CSS.escape(s.codigo)}"]`)?.value.trim() || "";
      if (respuesta === "revisar" && !nota) { grupoMsg = { texto: "Escriba qué hay que revisar.", tipo: "error-texto" }; return pintarGrupo(); }
    }
    b.disabled = true; b.textContent = "Enviando…";
    try {
      for (const x of lista) await responderServicio(x, respuesta, nombre, nota);
      lista.forEach((x) => delete notaAbierta[x.codigo]);
      grupoMsg = { texto: lista.length > 1 ? `Gracias: ${lista.length} servicios confirmados.` : "Respuesta recibida. Gracias.", tipo: "ayuda" };
      await cargarGrupo();
      $("gNombre").value = nombre;
    } catch (e) {
      grupoMsg = { texto: e.message, tipo: "error-texto" };
      pintarGrupo();
      $("gNombre").value = nombre;
    }
  });
  cargarGrupo();
}
