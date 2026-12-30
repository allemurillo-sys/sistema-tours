// =====================================================
// SECCIÓN MANTENIMIENTO: cuenta, usuarios, autorizaciones, propiedades y reportes
// (usa las utilidades y datos de panel.js)
// =====================================================

const mant = { pestana: "cuenta", usuarios: [], permisos: [], catalogo: [], excepciones: [], rolSel: "operaciones", editando: null, reporte: null, mensaje: "", empresa: null };

// Roles del sistema unificado (Tours + Ama de llaves)
const ROLES = ["mucama", "supervisora", "ama_llaves", "operaciones", "administrador"];
const NOMBRE_ROL = { mucama: "Mucama", supervisora: "Supervisora", ama_llaves: "Ama de llaves", operaciones: "Operaciones", administrador: "Administrador" };
const DESC_ROL = {
  mucama: "Ama de llaves · acceso más limitado",
  supervisora: "Ama de llaves",
  ama_llaves: "Jefatura de Ama de llaves",
  operaciones: "Tours y Ama de llaves",
  administrador: "Todo el sistema"
};
const ROL_HV = (r) => ["mucama", "supervisora", "ama_llaves"].includes(r);
const MODULOS = [
  { id: "tours", nombre: "Tours" },
  { id: "ama_llaves", nombre: "Ama de llaves" },
  { id: "equipo", nombre: "Equipo" },
  { id: "configuracion", nombre: "Configuración" }
];
const TIPOS_PERMISO = { permiso: "Qué puede hacer", destino: "A quién puede dirigir reportes", aviso: "Avisos que recibe" };

const esAdmin = () => app.yo?.rol === "administrador";
const pestanaPermitida = (p) =>
  p === "cuenta" || p === "propiedades" || ((p === "usuarios" || p === "autorizaciones" || p === "empresa" || p === "correo" || p === "pantallas") && esAdmin()) || (p === "reportes" && puede("ver_reportes"));

document.addEventListener("vista-abierta", (e) => { if (e.detail === "mantenimiento") abrirMantenimiento(); });
document.addEventListener("datos-actualizados", () => { if (!$("vistaMantenimiento").hidden) abrirMantenimiento(); });

document.querySelectorAll(".pestana[data-mant]").forEach((b) => b.addEventListener("click", () => {
  mant.pestana = b.dataset.mant;
  mant.editando = null;
  abrirMantenimiento();
}));

async function abrirMantenimiento() {
  document.querySelectorAll(".pestana[data-mant]").forEach((b) => {
    b.hidden = !pestanaPermitida(b.dataset.mant);
    const activa = b.dataset.mant === mant.pestana;
    b.classList.toggle("activa", activa);
    b.setAttribute("aria-selected", activa);
  });
  if (!pestanaPermitida(mant.pestana)) mant.pestana = "cuenta";

  if (mant.pestana === "usuarios" || mant.pestana === "autorizaciones") await Promise.all([cargarUsuarios(), cargarPermisos()]);
  if (mant.pestana === "empresa") await cargarEmpresa();
  if (mant.pestana === "correo") mant.correo = await correoEstado(true);
  if (mant.pestana === "pantallas") await cargarPantallas();   // pizarra.js
  pintarMantenimiento();
}

function pintarMantenimiento() {
  document.querySelectorAll(".pestana[data-mant]").forEach((b) => b.classList.toggle("activa", b.dataset.mant === mant.pestana));
  const html = {
    cuenta: htmlCuenta,
    usuarios: () => (mant.editando ? htmlFormUsuario(mant.editando) : htmlUsuarios()),
    autorizaciones: htmlAutorizaciones,
    empresa: htmlEmpresa,
    correo: htmlCorreoConfig,
    propiedades: () => htmlPropiedades(puede("editar_catalogo")),
    pantallas: () => htmlPantallas(),
    reportes: htmlReportes
  }[mant.pestana]();
  $("mantContenido").innerHTML = html;
  $("mantContenido").querySelector("[autofocus]")?.focus();
}

// Llama a la función de Supabase que crea usuarios y cambia claves
async function llamarFuncion(cuerpo) {
  const { data, error } = await db.functions.invoke("gestionar-usuarios", { body: cuerpo });
  if (error) {
    let mensaje = "No se pudo completar la acción. Revisa que la función gestionar-usuarios esté publicada en Supabase.";
    try {
      const j = await error.context.json();
      if (j?.error) mensaje = j.error;
    } catch { /* sin detalle */ }
    throw new Error(mensaje);
  }
  return data;
}

function claveAleatoria() {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(12));
  return [...bytes].map((n) => letras[n % letras.length]).join("");
}

// ---------------------------------------------------------
// MI CUENTA
// ---------------------------------------------------------
function htmlCuenta() {
  return `
    <div class="det-seccion sin-margen">
      <h3>Mi cuenta</h3>
      <dl class="datos-cliente">
        <div><dt>Nombre</dt><dd>${escapar(app.yo.nombre)}</dd></div>
        <div><dt>Correo</dt><dd>${escapar(app.yo.correo ?? "")}</dd></div>
        <div><dt>Tipo de usuario</dt><dd>${NOMBRE_ROL[app.yo.rol] ?? app.yo.rol}</dd></div>
      </dl>
    </div>
    <div class="det-seccion sin-margen">
      <h3>Cambiar mi clave</h3>
      <div class="fila">
        <label>Clave nueva <input id="miClave" type="password" autocomplete="new-password" minlength="8"></label>
        <label>Repite la clave nueva <input id="miClave2" type="password" autocomplete="new-password" minlength="8"></label>
      </div>
      <p class="nota">Mínimo 8 caracteres. Usa una clave que no uses en otros sitios.</p>
      <div class="sec-botones"><button type="button" class="btn primario" data-mant-accion="mi-clave">Guardar clave</button></div>
    </div>`;
}

// ---------------------------------------------------------
// DATOS DE LA EMPRESA (aparecen en los tiquetes del cliente)
// ---------------------------------------------------------
const CAMPOS_EMPRESA = [
  ["nombre_legal", "Nombre legal", "Ej.: The House of Tours S.A."],
  ["cedula", "Cédula física o jurídica", "Ej.: 3-101-000000"],
  ["direccion", "Dirección física", "Provincia, cantón, distrito y señas"],
  ["movil", "Móvil de contacto", "Ej.: +506 8888 8888"],
  ["correo", "Correo", "Ej.: reservas@ejemplo.com"]
];

async function cargarEmpresa() {
  const { data, error } = await db.from("empresa").select("*").eq("id", 1).maybeSingle();
  if (error) return fallo(error, "No se pudieron cargar los datos de la empresa.");
  mant.empresa = data || { id: 1 };
}

function htmlEmpresa() {
  const e = mant.empresa || {};
  return `
    <div class="det-seccion sin-margen">
      <h3>Datos de la empresa</h3>
      <p class="nota">Se muestran en el encabezado y el pie de cada tiquete ("Mis vouchers") que ve el cliente. Se configuran una sola vez.</p>
      <div class="fila">
        ${CAMPOS_EMPRESA.map(([k, nombre, ej]) => `
          <label>${nombre} <input data-empresa="${k}" type="${k === "correo" ? "email" : "text"}" value="${escapar(e[k] ?? "")}" placeholder="${escapar(ej)}"></label>`).join("")}
      </div>
      <h4>Logo</h4>
      <div class="empresa-logo">
        ${e.logo ? `<img src="${escapar(e.logo)}" alt="Logo actual">` : `<p class="nota">Sin logo: los tiquetes muestran la brújula y el nombre "The House of Tours".</p>`}
        <label>Subir logo (PNG o JPG, de preferencia con fondo transparente) <input id="empresaLogo" type="file" accept="image/png,image/jpeg,image/webp"></label>
        ${e.logo ? `<button type="button" class="enlace peligro" data-mant-accion="quitar-logo">Quitar logo</button>` : ""}
      </div>
      <div class="sec-botones"><button type="button" class="btn primario" data-mant-accion="guardar-empresa">Guardar datos</button></div>
      ${e.actualizado ? `<p class="nota">Última actualización: ${fechaHora(e.actualizado)}</p>` : ""}
    </div>`;
}

// El logo se reduce a 600 px como máximo y se guarda en PNG (conserva la transparencia)
async function prepararLogo(archivo) {
  const img = await createImageBitmap(archivo);
  const escala = Math.min(1, 600 / Math.max(img.width, img.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(img.height * escala);
  lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
  return new Promise((ok) => lienzo.toBlob(ok, "image/png"));
}

async function guardarEmpresa(btn, quitarLogo = false) {
  const fila = { id: 1, actualizado: new Date().toISOString() };
  document.querySelectorAll("[data-empresa]").forEach((el) => (fila[el.dataset.empresa] = el.value.trim() || null));
  if (fila.correo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fila.correo)) return avisar("Revisa el correo.", "error");
  await conBoton(btn, async () => {
    try {
      if (quitarLogo) fila.logo = null;
      const archivo = $("empresaLogo")?.files?.[0];
      if (archivo && !quitarLogo) {
        const blob = await prepararLogo(archivo);
        const ruta = `empresa/logo-${Date.now()}.png`;
        const { error } = await db.storage.from("servicios-fotos").upload(ruta, blob, { contentType: "image/png", cacheControl: "31536000", upsert: false });
        if (error) throw error;
        fila.logo = db.storage.from("servicios-fotos").getPublicUrl(ruta).data.publicUrl;
      }
      const { error } = await db.from("empresa").upsert(fila);
      if (error) throw error;
      await cargarEmpresa();
      pintarMantenimiento();
      avisar("Datos de la empresa guardados.");
    } catch (error) {
      fallo(error, "No se pudieron guardar los datos de la empresa.");
    }
  });
}

// ---------------------------------------------------------
// CORREO (cuenta de Gmail con contraseña de aplicación)
// ---------------------------------------------------------
function htmlCorreoConfig() {
  const e = mant.correo || {};
  return `
    <div class="det-seccion sin-margen">
      <h3>Cuenta de Gmail</h3>
      ${e.error ? `<p class="aviso">No se pudo consultar la función "correo" de Supabase.</p>` : e.configurado
        ? `<p class="exito-caja" style="line-height:1.5">El correo está configurado: se envía desde <strong>${escapar(e.direccion)}</strong> como "${escapar(e.nombre)}". Hoy: ${e.enviados_hoy} de ${e.limite} correos.</p>`
        : `<p class="aviso">El correo todavía no está configurado.</p>`}
      <div class="fila">
        <label>Dirección de Gmail <input id="corDireccion" type="email" value="${escapar(e.direccion ?? "")}" placeholder="reservas.houseoftours@gmail.com" autocomplete="off"></label>
        <label>Nombre del remitente <input id="corNombre" type="text" value="${escapar(e.nombre ?? "The House of Tours")}"></label>
        <label>Contraseña de aplicación <input id="corClave" type="password" autocomplete="new-password" placeholder="${e.configurado ? "Guardada (escribe una nueva solo para cambiarla)" : "16 letras"}"></label>
      </div>
      <p class="nota">La contraseña se guarda en el servidor y nadie puede leerla desde el panel. Para cambiar de cuenta, escribe la nueva dirección y su contraseña de aplicación.</p>
      <div class="sec-botones">
        <button type="button" class="btn primario" data-mant-accion="guardar-correo">Guardar</button>
        ${e.configurado ? `<button type="button" class="btn" data-mant-accion="probar-correo">Enviarme un correo de prueba</button>` : ""}
      </div>
    </div>
    <div class="det-seccion sin-margen">
      <h3>Cómo obtener la contraseña de aplicación</h3>
      <ol class="correo-pasos">
        <li>Entra a la cuenta de Gmail que vas a usar y abre <strong>myaccount.google.com</strong> › <strong>Seguridad</strong>.</li>
        <li>Activa la <strong>Verificación en dos pasos</strong> (si ya está activa, sigue al paso 3).</li>
        <li>En el buscador de la cuenta escribe <strong>Contraseñas de aplicaciones</strong> y ábrelo.</li>
        <li>Escribe un nombre, por ejemplo "THOT Sistema", y presiona <strong>Crear</strong>.</li>
        <li>Google muestra 16 letras en un recuadro amarillo: cópialas aquí arriba y presiona Guardar. No se las envíes a nadie.</li>
      </ol>
      <p class="nota">Gmail permite unos 500 correos por día; el sistema se detiene en 450. Las respuestas que el cliente escriba directamente en su correo llegan a la bandeja de esa cuenta de Gmail.</p>
    </div>`;
}

async function correoFuncion(cuerpo) {
  const { data, error } = await db.functions.invoke("correo", { body: cuerpo });
  if (error || data?.error) {
    let mensaje = data?.error;
    try { mensaje ||= (await error.context.json())?.error; } catch { /* sin detalle */ }
    throw new Error(mensaje || "No se pudo completar la acción.");
  }
  return data;
}

// ---------------------------------------------------------
// USUARIOS
// ---------------------------------------------------------
async function cargarUsuarios() {
  const { data, error } = await db.from("perfiles").select("*").order("nombre");
  if (error) return fallo(error, "No se pudieron cargar los usuarios.");
  mant.usuarios = data;
}

function htmlUsuarios() {
  const filas = mant.usuarios.map((u) => `
    <tr class="${u.activo ? "" : "inactivo"}">
      <td><strong>${escapar(u.nombre)}</strong>${u.id === app.yo.id ? ` <span class="nota">(tú)</span>` : ""}</td>
      <td>${escapar(u.correo ?? "")}</td>
      <td>${NOMBRE_ROL[u.rol] ?? u.rol}</td>
      <td>${u.activo ? "Activo" : "Desactivado"}${u.correo_reasignado_a ? `<br><span class="nota">Correo cedido a ${escapar(mant.usuarios.find((x) => x.id === u.correo_reasignado_a)?.nombre ?? "otro usuario")}</span>` : ""}</td>
      <td class="acciones-fila">
        <button type="button" class="enlace" data-mant-accion="editar-usuario" data-id="${u.id}">Editar</button>
        ${u.correo_reasignado_a ? "" : `<button type="button" class="enlace" data-mant-accion="clave-usuario" data-id="${u.id}">Cambiar clave</button>`}
      </td>
    </tr>`).join("");

  const mensaje = mant.mensaje;
  mant.mensaje = "";
  return `
    ${mensaje ? `<div class="exito-caja" role="status">${mensaje}</div>` : ""}
    <div class="det-seccion sin-margen">
      <div class="sec-cabeza">
        <h3>Usuarios del panel</h3>
        <button type="button" class="btn primario" data-mant-accion="nuevo-usuario">Nuevo usuario</button>
      </div>
      <p class="nota">Un usuario desactivado ya no puede entrar al panel, pero su historial se conserva. Su correo se puede usar en un usuario nuevo: lo anterior sigue a nombre de la persona desactivada y lo nuevo queda a nombre de quien use el correo ahora.</p>
      <div class="tabla-scroll">
        <table class="tabla">
          <thead><tr><th>Nombre</th><th>Correo</th><th>Tipo</th><th>Estado</th><th></th></tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>
    </div>`;
}

// Usuarios que ya tuvieron este correo
function usuariosConCorreo(correo) {
  const c = String(correo ?? "").trim().toLowerCase();
  return c ? mant.usuarios.filter((u) => (u.correo ?? "").toLowerCase() === c) : [];
}

function avisoCorreoNuevo() {
  const caja = $("nuCorreoAviso");
  if (!caja) return;
  const previos = usuariosConCorreo($("nuCorreo").value);
  const activo = previos.find((u) => u.activo);
  caja.innerHTML = activo
    ? `<p class="aviso">Este correo pertenece a <strong>${escapar(activo.nombre)}</strong>, que está activo. Para usarlo aquí, primero desactívalo.</p>`
    : previos.length
      ? `<p class="nota">Este correo era de <strong>${escapar(previos.map((u) => u.nombre).join(", "))}</strong> (desactivado). Su historial sigue a su nombre; lo nuevo quedará a nombre de este usuario.</p>`
      : "";
}
document.addEventListener("input", (e) => { if (e.target?.id === "nuCorreo") avisoCorreoNuevo(); });

function htmlFormUsuario(ed) {
  const opcionesRol = (actual) =>
    ROLES.map((r) => `<option value="${r}" ${r === actual ? "selected" : ""}>${NOMBRE_ROL[r]}</option>`).join("");

  if (ed.modo === "nuevo") {
    return `
      <div class="det-seccion sin-margen">
        <h3>Nuevo usuario</h3>
        <div class="fila">
          <label>Nombre completo <input id="nuNombre" autofocus></label>
          <label>Correo <input id="nuCorreo" type="email" autocomplete="off"></label>
        </div>
        <div id="nuCorreoAviso" role="status"></div>
        <div class="fila">
          <label>Tipo de usuario <select id="nuRol">${opcionesRol("operaciones")}</select></label>
          <label>Clave inicial
            <span class="clave-linea">
              <input id="nuClave" type="text" autocomplete="off" value="${claveAleatoria()}">
              <button type="button" class="btn" data-mant-accion="generar-clave">Generar otra</button>
            </span>
          </label>
        </div>
        <p class="nota">Anota la clave y entrégasela a la persona. Luego podrá cambiarla en Configuración › Mi cuenta.</p>
        <div class="sec-botones">
          <button type="button" class="btn primario" data-mant-accion="crear-usuario">Crear usuario</button>
          <button type="button" class="btn" data-mant-accion="cancelar">Cancelar</button>
        </div>
      </div>`;
  }

  const u = mant.usuarios.find((x) => x.id === ed.id);
  const yoMismo = u.id === app.yo.id;

  if (ed.modo === "clave") {
    return `
      <div class="det-seccion sin-margen">
        <h3>Cambiar la clave de ${escapar(u.nombre)}</h3>
        <label>Clave nueva
          <span class="clave-linea">
            <input id="ucClave" type="text" autocomplete="off" value="${claveAleatoria()}" autofocus>
            <button type="button" class="btn" data-mant-accion="generar-clave-u">Generar otra</button>
          </span>
        </label>
        <p class="nota">Mínimo 8 caracteres. Entrégale la nueva clave a la persona.</p>
        <div class="sec-botones">
          <button type="button" class="btn primario" data-mant-accion="guardar-clave-usuario">Guardar clave</button>
          <button type="button" class="btn" data-mant-accion="cancelar">Cancelar</button>
        </div>
      </div>`;
  }

  return `
    <div class="det-seccion sin-margen">
      <h3>Editar usuario</h3>
      <div class="fila">
        <label>Nombre completo <input id="euNombre" value="${escapar(u.nombre)}" autofocus></label>
        <label>Correo <input value="${escapar(u.correo ?? "")}" disabled></label>
      </div>
      <div class="fila">
        <label>Tipo de usuario <select id="euRol" ${yoMismo ? "disabled" : ""}>${opcionesRol(u.rol)}</select></label>
      </div>
      <label class="check-linea"><input id="euActivo" type="checkbox" ${u.activo ? "checked" : ""} ${yoMismo || u.correo_reasignado_a ? "disabled" : ""}> Activo (puede entrar al panel)</label>
      ${u.correo_reasignado_a ? `<p class="aviso">El correo ${escapar(u.correo ?? "")} se le asignó a <strong>${escapar(mant.usuarios.find((x) => x.id === u.correo_reasignado_a)?.nombre ?? "otro usuario")}</strong>${u.correo_reasignado_en ? ` el ${new Date(u.correo_reasignado_en).toLocaleDateString("es-CR")}` : ""}. El historial anterior sigue a nombre de ${escapar(u.nombre)}, pero este usuario ya no se puede reactivar.</p>` : ""}
      ${yoMismo ? `<p class="nota">No puedes cambiar tu propio tipo de usuario ni desactivarte. Pídeselo a otro administrador.</p>` : ""}
      <div class="sec-botones">
        <button type="button" class="btn primario" data-mant-accion="guardar-usuario">Guardar cambios</button>
        <button type="button" class="btn" data-mant-accion="cancelar">Cancelar</button>
      </div>
    </div>
    <div class="det-seccion sin-margen">
      <h3>Excepciones de ${escapar(u.nombre)}</h3>
      <p class="nota">Normalmente cada persona tiene lo de su rol (<strong>${NOMBRE_ROL[u.rol] ?? u.rol}</strong>). Aquí puedes darle o quitarle algo solo a ella. Se guarda al instante. Lo bloqueado para su rol no aparece.</p>
      ${htmlExcepciones(u)}
    </div>`;
}

// ---------------------------------------------------------
// AUTORIZACIONES
// ---------------------------------------------------------
async function cargarPermisos() {
  const [cat, rol, exc] = await Promise.all([
    db.from("permisos_catalogo").select("*").order("modulo").order("orden"),
    db.from("permisos_rol").select("*"),
    db.from("permisos_usuario").select("*")
  ]);
  const error = cat.error || rol.error || exc.error;
  if (error) return fallo(error, "No se pudieron cargar los accesos.");
  mant.catalogo = cat.data;
  mant.permisos = rol.data;
  mant.excepciones = exc.data;
}

// ¿El rol tiene el permiso? (sin excepciones personales)
function rolTiene(rol, clave) {
  const c = mant.catalogo.find((x) => x.clave === clave);
  // El administrador tiene todo, salvo los avisos, que se configuran como en cualquier rol
  if (rol === "administrador" && c?.tipo !== "aviso") return true;
  if (c?.solo_admin) return false;
  if (ROL_HV(rol) && c?.bloqueado_hv) return false;
  return mant.permisos.some((p) => p.rol === rol && p.permiso === clave && p.permitido);
}
// Motivo por el que un permiso no se puede cambiar para ese rol
function permisoFijo(rol, c) {
  if (rol === "administrador" && c.tipo !== "aviso") return "El administrador siempre lo tiene";
  if (c.solo_admin) return "Solo el administrador";
  if (ROL_HV(rol) && c.bloqueado_hv) return "Bloqueado para el personal de Ama de llaves";
  return "";
}

function htmlInterruptor(c, marcado, fijo, datos) {
  return `<label class="acc-perm ${fijo ? "fijo" : ""}">
      <span class="acc-perm-txt"><b>${escapar(c.nombre)}</b>${c.detalle ? `<small>${escapar(c.detalle)}</small>` : ""}${fijo ? `<small class="acc-fijo">🔒 ${fijo}</small>` : ""}</span>
      <input type="checkbox" class="acc-switch" role="switch" ${datos} ${marcado ? "checked" : ""} ${fijo ? "disabled" : ""}>
    </label>`;
}

function htmlAutorizaciones() {
  if (!mant.catalogo.length) return `<p class="nota">Cargando…</p>`;
  const rol = mant.rolSel;
  const cuenta = (r) => mant.usuarios.filter((u) => u.rol === r && u.activo).length;
  const personas = mant.usuarios.filter((u) => u.rol === rol);

  const listaRoles = ROLES.map((r) => `
    <button type="button" class="acc-rol ${r === rol ? "on" : ""}" data-mant-accion="rol-acceso" data-rol="${r}" aria-pressed="${r === rol}">
      <span><b>${NOMBRE_ROL[r]}</b><small>${DESC_ROL[r]}</small></span><span class="acc-n">${cuenta(r)}</span>
    </button>`).join("");

  const modulos = MODULOS.map((m) => {
    const items = mant.catalogo.filter((c) => c.modulo === m.id);
    if (!items.length) return "";
    const pendiente = items.some((c) => !c.disponible);
    const grupos = Object.keys(TIPOS_PERMISO).map((t) => {
      const lista = items.filter((c) => c.tipo === t);
      if (!lista.length) return "";
      return `${Object.keys(TIPOS_PERMISO).filter((x) => items.some((c) => c.tipo === x)).length > 1 ? `<p class="acc-sub">${TIPOS_PERMISO[t]}</p>` : ""}
        ${lista.map((c) => htmlInterruptor(c, rolTiene(rol, c.clave), permisoFijo(rol, c), `data-rol="${rol}" data-permiso="${c.clave}"`)).join("")}`;
    }).join("");
    return `<section class="acc-modulo">
        <h3>${m.nombre}${pendiente ? ` <span class="chip claro">se activa al integrar Ama de llaves</span>` : ""}</h3>
        ${grupos}
      </section>`;
  }).join("");

  return `
    <div class="acc">
      <aside class="acc-roles">
        <p class="acc-sub">Roles</p>
        ${listaRoles}
        <p class="acc-sub">Personas con este rol</p>
        ${personas.length ? personas.map((u) => {
          const n = mant.excepciones.filter((x) => x.perfil_id === u.id).length;
          return `<button type="button" class="acc-persona" data-mant-accion="editar-usuario" data-id="${u.id}">
            <span>${escapar(u.nombre)}${u.activo ? "" : " <small>(desactivado)</small>"}</span>${n ? `<small>${n} excepción${n === 1 ? "" : "es"}</small>` : ""}</button>`;
        }).join("") : `<p class="nota acc-vacio">Nadie todavía.</p>`}
      </aside>
      <div class="acc-detalle">
        <p class="nota">Lo que marques aquí aplica a todas las personas con el rol <strong>${NOMBRE_ROL[rol]}</strong>. Para darle o quitarle algo a una sola persona, ábrela en la lista de la izquierda (excepciones). Los cambios se guardan al instante.</p>
        <div class="acc-modulos">${modulos}</div>
      </div>
    </div>`;
}

// Excepciones de una persona (en Editar usuario)
function htmlExcepciones(u) {
  const admin = u.rol === "administrador";
  return (admin ? `<p class="nota">El administrador tiene todos los permisos; aquí solo se ajustan los avisos que recibe.</p>` : "") + MODULOS.map((m) => {
    const items = mant.catalogo.filter((c) => c.modulo === m.id && (admin ? c.tipo === "aviso" : !c.solo_admin && !(ROL_HV(u.rol) && c.bloqueado_hv)));
    if (!items.length) return "";
    const conExc = items.filter((c) => mant.excepciones.some((x) => x.perfil_id === u.id && x.permiso === c.clave)).length;
    return `<details class="acc-exc" ${conExc ? "open" : ""}>
      <summary>${m.nombre}${conExc ? ` · ${conExc} excepción${conExc === 1 ? "" : "es"}` : ""}</summary>
      ${items.map((c) => {
        const e = mant.excepciones.find((x) => x.perfil_id === u.id && x.permiso === c.clave);
        const base = rolTiene(u.rol, c.clave);
        const val = e ? (e.permitido ? "si" : "no") : "";
        return `<label class="acc-exc-fila ${e ? "con" : ""}"><span>${escapar(c.nombre)}</span>
          <select data-excepcion="${c.clave}" data-perfil="${u.id}">
            <option value="" ${val === "" ? "selected" : ""}>Según su rol (${base ? "sí" : "no"})</option>
            <option value="si" ${val === "si" ? "selected" : ""}>Sí, a esta persona</option>
            <option value="no" ${val === "no" ? "selected" : ""}>No, a esta persona</option>
          </select></label>`;
      }).join("")}
    </details>`;
  }).join("");
}

// ---------------------------------------------------------
// REPORTES
// ---------------------------------------------------------
function htmlReportes() {
  const hoy = new Date();
  const inicioMes = aTexto(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
  const r = mant.reporte;
  return `
    <div class="det-seccion sin-margen no-imprimir">
      <h3>Reportes</h3>
      <div class="fila-form">
        <label>Desde <input id="repDesde" type="date" value="${r?.desde ?? inicioMes}"></label>
        <label>Hasta <input id="repHasta" type="date" value="${r?.hasta ?? aTexto(hoy)}"></label>
        <button type="button" class="btn primario" data-mant-accion="generar-reporte">Generar reporte</button>
        ${r ? `<button type="button" class="btn" data-mant-accion="imprimir-reporte">Imprimir</button>` : ""}
      </div>
    </div>
    ${r ? htmlResultadoReporte(r) : `<p class="nota">Elige un período y presiona Generar reporte.</p>`}`;
}

const esConfirmada = (c) => c.estado === "reserva" || c.estado === "finalizado";
const dentro = (t, desde, hasta) => t && t >= desde && t <= hasta;

function montosActividad(a) {
  const personas = a.actividad_participantes.reduce((s, p) => s + p.cantidad, 0);
  const rackP = a.actividad_participantes.reduce((s, p) => s + p.cantidad * Number(p.precio_unitario), 0);
  const netoP = a.actividad_participantes.reduce((s, p) => s + p.cantidad * Number(p.neto_unitario || 0), 0);
  const conTransporte = a.transporte_modo === "opcional" && a.transporte_respuesta === true;
  const rackT = conTransporte ? Number(a.transporte_costo) : 0;
  const netoT = conTransporte || a.transporte_modo === "incluido" ? Number(a.transporte_neto || 0) : 0;
  return { personas, rackP, netoP, rackT, netoT };
}

async function generarReporte(btn) {
  const desde = $("repDesde").value;
  const hasta = $("repHasta").value;
  if (!desde || !hasta || hasta < desde) return avisar("Revisa las fechas del reporte.", "error");

  await conBoton(btn, async () => {
    const { data, error } = await db.from("cotizaciones")
      .select(`id, numero, nombre, apellido, estado, colaborador_id, creado_en, confirmada_en,
        actividades(fecha, operador_id, servicio_id, transporte_modo, transporte_costo, transporte_neto, transporte_respuesta,
          actividad_participantes(cantidad, precio_unitario, neto_unitario))`)
      .or(`creado_en.gte.${desde},confirmada_en.gte.${desde},fecha_fin.gte.${desde}`);
    if (error) return fallo(error, "No se pudo generar el reporte.");

    // ----- Por colaborador -----
    const porColab = new Map();
    const fila = (id) => {
      if (!porColab.has(id)) porColab.set(id, { id, atendidas: 0, confirmadas: 0, ventas: 0, neto: 0 });
      return porColab.get(id);
    };
    for (const c of data) {
      if (!c.colaborador_id) continue;
      if (dentro(aTexto(new Date(c.creado_en)), desde, hasta)) fila(c.colaborador_id).atendidas++;
      if (esConfirmada(c) && c.confirmada_en && dentro(aTexto(new Date(c.confirmada_en)), desde, hasta)) {
        const f = fila(c.colaborador_id);
        f.confirmadas++;
        for (const a of c.actividades) {
          const m = montosActividad(a);
          f.ventas += m.rackP + m.rackT;
          f.neto += m.netoP + m.netoT;
        }
      }
    }

    // ----- Por operador (servicios realizados en el período) -----
    const porOper = new Map();
    for (const c of data) {
      if (!esConfirmada(c)) continue;
      for (const a of c.actividades) {
        if (!dentro(a.fecha, desde, hasta)) continue;
        const m = montosActividad(a);
        const clave = a.operador_id ?? 0;
        if (!porOper.has(clave)) porOper.set(clave, { id: clave, actividades: 0, personas: 0, ventas: 0, neto: 0, detalle: [] });
        const o = porOper.get(clave);
        o.actividades++;
        o.personas += m.personas;
        o.ventas += m.rackP;
        o.neto += m.netoP;
        o.detalle.push({ fecha: a.fecha, numero: c.numero, cliente: `${c.nombre} ${c.apellido}`, servicio: servicioPorId(a.servicio_id)?.nombre ?? "", personas: m.personas, neto: m.netoP });
      }
    }
    porOper.forEach((o) => o.detalle.sort((x, y) => x.fecha.localeCompare(y.fecha)));

    mant.reporte = {
      desde, hasta,
      colaboradores: [...porColab.values()].sort((x, y) => y.ventas - x.ventas),
      operadores: [...porOper.values()].sort((x, y) => y.neto - x.neto)
    };
    pintarMantenimiento();
  });
}

function htmlResultadoReporte(r) {
  const verUtil = puede("ver_utilidad");
  const suma = (lista, campo) => lista.reduce((s, x) => s + x[campo], 0);
  const periodo = `${fecha(r.desde, { day: "numeric", month: "short", year: "numeric" })} al ${fecha(r.hasta, { day: "numeric", month: "short", year: "numeric" })}`;

  const filasC = r.colaboradores.map((f) => `
    <tr>
      <td><strong>${escapar(nombrePerfil(f.id) || "Usuario eliminado")}</strong></td>
      <td class="num">${f.atendidas}</td>
      <td class="num">${f.confirmadas}</td>
      <td class="num">${f.atendidas ? Math.round((f.confirmadas / f.atendidas) * 100) + "%" : ""}</td>
      <td class="num">${dinero(f.ventas)}</td>
      ${verUtil ? `<td class="num">${dinero(f.neto)}</td><td class="num"><strong>${dinero(f.ventas - f.neto)}</strong></td>` : ""}
    </tr>`).join("");

  const filasO = r.operadores.map((o) => `
    <tr>
      <td>
        <details>
          <summary><strong>${escapar(o.id ? nombreOperador(o.id) : "Sin operador asignado")}</strong></summary>
          <table class="tabla detalle-op">
            <thead><tr><th>Fecha</th><th>Cotización</th><th>Cliente</th><th>Servicio</th><th class="num">Personas</th>${verUtil ? `<th class="num">Neto</th>` : ""}</tr></thead>
            <tbody>${o.detalle.map((d) => `
              <tr><td>${fecha(d.fecha)}</td><td>${d.numero}</td><td>${escapar(d.cliente)}</td><td>${escapar(d.servicio)}</td>
              <td class="num">${d.personas}</td>${verUtil ? `<td class="num">${dinero(d.neto)}</td>` : ""}</tr>`).join("")}
            </tbody>
          </table>
        </details>
      </td>
      <td class="num">${o.actividades}</td>
      <td class="num">${o.personas}</td>
      <td class="num">${dinero(o.ventas)}</td>
      ${verUtil ? `<td class="num"><strong>${dinero(o.neto)}</strong></td><td class="num">${dinero(o.ventas - o.neto)}</td>` : ""}
    </tr>`).join("");

  return `
    <div class="det-seccion sin-margen reporte">
      <p class="imp-marca solo-impresion">The House of Tours</p>
      <h3>Ventas por colaborador</h3>
      <p class="nota">Período: ${periodo}. "Atendidas" son las solicitudes recibidas en el período que tienen colaborador asignado; "Confirmadas" y los montos corresponden a las reservas confirmadas en el período.</p>
      ${r.colaboradores.length ? `
        <div class="tabla-scroll">
          <table class="tabla">
            <thead><tr><th>Colaborador</th><th class="num">Atendidas</th><th class="num">Confirmadas</th><th class="num">Cierre</th><th class="num">Ventas (rack)</th>${verUtil ? `<th class="num">Costo neto</th><th class="num">Utilidad</th>` : ""}</tr></thead>
            <tbody>${filasC}</tbody>
            <tfoot><tr>
              <th>Total</th>
              <th class="num">${suma(r.colaboradores, "atendidas")}</th>
              <th class="num">${suma(r.colaboradores, "confirmadas")}</th>
              <th></th>
              <th class="num">${dinero(suma(r.colaboradores, "ventas"))}</th>
              ${verUtil ? `<th class="num">${dinero(suma(r.colaboradores, "neto"))}</th><th class="num">${dinero(suma(r.colaboradores, "ventas") - suma(r.colaboradores, "neto"))}</th>` : ""}
            </tr></tfoot>
          </table>
        </div>` : `<p class="nota">No hay actividad de colaboradores en este período.</p>`}
    </div>

    <div class="det-seccion sin-margen reporte">
      <h3>Operadores: servicios realizados y monto por pagar</h3>
      <p class="nota">Período: ${periodo}. Incluye las actividades de reservas confirmadas cuya fecha de servicio cae en el período. El transporte no se incluye aquí. Haz clic en un operador para ver el detalle.</p>
      ${r.operadores.length ? `
        <div class="tabla-scroll">
          <table class="tabla">
            <thead><tr><th>Operador</th><th class="num">Actividades</th><th class="num">Personas</th><th class="num">Ventas (rack)</th>${verUtil ? `<th class="num">Por pagar (neto)</th><th class="num">Utilidad</th>` : ""}</tr></thead>
            <tbody>${filasO}</tbody>
            <tfoot><tr>
              <th>Total</th>
              <th class="num">${suma(r.operadores, "actividades")}</th>
              <th class="num">${suma(r.operadores, "personas")}</th>
              <th class="num">${dinero(suma(r.operadores, "ventas"))}</th>
              ${verUtil ? `<th class="num">${dinero(suma(r.operadores, "neto"))}</th><th class="num">${dinero(suma(r.operadores, "ventas") - suma(r.operadores, "neto"))}</th>` : ""}
            </tr></tfoot>
          </table>
        </div>` : `<p class="nota">No hay servicios realizados en este período.</p>`}
    </div>`;
}

// ---------------------------------------------------------
// EVENTOS
// ---------------------------------------------------------
$("mantContenido").addEventListener("change", async (e) => {
  const chk = e.target.closest("input.acc-switch");
  if (chk) {
    chk.disabled = true;
    const { error } = await db.from("permisos_rol")
      .upsert({ rol: chk.dataset.rol, permiso: chk.dataset.permiso, permitido: chk.checked }, { onConflict: "rol,permiso" });
    chk.disabled = false;
    if (error) {
      chk.checked = !chk.checked;
      return fallo(error, "No se pudo guardar el acceso.");
    }
    await cargarPermisos();
    return avisar("Acceso guardado.");
  }
  const sel = e.target.closest("select[data-excepcion]");
  if (sel) {
    sel.disabled = true;
    const q = sel.value === ""
      ? db.from("permisos_usuario").delete().eq("perfil_id", sel.dataset.perfil).eq("permiso", sel.dataset.excepcion)
      : db.from("permisos_usuario").upsert({ perfil_id: sel.dataset.perfil, permiso: sel.dataset.excepcion, permitido: sel.value === "si" }, { onConflict: "perfil_id,permiso" });
    const { error } = await q;
    sel.disabled = false;
    if (error) return fallo(error, "No se pudo guardar la excepción.");
    await cargarPermisos();
    sel.closest(".acc-exc-fila")?.classList.toggle("con", sel.value !== "");
    avisar("Excepción guardada.");
  }
});

$("mantContenido").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-mant-accion]");
  if (!btn) return;
  const id = btn.dataset.id;

  switch (btn.dataset.mantAccion) {
    case "mi-clave": {
      const clave = $("miClave").value;
      if (clave.length < 8) return avisar("La clave debe tener al menos 8 caracteres.", "error");
      if (clave !== $("miClave2").value) return avisar("Las dos claves no coinciden.", "error");
      await conBoton(btn, async () => {
        const { error } = await db.auth.updateUser({ password: clave });
        if (error) return fallo(error, "No se pudo cambiar la clave.");
        $("miClave").value = "";
        $("miClave2").value = "";
        avisar("Tu clave se cambió. Úsala la próxima vez que entres.");
      });
      break;
    }

    case "guardar-correo":
      await conBoton(btn, async () => {
        try {
          await correoFuncion({ accion: "configurar", direccion: $("corDireccion").value, nombre: $("corNombre").value, clave: $("corClave").value });
          mant.correo = await correoEstado(true);
          pintarMantenimiento();
          avisar(mant.correo.configurado ? "Correo guardado. Envía un correo de prueba para confirmar." : "Datos guardados. Falta la contraseña de aplicación.");
        } catch (error) { avisar(error.message, "error"); }
      });
      break;
    case "probar-correo":
      await conBoton(btn, async () => {
        try {
          const r = await correoFuncion({ accion: "probar" });
          mant.correo = await correoEstado(true);
          pintarMantenimiento();
          avisar(`Correo de prueba enviado a ${r.para}. Revisa la bandeja (y la carpeta de spam).`);
        } catch (error) { avisar(error.message, "error"); }
      });
      break;

    case "guardar-empresa":
      await guardarEmpresa(btn);
      break;
    case "quitar-logo":
      if (confirm("¿Quitar el logo de los tiquetes?")) await guardarEmpresa(btn, true);
      break;

    case "nuevo-usuario":
      mant.editando = { modo: "nuevo" };
      pintarMantenimiento();
      break;
    case "editar-usuario":
      mant.pestana = "usuarios";
      mant.editando = { modo: "editar", id };
      pintarMantenimiento();
      break;
    case "clave-usuario":
      mant.editando = { modo: "clave", id };
      pintarMantenimiento();
      break;
    case "cancelar":
      mant.editando = null;
      pintarMantenimiento();
      break;
    case "generar-clave":
      $("nuClave").value = claveAleatoria();
      break;
    case "rol-acceso":
      mant.rolSel = btn.dataset.rol;
      pintarMantenimiento();
      break;

    case "generar-clave-u":
      $("ucClave").value = claveAleatoria();
      break;

    case "crear-usuario": {
      const cuerpo = {
        accion: "crear",
        nombre: $("nuNombre").value.trim(),
        correo: $("nuCorreo").value.trim(),
        rol: $("nuRol").value,
        clave: $("nuClave").value
      };
      if (!cuerpo.nombre || !cuerpo.correo) return avisar("Escribe el nombre y el correo.", "error");
      if (cuerpo.clave.length < 8) return avisar("La clave debe tener al menos 8 caracteres.", "error");
      const previos = usuariosConCorreo(cuerpo.correo);
      const activoPrevio = previos.find((x) => x.activo);
      if (activoPrevio) return avisar(`Ese correo pertenece a ${activoPrevio.nombre}, que está activo. Primero desactívalo.`, "error");
      if (previos.length && !confirm(`Este correo era de ${previos.map((x) => x.nombre).join(", ")} (desactivado).\n\nSu historial seguirá a su nombre y ya no se podrá reactivar. Todo lo nuevo con este correo quedará a nombre de ${cuerpo.nombre}.\n\n¿Crear el usuario?`)) return;
      await conBoton(btn, async () => {
        try {
          await llamarFuncion(cuerpo);
        } catch (err) {
          return avisar(err.message, "error");
        }
        mant.mensaje = `<strong>Usuario creado.</strong> Entrégale a ${escapar(cuerpo.nombre)} estos datos para entrar al panel:<br>
          Correo: <code>${escapar(cuerpo.correo.toLowerCase())}</code><br>Clave: <code>${escapar(cuerpo.clave)}</code>`;
        mant.editando = null;
        await cargarUsuarios();
        await cargarCatalogos();
        pintarMantenimiento();
      });
      break;
    }

    case "guardar-clave-usuario": {
      const clave = $("ucClave").value;
      if (clave.length < 8) return avisar("La clave debe tener al menos 8 caracteres.", "error");
      await conBoton(btn, async () => {
        try {
          await llamarFuncion({ accion: "cambiar_clave", id: mant.editando.id, clave });
        } catch (err) {
          return avisar(err.message, "error");
        }
        const u = mant.usuarios.find((x) => x.id === mant.editando.id);
        mant.mensaje = `<strong>Clave cambiada.</strong> La nueva clave de ${escapar(u?.nombre ?? "")} es: <code>${escapar(clave)}</code>`;
        mant.editando = null;
        pintarMantenimiento();
      });
      break;
    }

    case "guardar-usuario": {
      const u = mant.usuarios.find((x) => x.id === mant.editando.id);
      const datos = { nombre: $("euNombre").value.trim() };
      if (!datos.nombre) return avisar("Escribe el nombre.", "error");
      if (u.id !== app.yo.id) {
        datos.rol = $("euRol").value;
        if (!u.correo_reasignado_a) datos.activo = $("euActivo").checked;
      }
      await conBoton(btn, async () => {
        const { error } = await db.from("perfiles").update(datos).eq("id", u.id);
        if (error) return fallo(error);
        if (u.id === app.yo.id) {
          app.yo.nombre = datos.nombre;
          $("usuarioNombre").textContent = `${app.yo.nombre} (${NOMBRE_ROL[app.yo.rol] ?? app.yo.rol})`;
        }
        mant.editando = null;
        await cargarUsuarios();
        await cargarCatalogos();
        pintarMantenimiento();
        avisar("Usuario actualizado.");
      });
      break;
    }

    case "generar-reporte":
      await generarReporte(btn);
      break;
    case "imprimir-reporte":
      window.print();
      break;
  }
});

// =====================================================
// PROPIEDADES (hospedajes que ve el cliente en "¿Dónde te hospedas?")
// Todos las pueden consultar; las modifica quien tiene "Modificar las propiedades".
// =====================================================
function htmlPropiedades(editable) {
  const filas = app.propiedades.map((p) => `
    <tr class="${p.activa ? "" : "inactivo"}">
      <td><strong>${escapar(p.nombre)}</strong></td>
      <td>${p.activa ? "Visible para clientes" : "Oculta"}</td>
      <td class="acciones-fila">${editable ? `
        <button type="button" class="enlace" data-prop="renombrar" data-id="${p.id}">Cambiar nombre</button>
        <button type="button" class="enlace" data-prop="alternar" data-id="${p.id}">${p.activa ? "Ocultar" : "Mostrar"}</button>
        <button type="button" class="enlace peligro" data-prop="eliminar" data-id="${p.id}">Eliminar</button>` : ""}
      </td>
    </tr>`).join("");

  return `
    ${editable ? "" : `<p class="aviso">Puedes consultar las propiedades. Tu usuario no tiene autorización para modificarlas.</p>`}
    <div class="det-seccion sin-margen">
      <h3>Propiedades</h3>
      <p class="nota">Estas son las opciones que ve el cliente en "¿Dónde te hospedas?". Cuando un cliente elige "Otro lugar", lo que escribe queda solo en su cotización y no se agrega a esta lista.</p>
      ${editable ? `
        <div class="fila-form">
          <label>Nueva propiedad <input id="nuevaPropiedad" type="text" placeholder="Nombre de la propiedad"></label>
          <button type="button" class="btn primario" data-prop="agregar">Agregar</button>
        </div>` : ""}
      ${app.propiedades.length ? `
        <div class="tabla-scroll">
          <table class="tabla">
            <thead><tr><th>Propiedad</th><th>Estado</th><th></th></tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>` : `<p class="nota">Todavía no hay propiedades.</p>`}
    </div>`;
}

$("mantContenido").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "nuevaPropiedad") {
    e.preventDefault();
    document.querySelector('[data-prop="agregar"]')?.click();
  }
});

$("mantContenido").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-prop]");
  if (!btn || !puede("editar_catalogo")) return;
  const id = Number(btn.dataset.id);
  const actual = app.propiedades.find((p) => p.id === id);
  const repintar = async () => { await cargarCatalogos(); if (mant.pestana === "propiedades") pintarMantenimiento(); };

  switch (btn.dataset.prop) {
    case "agregar": {
      const nombre = $("nuevaPropiedad").value.trim();
      if (!nombre) return avisar("Escribe el nombre de la propiedad.", "error");
      return conBoton(btn, async () => {
        const { error } = await db.from("propiedades").insert({ nombre });
        if (error) return fallo(error, error.code === "23505" ? "Esa propiedad ya existe." : "No se pudo agregar.");
        await repintar();
        $("nuevaPropiedad")?.focus();
        avisar("Propiedad agregada.");
      });
    }
    case "renombrar": {
      const nombre = prompt("Nuevo nombre de la propiedad:", actual?.nombre ?? "")?.trim();
      if (!nombre || nombre === actual?.nombre) return;
      const { error } = await db.from("propiedades").update({ nombre }).eq("id", id);
      if (error) return fallo(error, error.code === "23505" ? "Esa propiedad ya existe." : "No se pudo guardar.");
      return repintar();
    }
    case "alternar": {
      const { error } = await db.from("propiedades").update({ activa: !actual.activa }).eq("id", id);
      if (error) return fallo(error);
      return repintar();
    }
    case "eliminar": {
      if (!confirm(`¿Eliminar "${actual?.nombre}"?`)) return;
      const { error } = await db.from("propiedades").delete().eq("id", id);
      if (error) {
        if (error.code === "23503") return avisar("Esta propiedad ya aparece en cotizaciones, así que no se puede eliminar. Usa \"Ocultar\" para que los clientes ya no la vean.", "error");
        return fallo(error, "No se pudo eliminar.");
      }
      await repintar();
      return avisar("Propiedad eliminada.");
    }
  }
});
