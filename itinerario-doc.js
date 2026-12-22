// =====================================================
// ITINERARIO DE SERVICIOS — documento para el cliente
// Lo usan el panel (Itinerarios) y la página pública itinerario.html.
// No depende de panel.js. Arma el HTML del documento a partir de lo que
// devuelven itinerario_ver / ver_itinerario y lo exporta a PDF o JPG.
// =====================================================

const itdEsc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const itdUSD = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n) || 0);
const itdCRC = (n) => "₡" + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("es-CR", { maximumFractionDigits: 2 });
const itdMonto = (moneda, n) => (moneda === "CRC" ? itdCRC(n) : itdUSD(n));
const ITD_ESTADO = { cotizado: "itd-cot", proceso: "itd-pro", confirmado: "itd-con" };
const ITD_PERSONAS = [["adultos", "precio_adulto"], ["ninos", "precio_nino"], ["estudiantes", "precio_estudiante"], ["senior", "precio_senior"]];

// Textos fijos del documento en cada idioma
const ITD_TX = {
  es: {
    region: "es-CR", titulo: "Itinerario de servicios", archivo: "Itinerario", creacion: "Fecha de creación", cliente: "Cliente", propiedad: "Propiedad",
    estado: { cotizado: "Cotizado", proceso: "Proceso", confirmado: "Confirmado" },
    personas: { adultos: ["Adulto", "Adultos"], ninos: ["Niño", "Niños"], estudiantes: ["Estudiante", "Estudiantes"], senior: ["Senior", "Senior"] },
    proveedor: "Proveedor", hora: "Hora", en: "en", tarifaServicio: "Tarifa por servicio", porPersona: "por persona", incluye: "Incluye", nota: "Nota",
    servicios: "Servicios reservados", total: "Total del itinerario", prepagos: "Prepagos", saldo: "Saldo pendiente", sinSaldo: "Sin saldo", elaborado: "Elaborado por", cedula: "Cédula", pagina: "Página", de: "de",
    cuenta: (n, e) => (e === "proceso" ? `${n} en proceso` : `${n} ${e}${n === 1 ? "" : "s"}`),
    legal: "Este itinerario es informativo y no es una factura. Los servicios marcados como Cotizado o Proceso aún no están confirmados con el proveedor."
  },
  en: {
    region: "en-US", titulo: "Service itinerary", archivo: "Itinerary", creacion: "Date created", cliente: "Guest", propiedad: "Property",
    estado: { cotizado: "Quoted", proceso: "In process", confirmado: "Confirmed" },
    personas: { adultos: ["Adult", "Adults"], ninos: ["Child", "Children"], estudiantes: ["Student", "Students"], senior: ["Senior", "Seniors"] },
    proveedor: "Provider", hora: "Time", en: "at", tarifaServicio: "Rate per service", porPersona: "per person", incluye: "Includes", nota: "Note",
    servicios: "Services", total: "Itinerary total", prepagos: "Prepayments", saldo: "Balance due", sinSaldo: "Paid in full", elaborado: "Prepared by", cedula: "ID", pagina: "Page", de: "of",
    cuenta: (n, e) => `${n} ${{ cotizado: "quoted", proceso: "in process", confirmado: "confirmed" }[e]}`,
    legal: "This itinerary is for information only and is not an invoice. Services marked as Quoted or In process are not yet confirmed with the provider."
  }
};
const itdIdioma = (i) => (i === "en" ? "en" : "es");
// Texto escrito por el personal: en inglés usa su traducción guardada y, si no hay, el original
const itdTexto = (s, campo, idioma) => (idioma === "en" && s.en?.[campo]) || s[campo];

function itdFechaLarga(f, idioma) {
  const t = new Date(`${String(f).slice(0, 10)}T12:00:00`).toLocaleDateString(ITD_TX[itdIdioma(idioma)].region, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function itdFechaCreacion(ts, idioma) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  // En inglés el mes va con letras: 12/11 se lee distinto en cada país
  if (idioma === "en") return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · ${p(d.getHours())}:${p(d.getMinutes())}`;
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} · ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Personas como texto: "2 Adultos, 1 Niño"
function itdPersonasTexto(s, idioma) {
  const P = ITD_TX[itdIdioma(idioma)].personas;
  return ITD_PERSONAS.filter(([k]) => Number(s[k]) > 0)
    .map(([k]) => `${s[k]} ${P[k][Number(s[k]) === 1 ? 0 : 1]}`).join(", ");
}

// Totales por moneda, conteo por estado, prepagos y saldo
function itdTotales(doc) {
  const t = { USD: 0, CRC: 0, n: doc.servicios.length, estados: { confirmado: 0, proceso: 0, cotizado: 0 } };
  doc.servicios.forEach((s) => {
    t[s.moneda === "CRC" ? "CRC" : "USD"] += Number(s.subtotal) || 0;
    t.estados[s.estado] = (t.estados[s.estado] || 0) + 1;
  });
  t.preUSD = Number(doc.prepago_usd) || 0;
  t.preCRC = Number(doc.prepago_crc) || 0;
  t.saldoUSD = Math.max(0, Math.round((t.USD - t.preUSD) * 100) / 100);
  t.saldoCRC = Math.max(0, Math.round((t.CRC - t.preCRC) * 100) / 100);
  return t;
}

function itdServicioHTML(s, corte = true, idioma = "es") {
  const L = ITD_TX[itdIdioma(idioma)];
  const estado = ITD_ESTADO[s.estado] ? s.estado : "cotizado";
  const incluye = itdTexto(s, "incluye", idioma), notas = itdTexto(s, "notas", idioma);
  const linea1 = [s.proveedor ? `${L.proveedor}: ${itdEsc(s.proveedor)}` : "", s.hora ? `${L.hora}: ${itdEsc(s.hora)}` : ""].filter(Boolean);
  let linea2 = "";
  if (s.transporte) {
    const pu = s.pickup_lugar ? `Pick up${s.pickup_hora ? " " + itdEsc(s.pickup_hora) : ""} ${L.en} ${itdEsc(s.pickup_lugar)}` : (s.pickup_hora ? `Pick up ${itdEsc(s.pickup_hora)}` : "");
    const dr = s.dropoff_lugar ? `Drop off ${L.en} ${itdEsc(s.dropoff_lugar)}` : "";
    linea2 = [pu, dr].filter(Boolean).join(" · ");
  }
  let precios;
  if (s.tarifa_modo === "servicio") {
    const pers = itdPersonasTexto(s, idioma);
    precios = `<div class="itd-ln"><span>${L.tarifaServicio}${pers ? ` (${itdEsc(pers)})` : ""}</span><span>${itdMonto(s.moneda, s.precio_servicio)}</span></div>`;
  } else {
    precios = ITD_PERSONAS.filter(([k]) => Number(s[k]) > 0).map(([k, pk]) => {
      const n = Number(s[k]);
      return `<div class="itd-ln"><span>${n} ${L.personas[k][n === 1 ? 0 : 1]} × ${itdMonto(s.moneda, s[pk])} ${L.porPersona}</span><span>${itdMonto(s.moneda, n * Number(s[pk]))}</span></div>`;
    }).join("");
  }
  return `
    <div class="itd-svc"${corte ? " data-corte" : ""}>
      <div class="itd-svc-cab">
        <div class="itd-svc-id">${s.orden_p ? `<strong>${itdEsc(s.orden_p)}</strong>` : ""}<span class="itd-chip ${ITD_ESTADO[estado]}"><span class="itd-dot"></span>${L.estado[estado]}</span></div>
        <div class="itd-sub">Subtotal <strong>${itdMonto(s.moneda, s.subtotal)}</strong></div>
      </div>
      <div class="itd-svc-nombre">${itdEsc(itdTexto(s, "servicio", idioma))}</div>
      ${incluye ? `<div class="itd-svc-det">${L.incluye}: ${itdEsc(incluye)}</div>` : ""}
      ${linea1.length || linea2 ? `<div class="itd-svc-det">${linea1.join(" · ")}${linea2 ? `${linea1.length ? "<br>" : ""}${linea2}` : ""}</div>` : ""}
      <div class="itd-precios">${precios}</div>
      ${notas ? `<div class="itd-nota"><strong>${L.nota}:</strong> ${itdEsc(notas)}</div>` : ""}
    </div>`;
}

// HTML completo del documento (raíz .itd)
function itdHTML(doc, idioma = "es") {
  const L = ITD_TX[itdIdioma(idioma)];
  const dias = [];
  doc.servicios.forEach((s) => {
    const ult = dias[dias.length - 1];
    if (ult && ult.fecha === s.fecha) ult.lista.push(s);
    else dias.push({ fecha: s.fecha, lista: [s] });
  });
  const t = itdTotales(doc);
  const e = doc.empresa || {};
  const estados = ["confirmado", "proceso", "cotizado"].filter((k) => t.estados[k]).map((k) => L.cuenta(t.estados[k], k)).join(" · ");
  const total = [t.USD || !t.CRC ? `<div class="itd-grande">${itdUSD(t.USD)}</div>` : "", t.CRC ? `<div class="${t.USD ? "itd-medio" : "itd-grande"}">${t.USD ? "+ " : ""}${itdCRC(t.CRC)}</div>` : ""].join("");
  const prepago = [t.preUSD || !t.preCRC ? itdUSD(t.preUSD) : "", t.preCRC ? itdCRC(t.preCRC) : ""].filter(Boolean).join(" · ");
  const saldo = [t.saldoUSD ? itdUSD(t.saldoUSD) : "", t.saldoCRC ? itdCRC(t.saldoCRC) : ""].filter(Boolean).join(" · ");
  const datosEmpresa = [e.nombre_legal, e.cedula ? `${L.cedula} ${e.cedula}` : "", e.direccion, e.movil, e.correo].filter(Boolean).map(itdEsc).join(" · ");
  return `
  <div class="itd" lang="${itdIdioma(idioma)}">
    <div class="itd-cab" data-corte>
      ${e.logo ? `<img class="itd-logo" src="${itdEsc(e.logo)}" alt="${itdEsc(e.nombre_legal || "The House of Tours")}" crossorigin="anonymous">` : `<div class="itd-marca">The House of Tours</div>`}
      <div class="itd-creado"><div class="itd-lbl">${L.creacion}</div><div class="itd-creado-v">${itdFechaCreacion(doc.creado_en, idioma)}</div></div>
    </div>
    <h1 class="itd-titulo">${L.titulo}</h1>
    <div class="itd-cliente">
      <div><div class="itd-lbl">${L.cliente}</div><div class="itd-val">${itdEsc(doc.cliente)}</div></div>
      <div><div class="itd-lbl">${L.propiedad}</div><div class="itd-val">${itdEsc(doc.propiedad || "—")}</div></div>
    </div>
    ${dias.map((d) => `
      <div class="itd-dia">
        <h2 class="itd-dia-t" data-corte>${itdFechaLarga(d.fecha, idioma)}</h2>
        ${d.lista.map((s, i) => itdServicioHTML(s, i > 0, idioma)).join("")}
      </div>`).join("")}
    <div class="itd-pie" data-corte>
      <div class="itd-pie-grid">
        <div><div class="itd-lbl">${L.servicios}</div><div class="itd-grande">${t.n}</div><div class="itd-peq">${estados}</div></div>
        <div><div class="itd-lbl">${L.total}</div>${total}</div>
        <div><div class="itd-lbl">${L.prepagos}</div><div class="itd-grande">${prepago}</div></div>
      </div>
      ${saldo ? `<div class="itd-saldo"><span>${L.saldo}</span><strong>${saldo}</strong></div>` : `<div class="itd-saldo itd-pagado"><span>${L.saldo}</span><strong>${L.sinSaldo}</strong></div>`}
      <div class="itd-elab">${L.elaborado}: <strong>${itdEsc(doc.elaborado_por || "")}</strong></div>
    </div>
    <div class="itd-legal" data-corte>${L.legal}${datosEmpresa ? `<br>${datosEmpresa}` : ""}</div>
  </div>`;
}

// ---------- Exportar a PDF o JPG ----------
// Se dibuja el documento en tamaño carta (816 × 1056 px a 96 ppp) y se corta por páginas
// entre bloques (día, servicio, pie) para no partir un servicio a la mitad.
const ITD_HOJA = { w: 816, h: 1056, margen: 48 };
let itdLibs = null;
function itdCargarLibrerias() {
  if (window.html2canvas && window.jspdf) return Promise.resolve();
  if (itdLibs) return itdLibs;
  const cargar = (src) => new Promise((ok, mal) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar " + src));
    document.head.appendChild(s);
  });
  itdLibs = Promise.all([
    window.html2canvas ? null : cargar("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"),
    window.jspdf ? null : cargar("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js")
  ]).catch((e) => { itdLibs = null; throw e; });
  return itdLibs;
}

// Devuelve una lista de lienzos (uno por página carta)
async function itdPaginas(doc, idioma = "es") {
  const L = ITD_TX[itdIdioma(idioma)];
  await itdCargarLibrerias();
  const caja = document.createElement("div");
  caja.className = "itd-exportar";
  caja.innerHTML = itdHTML(doc, idioma);
  document.body.appendChild(caja);
  try {
    const raiz = caja.querySelector(".itd");
    await Promise.all([...raiz.querySelectorAll("img")].map((img) => img.complete ? null : new Promise((ok) => { img.onload = ok; img.onerror = ok; })));
    if (document.fonts?.ready) await document.fonts.ready;
    const escala = 2;
    const lienzo = await window.html2canvas(raiz, { scale: escala, backgroundColor: "#ffffff", useCORS: true, logging: false, width: ITD_HOJA.w, windowWidth: ITD_HOJA.w });
    const top0 = raiz.getBoundingClientRect().top;
    const cortes = [...raiz.querySelectorAll("[data-corte]")].map((el) => el.getBoundingClientRect().top - top0).sort((a, b) => a - b);
    const total = raiz.offsetHeight;
    const util = ITD_HOJA.h - ITD_HOJA.margen * 2;
    const paginas = [];
    // Si se pasa poco de una hoja (hasta 12 %), se reduce un poco para que quepa en una sola
    if (total > util && total <= util * 1.12) {
      const f = util / total;
      const pg = document.createElement("canvas");
      pg.width = ITD_HOJA.w * escala; pg.height = ITD_HOJA.h * escala;
      const cx = pg.getContext("2d");
      cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, pg.width, pg.height);
      const ancho = pg.width * f;
      cx.drawImage(lienzo, 0, 0, lienzo.width, total * escala, (pg.width - ancho) / 2, ITD_HOJA.margen * escala, ancho, util * escala);
      return [pg];
    }
    let y = 0;
    while (y < total - 1) {
      let fin = y + util;
      if (fin < total) {
        const cand = cortes.filter((c) => c > y + util * 0.3 && c <= fin);
        if (cand.length) fin = cand[cand.length - 1];
      } else fin = total;
      const pg = document.createElement("canvas");
      pg.width = ITD_HOJA.w * escala; pg.height = ITD_HOJA.h * escala;
      const cx = pg.getContext("2d");
      cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, pg.width, pg.height);
      const alto = Math.min(fin - y, util);
      cx.drawImage(lienzo, 0, y * escala, lienzo.width, alto * escala, 0, ITD_HOJA.margen * escala, pg.width, alto * escala);
      paginas.push(pg);
      y += alto;
    }
    if (paginas.length > 1) paginas.forEach((pg, i) => {   // número de página al pie
      const cx = pg.getContext("2d");
      cx.fillStyle = "#5B6B72"; cx.font = `${12 * escala}px Karla, Segoe UI, sans-serif`; cx.textAlign = "right";
      cx.fillText(`${doc.numero} · ${L.pagina} ${i + 1} ${L.de} ${paginas.length}`, (ITD_HOJA.w - 56) * escala, (ITD_HOJA.h - 20) * escala);
    });
    return paginas;
  } finally {
    caja.remove();
  }
}

function itdDescargar(url, nombre) {
  const a = document.createElement("a");
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
}

// formato: "pdf" | "jpg"
async function itdExportar(doc, formato, idioma = "es") {
  const paginas = await itdPaginas(doc, idioma);
  const base = `${ITD_TX[itdIdioma(idioma)].archivo} ${doc.numero} ${doc.cliente}`.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim();
  if (formato === "pdf") {
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
    paginas.forEach((pg, i) => {
      if (i) pdf.addPage("letter", "portrait");
      pdf.addImage(pg.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 612, 792);
    });
    pdf.save(`${base}.pdf`);
  } else {
    for (let i = 0; i < paginas.length; i++) {
      const blob = await new Promise((ok) => paginas[i].toBlob(ok, "image/jpeg", 0.92));
      const url = URL.createObjectURL(blob);
      itdDescargar(url, paginas.length > 1 ? `${base} - ${i + 1}.jpg` : `${base}.jpg`);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (i < paginas.length - 1) await new Promise((r) => setTimeout(r, 400));
    }
  }
  return paginas.length;
}

// Imprime las mismas páginas carta del PDF
async function itdImprimir(doc, idioma = "es") {
  const paginas = await itdPaginas(doc, idioma);
  document.getElementById("itdImpresion")?.remove();
  const f = document.createElement("iframe");
  f.id = "itdImpresion";
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(f);
  const d = f.contentDocument;
  d.open();
  d.write(`<!doctype html><title>${itdEsc(`${ITD_TX[itdIdioma(idioma)].archivo} ${doc.numero}`)}</title><style>@page{size:letter portrait;margin:0}body{margin:0}img{display:block;width:100%;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style>${paginas.map((p) => `<img src="${p.toDataURL("image/jpeg", 0.92)}">`).join("")}`);
  d.close();
  await Promise.all([...d.images].map((i) => i.decode().catch(() => {})));
  f.contentWindow.focus();
  f.contentWindow.print();
}
