"use client";
import { useEffect, useRef } from "react";
import maplibregl, { type ExpressionSpecification, type GeoJSONSource, type SymbolLayerSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { separarCorredores } from "@/lib/corredores";

export type Linea = { linea: string; color: string; coords: [number, number][][] };
export type Punto = { lineas: string[]; lon: number; lat: number; grupo?: number };
export type Est = { nombre: string; lineas: string[]; lon: number; lat: number; puntos?: Punto[] };

const reducirMovimiento = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Las lineas de cada estacion van como texto "|A|K|P|" para poder preguntar en el mapa si pasa una linea.
const marcaLineas = (ls: string[]) => `|${ls.join("|")}|`;
const listaLineas = (ls: string[]) => (ls.length > 1 ? `${ls.slice(0, -1).join(", ")} y ${ls[ls.length - 1]}` : ls[0]);

/** Une las plataformas de un trasbordo con el arbol mas corto (2 plataformas: 1 tramo; 3: 2 tramos). */
function conectores(p: Punto[]): [number, number][][] {
  if (p.length < 2) return [];
  const dentro = [0];
  const tramos: [number, number][][] = [];
  const d = (a: Punto, b: Punto) => (a.lon - b.lon) ** 2 + (a.lat - b.lat) ** 2;
  while (dentro.length < p.length) {
    let mejor: [number, number] = [0, 0];
    let min = Infinity;
    for (const i of dentro) p.forEach((q, j) => {
      if (!dentro.includes(j) && d(p[i], q) < min) { min = d(p[i], q); mejor = [i, j]; }
    });
    dentro.push(mejor[1]);
    tramos.push(mejor.map((k) => [p[k].lon, p[k].lat] as [number, number]));
  }
  return tramos;
}

// Tamaños compartidos: el conector de trasbordo mide lo mismo que el circulo, asi se ve como una sola pieza.
const RADIO_TRASBORDO = { z10: 3.5, z15: 7 };
const BORDE = { z10: 1, z15: 2 };
// Ancho de las lineas (normal y resaltada en Horas tranquilas) y espacio blanco entre dos lineas paralelas.
const ANCHO = { z10: 2.2, z15: 5.5 };
const ANCHO_SEL = { z10: 4, z15: 8 };
const ESPACIO = { z10: 0.8, z15: 1.5 };
const BORDE_LINEA = { z10: 1.8, z15: 3.5 }; // borde blanco alrededor de cada linea (suma de los dos lados)
const anchoLinea = (sel: string | null, extra = { z10: 0, z15: 0 }): ExpressionSpecification => {
  const esSel: ExpressionSpecification = ["==", ["get", "linea"], sel ?? ""];
  return sel
    ? ["interpolate", ["linear"], ["zoom"], 10, ["case", esSel, ANCHO_SEL.z10 + extra.z10, ANCHO.z10 + extra.z10], 15, ["case", esSel, ANCHO_SEL.z15 + extra.z15, ANCHO.z15 + extra.z15]]
    : ["interpolate", ["linear"], ["zoom"], 10, ANCHO.z10 + extra.z10, 15, ANCHO.z15 + extra.z15];
};
/** Corredores compartidos: cada linea se corre a su lado, separada del centro por su "lado" x (ancho + espacio). */
const desplazamiento = (sel: string | null): ExpressionSpecification => {
  const paso = (z: "z10" | "z15") => (sel ? (ANCHO[z] + ANCHO_SEL[z]) / 2 : ANCHO[z]) + ESPACIO[z];
  return ["interpolate", ["linear"], ["zoom"], 10, ["*", ["get", "lado"], paso("z10")], 15, ["*", ["get", "lado"], paso("z15")]];
};
const radioEst: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"],
  10, ["case", ["get", "transbordo"], RADIO_TRASBORDO.z10, 2.2], 15, ["case", ["get", "transbordo"], RADIO_TRASBORDO.z15, 5]];

export default function Mapa({ lineas, estaciones, ruta, origen, destino, lineaResaltada = null, onEstacion }: {
  lineas: Linea[]; estaciones: Est[]; ruta: [number, number][] | null; origen: string; destino: string;
  /** Linea que se destaca (pestaña Horas tranquilas); las demas se atenuan. */
  lineaResaltada?: string | null;
  onEstacion: (n: string) => void;
}) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<maplibregl.Map | null>(null);
  const cb = useRef(onEstacion);
  cb.current = onEstacion;

  useEffect(() => {
    if (!div.current) return;
    const m = new maplibregl.Map({
      container: div.current,
      style: {
        version: 8,
        // Las transiciones de color y opacidad duran 0 si la persona pidio reducir el movimiento.
        transition: { duration: reducirMovimiento() ? 0 : 450, delay: 0 },
        glyphs: "https://fonts.openmaptiles.org/{fontstack}/{range}.pbf",
        sources: { osm: { type: "raster", tileSize: 256, tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          attribution: "© OpenStreetMap" } },
        layers: [
          { id: "fondo", type: "background", paint: { "background-color": "#f7f7f5" } },
          { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -1, "raster-opacity": 0.42, "raster-contrast": -0.15 } },
        ],
      },
      center: [-75.575, 6.25], zoom: 11.3, attributionControl: { compact: true }, cooperativeGestures: false,
    });
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });

    // Las capas propias se agregan apenas el estilo esta listo, sin esperar las teselas del mapa base.
    // Con "load" el mapa quedaba en blanco si las teselas fallaban y la persona pidio reducir el movimiento
    // (sin animaciones MapLibre no vuelve a dibujar y nunca dispara "load").
    m.once("style.load", () => {
      // Donde dos lineas hacen el mismo recorrido van una al lado de la otra (ver lib/corredores.ts).
      m.addSource("lineas", { type: "geojson", data: { type: "FeatureCollection", features: separarCorredores(lineas).map((t) => ({
        type: "Feature", properties: { linea: t.linea, color: t.color, lado: t.lado }, geometry: { type: "LineString", coordinates: t.coords } })) } });
      m.addLayer({ id: "lineas-borde", type: "line", source: "lineas", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": anchoLinea(null, BORDE_LINEA), "line-offset": desplazamiento(null) } });
      m.addLayer({ id: "lineas", type: "line", source: "lineas", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": anchoLinea(null), "line-offset": desplazamiento(null) } });

      m.addSource("ruta", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "ruta-borde", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#171717", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 7, 15, 13] } });
      m.addLayer({ id: "ruta", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#65bc4b", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 15, 7] } });

      // Un punto por plataforma. Si las plataformas de un trasbordo estan separadas, un conector blanco
      // con borde negro las une (como en los mapas del Metro) y el nombre se escribe una sola vez.
      // Cada "grupo" es una estacion fisica; dos estaciones que solo comparten nombre no se unen.
      const grupos = estaciones.flatMap((e) => {
        const ps = e.puntos ?? [{ lineas: e.lineas, lon: e.lon, lat: e.lat }];
        return [...new Set(ps.map((p) => p.grupo ?? 0))].map((g) => {
          const qs = ps.filter((p) => (p.grupo ?? 0) === g);
          return { nombre: e.nombre, puntos: qs, lineas: [...new Set(qs.flatMap((p) => p.lineas))] };
        });
      });
      const puntosEst: GeoJSON.Feature[] = grupos.flatMap((g) => g.puntos.map((p) => ({
        type: "Feature" as const, properties: { nombre: g.nombre, transbordo: g.lineas.length > 1, lineas: marcaLineas(g.lineas) },
        geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] } })));
      const tramos: GeoJSON.Feature[] = grupos.flatMap((g) => conectores(g.puntos).map((c) => ({
        type: "Feature" as const, properties: { nombre: g.nombre, lineas: marcaLineas(g.lineas) },
        geometry: { type: "LineString" as const, coordinates: c } })));
      // Un solo nombre por estacion, debajo de su plataforma mas al sur para no tapar el conector.
      const nombres: GeoJSON.Feature[] = grupos.map((g) => {
        const p = g.puntos.reduce((a, b) => (b.lat < a.lat ? b : a));
        return { type: "Feature" as const, properties: { nombre: g.nombre, lineas: marcaLineas(g.lineas) },
          geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] } };
      });
      m.addSource("est", { type: "geojson", data: { type: "FeatureCollection", features: puntosEst } });
      m.addSource("est-con", { type: "geojson", data: { type: "FeatureCollection", features: tramos } });
      // Las etiquetas van en fuentes aparte: si no cargan las tipografias del mapa, los puntos se siguen viendo.
      m.addSource("est-lbl", { type: "geojson", data: { type: "FeatureCollection", features: nombres } });
      const anchoCon = (extra: number): ExpressionSpecification => ["interpolate", ["linear"], ["zoom"],
        10, 2 * RADIO_TRASBORDO.z10 + extra * BORDE.z10, 15, 2 * RADIO_TRASBORDO.z15 + extra * BORDE.z15];
      m.addLayer({ id: "est-con-borde", type: "line", source: "est-con", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#171717", "line-width": anchoCon(2) } });
      m.addLayer({ id: "est", type: "circle", source: "est", paint: {
        "circle-radius": radioEst, "circle-color": "#ffffff", "circle-stroke-color": "#171717",
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10, BORDE.z10, 15, BORDE.z15] } });
      // El relleno blanco del conector va encima de los circulos: tapa sus bordes internos y queda una sola pieza.
      m.addLayer({ id: "est-con", type: "line", source: "est-con", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": anchoCon(0) } });
      const etiqueta: SymbolLayerSpecification["layout"] = { "text-field": ["get", "nombre"], "text-size": 12.5, "text-font": ["Open Sans Semibold"],
        "text-offset": [0, 1], "text-anchor": "top", "text-optional": true };
      const halo = { "text-color": "#171717", "text-halo-color": "#ffffff", "text-halo-width": 1.6 };
      m.addLayer({ id: "est-txt", type: "symbol", source: "est-lbl", minzoom: 13, layout: etiqueta, paint: halo });
      // Con una linea resaltada, sus estaciones se nombran desde cualquier zoom (capa encima: gana el espacio).
      m.addLayer({ id: "est-txt-sel", type: "symbol", source: "est-lbl", layout: { ...etiqueta, visibility: "none" }, paint: halo });

      m.addSource("marcas", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addSource("marcas-lbl", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "marcas", type: "circle", source: "marcas", paint: {
        "circle-radius": 8, "circle-color": ["match", ["get", "tipo"], "origen", "#ffffff", "#171717"],
        "circle-stroke-color": ["match", ["get", "tipo"], "origen", "#171717", "#ffffff"], "circle-stroke-width": 3 } });
      m.addLayer({ id: "marcas-txt", type: "symbol", source: "marcas-lbl", layout: {
        "text-field": ["get", "nombre"], "text-size": 13.5, "text-font": ["Open Sans Semibold"], "text-offset": [0, 1.2], "text-anchor": "top" },
        paint: { "text-color": "#171717", "text-halo-color": "#ffffff", "text-halo-width": 2 } });

      for (const capa of ["est", "est-con"]) {
        m.on("click", capa, (e) => { const n = e.features?.[0]?.properties?.nombre; if (n) cb.current(n); });
        m.on("mousemove", capa, (e) => {
          m.getCanvas().style.cursor = "pointer";
          const n: string | undefined = e.features?.[0]?.properties?.nombre;
          if (!n) return;
          const ls = String(e.features?.[0]?.properties?.lineas ?? "").split("|").filter(Boolean);
          popup.setLngLat(e.lngLat).setText(ls.length > 1 ? `${n} · trasbordo entre ${listaLineas(ls)}` : n).addTo(m);
        });
        m.on("mouseleave", capa, () => { m.getCanvas().style.cursor = ""; popup.remove(); });
      }
      m.fire("listo");
    });
    return () => { popup.remove(); m.remove(); };
  }, [lineas, estaciones]);

  // Ruta, marcadores de origen/destino y linea resaltada
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    const pintar = () => {
      if (!m.getSource("ruta")) return;
      const sel = lineaResaltada;
      const verRuta = !sel && !!ruta?.length;
      (m.getSource("ruta") as GeoJSONSource).setData({ type: "FeatureCollection", features: ruta ? [{
        type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ruta } }] : [] });
      const marcas = sel ? [] : ([["origen", origen], ["destino", destino]] as const)
        .map(([tipo, n]) => ({ tipo, e: estaciones.find((x) => x.nombre === n) }))
        .filter((x) => x.e)
        .map(({ tipo, e }) => ({ type: "Feature" as const, properties: { tipo, nombre: e!.nombre },
          geometry: { type: "Point" as const, coordinates: ruta?.length ? (tipo === "origen" ? ruta[0] : ruta[ruta.length - 1]) : [e!.lon, e!.lat] } }));
      (m.getSource("marcas") as GeoJSONSource).setData({ type: "FeatureCollection", features: marcas });
      (m.getSource("marcas-lbl") as GeoJSONSource).setData({ type: "FeatureCollection", features: marcas });
      for (const capa of ["ruta", "ruta-borde"]) m.setLayoutProperty(capa, "visibility", verRuta ? "visible" : "none");

      // Resaltado: la linea elegida se engruesa y todo lo que no es de ella se desvanece.
      const enSel: ExpressionSpecification = ["in", `|${sel}|`, ["get", "lineas"]];
      const esSel: ExpressionSpecification = ["==", ["get", "linea"], sel ?? ""];
      m.setPaintProperty("lineas", "line-opacity", sel ? ["case", esSel, 1, 0.14] : verRuta ? 0.3 : 1);
      m.setPaintProperty("lineas-borde", "line-opacity", sel ? ["case", esSel, 1, 0.3] : 1);
      m.setPaintProperty("lineas", "line-width", anchoLinea(sel));
      m.setPaintProperty("lineas-borde", "line-width", anchoLinea(sel, BORDE_LINEA));
      for (const capa of ["lineas", "lineas-borde"]) m.setPaintProperty(capa, "line-offset", desplazamiento(sel));
      const op = sel ? ["case", enSel, 1, 0.2] as ExpressionSpecification : 1;
      for (const [capa, props] of [["est", ["circle-opacity", "circle-stroke-opacity"]], ["est-con", ["line-opacity"]],
        ["est-con-borde", ["line-opacity"]], ["est-txt", ["text-opacity"]]] as const)
        for (const p of props) m.setPaintProperty(capa, p, op);
      // Un solo nombre por estacion: el de la marca de origen/destino reemplaza al de la estacion.
      const conMarca: ExpressionSpecification = ["!", ["in", ["get", "nombre"], ["literal", marcas.map((x) => x.properties.nombre)]]];
      m.setFilter("est-txt", sel ? ["all", conMarca, ["!", enSel]] : conMarca);
      m.setFilter("est-txt-sel", sel ? enSel : null);
      m.setLayoutProperty("est-txt-sel", "visibility", sel ? "visible" : "none");

      const duracion = reducirMovimiento() ? 0 : 700;
      const encuadrar = (cs: [number, number][], maxZoom: number) => {
        const b = cs.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(cs[0], cs[0]));
        m.fitBounds(b, { padding: 60, maxZoom, duration: duracion });
      };
      const lineaSel = sel ? lineas.find((l) => l.linea === sel)?.coords.flat() : null;
      if (lineaSel?.length) encuadrar(lineaSel, 14.5);
      else if (verRuta) encuadrar(ruta!, 14);
      else if (!sel && marcas.length === 1 && !destino) {
        m.easeTo({ center: marcas[0].geometry.coordinates as [number, number], zoom: Math.max(m.getZoom(), 12.5), duration: duracion });
      }
    };
    if (m.getSource("ruta")) pintar(); else m.once("listo", pintar);
  }, [ruta, origen, destino, estaciones, lineas, lineaResaltada]);

  return (
    <>
      <p id="mapa-ayuda" className="sr-only">
        Mapa del Sistema Metro de Medellín. Toque una estación para elegirla como origen o destino. También puede usar el buscador de estaciones.
      </p>
      <div ref={div} className="h-full w-full" aria-describedby="mapa-ayuda" />
    </>
  );
}
