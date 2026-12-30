// =====================================================
// PANTALLA DE LA OFICINA: pizarra de ingresos sin usuario (solo lectura)
// La primera vez el equipo crea una llave secreta, la guarda en este navegador y muestra
// un código de 6 números. Un administrador lo autoriza en Configuración › Pantallas.
// Después abre directo. Cada 10 segundos solo pregunta si hubo cambios (casi sin transferencia).
// No usa el resto del panel, para que pese muy poco.
// =====================================================
(() => {
  const $ = (id) => document.getElementById(id);
  const CADA = 10000, CLAVE = "thotPantallaLlave";
  const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  let v = null, hoy = null, fallos = 0, ultimaOk = null, firmas = null, codigoVence = 0, turno = null;

  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const horaCR = (d) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/Costa_Rica" });
  const hora = (h, corta) => { const [a, b] = h.split(":").map(Number); return `${a % 12 || 12}:${String(b).padStart(2, "0")}${corta ? "" : a < 12 ? " a. m." : " p. m."}`; };
  const horaTexto = (i) => i.modo === "fija" ? hora(i.h) : i.modo === "rango" ? `${hora(i.h, true)} – ${hora(i.h2, true)}` : "Sin hora";
  const sumar = (t, n) => { const d = new Date(t + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const corto = (i) => esc(i.casa.replace(/^Villas? /, ""));   // columnas angostas
  const pn = (i) => `${i.p ?? "—"}P ${i.n ?? "—"}N`;
  const orden = (a, b) => !!a.ok - !!b.ok || (a.ok ? a.ok.localeCompare(b.ok) : (a.h || "").localeCompare(b.h || "") || a.casa.localeCompare(b.casa));

  function llave() {
    let k = null;
    try { k = localStorage.getItem(CLAVE); } catch { /* se avisa abajo */ }
    if (k) return k;
    k = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    try { localStorage.setItem(CLAVE, k); } catch {
      $("codigoNota").textContent = "Este navegador no permite guardar la autorización. Ábrelo en una ventana normal (no de incógnito).";
    }
    return k;
  }
  const mia = llave();

  async function llamar(fn, cuerpo) {
    const corte = new AbortController();
    const t = setTimeout(() => corte.abort(), 9000);
    try {
      const r = await fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: "POST", signal: corte.signal, cache: "no-store",
        headers: { "Content-Type": "application/json", apikey: CONFIG.supabaseKey }, body: JSON.stringify(cuerpo)
      });
      if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  async function revisar() {
    clearTimeout(turno);
    let espera = CADA;
    try {
      const d = await llamar("pantalla_datos", { p_llave: mia, p_v: v });
      fallos = 0; ultimaOk = new Date();
      if (d.estado === "sin_autorizar") { v = null; firmas = null; await pedirCodigo(); espera = 4000; }
      else if (d.ingresos) {
        if (hoy && d.hoy !== hoy) return location.reload();   // día nuevo: se recarga y toma la versión nueva del programa
        hoy = d.hoy; v = d.v; pintar(d);
      }
    } catch (e) { fallos++; console.warn(e); espera = 5000; }
    conexion();
    turno = setTimeout(revisar, espera);
  }

  async function pedirCodigo() {
    $("pizarra").hidden = true; $("espera").hidden = false;
    if (Date.now() < codigoVence - 20000) return;
    const c = await llamar("pantalla_codigo", { p_llave: mia });
    if (c.codigo) { $("codigo").textContent = `${c.codigo.slice(0, 3)} ${c.codigo.slice(3)}`; codigoVence = new Date(c.vence).getTime(); }
  }

  function conexion() {
    const mal = fallos >= 3;
    document.body.classList.toggle("sin-conexion", mal);
    $("conexion").textContent = mal ? `Sin conexión${ultimaOk ? ` · datos de las ${hora(horaCR(ultimaOk))}` : ""}` : "● Conectada";
    if (fallos && !$("espera").hidden) $("codigoNota").textContent = "Sin conexión a internet. Reintentando…";
    else if (!$("espera").hidden && $("codigoNota").textContent.startsWith("Sin conexión")) $("codigoNota").textContent = "El código cambia cada 10 minutos.";
  }

  function pintar(d) {
    $("espera").hidden = true; $("pizarra").hidden = false;
    codigoVence = 0;
    const lunes = sumar(d.hoy, -((new Date(d.hoy + "T12:00:00Z").getUTCDay() + 6) % 7));
    const nuevas = new Map(d.ingresos.map((i) => [i.id, JSON.stringify(i)]));
    const cambio = new Set(firmas ? d.ingresos.filter((i) => firmas.get(i.id) !== nuevas.get(i.id)).map((i) => i.id) : []);
    firmas = nuevas;
    const marca = (i) => (cambio.has(i.id) ? " cambio" : "");
    const dias = DIAS.map((nombre, k) => {
      const f = sumar(lunes, k), del = d.ingresos.filter((i) => i.f === f);
      return { nombre, f, ir: del.filter((i) => i.tipo === "ir").sort(orden), auto: del.filter((i) => i.tipo === "auto").sort((a, b) => a.casa.localeCompare(b.casa, "es", { numeric: true })) };
    });
    const h = dias.find((x) => x.f === d.hoy);
    const listos = h.ir.filter((i) => i.ok).length;
    $("cuentas").innerHTML = `<span class="va">${h.ir.length - listos} por atender</span><span class="ok">${listos} ${listos === 1 ? "completado" : "completados"}</span><span class="auto">${h.auto.length} ${h.auto.length === 1 ? "autónomo" : "autónomos"}</span>`;
    $("semana").style.setProperty("--cols", dias.map((x) => (x === h ? "minmax(0,3fr)" : "minmax(0,1fr)")).join(" "));

    const clase = (i) => (i.ok ? "ok" : i.modo === "pendiente" ? "falta" : "va");
    const deHoy = (i) => `
      <div class="caso ${clase(i)}${marca(i)}"><div class="hora">${i.ok ? "✓ " + hora(horaCR(i.ok)) : horaTexto(i)}</div>
        <div class="cuerpo"><div class="fila"><span class="casa corta">${esc(i.casa)}</span><span class="pn"><b>${i.p ?? "—"}P</b><b>${i.n ?? "—"}N</b></span></div>
        <div class="det corta">${i.rev ? '<b class="rev">⚠ Revisar</b> ' : ""}${esc(i.huesped || "Falta huésped")}${i.cobro ? ' <b class="cobro">$$</b>' : ""}${cambio.has(i.id) ? ' <b class="ahora">Cambió ahora</b>' : ""}${i.nota ? ` · ${esc(i.nota)}` : ""}</div></div></div>`;
    const otro = (i) => i.ok
      ? `<div class="mini ok${marca(i)}"><strong class="corta">✓ ${corto(i)}</strong>${pn(i)}${i.rev ? ' <b class="rev">⚠</b>' : ""}</div>`
      : `<div class="futuro ${clase(i)}${marca(i)}"><div class="hora corta">${horaTexto(i)}</div><div class="cuerpo"><strong class="corta">${corto(i)}</strong><div class="corta">${esc(i.huesped || "Falta huésped")}</div>${pn(i)}${i.rev ? ' <b class="rev">⚠</b>' : ""}</div></div>`;
    const auto = (i, esHoy) => `<div class="auto${marca(i)}"><span class="fl">➜</span><span class="corta"><strong>${esc(i.casa)}</strong>${esHoy ? ` ${esc(i.huesped || "")}${i.cobro ? ' <b class="cobro">$$</b>' : ""}${i.nota ? ` <span class="nota">· ${esc(i.nota)}</span>` : ""}` : ""}</span><span>${i.rev ? '<b class="rev">⚠</b> ' : ""}${pn(i)}</span></div>`;

    $("semana").innerHTML = dias.map((x) => {
      const esHoy = x === h, n = Number(x.f.slice(8));
      return `<section class="dia${esHoy ? " hoy" : ""}"><h2>${esHoy ? "Hoy, " + x.nombre.toLowerCase() : x.nombre} ${n}</h2><div class="lista">${x.ir.map(esHoy ? deHoy : otro).join("")}${x.auto.length ? `<div class="sep">Ingreso autónomo</div>${x.auto.map((i) => auto(i, esHoy)).join("")}` : ""}</div></section>`;
    }).join("");
    $("notas").hidden = !d.notas.length;
    $("notas").innerHTML = `<strong>Notas:</strong> ${d.notas.map((x) => esc(x.texto)).join(" · ")}`;
    $("cambio").innerHTML = d.cambio?.detalle ? `<b>Último cambio, ${hora(horaCR(d.cambio.en))}:</b> ${esc(d.cambio.detalle)}` : "";
    ajustar();
  }

  // Si algo no cabe (muchos ingresos, notas largas o una pantalla pequeña), la letra se reduce
  // lo necesario para que nada quede fuera ni cortado
  function ajustar() {
    if ($("pizarra").hidden) return;
    const n = $("notas");
    let k = 1;
    n.style.setProperty("--k", k);
    while (n.offsetHeight > innerHeight * 0.12 && k > 0.5) { k -= 0.05; n.style.setProperty("--k", k.toFixed(2)); }
    document.querySelectorAll(".dia").forEach((x) => {
      const l = x.querySelector(".lista");
      const casas = [...x.querySelectorAll(".casa, .auto strong, .mini strong, .futuro strong")].map((c) => c.closest(".corta") || c);
      const alto = () => l.scrollHeight > l.clientHeight + 1;
      const ancho = () => casas.some((c) => c.scrollWidth > c.clientWidth + 1);
      let k = 1;
      x.style.setProperty("--k", k);
      while ((alto() || (k > 0.7 && ancho())) && k > 0.3) { k -= 0.02; x.style.setProperty("--k", k.toFixed(2)); }
    });
  }

  // Televisores que recortan los bordes: teclas + y - agregan o quitan margen (se recuerda en este equipo)
  let borde = 0, avisoAjuste;
  try { borde = Number(localStorage.getItem("thotPantallaBorde")) || 0; } catch { /* sin almacenamiento */ }
  const ponerBorde = () => { document.documentElement.style.setProperty("--borde", borde); ajustar(); };
  ponerBorde();
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || !["+", "-"].includes(e.key)) return;
    borde = Math.min(8, Math.max(0, borde + (e.key === "+" ? 0.5 : -0.5)));
    try { localStorage.setItem("thotPantallaBorde", borde); } catch { /* sin almacenamiento */ }
    ponerBorde();
    document.querySelector(".ajuste")?.remove();
    const d = document.createElement("div");
    d.className = "ajuste"; d.textContent = `Margen de los bordes: ${String(borde).replace(".", ",")} %`;
    document.body.appendChild(d);
    clearTimeout(avisoAjuste); avisoAjuste = setTimeout(() => d.remove(), 2000);
  });
  addEventListener("resize", ajustar);
  document.fonts?.ready.then(ajustar);

  const tic = () => { $("reloj").textContent = hora(horaCR(new Date())); };
  tic(); setInterval(tic, 5000);

  // Pantalla completa con un clic (o F11), sin que el equipo se apague ni quede el puntero a la vista
  document.addEventListener("click", () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); });
  let q;
  const mover = () => { document.body.classList.remove("quieto"); clearTimeout(q); q = setTimeout(() => document.body.classList.add("quieto"), 3000); };
  document.addEventListener("mousemove", mover); mover();
  const despierta = async () => { try { await navigator.wakeLock?.request("screen"); } catch { /* no disponible */ } };
  despierta();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { despierta(); revisar(); } });
  addEventListener("online", revisar);

  $("espera").hidden = false;
  revisar();
})();
