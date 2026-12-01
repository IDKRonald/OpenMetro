"use client";
import { useEffect, useRef } from "react";
import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export type Linea = { linea: string; color: string; coords: [number, number][][] };
export type Est = { nombre: string; lineas: string[]; lon: number; lat: number };

export default function Mapa({ lineas, estaciones, ruta, onEstacion }: {
  lineas: Linea[]; estaciones: Est[]; ruta: [number, number][] | null; onEstacion: (n: string) => void;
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
          { id: "fondo", type: "background", paint: { "background-color": "#f4f4f2" } },
          { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -0.8, "raster-opacity": 0.6 } },
        ],
      },
      center: [-75.575, 6.25], zoom: 11.3, attributionControl: { compact: true },
    });
    mapa.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => {
      m.addSource("lineas", { type: "geojson", data: { type: "FeatureCollection", features: lineas.map((l) => ({
        type: "Feature", properties: { color: l.color }, geometry: { type: "MultiLineString", coordinates: l.coords } })) } });
      m.addLayer({ id: "lineas", type: "line", source: "lineas", paint: { "line-color": ["get", "color"], "line-width": 4 } });
      m.addSource("ruta", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "ruta-borde", type: "line", source: "ruta", paint: { "line-color": "#111", "line-width": 11 } });
      m.addLayer({ id: "ruta", type: "line", source: "ruta", paint: { "line-color": "#fde047", "line-width": 6 } });
      m.addSource("est", { type: "geojson", data: { type: "FeatureCollection", features: estaciones.map((e) => ({
        type: "Feature", properties: { nombre: e.nombre, transbordo: e.lineas.length > 1 },
        geometry: { type: "Point", coordinates: [e.lon, e.lat] } })) } });
      m.addLayer({ id: "est", type: "circle", source: "est", paint: {
        "circle-radius": ["case", ["get", "transbordo"], 6, 4], "circle-color": "#fff",
        "circle-stroke-color": "#111", "circle-stroke-width": 2 } });
      m.addLayer({ id: "est-txt", type: "symbol", source: "est", minzoom: 12.5, layout: {
        "text-field": ["get", "nombre"], "text-size": 13, "text-font": ["Open Sans Regular"], "text-offset": [0, 1.1], "text-anchor": "top" },
        paint: { "text-color": "#111", "text-halo-color": "#fff", "text-halo-width": 2 } });
      m.on("click", "est", (e) => { const n = e.features?.[0]?.properties?.nombre; if (n) cb.current(n); });
      m.on("mouseenter", "est", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "est", () => (m.getCanvas().style.cursor = ""));
    });
    return () => m.remove();
  }, [lineas, estaciones]);

  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    const pintar = () => {
      (m.getSource("ruta") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: ruta ? [{
        type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ruta } }] : [] });
      if (ruta?.length) {
        const b = ruta.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(ruta[0], ruta[0]));
        m.fitBounds(b, { padding: 60, maxZoom: 14 });
      }
    };
    if (m.isStyleLoaded() && m.getSource("ruta")) pintar(); else m.once("idle", pintar);
  }, [ruta]);

  return <div ref={div} className="h-full w-full" role="img"
    aria-label="Mapa del Sistema Metro de Medellín. Toque una estación para elegirla como origen o destino. También puede usar los selectores del formulario." />;
}
