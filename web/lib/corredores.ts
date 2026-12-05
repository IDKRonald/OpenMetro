/**
 * Lineas que comparten corredor (por ejemplo las de Metroplus 1 y 2 entre Parque Aranjuez y Palos Verdes,
 * y entre Industriales y Universidad de Medellin) se dibujan una al lado de la otra, como en el mapa
 * oficial del Metro, en vez de una encima de la otra.
 *
 * Cada tramo (estacion a estacion) recibe un "lado": 0 si va solo; si n lineas lo comparten,
 * -(n-1)/2 ... +(n-1)/2 en el orden de presentacion de las lineas. El mapa lo multiplica por el ancho
 * de la linea (line-offset de MapLibre, en pixeles), asi la separacion se ve igual en cualquier zoom.
 */

type Coord = [number, number];
type LineaEntrada = { linea: string; color: string; coords: Coord[][] };
export type Trazo = { linea: string; color: string; lado: number; coords: Coord[] };

/** Dos estaciones de lineas distintas a menos de esto se toman como el mismo punto del corredor. */
const MISMO_PUNTO_M = 100;

const metros = (a: Coord, b: Coord) =>
  Math.hypot((a[0] - b[0]) * 110574 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 110574);
const cerca = (a: Coord, b: Coord) => metros(a, b) < MISMO_PUNTO_M;
const iguales = (a: Coord, b: Coord) => a[0] === b[0] && a[1] === b[1];

/** Tramos de cada linea con su lado, unidos en trazos continuos (asi las esquinas se ven bien). */
export function separarCorredores(lineas: LineaEntrada[]): Trazo[] {
  const trazos: Trazo[] = [];
  for (const l of lineas) {
    for (const [p, q] of l.coords) {
      // Lineas que hacen el mismo tramo (en cualquier sentido), en el orden de presentacion.
      const comparten = lineas.filter((m) => m.linea === l.linea || m.coords.some(([a, b]) =>
        (cerca(p, a) && cerca(q, b)) || (cerca(p, b) && cerca(q, a))));
      let lado = 0;
      if (comparten.length > 1) {
        const i = comparten.findIndex((m) => m.linea === l.linea);
        // El sentido de referencia es el de la primera linea del corredor: si esta linea lo recorre
        // al reves, su lado se invierte (line-offset cuenta "a la derecha" segun el sentido del trazo).
        const ref = comparten[0].coords.find(([a, b]) => (cerca(p, a) && cerca(q, b)) || (cerca(p, b) && cerca(q, a)))!;
        const mismoSentido = (q[0] - p[0]) * (ref[1][0] - ref[0][0]) + (q[1] - p[1]) * (ref[1][1] - ref[0][1]) >= 0;
        lado = (i - (comparten.length - 1) / 2) * (mismoSentido ? 1 : -1);
      }
      const ultimo = trazos[trazos.length - 1];
      if (ultimo && ultimo.linea === l.linea && ultimo.lado === lado && iguales(ultimo.coords[ultimo.coords.length - 1], p)) {
        ultimo.coords.push(q);
      } else {
        trazos.push({ linea: l.linea, color: l.color, lado, coords: [p, q] });
      }
    }
  }
  return trazos;
}
