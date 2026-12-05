// Estado de las lineas en este momento, segun el "semaforo" de la web del Metro de Medellin
// (seccion "Estado de las lineas" de la portada). Solo se lee desde el servidor: el Metro no permite
// leerlo desde otro dominio (sin CORS) y asi se guarda en cache para no consultarlo en cada visita.
import { calcularRuta, LINEA_INFO, ORDEN_LINEAS, type Modo, type TipoDia } from "@/lib/metro";

export const FUENTE_ESTADO = "https://www.metrodemedellin.gov.co/";
const URL_SEMAFORO = "https://www.metrodemedellin.gov.co/_hcms/api/semaforos";
const CACHE_MS = 2 * 60_000;
const ESPERA_MAX_MS = 4_000;

/** normal: opera bien. parcial: opera por partes o con una estacion por fuera. cerrada: fuera de servicio. */
export type Nivel = "normal" | "parcial" | "cerrada";
export type EstadoLinea = { nivel: Nivel; texto: string };
export type EstadoRed = {
  ok: boolean;
  /** Solo las lineas que NO estan normales. */
  lineas: Record<string, EstadoLinea>;
  consultado: string;
  fuente: string;
};

type Semaforo = { ok?: boolean; data?: { semaforos?: { lineaId: string; estado: string }[]; estados?: { id: string; text: string; color: string }[] } };

/** Traduce el texto del Metro ("Fuera de servicio - Alta", "Operación por partes - Media"...) a un nivel. */
export function clasificar(texto: string): Nivel | null {
  const t = texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (t.includes("fuera de servicio")) return "cerrada";
  if (t.includes("por partes") || t.includes("por fuera")) return "parcial";
  if (t.includes("normal")) return "normal";
  return null; // "En construcción" u otro estado desconocido: no se usa
}

function textoAmable(nivel: Nivel) {
  return nivel === "cerrada" ? "Fuera de servicio" : "Opera por partes";
}

export function interpretar(j: Semaforo): Record<string, EstadoLinea> {
  const estados = new Map((j.data?.estados ?? []).map((e) => [String(e.id), e]));
  const out: Record<string, EstadoLinea> = {};
  for (const s of j.data?.semaforos ?? []) {
    const linea = String(s.lineaId).toUpperCase();
    if (!ORDEN_LINEAS.includes(linea)) continue;
    const e = estados.get(String(s.estado));
    // El estado 59 dice "Normal - Alta" y trae el detalle en el campo color ("Estación o parada por fuera").
    const nivel = e ? clasificar(`${e.text} ${e.color}`) : null;
    if (nivel && nivel !== "normal") out[linea] = { nivel, texto: textoAmable(nivel) };
  }
  return out;
}

/** Para pruebas y demostraciones sin red: ESTADO_LINEAS_PRUEBA="K:cerrada,P:parcial". */
function deEntorno(v: string): Record<string, EstadoLinea> {
  const out: Record<string, EstadoLinea> = {};
  for (const par of v.split(",")) {
    const [l, n] = par.split(":").map((x) => x.trim());
    if (ORDEN_LINEAS.includes(l?.toUpperCase()) && (n === "cerrada" || n === "parcial")) out[l.toUpperCase()] = { nivel: n, texto: textoAmable(n) };
  }
  return out;
}

let cache: { t: number; v: EstadoRed } | null = null;

export async function obtenerEstado(): Promise<EstadoRed> {
  const prueba = process.env.ESTADO_LINEAS_PRUEBA;
  if (prueba) return { ok: true, lineas: deEntorno(prueba), consultado: new Date().toISOString(), fuente: FUENTE_ESTADO };
  if (cache && Date.now() - cache.t < CACHE_MS) return cache.v;
  try {
    const r = await fetch(URL_SEMAFORO, { cache: "no-store", signal: AbortSignal.timeout(ESPERA_MAX_MS), headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as Semaforo;
    if (!j?.data?.semaforos) throw new Error("respuesta sin semaforos");
    const v: EstadoRed = { ok: true, lineas: interpretar(j), consultado: new Date().toISOString(), fuente: FUENTE_ESTADO };
    cache = { t: Date.now(), v };
    return v;
  } catch (e) {
    console.error("[estado]", e instanceof Error ? e.message : e);
    // Si falla, se reusa el ultimo dato bueno por un rato; si no hay, la app sigue sin avisos.
    if (cache && Date.now() - cache.t < 15 * 60_000) return cache.v;
    return { ok: false, lineas: {}, consultado: new Date().toISOString(), fuente: FUENTE_ESTADO };
  }
}

/** Lineas fuera de servicio segun el Metro. */
export function lineasCerradas(e: EstadoRed) {
  return Object.entries(e.lineas).filter(([, x]) => x.nivel === "cerrada").map(([l]) => l);
}

const nombreCorto = (l: string) => `${LINEA_INFO[l]?.tipo ?? "Línea"} ${l}`;
export const listaLineas = (ls: string[]) =>
  ls.length <= 1 ? ls.map(nombreCorto).join("") : `${ls.slice(0, -1).map(nombreCorto).join(", ")} y ${nombreCorto(ls[ls.length - 1])}`;

/**
 * Calcula la ruta teniendo en cuenta el estado del servicio.
 * `evitar` = lineas que la persona eligio evitar; si no lo manda (undefined), se evitan las cerradas segun el Metro.
 * Devuelve la ruta con: `evitadas` (lineas que la ruta normal usaba y se esquivaron) y el estado oficial de cada tramo.
 */
export function rutaConEstado(origen: string, destino: string, td: TipoDia, hora: number, modo: Modo, estado: EstadoRed, evitar?: string[]) {
  const lista = [...new Set((evitar ?? lineasCerradas(estado)).map((l) => l.toUpperCase()).filter((l) => ORDEN_LINEAS.includes(l)))];
  const r = calcularRuta(origen, destino, td, hora, modo, lista);
  const base = lista.length ? calcularRuta(origen, destino, td, hora, modo) : r;
  const motivo = (l: string) => (estado.lineas[l]?.nivel === "cerrada" ? "fuera de servicio según el Metro" : "la marcaste para evitarla");

  if ("error" in r) {
    if ("error" in base) return base;
    const usadas = lista.filter((l) => base.pasos.some((p) => p.linea === l));
    return {
      error: `Sin ${listaLineas(usadas)} no hay otra forma de llegar de ${base.origen} a ${base.destino} en el Metro ` +
        `(${usadas.map(motivo).join("; ")}). Pregunta por rutas de bus alternas en la estación o en la línea de atención del Metro.`,
      sin_alternativa: true, evitar: lista,
    };
  }
  const usadas = "error" in base ? [] : lista.filter((l) => base.pasos.some((p) => p.linea === l));
  const evitadas = usadas.map((l) => ({ linea: l, motivo: motivo(l), cerrada_oficial: estado.lineas[l]?.nivel === "cerrada" }));
  const extra = "error" in base ? 0 : r.minutos_totales - base.minutos_totales;
  const pasos = r.pasos.map((p) => (p.linea && estado.lineas[p.linea] ? { ...p, estado: estado.lineas[p.linea] } : p));
  return {
    ...r, pasos, evitar: lista, evitadas, minutos_extra: evitadas.length ? Math.max(0, extra) : 0,
    estado_consultado: estado.ok ? estado.consultado : null,
  };
}
