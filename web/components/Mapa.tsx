"use client";
import { useEffect, useRef } from "react";
import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export type Linea = { linea: string; color: string; coords: [number, number][][] };
export type Est = { nombre: string; lineas: string[]; lon: number; lat: number };

const reducirMovimiento = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function Mapa({ lineas, estaciones, ruta, origen, destino, onEstacion }: {
  lineas: Linea[]; estaciones: Est[]; ruta: [number, number][] | null; origen: string; destino: string; onEstacion: (n: string) => void;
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

    m.on("load", () => {
      m.addSource("lineas", { type: "geojson", data: { type: "FeatureCollection", features: lineas.map((l) => ({
        type: "Feature", properties: { color: l.color }, geometry: { type: "MultiLineString", coordinates: l.coords } })) } });
      m.addLayer({ id: "lineas-borde", type: "line", source: "lineas", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 9] } });
      m.addLayer({ id: "lineas", type: "line", source: "lineas", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.2, 15, 5.5] } });

      m.addSource("ruta", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "ruta-borde", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#171717", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 7, 15, 13] } });
      m.addLayer({ id: "ruta", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#65bc4b", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 15, 7] } });

      // Las etiquetas van en fuentes aparte: si no cargan las tipografias del mapa, los puntos se siguen viendo.
      const datosEst: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: estaciones.map((e) => ({
        type: "Feature", properties: { nombre: e.nombre, transbordo: e.lineas.length > 1 },
        geometry: { type: "Point", coordinates: [e.lon, e.lat] } })) };
      m.addSource("est", { type: "geojson", data: datosEst });
      m.addSource("est-lbl", { type: "geojson", data: datosEst });
      m.addLayer({ id: "est", type: "circle", source: "est", paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, ["case", ["get", "transbordo"], 3.5, 2.2], 15, ["case", ["get", "transbordo"], 7, 5]],
        "circle-color": "#ffffff", "circle-stroke-color": "#171717",
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 15, 2] } });
      m.addLayer({ id: "est-txt", type: "symbol", source: "est-lbl", minzoom: 13, layout: {
        "text-field": ["get", "nombre"], "text-size": 12.5, "text-font": ["Open Sans Semibold"], "text-offset": [0, 1], "text-anchor": "top",
        "text-optional": true },
        paint: { "text-color": "#171717", "text-halo-color": "#ffffff", "text-halo-width": 1.6 } });

      m.addSource("marcas", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addSource("marcas-lbl", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "marcas", type: "circle", source: "marcas", paint: {
        "circle-radius": 8, "circle-color": ["match", ["get", "tipo"], "origen", "#ffffff", "#171717"],
        "circle-stroke-color": ["match", ["get", "tipo"], "origen", "#171717", "#ffffff"], "circle-stroke-width": 3 } });
      m.addLayer({ id: "marcas-txt", type: "symbol", source: "marcas-lbl", layout: {
        "text-field": ["get", "nombre"], "text-size": 13.5, "text-font": ["Open Sans Semibold"], "text-offset": [0, 1.2], "text-anchor": "top" },
        paint: { "text-color": "#171717", "text-halo-color": "#ffffff", "text-halo-width": 2 } });

      m.on("click", "est", (e) => { const n = e.features?.[0]?.properties?.nombre; if (n) cb.current(n); });
      m.on("mousemove", "est", (e) => {
        m.getCanvas().style.cursor = "pointer";
        const f = e.features?.[0];
        if (f) popup.setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number]).setText(f.properties.nombre).addTo(m);
      });
      m.on("mouseleave", "est", () => { m.getCanvas().style.cursor = ""; popup.remove(); });
      m.fire("listo");
    });
    return () => { popup.remove(); m.remove(); };
  }, [lineas, estaciones]);

  // Ruta y marcadores de origen/destino
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    const pintar = () => {
      if (!m.getSource("ruta")) return;
      (m.getSource("ruta") as GeoJSONSource).setData({ type: "FeatureCollection", features: ruta ? [{
        type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ruta } }] : [] });
      m.setPaintProperty("lineas", "line-opacity", ruta ? 0.3 : 1);
      const marcas = ([["origen", origen], ["destino", destino]] as const)
        .map(([tipo, n]) => ({ tipo, e: estaciones.find((x) => x.nombre === n) }))
        .filter((x) => x.e)
        .map(({ tipo, e }) => ({ type: "Feature" as const, properties: { tipo, nombre: e!.nombre },
          geometry: { type: "Point" as const, coordinates: ruta?.length ? (tipo === "origen" ? ruta[0] : ruta[ruta.length - 1]) : [e!.lon, e!.lat] } }));
      (m.getSource("marcas") as GeoJSONSource).setData({ type: "FeatureCollection", features: marcas });
      (m.getSource("marcas-lbl") as GeoJSONSource).setData({ type: "FeatureCollection", features: marcas });
      const duracion = reducirMovimiento() ? 0 : 700;
      if (ruta?.length) {
        const b = ruta.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(ruta[0], ruta[0]));
        m.fitBounds(b, { padding: 70, maxZoom: 14, duration: duracion });
      } else if (marcas.length === 1 && !destino) {
        m.easeTo({ center: marcas[0].geometry.coordinates as [number, number], zoom: Math.max(m.getZoom(), 12.5), duration: duracion });
      }
    };
    if (m.getSource("ruta")) pintar(); else m.once("listo", pintar);
  }, [ruta, origen, destino, estaciones]);

  return (
    <>
      <p id="mapa-ayuda" className="sr-only">
        Mapa del Sistema Metro de Medellín. Toque una estación para elegirla como origen o destino. También puede usar el buscador de estaciones.
      </p>
      <div ref={div} className="h-full w-full" aria-describedby="mapa-ayuda" />
    </>
  );
}
