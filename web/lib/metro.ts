// Logica determinista: todas las cifras salen de los JSON en /data (generados por los scripts de Python).
import red from "@/data/red.json";
import presionData from "@/data/presion.json";
import horasData from "@/data/horas_por_linea.json";
import recsData from "@/data/recomendaciones.json";
import hallazgosData from "@/data/hallazgos.json";
import perfil from "@/data/perfil.json";
import frecuenciasData from "@/data/frecuencias.json";

export type TipoDia = "habil" | "sabado" | "domingo";
export type Modo = "rapido" | "tranquilo";
export type Nodo = { id: string; nombre: string; linea: string; modo: string; lon: number; lat: number };
type Arista = { a: string; b: string; min: number; tipo: "viaje" | "transbordo"; linea?: string; metros?: number };

const ARISTAS = red.aristas as Arista[];

/**
 * Dos paradas con el mismo nombre solo son la misma estacion si hay transbordo entre ellas (estan cerca).
 * Si no (p. ej. Prado de la Linea A y Prado del Metroplus 2, a ~700 m), se les agrega la linea al nombre
 * para que el buscador, el mapa y las rutas no las traten como una sola.
 */
function separarHomonimas(nodos: Nodo[]): Nodo[] {
  const clave = (n: Nodo) => n.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  const padre = new Map(nodos.map((n) => [n.id, n.id]));
  const raiz = (x: string): string => (padre.get(x) === x ? x : raiz(padre.get(x)!));
  for (const a of ARISTAS) if (a.tipo === "transbordo") padre.set(raiz(a.a), raiz(a.b));
  const grupos = new Map<string, Set<string>>();
  for (const n of nodos) grupos.set(clave(n), (grupos.get(clave(n)) ?? new Set()).add(raiz(n.id)));
  const tipo: Record<string, string> = { Metro: "Metro", Tranvia: "Tranvía", Cable: "Metrocable", Metroplus: "Metroplús", Bus: "Bus" };
  return nodos.map((n) => (grupos.get(clave(n))!.size > 1
    ? { ...n, nombre: `${n.nombre} (${tipo[n.modo] ?? n.modo} ${n.linea})` }
    : n));
}
export const NODOS = separarHomonimas(red.nodos as Nodo[]);
export const LINEAS = red.lineas as Record<
  string,
  { modo: string; min_recorrido: number; frecuencia_pico_min: number; capacidad_pas_hora_sentido: number }
>;
export const FUENTE = red.fuente as string;
export const NOTA_ACCESIBILIDAD = red.accesibilidad as string;
export const FECHA_CORTE = perfil.fecha_max as string;
export const HALLAZGOS = hallazgosData as { linea: string; frase: string }[];

type Serie = Record<string, number>;
const PRESION = presionData as Record<string, Record<string, Serie>>;
const HORAS = horasData as Record<string, Record<string, Serie>>;
const RECS = recsData as Record<
  string,
  Record<string, { hora_pico: number; pasajeros_pico: number; horas_tranquilas: number[]; reduccion_vs_pico_pct: number }>
>;

export const NOMBRE_LINEA: Record<string, string> = {
  A: "Metro A (Niquía – La Estrella)",
  B: "Metro B (San Antonio – San Javier)",
  T: "Tranvía T (San Antonio – Oriente)",
  H: "Cable H (Oriente – Villa Sierra)",
  J: "Cable J (San Javier – La Aurora)",
  K: "Cable K (Acevedo – Santo Domingo)",
  L: "Cable L (Santo Domingo – Arví)",
  M: "Cable M (Miraflores – Trece de Noviembre)",
  P: "Cable P (Acevedo – El Progreso)",
  "1": "Metroplús 1 (U. de M. – Parque Aranjuez, Av. Ferrocarril)",
  "2": "Metroplús 2 (U. de M. – Parque Aranjuez, Av. Oriental)",
  O: "Bus O (Caribe – La Palma, Av. 80)",
};
export const COLOR_LINEA: Record<string, string> = {
  A: "#0a5bab", B: "#f07f1a", T: "#1fa637", H: "#e5007e", J: "#f2c500", K: "#9cc93a",
  L: "#8b5a1e", M: "#6f2c91", P: "#e30613", "1": "#00707f", "2": "#5fa8ae", O: "#ef8f8f",
};

/** Orden de presentacion: metro, tranvia, cables, Metroplus y bus. */
export const ORDEN_LINEAS = ["A", "B", "T", "H", "J", "K", "L", "M", "P", "1", "2", "O"];

/** Nombre corto y extremos de cada linea, para la interfaz. */
export const LINEA_INFO: Record<string, { tipo: string; extremos: string }> = {
  A: { tipo: "Metro", extremos: "Niquía – La Estrella" },
  B: { tipo: "Metro", extremos: "San Antonio – San Javier" },
  T: { tipo: "Tranvía", extremos: "San Antonio – Oriente" },
  H: { tipo: "Metrocable", extremos: "Oriente – Villa Sierra" },
  J: { tipo: "Metrocable", extremos: "San Javier – La Aurora" },
  K: { tipo: "Metrocable", extremos: "Acevedo – Santo Domingo" },
  L: { tipo: "Metrocable", extremos: "Santo Domingo – Arví" },
  M: { tipo: "Metrocable", extremos: "Miraflores – 13 de Noviembre" },
  P: { tipo: "Metrocable", extremos: "Acevedo – El Progreso" },
  "1": { tipo: "Metroplús", extremos: "U. de Medellín – Parque Aranjuez" },
  "2": { tipo: "Metroplús", extremos: "U. de Medellín – Parque Aranjuez" },
  O: { tipo: "Bus", extremos: "Caribe – La Palma" },
};

const claveLinea = (c: string) => `LINEA ${c === "T" ? "T-A" : c}`;
const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

export const tipoDiaDe = (d: Date): TipoDia => (d.getDay() === 6 ? "sabado" : d.getDay() === 0 ? "domingo" : "habil");

/** Estaciones unicas por nombre (para selectores), con sus lineas. */
export function estacionesUnicas() {
  const m = new Map<string, { nombre: string; lineas: string[]; lon: number; lat: number }>();
  for (const n of NODOS) {
    const k = norm(n.nombre);
    const e = m.get(k);
    if (e) e.lineas.push(n.linea);
    else m.set(k, { nombre: n.nombre, lineas: [n.linea], lon: n.lon, lat: n.lat });
  }
  const pos = (l: string) => ORDEN_LINEAS.indexOf(l);
  for (const e of m.values()) e.lineas.sort((a, b) => pos(a) - pos(b));
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Estaciones de cada linea en el orden del recorrido (para el buscador agrupado). */
export function estacionesPorLinea(): { linea: string; estaciones: string[] }[] {
  const nombre = new Map(NODOS.map((n) => [n.id, n.nombre]));
  return ORDEN_LINEAS.map((l) => {
    const tramos = ARISTAS.filter((a) => a.tipo === "viaje" && a.linea === l);
    const ids = tramos.length ? [tramos[0].a, ...tramos.map((a) => a.b)] : NODOS.filter((n) => n.linea === l).map((n) => n.id);
    return { linea: l, estaciones: [...new Set(ids.map((id) => nombre.get(id)!))] };
  }).filter((g) => g.estaciones.length);
}

/** Busca una estacion por nombre aproximado (para el asistente). */
export function buscarEstacion(texto: string): string | null {
  const t = norm(texto).replace(/^ESTACION /, "");
  const nombres = estacionesUnicas().map((e) => e.nombre);
  return (
    nombres.find((n) => norm(n) === t) ??
    nombres.find((n) => norm(n).startsWith(t)) ??
    nombres.find((n) => norm(n).includes(t) || t.includes(norm(n))) ??
    null
  );
}

export function presion(linea: string, td: TipoDia, hora: number): number | null {
  return PRESION[linea]?.[td]?.[String(hora)] ?? null;
}

export function nivelPresion(p: number | null): "baja" | "media" | "alta" | "sin dato" {
  if (p == null) return "sin dato";
  return p < 0.6 ? "baja" : p < 1.2 ? "media" : "alta";
}

// ---------------------------------------------------------------------------
// Tiempo segun hora y sentido.
// - Frecuencias: GTFS del Metro (cuantos trenes salen de cada estacion, en cada sentido, en cada hora).
// - Tiempos de recorrido: lamina oficial 2021 (los del GTFS no son creibles, ver data/procesar_gtfs.py).
// - Hora pico: segundos extra por estacion cuando el tren va lleno (referencia medida en Londres).
// Lo que no sale de un dato es un SUPUESTO y se lista en `supuestos` de cada ruta.
// ---------------------------------------------------------------------------
type Patron = { paradas: string[]; salidas: Partial<Record<TipoDia, number[][]>> };
const FREC = (frecuenciasData as { lineas: Record<string, Patron[]> }).lineas;
export const VIGENCIA_GTFS = (frecuenciasData as { vigencia: string }).vigencia;

const CAMINATA_MIN = 3; // caminata de un transbordo (supuesto ya documentado en construir_red.py)
const INTERVALO_MAX_X = 3; // respaldo sin GTFS: fuera de pico el tren pasa a lo sumo 3 veces mas espaciado
const TRENES_MAX_DEJAR_PASAR = 2;
// Hora pico: con el tren lleno cada parada dura mas. En la linea Victoria de Londres, en hora pico, las
// estaciones con mas gente tienen paradas de 36 a 49 s y las de poca gente menos de 35 s, y una parada donde
// todos suben dura 24 s (Tortainchai et al., 2022). Se toman 15 s extra por estacion con el tren lleno.
const EXTRA_PARADA_LLENO_MIN = 15 / 60;

const nodoPorId = new Map(NODOS.map((n) => [n.id, n]));
// Centro de la red: San Antonio (cruce de A, B y T). Sirve para saber si un tramo va hacia el centro o se aleja.
const CENTRO = nodoPorId.get("A:SAN ANTONIO") ?? NODOS[0];
const distCentro = (id: string) => {
  const n = nodoPorId.get(id)!;
  return Math.hypot((n.lon - CENTRO.lon) * Math.cos((CENTRO.lat * Math.PI) / 180), n.lat - CENTRO.lat);
};

/** Trenes que salen de `desde` hacia `hasta` (sin cambiar de tren) en esa hora, segun el GTFS. null = sin GTFS. */
export function trenesPorHora(linea: string, td: TipoDia, hora: number, desde: string, hasta: string): number | null {
  const pats = FREC[linea];
  if (!pats?.length) return null;
  let n = 0;
  for (const p of pats) {
    const i = p.paradas.indexOf(desde);
    const j = p.paradas.indexOf(hasta);
    if (i >= 0 && j > i) n += p.salidas[td]?.[i]?.[hora] ?? 0;
  }
  return n;
}

/** Respaldo sin GTFS (SUPUESTO): frecuencia pico x raiz(afluencia pico / afluencia a esa hora), tope 3x. */
function intervaloEstimado(linea: string, td: TipoDia, hora: number): number {
  const base = LINEAS[linea]?.frecuencia_pico_min ?? 5;
  const k = claveLinea(linea);
  const ahora = HORAS[k]?.[td]?.[String(hora)];
  const pico = Math.max(0, ...Object.values(HORAS[k]?.habil ?? {}));
  if (!pico) return base;
  const x = ahora && ahora > 0 ? Math.sqrt(pico / ahora) : INTERVALO_MAX_X;
  return base * Math.min(INTERVALO_MAX_X, Math.max(1, x));
}

/**
 * Cada cuanto pasa un tren de `desde` hacia `hasta` a esa hora y cuanto se espera en promedio (medio intervalo).
 * Si en esa hora no sale ninguno pero si en la siguiente, se espera hasta la siguiente hora. null = sin servicio.
 */
export function intervalo(linea: string, td: TipoDia, hora: number, desde: string, hasta: string) {
  const n = trenesPorHora(linea, td, hora, desde, hasta);
  if (n == null) { const iv = intervaloEstimado(linea, td, hora); return { intervalo: iv, espera: iv / 2, gtfs: false }; }
  if (n > 0) return { intervalo: 60 / n, espera: 30 / n, gtfs: true };
  const sig = trenesPorHora(linea, td, hora + 1, desde, hasta) ?? 0;
  return sig > 0 ? { intervalo: 60 / sig, espera: 30 + 30 / sig, gtfs: true } : null;
}

/**
 * Factor de carga por sentido (SUPUESTO de viaje pendular, sin datos de afluencia por sentido):
 * dia habil 5–9 a. m. la gente va hacia el centro; 4–7 p. m. vuelve hacia afuera.
 * El sentido cargado lleva 30 % mas que el promedio de la linea y el contrario 30 % menos.
 */
export function factorSentido(td: TipoDia, hora: number, haciaCentro: boolean): number {
  if (td !== "habil") return 1;
  const manana = hora >= 5 && hora <= 9;
  const tarde = hora >= 16 && hora <= 19;
  if (!manana && !tarde) return 1;
  return manana === haciaCentro ? 1.3 : 0.7;
}

/** Minutos extra por estacion en hora pico: 0 con presion <= 0,6 y EXTRA_PARADA_LLENO_MIN con presion >= 1,2. */
const extraParada = (p: number | null) => (p == null ? 0 : EXTRA_PARADA_LLENO_MIN * Math.min(1, Math.max(0, (p - 0.6) / 0.6)));

/**
 * Espera al subir: medio intervalo, mas trenes que hay que dejar pasar cuando el sentido va
 * por encima de la capacidad (SUPUESTO: por cada 0,5 de presion sobre 1, un tren mas; maximo 2).
 */
function esperaSubida(linea: string, td: TipoDia, hora: number, desde: string, hasta: string, pres: number | null) {
  const iv = intervalo(linea, td, hora, desde, hasta);
  if (!iv) return null;
  const trenes = pres != null && pres > 1 ? Math.min(TRENES_MAX_DEJAR_PASAR, Math.floor((pres - 1) / 0.5) + 1) : 0;
  return { minutos: iv.espera + trenes * iv.intervalo, trenes, intervalo: iv.intervalo };
}

/** Terminal hacia la que va un tramo (para decir "direccion Niquia"). */
function terminalHacia(linea: string, desde: string, hasta: string): string {
  const orden = estacionesPorLinea().find((g) => g.linea === linea)?.estaciones ?? [];
  const i = orden.indexOf(nodoPorId.get(desde)!.nombre);
  const j = orden.indexOf(nodoPorId.get(hasta)!.nombre);
  if (i < 0 || j < 0 || !orden.length) return "";
  return j > i ? orden[orden.length - 1] : orden[0];
}

const fechaGtfs = (s: string) => s.replace(/^\d{8} a (\d{4})(\d{2})(\d{2})$/, "$3/$2/$1");
export const SUPUESTOS = [
  `Cada cuánto pasa el tren sale del horario programado (GTFS) del Metro, vigente hasta ${fechaGtfs(VIGENCIA_GTFS)}; ` +
    "puede haber cambiado desde entonces.",
  "Tiempo dentro del tren: tiempos oficiales de recorrido de cada línea (2021).",
  "Hora pico: 15 s más por estación cuando el tren va lleno, tomado de mediciones en el metro de Londres " +
    "(Tortainchai et al., 2022); no hay una medición publicada para Medellín.",
  "Si el sentido va lleno, se cuenta la espera de dejar pasar 1 o 2 trenes.",
  "Lunes a viernes, de 5 a 9 a. m. la gente va hacia el centro y de 4 a 7 p. m. vuelve (no hay datos de afluencia por sentido).",
];

/**
 * Dijkstra sobre estados (estacion, ¿ya va en el tren?). Subir a un tren cuesta la espera de esa hora y sentido;
 * seguir en el mismo tren no. Los tramos son dirigidos: ida y vuelta pueden pesar distinto segun la hora.
 * En modo tranquilo cada tramo pesa ademas minutos x (1 + presion del sentido a esa hora).
 * `evitar`: lineas cerradas o que la persona no quiere usar (no se viaja en ellas).
 */
export function calcularRuta(origen: string, destino: string, td: TipoDia, hora: number, modo: Modo, evitar: string[] = []) {
  const o = buscarEstacion(origen);
  const d = buscarEstacion(destino);
  if (!o || !d) return { error: `No encontré la estación "${!o ? origen : destino}".` };
  if (norm(o) === norm(d)) return { error: "Origen y destino son la misma estación." };

  const ady = new Map<string, Arista[]>();
  for (const a of ARISTAS) {
    if (a.tipo === "viaje" && evitar.includes(a.linea!)) continue;
    if (a.tipo === "transbordo") { ady.set(a.a, [...(ady.get(a.a) ?? []), { ...a, min: CAMINATA_MIN }]); continue; }
    ady.set(a.a, [...(ady.get(a.a) ?? []), a]);
    ady.set(a.b, [...(ady.get(a.b) ?? []), { ...a, a: a.b, b: a.a }]);
  }
  const presionTramo = (a: Arista) => {
    const p = presion(a.linea!, td, hora);
    return p == null ? null : p * factorSentido(td, hora, distCentro(a.b) < distCentro(a.a));
  };

  // Estado: "id|0" = en el anden (hay que esperar tren), "id|1" = ya va en el tren
  type Mov = { arista: Arista; desde: string; sube: boolean };
  const dist = new Map<string, number>();
  const prev = new Map<string, Mov>();
  const pendientes = new Set<string>();
  for (const n of NODOS) if (norm(n.nombre) === norm(o)) { dist.set(`${n.id}|0`, 0); pendientes.add(`${n.id}|0`); }
  const destinos = new Set(NODOS.filter((n) => norm(n.nombre) === norm(d)).map((n) => n.id));

  let fin: string | null = null;
  while (pendientes.size) {
    let u = "";
    let best = Infinity;
    for (const s of pendientes) if ((dist.get(s) ?? Infinity) < best) { best = dist.get(s)!; u = s; }
    pendientes.delete(u);
    const [id, enTren] = u.split("|");
    if (destinos.has(id)) { fin = u; break; }
    for (const a of ady.get(id) ?? []) {
      let peso: number, sig: string;
      if (a.tipo === "transbordo") { peso = a.min; sig = `${a.b}|0`; }
      else {
        const p = presionTramo(a);
        let espera = 0;
        if (enTren !== "1") {
          const e = esperaSubida(a.linea!, td, hora, a.a, a.b, p);
          if (!e) continue; // sin servicio a esa hora
          espera = e.minutos;
        }
        const viaje = a.min + extraParada(p);
        peso = espera + (modo === "rapido" ? viaje : viaje * (1 + Math.min(p ?? 0, 3)));
        sig = `${a.b}|1`;
      }
      const nd = best + peso;
      if (nd < (dist.get(sig) ?? Infinity)) {
        dist.set(sig, nd); prev.set(sig, { arista: a, desde: u, sube: a.tipo === "viaje" && enTren !== "1" }); pendientes.add(sig);
      }
    }
  }
  if (!fin) return { error: `No hay conexión entre ${o} y ${d} a esa hora (puede que alguna línea no esté operando).` };

  const camino: Mov[] = [];
  for (let x = fin; prev.has(x); x = prev.get(x)!.desde) camino.unshift(prev.get(x)!);
  const nodo = (id: string) => nodoPorId.get(id)!;

  // Agrupa tramos consecutivos del mismo tren
  type Paso = {
    tipo: "viaje" | "transbordo"; linea?: string; nombreLinea?: string; direccion?: string; desde: string; hasta: string;
    estaciones: number; minutos: number; espera?: number; trenes_dejar_pasar?: number; intervalo?: number;
    extra_hora_pico?: number; presion?: number | null; nivel?: string; linea_desde?: string; linea_hacia?: string;
    metros?: number; _desde?: string; _hasta?: string;
  };
  const pasos: Paso[] = [];
  for (const m of camino) {
    const a = m.arista;
    const ult = pasos[pasos.length - 1];
    const p = a.tipo === "viaje" ? presionTramo(a) : null;
    if (a.tipo === "viaje" && !m.sube && ult?.tipo === "viaje" && ult.linea === a.linea) {
      ult.hasta = nodo(a.b).nombre; ult._hasta = a.b; ult.estaciones++;
      ult.minutos += a.min + extraParada(p); ult.extra_hora_pico! += extraParada(p);
      if (p != null && (ult.presion == null || p > ult.presion)) { ult.presion = p; ult.nivel = nivelPresion(p); }
    } else if (a.tipo === "viaje") {
      pasos.push({ tipo: "viaje", linea: a.linea, nombreLinea: NOMBRE_LINEA[a.linea!],
        direccion: terminalHacia(a.linea!, a.a, a.b), desde: nodo(a.a).nombre, hasta: nodo(a.b).nombre, _desde: a.a, _hasta: a.b,
        estaciones: 1, minutos: a.min + extraParada(p), extra_hora_pico: extraParada(p), presion: p, nivel: nivelPresion(p) });
    } else {
      pasos.push({ tipo: "transbordo", desde: nodo(a.a).nombre, hasta: nodo(a.b).nombre,
        linea_desde: nodo(a.a).linea, linea_hacia: nodo(a.b).linea, metros: a.metros, estaciones: 0, minutos: a.min });
    }
  }
  // Espera exacta: solo cuentan los trenes que llegan hasta donde te bajas (no los que se devuelven antes)
  for (const p of pasos) {
    if (p.tipo !== "viaje") continue;
    const e = esperaSubida(p.linea!, td, hora, p._desde!, p._hasta!, p.presion ?? null);
    p.espera = e?.minutos ?? 0; p.trenes_dejar_pasar = e?.trenes ?? 0; p.intervalo = e ? Math.round(e.intervalo * 10) / 10 : undefined;
  }
  const total = pasos.reduce((s, p) => s + p.minutos + (p.espera ?? 0), 0);
  const espera = pasos.reduce((s, p) => s + (p.espera ?? 0), 0);
  const extra = pasos.reduce((s, p) => s + (p.extra_hora_pico ?? 0), 0);
  for (const p of pasos) {
    p.minutos = Math.round(p.minutos);
    if (p.espera != null) p.espera = Math.round(p.espera);
    if (p.extra_hora_pico != null) p.extra_hora_pico = Math.round(p.extra_hora_pico * 10) / 10;
    if (p.presion != null) p.presion = Math.round(p.presion * 100) / 100;
    delete p._desde; delete p._hasta;
  }
  const ids = [camino[0].arista.a, ...camino.map((m) => m.arista.b)];
  return {
    origen: o, destino: d, tipo_dia: td, hora, modo,
    minutos_totales: Math.round(total),
    minutos_espera: Math.round(espera),
    minutos_hora_pico: Math.round(extra),
    transbordos: pasos.filter((p) => p.tipo === "transbordo").length,
    pasos,
    coordenadas: ids.map((id) => [nodo(id).lon, nodo(id).lat]),
    supuestos: SUPUESTOS,
    nota: "Tiempo estimado: tiempos oficiales de recorrido, más la espera del tren según el horario de esa hora y " +
      "ese sentido, y el tiempo extra de hora pico. " + NOTA_ACCESIBILIDAD,
  };
}

export function recomendarHoras(linea: string, td: TipoDia) {
  const c = linea.toUpperCase().replace(/^(LINEA|LÍNEA)\s*/i, "").replace("T-A", "T");
  const r = RECS[claveLinea(c)]?.[td];
  if (!r) return { error: `No hay datos de afluencia para la línea ${linea}.` };
  return { linea: c, nombre: NOMBRE_LINEA[c], tipo_dia: td, ...r,
    fuente: `Afluencia Metro de Medellín, promedio 2025–2026 (corte ${FECHA_CORTE})` };
}

export function serieHoras(linea: string, td: TipoDia): { hora: number; pasajeros: number }[] {
  const s = HORAS[claveLinea(linea)]?.[td] ?? {};
  return Object.entries(s).map(([h, p]) => ({ hora: +h, pasajeros: p })).filter((x) => x.hora >= 4 && x.hora <= 22);
}

export function infoLinea(linea: string) {
  const c = linea.toUpperCase().replace(/^(LINEA|LÍNEA)\s*/i, "").replace("T-A", "T");
  const l = LINEAS[c];
  if (!l) return { error: `No conozco la línea ${linea}.` };
  return { linea: c, nombre: NOMBRE_LINEA[c], ...l, accesibilidad: NOTA_ACCESIBILIDAD,
    estaciones: NODOS.filter((n) => n.linea === c).map((n) => n.nombre) };
}
