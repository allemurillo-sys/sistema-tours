// =====================================================
// PAQUETES (Tarifario › Paquetes) — un servicio propio formado por varios servicios
// Ej.: Combinado Privado = transporte + guía + entradas + almuerzo, con un precio por
// persona según el tamaño del grupo. Los usa Itinerarios: el cliente ve una sola línea
// («Incluye: …») y el operador de cada parte queda solo para el personal.
// Los costos salen del Tarifario (neto con IVA) y no se copian aquí.
// Se carga después de tarifario*.js y antes de itinerarios.js.
// =====================================================

const paq = { lista: [], tarifas: new Map() };   // tarifas: "servicio|fecha" → precios de tarifas_actividades
const PAQ_PERSONAS = [["adultos", 1, "adulto", "Adulto"], ["ninos", 2, "nino", "Niño"], ["estudiantes", 3, "estudiante", "Estudiante"], ["senior", 4, "senior", "Senior"]];
const paqR2 = (n) => Math.round(n * 100) / 100;
const paqUSD = (n) => tarDinero(n, "USD");
const paqNumero = (v) => { const t = String(v ?? "").trim().replace(",", "."); return t === "" || !Number.isFinite(Number(t)) ? null : Number(t); };
const paqPorId = (id) => paq.lista.find((p) => p.id === Number(id));
const paqTotalPersonas = (g) => PAQ_PERSONAS.reduce((t, [k]) => t + (parseInt(g[k], 10) || 0), 0);

async function paqCargarLista() {
  const { data, error } = await db.from("tar_paquetes").select("*").order("nombre");
  if (error) { console.error("Paquetes:", error); return false; }
  paq.lista = data || [];
  return true;
}

// Lee del Tarifario los netos que falten para esos servicios en esa fecha
async function paqCargarCostos(ids, dia) {
  const faltan = [...new Set(ids.filter(Boolean).map(Number))].filter((id) => dia && !paq.tarifas.has(`${id}|${dia}`));
  if (!faltan.length) return;
  const { data, error } = await db.rpc("tarifas_actividades", { p_items: faltan.map((servicio_id) => ({ servicio_id, fecha: dia })) });
  if (error) { console.error("Costos del paquete:", error); return; }
  (data || []).forEach((t) => paq.tarifas.set(`${t.servicio_id}|${t.fecha}`, t.precios || []));
}

// Opción de un componente → datos para mostrar y guardar
function paqOpcion(o) {
  if (!o) return { servicio_id: null, servicio: null, operador: null, costo: null, cobro: null };
  if (!o.servicio_id) return { servicio_id: null, servicio: null, operador: o.operador || "", costo: paqNumero(o.costo), cobro: o.cobro === "grupo" ? "grupo" : "persona" };
  const t = (app.opcionesTarifario || []).find((x) => x.servicio_id === Number(o.servicio_id));
  return { servicio_id: Number(o.servicio_id), servicio: t?.nombre || servicioPorId(Number(o.servicio_id))?.nombre || "Servicio", operador: t?.operador || "(ya no está en el Tarifario)", costo: null, cobro: null };
}

// Costo total (neto con IVA, USD) de una parte para ese grupo y fecha → { total, nota }
function paqCosto(c, grupo, dia) {
  const n = paqTotalPersonas(grupo);
  // Costo escrito a mano en el itinerario (también cambia el del Tarifario, solo aquí)
  if (c.costo != null) return { total: paqR2(c.cobro === "grupo" ? c.costo : c.costo * n), nota: c.servicio_id ? "cambiado" : "" };
  if (!c.operador && !c.servicio_id) return { total: null, nota: "operador por definir" };
  if (!c.servicio_id) return { total: null, nota: "sin costo" };
  const precios = paq.tarifas.get(`${c.servicio_id}|${dia}`) || [];
  if (!precios.length) return { total: null, nota: "sin tarifa para esa fecha" };
  const persona = (cat) => precios.find((p) => p.categoria_id === cat && p.neto != null)?.neto;
  if (persona(1) != null) {
    let total = 0; const sin = [];
    PAQ_PERSONAS.forEach(([k, cat, , nombre]) => {
      const cant = parseInt(grupo[k], 10) || 0;
      if (!cant) return;
      if (persona(cat) == null) sin.push(nombre.toLowerCase());
      total += cant * Number(persona(cat) ?? persona(1));
    });
    return { total: paqR2(total), nota: sin.length ? `${sin.join(" y ")}: sin tarifa, se usó la de adulto` : "" };
  }
  const g = precios.find((p) => p.min != null && n >= p.min && n <= p.max && p.neto != null);
  return g ? { total: paqR2(Number(g.neto)), nota: "por grupo" } : { total: null, nota: `sin tarifa para ${n} personas` };
}
function paqCostoTotal(comps, grupo, dia) {
  const partes = comps.map((c) => ({ c, ...paqCosto(c, grupo, dia) }));
  return { partes, total: paqR2(partes.reduce((t, p) => t + (p.total || 0), 0)), faltan: partes.filter((p) => p.total == null).map((p) => p.c.etiqueta) };
}

// Precio por persona del paquete para ese número de personas y fecha
function paqPrecio(p, personas, dia) {
  const f = (p?.precios || []).find((x) => personas >= x.min && personas <= x.max && dia >= x.inicio && dia <= x.fin);
  return f ? { precio_adulto: f.adulto, precio_nino: f.nino ?? null, precio_estudiante: f.estudiante ?? null, precio_senior: f.senior ?? null, precio_servicio: null } : null;
}

// =====================================================
// TARIFARIO › PAQUETES (solo administrador)
// =====================================================
function tarHtmlPaquetes() {
  return `
    <div class="det-seccion sin-margen">
      <div class="sec-cabeza"><h3>Paquetes</h3><button type="button" class="btn primario" data-paq="nuevo">Nuevo paquete</button></div>
      <p class="nota">Varios servicios en uno solo, con un precio por persona. Se eligen en Reservas › Itinerarios. El cliente ve una línea; los operadores de cada parte los ve solo el personal.</p>
      ${paq.lista.length ? `<div class="tabla-scroll"><table class="tabla">
        <thead><tr><th scope="col">Paquete</th><th scope="col">Componentes</th><th scope="col">Precios</th><th scope="col">Acciones</th></tr></thead>
        <tbody>${paq.lista.map((p) => {
          const pend = p.componentes.filter((c) => !c.opciones?.length).map((c) => c.etiqueta);
          return `<tr class="${p.activo ? "" : "inactivo"}">
            <th scope="row">${escapar(p.nombre)}${p.activo ? "" : ` <span class="chip-gris">Inactivo</span>`}<div class="nota">${escapar(p.proveedor)}</div></th>
            <td>${p.componentes.length}${pend.length ? `<div class="paq-falta">Falta operador: ${escapar(pend.join(", "))}</div>` : ""}</td>
            <td>${p.precios.length ? p.precios.map((x) => `<div>${x.min}-${x.max} pers.: ${paqUSD(x.adulto)}</div>`).join("") : `<span class="paq-falta">Sin precios</span>`}</td>
            <td><button type="button" class="enlace" data-paq="editar" data-id="${p.id}">Editar</button></td></tr>`;
        }).join("")}</tbody></table></div>` : `<p class="nota">Todavía no hay paquetes.</p>`}
    </div>`;
}

const paqTextoOpcion = (o) => { const x = paqOpcion(o); return `${x.servicio} · ${x.operador}`; };

function tarHtmlFormPaquete() {
  const d = tar.editando.datos;
  const ops = (app.opcionesTarifario || []).filter((o) => o.servicio_id);
  const opcion = (o, i, j) => `
    <div class="paq-op" data-i="${i}" data-j="${j}">
      ${o.manual ? `
        <input data-paq-o="operador" value="${escapar(o.operador ?? "")}" maxlength="120" placeholder="Nombre del operador" aria-label="Operador">
        <span class="paq-usd"><span>$</span><input inputmode="decimal" data-paq-o="costo" value="${escapar(o.costo ?? "")}" placeholder="Costo" aria-label="Costo en dólares, con IVA si aplica"></span>
        <select data-paq-o="cobro" aria-label="Cómo cobra"><option value="persona" ${o.cobro !== "grupo" ? "selected" : ""}>por persona</option><option value="grupo" ${o.cobro === "grupo" ? "selected" : ""}>por grupo</option></select>`
      : `<input class="paq-serv" list="paqServicios" data-paq-o="servicio" value="${escapar(o.servicio_id ? paqTextoOpcion(o) : o.texto ?? "")}" placeholder="Buscar servicio u operador del Tarifario…" aria-label="Servicio del Tarifario">`}
      ${j === 0 && d.componentes[i].opciones.length > 1 ? `<span class="chip-gris">Habitual</span>` : ""}
      ${j > 0 ? `<button type="button" class="enlace" data-paq="op-primera">Hacer habitual</button>` : ""}
      <button type="button" class="enlace peligro" data-paq="op-quitar">Quitar</button>
    </div>`;
  return `
    <div class="det-seccion sin-margen paq-form">
      <h3>${d.id ? "Editar paquete" : "Nuevo paquete"}</h3>
      <datalist id="paqServicios">${ops.map((o) => `<option value="${escapar(`${o.nombre} · ${o.operador}`)}"></option>`).join("")}</datalist>
      <div class="fila">
        <label>Nombre <input data-paq-c="nombre" value="${escapar(d.nombre)}" maxlength="120"></label>
        <label>Proveedor que ve el cliente <input data-paq-c="proveedor" value="${escapar(d.proveedor)}" maxlength="120"></label>
      </div>
      <label>Incluye (lo ve el cliente, en una línea) <input data-paq-c="incluye" value="${escapar(d.incluye)}" maxlength="300"></label>
      <label class="check-linea"><input type="checkbox" data-paq-c="activo" ${d.activo ? "checked" : ""}> Activo (se puede elegir en Itinerarios)</label>

      <h4>Componentes y operadores <span class="nota">(solo personal)</span></h4>
      <p class="nota">Cada parte puede tener varios operadores; el primero es el habitual y se puede cambiar en cada itinerario.</p>
      ${d.componentes.map((c, i) => `
        <div class="paq-comp" data-i="${i}">
          <div class="paq-comp-cab"><input data-paq-comp="etiqueta" value="${escapar(c.etiqueta)}" maxlength="60" placeholder="Ej.: Transporte" aria-label="Nombre del componente"><button type="button" class="enlace peligro" data-paq="comp-quitar">Quitar componente</button></div>
          ${c.opciones.map((o, j) => opcion(o, i, j)).join("") || `<p class="paq-falta">Falta indicar el operador</p>`}
          <div class="paq-mas"><button type="button" class="enlace" data-paq="op-tarifario">+ Del Tarifario</button><button type="button" class="enlace" data-paq="op-mano">+ Escribir operador y costo</button></div>
        </div>`).join("")}
      <button type="button" class="btn" data-paq="comp-nuevo">+ Agregar componente</button>

      <h4>Precio por persona (USD)</h4>
      <p class="nota">Según el total de personas del grupo. El costo se calcula con el grupo más pequeño de cada fila, que es el que deja menos ganancia. Si un tipo queda vacío, se escribe en el itinerario.</p>
      ${d.precios.length ? `<div class="tabla-scroll"><table class="tabla paq-precios">
        <thead><tr><th scope="col">Personas</th><th scope="col">Desde</th><th scope="col">Hasta</th>${PAQ_PERSONAS.map(([, , , n]) => `<th scope="col">${n}</th>`).join("")}<th scope="col">Costo por adulto</th><th scope="col" aria-label="Quitar"></th></tr></thead>
        <tbody>${d.precios.map((x, i) => `<tr data-i="${i}">
          <td class="paq-rango"><input type="number" min="1" max="99" data-paq-p="min" value="${x.min ?? ""}" aria-label="Desde cuántas personas"> a <input type="number" min="1" max="99" data-paq-p="max" value="${x.max ?? ""}" aria-label="Hasta cuántas personas"></td>
          <td><input type="date" data-paq-p="inicio" value="${escapar(x.inicio ?? "")}" aria-label="Inicio de temporada"></td><td><input type="date" data-paq-p="fin" value="${escapar(x.fin ?? "")}" aria-label="Fin de temporada"></td>
          ${PAQ_PERSONAS.map(([, , k, n]) => `<td><input class="paq-monto" inputmode="decimal" data-paq-p="${k}" value="${escapar(x[k] ?? "")}" aria-label="Precio ${n}"></td>`).join("")}
          <td data-paq-costo="${i}"></td>
          <td><button type="button" class="enlace peligro" data-paq="precio-quitar">Quitar</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="paq-falta">Sin precios: en el itinerario habrá que escribirlo a mano.</p>`}
      <button type="button" class="btn" data-paq="precio-nuevo">+ Agregar precio</button>

      <div class="paq-pie"><button type="button" class="btn" data-paq="cancelar">Cancelar</button><button type="button" class="btn primario" data-paq="guardar">Guardar paquete</button></div>
      ${d.id ? `<details class="paq-bit"><summary>Historial de cambios</summary><div id="paqBitacora" class="nota">Cargando…</div></details>` : ""}
    </div>`;
}

// Costo por adulto y margen de cada fila de precios (sin redibujar el formulario)
async function paqPintarCostos() {
  const d = tar.editando?.tipo === "paquete" ? tar.editando.datos : null;
  if (!d) return;
  const comps = d.componentes.map((c) => ({ etiqueta: c.etiqueta || "Componente", ...paqOpcion(paqOpcionValida(c.opciones[0]) ? c.opciones[0] : null) }));
  const hoy = aTexto(new Date());
  for (let i = 0; i < d.precios.length; i++) {
    const x = d.precios[i], min = parseInt(x.min, 10);
    if (!(min > 0) || !x.inicio) continue;
    const dia = x.inicio < hoy && (!x.fin || x.fin >= hoy) ? hoy : x.inicio;
    await paqCargarCostos(comps.map((c) => c.servicio_id), dia);
    if (tar.editando?.datos !== d) return;
    const el = document.querySelector(`[data-paq-costo="${i}"]`);
    if (!el) continue;
    const r = paqCostoTotal(comps, { adultos: min }, dia), uno = paqR2(r.total / min), precio = paqNumero(x.adulto);
    const gan = precio ? paqR2(precio - uno) : null;
    el.innerHTML = `<strong>${paqUSD(uno)}</strong> <span class="nota">con ${min} pers.</span>
      ${gan != null ? `<div class="${gan <= 0 ? "paq-falta" : "nota"}">${r.faltan.length ? "Ganancia sin lo que falta" : "Ganancia"}: ${paqUSD(gan)}</div>` : ""}
      ${r.faltan.length ? `<div class="paq-falta">Falta costo: ${escapar(r.faltan.join(", "))}</div>` : ""}`;
  }
}
const paqOpcionValida = (o) => !!o && (!!o.servicio_id || (o.manual && !!String(o.operador ?? "").trim()));

async function paqBitacora() {
  const id = tar.editando?.datos?.id;
  if (!id) return;
  const { data } = await db.from("tar_paquetes_bitacora").select("en, usuario_id, detalle").eq("paquete_id", id).order("id", { ascending: false }).limit(50);
  const el = $("paqBitacora");
  if (el) el.innerHTML = (data || []).map((b) => `<div>${fechaHora(b.en)} · ${escapar(nombrePerfil(b.usuario_id) || "Sistema")}: ${escapar(b.detalle)}</div>`).join("") || "Sin cambios.";
}

function paqAbrir(p) {
  tar.editando = { tipo: "paquete", datos: {
    id: p?.id ?? null, nombre: p?.nombre ?? "", proveedor: p?.proveedor ?? "The House of Tours", incluye: p?.incluye ?? "", activo: p?.activo ?? true,
    componentes: (p?.componentes || []).map((c) => ({ etiqueta: c.etiqueta, opciones: (c.opciones || []).map((o) => ({ ...o, manual: !o.servicio_id })) })),
    precios: (p?.precios || []).map((x) => ({ ...x }))
  } };
  paqRepintar();
  paqBitacora();
}
function paqRepintar() { tarPintar(); paqPintarCostos(); if (tar.editando?.datos?.id) paqBitacora(); }

async function paqGuardar() {
  const d = tar.editando.datos;
  const mal = d.componentes.find((c) => c.opciones.some((o) => !paqOpcionValida(o)));
  if (mal) return avisar(`En "${mal.etiqueta || "componente"}" hay un operador sin elegir. Elígelo de la lista o quítalo.`, "error");
  const p = {
    id: d.id, nombre: d.nombre, proveedor: d.proveedor, incluye: d.incluye, activo: d.activo,
    componentes: d.componentes.map((c) => ({ etiqueta: c.etiqueta.trim(), opciones: c.opciones.map((o) => o.servicio_id
      ? { servicio_id: Number(o.servicio_id) } : { operador: o.operador.trim(), costo: paqNumero(o.costo), cobro: o.cobro === "grupo" ? "grupo" : "persona" }) })),
    precios: d.precios.map((x) => ({ min: parseInt(x.min, 10) || null, max: parseInt(x.max, 10) || null, inicio: x.inicio || null, fin: x.fin || null,
      adulto: paqNumero(x.adulto), nino: paqNumero(x.nino), estudiante: paqNumero(x.estudiante), senior: paqNumero(x.senior) }))
      .sort((a, b) => (a.inicio || "").localeCompare(b.inicio || "") || a.min - b.min)
  };
  const { error } = await db.rpc("paquete_guardar", { p });
  if (error) return fallo(error, "No se pudo guardar el paquete.");
  await paqCargarLista();
  tar.editando = null;
  tarPintar();
  avisar("Paquete guardado.");
}

document.querySelector('.pestana[data-tar-pestana="paquetes"]').addEventListener("click", async () => {
  if (!tarEsAdmin()) return;
  paq.tarifas.clear();   // por si cambió alguna tarifa
  if (await paqCargarLista() && tar.pestana === "paquetes" && !tar.editando) tarPintar();
});

$("tarContenido").addEventListener("click", (e) => {
  const b = e.target.closest("[data-paq]");
  if (!b || !tarEsAdmin()) return;
  const acc = b.dataset.paq;
  if (acc === "nuevo") return paqAbrir(null);
  if (acc === "editar") return paqAbrir(paqPorId(b.dataset.id));
  if (acc === "cancelar") { tar.editando = null; return tarPintar(); }
  if (acc === "guardar") return conBoton(b, paqGuardar);
  const d = tar.editando?.datos;
  if (!d) return;
  const i = Number(b.closest("[data-i]")?.dataset.i), j = Number(b.closest("[data-j]")?.dataset.j);
  if (acc === "comp-nuevo") d.componentes.push({ etiqueta: "", opciones: [] });
  if (acc === "comp-quitar") d.componentes.splice(i, 1);
  if (acc === "op-tarifario") d.componentes[i].opciones.push({ servicio_id: null });
  if (acc === "op-mano") d.componentes[i].opciones.push({ manual: true, operador: "", costo: "", cobro: "persona" });
  if (acc === "op-quitar") d.componentes[i].opciones.splice(j, 1);
  if (acc === "op-primera") d.componentes[i].opciones.unshift(...d.componentes[i].opciones.splice(j, 1));
  if (acc === "precio-quitar") d.precios.splice(i, 1);
  if (acc === "precio-nuevo") {
    const u = d.precios.at(-1), hoy = aTexto(new Date()), desde = (parseInt(u?.max, 10) || 1) + 1;
    d.precios.push({ min: desde, max: desde + 1, inicio: u?.inicio || hoy, fin: u?.fin || `${Number(hoy.slice(0, 4)) + 1}-12-14` });
  }
  paqRepintar();
});
$("tarContenido").addEventListener("input", (e) => {
  const t = e.target, d = tar.editando?.tipo === "paquete" ? tar.editando.datos : null;
  if (!d) return;
  if (t.dataset.paqC) d[t.dataset.paqC] = t.type === "checkbox" ? t.checked : t.value;
  if (t.dataset.paqComp) d.componentes[t.closest("[data-i]").dataset.i].etiqueta = t.value;
  if (t.dataset.paqP) d.precios[t.closest("[data-i]").dataset.i][t.dataset.paqP] = t.value;
  if (t.dataset.paqO) {
    const caja = t.closest(".paq-op"), o = d.componentes[caja.dataset.i].opciones[caja.dataset.j];
    if (t.dataset.paqO === "servicio") {
      const x = (app.opcionesTarifario || []).find((k) => k.servicio_id && `${k.nombre} · ${k.operador}` === t.value);
      o.servicio_id = x?.servicio_id ?? null; o.texto = t.value;
      t.classList.toggle("paq-mal", !x);
    } else o[t.dataset.paqO] = t.value;
  }
});
$("tarContenido").addEventListener("change", (e) => {
  if (tar.editando?.tipo === "paquete" && e.target.matches("[data-paq-o], [data-paq-p], [data-paq-comp]")) paqPintarCostos();
});
