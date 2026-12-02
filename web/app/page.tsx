import App, { type Afl } from "@/components/App";
import {
  COLOR_LINEA, NODOS, ORDEN_LINEAS, LINEA_INFO, estacionesUnicas, estacionesPorLinea, HALLAZGOS, FECHA_CORTE, serieHoras, recomendarHoras,
} from "@/lib/metro";
import red from "@/data/red.json";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const metros = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
  Math.hypot((a.lon - b.lon) * 110574 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 110574);

type Arista = { a: string; b: string; tipo: string; linea?: string };
const ARISTAS = red.aristas as Arista[];

/**
 * Puntos de cada estacion en el mapa. Las plataformas de distintas lineas a menos de 25 m se dibujan
 * como un solo punto; las que quedan mas lejos se unen con un conector de trasbordo en el mapa.
 * "grupo" separa estaciones que solo comparten el nombre (Prado de la linea A y Prado de la linea 2
 * estan a 700 m y no tienen trasbordo): esas no se unen.
 */
function puntosDe(nombre: string) {
  const nodos = NODOS.filter((x) => norm(x.nombre) === norm(nombre));
  const grupo = new Map(nodos.map((n, i) => [n.id, i]));
  const raiz = (id: string): number => { let g = grupo.get(id)!; while (g !== grupo.get(nodos[g].id)) g = grupo.get(nodos[g].id)!; return g; };
  for (const a of ARISTAS) if (a.tipo === "transbordo" && grupo.has(a.a) && grupo.has(a.b)) grupo.set(nodos[raiz(a.a)].id, raiz(a.b));
  const puntos: { lineas: string[]; lon: number; lat: number; grupo: number }[] = [];
  for (const n of nodos) {
    const g = raiz(n.id);
    const p = puntos.find((q) => q.grupo === g && metros(q, n) < 25);
    if (p) { if (!p.lineas.includes(n.linea)) p.lineas.push(n.linea); }
    else puntos.push({ lineas: [n.linea], lon: n.lon, lat: n.lat, grupo: g });
  }
  return puntos;
}

export default function Page() {
  const porId = new Map(NODOS.map((n) => [n.id, n]));
  const lineas = ORDEN_LINEAS.map((l) => ({
    linea: l, color: COLOR_LINEA[l],
    coords: ARISTAS
      .filter((a) => a.tipo === "viaje" && a.linea === l)
      .map((a) => [porId.get(a.a)!, porId.get(a.b)!].map((n) => [n.lon, n.lat] as [number, number])),
  }));
  const estaciones = estacionesUnicas().map((e) => {
    const puntos = puntosDe(e.nombre);
    // La marca de origen/destino va en el centro de las plataformas de la estacion.
    const ps = puntos.filter((p) => p.grupo === puntos[0].grupo);
    const lon = ps.reduce((s, p) => s + p.lon, 0) / ps.length;
    const lat = ps.reduce((s, p) => s + p.lat, 0) / ps.length;
    return { ...e, lon, lat, puntos };
  });
  const dias = ["habil", "sabado", "domingo"] as const;
  const afluencia = Object.fromEntries(ORDEN_LINEAS.map((l) => [l,
    Object.fromEntries(dias.map((d) => [d, { serie: serieHoras(l, d), rec: recomendarHoras(l, d) }]))]));
  return <App lineas={lineas} estaciones={estaciones} grupos={estacionesPorLinea()} hallazgos={HALLAZGOS} corte={FECHA_CORTE}
    colores={COLOR_LINEA} info={LINEA_INFO} afluencia={afluencia as Afl} />;
}
