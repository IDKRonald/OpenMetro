import App, { type Afl } from "@/components/App";
import { COLOR_LINEA, NODOS, estacionesUnicas, HALLAZGOS, FECHA_CORTE, NOMBRE_LINEA, serieHoras, recomendarHoras } from "@/lib/metro";
import red from "@/data/red.json";

export default function Page() {
  const porId = new Map(NODOS.map((n) => [n.id, n]));
  const lineas = Object.keys(COLOR_LINEA).map((l) => ({
    linea: l, color: COLOR_LINEA[l],
    coords: (red.aristas as { a: string; b: string; tipo: string; linea?: string }[])
      .filter((a) => a.tipo === "viaje" && a.linea === l)
      .map((a) => [porId.get(a.a)!, porId.get(a.b)!].map((n) => [n.lon, n.lat] as [number, number])),
  }));
  const dias = ["habil", "sabado", "domingo"] as const;
  const afluencia = Object.fromEntries(Object.keys(COLOR_LINEA).map((l) => [l,
    Object.fromEntries(dias.map((d) => [d, { serie: serieHoras(l, d), rec: recomendarHoras(l, d) }]))]));
  return <App lineas={lineas} estaciones={estacionesUnicas()} hallazgos={HALLAZGOS} corte={FECHA_CORTE}
    nombres={NOMBRE_LINEA} colores={COLOR_LINEA} afluencia={afluencia as Afl} />;
}
