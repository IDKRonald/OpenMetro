// Logica determinista: todas las cifras salen de los JSON en /data (generados por los scripts de Python).
import red from "@/data/red.json";
import presionData from "@/data/presion.json";
import horasData from "@/data/horas_por_linea.json";
import recsData from "@/data/recomendaciones.json";
import hallazgosData from "@/data/hallazgos.json";
import perfil from "@/data/perfil.json";

export type TipoDia = "habil" | "sabado" | "domingo";
export type Modo = "rapido" | "tranquilo";
export type Nodo = { id: string; nombre: string; linea: string; modo: string; lon: number; lat: number };
type Arista = { a: string; b: string; min: number; tipo: "viaje" | "transbordo"; linea?: string; metros?: number };

export const NODOS = red.nodos as Nodo[];
const ARISTAS = red.aristas as Arista[];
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

/** Dijkstra. En modo tranquilo cada tramo pesa minutos x (1 + presion de la linea a esa hora). */
export function calcularRuta(origen: string, destino: string, td: TipoDia, hora: number, modo: Modo) {
  const o = buscarEstacion(origen);
  const d = buscarEstacion(destino);
  if (!o || !d) return { error: `No encontré la estación "${!o ? origen : destino}".` };
  if (norm(o) === norm(d)) return { error: "Origen y destino son la misma estación." };

  const ady = new Map<string, Arista[]>();
  for (const a of ARISTAS) {
    ady.set(a.a, [...(ady.get(a.a) ?? []), a]);
    if (a.tipo === "viaje") ady.set(a.b, [...(ady.get(a.b) ?? []), { ...a, a: a.b, b: a.a }]);
  }
  const peso = (a: Arista) => {
    if (modo === "rapido" || a.tipo === "transbordo") return a.min;
    return a.min * (1 + Math.min(presion(a.linea!, td, hora) ?? 0, 3));
  };

  const dist = new Map<string, number>();
  const prev = new Map<string, Arista>();
  const pendientes = new Set<string>();
  for (const n of NODOS) if (norm(n.nombre) === norm(o)) { dist.set(n.id, 0); pendientes.add(n.id); }
  const destinos = new Set(NODOS.filter((n) => norm(n.nombre) === norm(d)).map((n) => n.id));

  let fin: string | null = null;
  while (pendientes.size) {
    let u = "";
    let best = Infinity;
    for (const id of pendientes) if ((dist.get(id) ?? Infinity) < best) { best = dist.get(id)!; u = id; }
    pendientes.delete(u);
    if (destinos.has(u)) { fin = u; break; }
    for (const a of ady.get(u) ?? []) {
      const nd = best + peso(a);
      if (nd < (dist.get(a.b) ?? Infinity)) { dist.set(a.b, nd); prev.set(a.b, a); pendientes.add(a.b); }
    }
  }
  if (!fin) return { error: `No hay conexión entre ${o} y ${d} en la red cargada.` };

  const camino: Arista[] = [];
  for (let x = fin; prev.has(x); x = prev.get(x)!.a) camino.unshift(prev.get(x)!);
  const nodo = (id: string) => NODOS.find((n) => n.id === id)!;

  // Agrupa tramos consecutivos de la misma linea
  const pasos: {
    tipo: "viaje" | "transbordo"; linea?: string; nombreLinea?: string; desde: string; hasta: string;
    estaciones: number; minutos: number; presion?: number | null; nivel?: string;
    linea_desde?: string; linea_hacia?: string; metros?: number;
  }[] = [];
  for (const a of camino) {
    const ult = pasos[pasos.length - 1];
    if (a.tipo === "viaje" && ult?.tipo === "viaje" && ult.linea === a.linea) {
      ult.hasta = nodo(a.b).nombre; ult.estaciones++; ult.minutos += a.min;
    } else if (a.tipo === "viaje") {
      const p = presion(a.linea!, td, hora);
      pasos.push({ tipo: "viaje", linea: a.linea, nombreLinea: NOMBRE_LINEA[a.linea!], desde: nodo(a.a).nombre,
        hasta: nodo(a.b).nombre, estaciones: 1, minutos: a.min, presion: p, nivel: nivelPresion(p) });
    } else {
      pasos.push({ tipo: "transbordo", desde: nodo(a.a).nombre, hasta: nodo(a.b).nombre,
        linea_desde: nodo(a.a).linea, linea_hacia: nodo(a.b).linea, metros: a.metros, estaciones: 0, minutos: a.min });
    }
  }
  pasos.forEach((p) => (p.minutos = Math.round(p.minutos)));
  const ids = [camino[0].a, ...camino.map((a) => a.b)];
  return {
    origen: o, destino: d, tipo_dia: td, hora, modo,
    minutos_totales: Math.round(camino.reduce((s, a) => s + a.min, 0)),
    transbordos: pasos.filter((p) => p.tipo === "transbordo").length,
    pasos,
    coordenadas: ids.map((id) => [nodo(id).lon, nodo(id).lat]),
    nota: "Tiempo estimado con tiempos oficiales de recorrido y media frecuencia de espera en cada transbordo. " +
      NOTA_ACCESIBILIDAD,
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
