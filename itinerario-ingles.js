// =====================================================
// ITINERARIOS EN INGLÉS — propuestas de traducción para los textos que escribe el personal
// (servicio, incluye, notas). Es un glosario, no un traductor: el usuario revisa y corrige
// el texto en «Imprimir / Enviar» antes de usarlo. Se carga antes de itinerarios.js.
// =====================================================
const ITN_GLOSARIO = [
  // Frases (primero las más largas)
  ["transporte privado", "private transport"], ["tour privado", "private tour"], ["combinado privado", "private combo tour"],
  ["tour combinado", "combo tour"], ["guía tour combinado", "combo tour guide"], ["guía tour medio combo", "half combo tour guide"], ["servicio guía medio combo", "half combo guide service"],
  ["guía tour de medio día", "half-day tour guide"], ["servicio guía medio día", "half-day guide service"], ["servicio guía full day", "full-day guide service"], ["guía tour a río celeste", "Río Celeste tour guide"],
  ["entrada + almuerzo o cena", "admission + lunch or dinner"], ["entrada al volcán", "volcano entrance"], ["entrada volcán", "volcano entrance"], ["entrada a la catarata", "waterfall entrance"],
  ["entrada a místico", "Místico Park entrance"], ["entrada al parque", "park entrance"], ["entrada a termales", "hot springs entrance"],
  ["pase del día", "day pass"], ["solo termales", "hot springs only"], ["aguas termales con cena", "hot springs with dinner"], ["aguas termales", "hot springs"], ["termales", "hot springs"],
  ["caminata puentes colgantes", "hanging bridges walk"], ["puentes colgantes", "hanging bridges"], ["caminata nocturna", "night walk"], ["tour nocturno", "night tour"],
  ["caminata al volcán", "volcano hike"], ["caminata volcán", "volcano hike"], ["caminata sendero volcán arenal", "Arenal Volcano trail hike"], ["caminata ecologica", "nature walk"], ["caminata ecológica", "nature walk"], ["caminatas de historia natural", "natural history walks"], ["caminata", "hike"],
  ["senderismo en", "hiking at"], ["volcán arenal parque nacional", "Arenal Volcano National Park"], ["parque nacional volcán tenorio", "Tenorio Volcano National Park"], ["volcán arenal", "Arenal Volcano"],
  ["observación de aves", "bird watching"], ["observación de perezosos", "sloth watching"], ["tour responsable de perezosos", "responsible sloth tour"], ["tour de perezosos", "sloth tour"], ["tour de perezoso", "sloth tour"], ["perezosos", "sloths"], ["perezoso", "sloth"], ["peresozo", "sloth tour"],
  ["cabalgata a caratara la fortuna", "horseback ride to La Fortuna Waterfall"], ["cabalgata río o volcán", "river or volcano horseback ride"], ["cabalgata volcán arenal", "Arenal Volcano horseback ride"], ["cabalgata río arenal", "Arenal River horseback ride"], ["cabalgata corta", "short horseback ride"], ["cabalgata río", "river horseback ride"], ["cabalgata", "horseback ride"], ["tour a caballo", "horseback riding tour"],
  ["refugio de vida silvestre caño negro en bote", "Caño Negro Wildlife Refuge boat tour"], ["tour campesino y clase de tortillas", "farm tour and tortilla class"], ["tour de chocolate", "chocolate tour"], ["café & chocolate", "coffee & chocolate"],
  ["cargo extra por hora de espera", "extra charge per waiting hour"], ["admisión y alimentación", "admission and meal"], ["con alimentación", "with meal"], ["alimentación", "meal"], ["admisión", "admission"],
  ["río peñas blancas", "Peñas Blancas River"], ["río sarapiquí", "Sarapiquí River"], ["río balsa", "Balsa River"], ["río arenal", "Arenal River"], ["rafting clase", "rafting class"],
  ["safari float en balsa", "safari float by raft"], ["safari float en kayak", "safari float by kayak"], ["en kayak", "by kayak"], ["en bote", "by boat"], ["a aeropuerto", "to airport"], ["aeropuerto sjo", "SJO airport"], ["aeropuerto lib.", "LIB airport"], ["aeropuerto", "airport"], ["ato int.", "Int'l airport"], ["ato", "airport"],
  ["inglés o español", "English or Spanish"], ["autoguiado / sin guía", "self-guided / no guide"], ["autoguiado", "self-guided"], ["guiado", "guided"], ["sin guía", "without guide"], ["con guía", "with guide"], ["guía bilingüe", "bilingual guide"], ["guía", "guide"],
  ["sin transporte", "without transport"], ["sin termales", "without hot springs"], ["sin almuerzo", "without lunch"], ["sin lunch", "without lunch"], ["transporte incluido", "transport included"], ["transporte", "transport"],
  ["almuerzo tour", "tour lunch"], ["almuerzo o cena", "lunch or dinner"], ["almuerzo", "lunch"], ["desayuno", "breakfast"], ["cena", "dinner"], ["comidas", "meals"], ["comida", "meal"], ["merienda", "snack"], ["bebidas", "drinks"], ["bebida", "drink"], ["agua", "water"],
  ["compartido", "shared"], ["privado", "private"], ["grupo", "group"], ["entradas", "entrance fees"], ["entrada", "entrance"], ["teleférico", "aerial tram"], ["teleferico", "aerial tram"],
  ["catarata", "waterfall"], ["volcán", "volcano"], ["volcan", "volcano"], ["puentes", "bridges"], ["río celeste", "Río Celeste"], ["ato liberia", "Liberia Airport"], ["zona cedro", "Zona Cedro"], ["río", "river"], ["equipo", "equipment"], ["centro", "downtown"], ["zona", "zone"], ["sesión de", "session of"],
  ["actividades", "activities"], ["actividad", "activity"], ["personas", "people"], ["persona", "person"], ["horas", "hours"], ["hora", "hour"], ["días", "days"], ["día", "day"], ["medio", "half"],
  // Notas frecuentes
  ["años", "years old"], ["niños", "children"], ["niño", "child"], ["niña", "child"], ["adultos", "adults"], ["adulto", "adult"], ["bebé", "infant"], ["llevar", "bring"], ["traer", "bring"], ["ropa cómoda", "comfortable clothes"], ["ropa extra", "extra clothes"], ["zapatos cerrados", "closed-toe shoes"], ["repelente", "insect repellent"], ["bloqueador solar", "sunscreen"], ["bloqueador", "sunscreen"], ["traje de baño", "swimsuit"], ["toalla", "towel"], ["pasaporte", "passport"],
  ["incluye", "includes"], ["no incluye", "does not include"], ["punto de encuentro", "meeting point"], ["por confirmar", "to be confirmed"], ["pendiente", "pending"], ["alérgico", "allergic"], ["alérgica", "allergic"], ["vegetariano", "vegetarian"], ["vegetariana", "vegetarian"],
  ["con", "with"], ["sin", "without"], ["y", "and"], ["e", "and"], ["o", "or"], ["por", "per"]
].sort((a, b) => b[0].length - a[0].length);

function itnProponerIngles(texto) {
  const mapa = new Map(ITN_GLOSARIO.map(([es, en]) => [es, en]));
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![\\p{L}\\p{N}.])(${ITN_GLOSARIO.map(([es]) => esc(es)).join("|")})(?![\\p{L}\\p{N}]|\\.\\p{L})`, "giu");
  return String(texto || "").replace(re, (m) => {
    const en = mapa.get(m.toLowerCase());
    if (m === m.toUpperCase() && m.length > 3) return en.toUpperCase();
    return m[0] !== m[0].toLowerCase() ? en.charAt(0).toUpperCase() + en.slice(1) : en;
  });
}
