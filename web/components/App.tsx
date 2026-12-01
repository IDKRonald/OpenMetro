"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { Est, Linea } from "./Mapa";

const Mapa = dynamic(() => import("./Mapa"), { ssr: false, loading: () => <p className="p-4">Cargando mapa…</p> });

type Dia = "habil" | "sabado" | "domingo";
type Paso = { tipo: string; linea?: string; nombreLinea?: string; desde: string; hasta: string; estaciones: number; minutos: number; nivel?: string };
type Ruta = { error?: string; origen: string; destino: string; minutos_totales: number; transbordos: number; pasos: Paso[]; coordenadas: [number, number][]; nota: string };
export type Afl = Record<string, Record<Dia, { serie: { hora: number; pasajeros: number }[]; rec: { hora_pico?: number; horas_tranquilas?: number[]; reduccion_vs_pico_pct?: number; error?: string } }>>;

const DIAS: [Dia, string][] = [["habil", "Lunes a viernes"], ["sabado", "Sábado"], ["domingo", "Domingo o festivo"]];
const NIVEL: Record<string, string> = { baja: "🟢 Poca gente", media: "🟡 Gente moderada", alta: "🔴 Mucha gente", "sin dato": "⚪ Sin dato" };

export default function App({ lineas, estaciones, hallazgos, corte, nombres, colores, afluencia }: {
  lineas: Linea[]; estaciones: Est[]; hallazgos: { linea: string; frase: string }[]; corte: string;
  nombres: Record<string, string>; colores: Record<string, string>; afluencia: Afl;
}) {
  const [origen, setOrigen] = useState("");
  const [destino, setDestino] = useState("");
  const [dia, setDia] = useState<Dia>("habil");
  const [hora, setHora] = useState(10);
  const [modo, setModo] = useState<"tranquilo" | "rapido">("tranquilo");
  const [ruta, setRuta] = useState<Ruta | null>(null);
  const [cargando, setCargando] = useState(false);
  const [lineaVer, setLineaVer] = useState("A");
  const [grande, setGrande] = useState(false);

  useEffect(() => {
    const d = new Date(); const h = d.getHours();
    setDia(d.getDay() === 6 ? "sabado" : d.getDay() === 0 ? "domingo" : "habil");
    setHora(h < 4 ? 10 : Math.min(h, 22));
  }, []);

  async function buscar(o = origen, d = destino) {
    if (!o || !d) return;
    setCargando(true);
    const r = await fetch(`/api/ruta?${new URLSearchParams({ origen: o, destino: d, dia, hora: String(hora), modo })}`);
    const j = await r.json();
    setRuta(j); setCargando(false);
    if (j.pasos?.[0]?.linea) setLineaVer(j.pasos[0].linea);
  }

  function tocarEstacion(n: string) {
    if (!origen || (origen && destino)) { setOrigen(n); setDestino(""); setRuta(null); }
    else { setDestino(n); buscar(origen, n); }
  }

  const sel = "w-full rounded-lg border-2 border-neutral-800 bg-white px-3 py-3 text-lg text-neutral-900 focus:outline-none focus:ring-4 focus:ring-neutral-950 focus:ring-offset-2";
  const afl = afluencia[lineaVer]?.[dia];
  const max = Math.max(1, ...(afl?.serie.map((s) => s.pasajeros) ?? [1]));

  return (
    <div className={`min-h-screen bg-white text-neutral-900 ${grande ? "text-xl" : ""}`}>
      <a href="#buscador" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-[var(--metro)] focus:p-3">Saltar al buscador de rutas</a>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-neutral-950 bg-[var(--metro)] px-4 py-3 text-neutral-950">
        <div>
          <h1 className="text-2xl font-extrabold">Metro sin Barreras</h1>
          <p className="text-base font-medium">Viaja en el Metro de Medellín cuando hay menos gente</p>
        </div>
        <button onClick={() => setGrande(!grande)} aria-pressed={grande}
          className="rounded-lg border-2 border-neutral-950 bg-white px-4 py-2 text-lg font-bold hover:bg-neutral-950 hover:text-[var(--metro)] focus:outline-none focus:ring-4 focus:ring-neutral-950 focus:ring-offset-2">
          {grande ? "A− Texto normal" : "A+ Texto grande"}
        </button>
      </header>

      <main className="grid gap-0 lg:grid-cols-[420px_1fr]">
        <section id="buscador" aria-labelledby="t-buscar" className="space-y-4 border-r-2 border-neutral-200 p-4 lg:max-h-[calc(100vh-76px)] lg:overflow-y-auto">
          <h2 id="t-buscar" className="text-xl font-bold text-[var(--metro-oscuro)]">¿A dónde vas?</h2>
          <form onSubmit={(e) => { e.preventDefault(); buscar(); }} className="space-y-3">
            <label className="block font-semibold">Estación de origen
              <select className={sel} value={origen} onChange={(e) => setOrigen(e.target.value)} required>
                <option value="">Elige una estación</option>
                {estaciones.map((e) => <option key={e.nombre} value={e.nombre}>{e.nombre} ({e.lineas.join(", ")})</option>)}
              </select>
            </label>
            <label className="block font-semibold">Estación de destino
              <select className={sel} value={destino} onChange={(e) => setDestino(e.target.value)} required>
                <option value="">Elige una estación</option>
                {estaciones.map((e) => <option key={e.nombre} value={e.nombre}>{e.nombre} ({e.lineas.join(", ")})</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block font-semibold">Día
                <select className={sel} value={dia} onChange={(e) => setDia(e.target.value as Dia)}>
                  {DIAS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </label>
              <label className="block font-semibold">Hora de salida
                <select className={sel} value={hora} onChange={(e) => setHora(+e.target.value)}>
                  {Array.from({ length: 19 }, (_, i) => i + 4).map((h) => <option key={h} value={h}>{h}:00</option>)}
                </select>
              </label>
            </div>
            <fieldset className="space-y-2">
              <legend className="font-semibold">Prefiero</legend>
              {([["tranquilo", "Ruta con menos aglomeración"], ["rapido", "Ruta más rápida"]] as const).map(([v, t]) => (
                <label key={v} className="flex items-center gap-3 rounded-lg border-2 border-neutral-300 p-3 has-[:checked]:border-[var(--metro-oscuro)] has-[:checked]:bg-[var(--metro-suave)]">
                  <input type="radio" name="modo" value={v} checked={modo === v} onChange={() => setModo(v)} className="h-5 w-5 accent-[var(--metro-oscuro)]" /> {t}
                </label>
              ))}
            </fieldset>
            <button type="submit" disabled={cargando}
              className="w-full rounded-lg border-2 border-neutral-950 bg-[var(--metro)] py-4 text-lg font-bold text-neutral-950 hover:bg-[var(--metro-claro-hover)] focus:outline-none focus:ring-4 focus:ring-neutral-950 focus:ring-offset-2 disabled:opacity-60">
              {cargando ? "Calculando…" : "Calcular ruta"}
            </button>
          </form>

          <div aria-live="polite">
            {ruta?.error && <p role="alert" className="rounded-lg border-2 border-red-700 bg-red-50 p-3">{ruta.error}</p>}
            {ruta && !ruta.error && (
              <article className="space-y-3 rounded-xl border-2 border-[var(--metro-oscuro)] p-4">
                <h3 className="text-lg font-bold">{ruta.origen} → {ruta.destino}</h3>
                <p className="text-lg">Unos <strong>{ruta.minutos_totales} minutos</strong> · {ruta.transbordos} transbordo{ruta.transbordos === 1 ? "" : "s"}</p>
                <ol className="space-y-2">
                  {ruta.pasos.map((p, i) => (
                    <li key={i} className="rounded-lg bg-neutral-100 p-3" style={p.linea ? { borderLeft: `8px solid ${colores[p.linea]}` } : {}}>
                      {p.tipo === "viaje" ? (<>
                        <p className="font-bold">{p.nombreLinea}</p>
                        <p>De {p.desde} a {p.hasta} · {p.estaciones} estacion{p.estaciones === 1 ? "" : "es"} · {p.minutos} min</p>
                        <p>{NIVEL[p.nivel ?? "sin dato"]} a esta hora</p>
                      </>) : <p>🚶 Transbordo: de {p.desde} a {p.hasta} · ~{p.minutos} min con espera</p>}
                    </li>
                  ))}
                </ol>
                <p className="text-sm text-neutral-700">{ruta.nota}</p>
              </article>
            )}
          </div>

          <section aria-labelledby="t-horas" className="space-y-2">
            <h2 id="t-horas" className="text-xl font-bold text-[var(--metro-oscuro)]">¿A qué hora hay menos gente?</h2>
            <label className="block font-semibold">Línea
              <select className={sel} value={lineaVer} onChange={(e) => setLineaVer(e.target.value)}>
                {Object.keys(nombres).map((l) => <option key={l} value={l}>{nombres[l]}</option>)}
              </select>
            </label>
            {afl?.rec && !afl.rec.error && (
              <p className="rounded-lg border-l-8 border-[var(--metro)] bg-[var(--metro-suave)] p-3 text-lg">
                Mejores horas ({DIAS.find((d) => d[0] === dia)![1].toLowerCase()}): <strong>{afl.rec.horas_tranquilas!.map((h) => `${h}:00`).join(", ")}</strong>.
                {" "}Hora pico: <strong>{afl.rec.hora_pico}:00</strong>. A las {afl.rec.horas_tranquilas![0]}:00 viajan {afl.rec.reduccion_vs_pico_pct}% menos personas que en la hora pico.
              </p>
            )}
            <figure>
              <div className="flex h-40 items-end gap-[2px]" aria-hidden="true">
                {afl?.serie.map((s) => (
                  <div key={s.hora} className="flex-1 rounded-t" title={`${s.hora}:00 – ${s.pasajeros.toLocaleString("es-CO")} pasajeros`}
                    style={{ height: `${(100 * s.pasajeros) / max}%`, background: s.hora === hora ? "#111" : colores[lineaVer] }} />
                ))}
              </div>
              <div className="flex justify-between text-sm text-neutral-700" aria-hidden="true"><span>4:00</span><span>12:00</span><span>22:00</span></div>
              <figcaption className="text-sm text-neutral-700">Pasajeros promedio por hora, {DIAS.find((d) => d[0] === dia)![1].toLowerCase()} (2025–2026). En negro, la hora elegida.</figcaption>
              <table className="sr-only"><caption>Pasajeros por hora</caption><tbody>
                {afl?.serie.map((s) => <tr key={s.hora}><th>{s.hora}:00</th><td>{s.pasajeros}</td></tr>)}
              </tbody></table>
            </figure>
          </section>

          <Chat onRuta={(r) => setRuta(r)} />

          <section aria-labelledby="t-hall" className="space-y-2">
            <h2 id="t-hall" className="text-xl font-bold text-[var(--metro-oscuro)]">Lo que dicen los datos</h2>
            <ul className="list-disc space-y-1 pl-5">{hallazgos.slice(0, 6).map((h) => <li key={h.linea}>{h.frase.replace(/la linea LINEA /i, "la línea ")}</li>)}</ul>
          </section>
          <footer className="border-t-4 border-[var(--metro)] pt-3 text-sm text-neutral-700">
            Fuente: datos abiertos del Metro de Medellín (afluencia 2019–2026, corte {corte}; capas de estaciones y líneas, CC BY-SA 4.0) y lámina &quot;Datos del Sistema&quot;.
            Según el mapa oficial del Metro, todas las estaciones cuentan con al menos un ingreso accesible.
          </footer>
        </section>

        <section aria-label="Mapa" className="h-[60vh] lg:h-[calc(100vh-76px)] lg:sticky lg:top-0">
          <Mapa lineas={lineas} estaciones={estaciones} ruta={ruta && !ruta.error ? ruta.coordenadas : null} onEstacion={tocarEstacion} />
        </section>
      </main>
    </div>
  );
}

function Chat({ onRuta }: { onRuta: (r: Ruta) => void }) {
  const [msgs, setMsgs] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [txt, setTxt] = useState("");
  const [cargando, setCargando] = useState(false);
  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!txt.trim()) return;
    const nuevos = [...msgs, { role: "user" as const, content: txt }];
    setMsgs(nuevos); setTxt(""); setCargando(true);
    try {
      const r = await (await fetch("/api/chat", { method: "POST", body: JSON.stringify({ mensajes: nuevos }) })).json();
      setMsgs([...nuevos, { role: "assistant", content: r.texto }]);
      if (r.ruta) onRuta(r.ruta);
    } catch { setMsgs([...nuevos, { role: "assistant", content: "No pude responder. Intenta de nuevo." }]); }
    setCargando(false);
  }
  return (
    <section aria-labelledby="t-chat" className="space-y-2 rounded-xl border-2 border-[var(--metro-oscuro)] p-4">
      <h2 id="t-chat" className="text-xl font-bold text-[var(--metro-oscuro)]">Pregúntale al asistente</h2>
      <p className="text-sm text-neutral-700">Ej.: “Voy en silla de ruedas de Niquía a Oriente el martes, ¿a qué hora me conviene?”</p>
      <div aria-live="polite" className="max-h-72 space-y-2 overflow-y-auto">
        {msgs.map((m, i) => (
          <p key={i} className={`rounded-lg p-3 ${m.role === "user" ? "ml-8 bg-[var(--metro-suave)]" : "mr-8 bg-neutral-100"}`}>
            <span className="sr-only">{m.role === "user" ? "Tú dijiste:" : "Asistente:"}</span>{m.content}</p>
        ))}
        {cargando && <p className="text-neutral-700">El asistente está pensando…</p>}
      </div>
      <form onSubmit={enviar} className="flex gap-2">
        <label htmlFor="pregunta" className="sr-only">Tu pregunta</label>
        <input id="pregunta" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Escribe tu pregunta"
          className="flex-1 rounded-lg border-2 border-neutral-800 px-3 py-3 text-lg focus:outline-none focus:ring-4 focus:ring-neutral-950 focus:ring-offset-2" />
        <button className="rounded-lg border-2 border-neutral-950 bg-[var(--metro)] px-4 font-bold text-neutral-950 hover:bg-[var(--metro-claro-hover)] focus:outline-none focus:ring-4 focus:ring-neutral-950 focus:ring-offset-2" disabled={cargando}>Enviar</button>
      </form>
    </section>
  );
}
