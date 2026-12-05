"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Est, Linea } from "./Mapa";
import EstacionCombo, { type Grupo } from "./EstacionCombo";
import LineaBadge from "./LineaBadge";
import Tomy, { type RutaTomy } from "./Tomy";

const Mapa = dynamic(() => import("./Mapa"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center bg-superficie text-suave">Cargando mapa…</div>,
});

type Dia = "habil" | "sabado" | "domingo";
type Modo = "tranquilo" | "rapido";
type EstadoLinea = { nivel: "parcial" | "cerrada"; texto: string };
type EstadoRed = { ok: boolean; lineas: Record<string, EstadoLinea>; consultado: string; fuente: string };
type Paso = {
  tipo: string; linea?: string; nombreLinea?: string; desde: string; hasta: string; estaciones: number; minutos: number;
  nivel?: string; linea_desde?: string; linea_hacia?: string; metros?: number; estado?: EstadoLinea;
  direccion?: string; espera?: number; trenes_dejar_pasar?: number; intervalo?: number;
};
type Ruta = {
  error?: string; origen: string; destino: string; minutos_totales: number; minutos_espera?: number; minutos_hora_pico?: number;
  transbordos: number; pasos: Paso[]; coordenadas: [number, number][]; nota: string; supuestos?: string[];
  evitadas?: { linea: string; motivo: string; cerrada_oficial: boolean }[]; minutos_extra?: number;
};
export type Afl = Record<string, Record<Dia, { serie: { hora: number; pasajeros: number }[]; rec: { hora_pico?: number; horas_tranquilas?: number[]; reduccion_vs_pico_pct?: number; error?: string } }>>;
type Info = Record<string, { tipo: string; extremos: string }>;

const DIAS: [Dia, string, string][] = [["habil", "Lun – Vie", "lunes a viernes"], ["sabado", "Sábado", "sábado"], ["domingo", "Domingo", "domingo o festivo"]];
const MODOS: [Modo, string][] = [["tranquilo", "Menos gente"], ["rapido", "Más rápida"]];
const NIVEL: Record<string, { txt: string; cls: string; dot: string }> = {
  baja: { txt: "Poca gente", cls: "bg-[#eef8ea] text-[#25661a]", dot: "bg-[#2e7a20]" },
  media: { txt: "Gente moderada", cls: "bg-[#fdf3d7] text-[#7a4a00]", dot: "bg-[#b26b00]" },
  alta: { txt: "Mucha gente", cls: "bg-[#fde8e6] text-[#9b1c13]", dot: "bg-[#c0261b]" },
  "sin dato": { txt: "Sin dato de afluencia", cls: "bg-superficie text-suave", dot: "bg-[#8a8a85]" },
};
const TABS = [["ruta", "Ruta"], ["horas", "Horas tranquilas"], ["asistente", "Asistente"]] as const;
type Tab = (typeof TABS)[number][0];

export const fmtHora = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? "a. m." : "p. m."}`;
const fmtNum = (n: number) => n.toLocaleString("es-CO");

export default function App({ lineas, estaciones, grupos, hallazgos, corte, colores, info, afluencia }: {
  lineas: Linea[]; estaciones: Est[]; grupos: Grupo[]; hallazgos: { linea: string; frase: string }[]; corte: string;
  colores: Record<string, string>; info: Info; afluencia: Afl;
}) {
  const [tab, setTab] = useState<Tab>("ruta");
  const [origen, setOrigen] = useState("");
  const [destino, setDestino] = useState("");
  const [dia, setDia] = useState<Dia>("habil");
  const [hora, setHora] = useState(10);
  const [modo, setModo] = useState<Modo>("tranquilo");
  const [ruta, setRuta] = useState<Ruta | null>(null);
  const [cargando, setCargando] = useState(false);
  const [lineaVer, setLineaVer] = useState("A");
  const [grande, setGrande] = useState(false);
  const [estado, setEstado] = useState<EstadoRed | null>(null);
  // Lineas a evitar. null = la persona no las ha tocado: se usan las cerradas segun el Metro.
  const [evitarManual, setEvitarManual] = useState<string[] | null>(null);
  const resultado = useRef<HTMLDivElement>(null);
  const cerradas = useMemo(() => Object.keys(estado?.lineas ?? {}).filter((l) => estado!.lineas[l].nivel === "cerrada"), [estado]);
  const evitar = evitarManual ?? cerradas;

  const lineasDe = useMemo(() => Object.fromEntries(estaciones.map((e) => [e.nombre, e.lineas])), [estaciones]);

  useEffect(() => {
    const d = new Date(); const h = d.getHours();
    setDia(d.getDay() === 6 ? "sabado" : d.getDay() === 0 ? "domingo" : "habil");
    setHora(h < 4 ? 10 : Math.min(h, 22));
    try { setGrande(localStorage.getItem("texto-grande") === "1"); } catch { /* sin almacenamiento */ }
  }, []);

  // Estado del servicio segun el Metro: al abrir y cada 5 minutos.
  useEffect(() => {
    let vivo = true;
    const cargar = () => fetch("/api/estado").then((r) => r.json()).then((j: EstadoRed) => { if (vivo) setEstado(j); }).catch(() => {});
    cargar();
    const t = setInterval(cargar, 5 * 60_000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    document.documentElement.style.fontSize = grande ? "118.75%" : "";
    try { localStorage.setItem("texto-grande", grande ? "1" : "0"); } catch { /* sin almacenamiento */ }
  }, [grande]);

  async function buscar(o = origen, d = destino, opts?: { dia?: Dia; hora?: number; modo?: Modo; evitar?: string[] }) {
    if (!o || !d) return;
    setCargando(true);
    try {
      const q = new URLSearchParams({ origen: o, destino: d, dia: opts?.dia ?? dia, hora: String(opts?.hora ?? hora), modo: opts?.modo ?? modo });
      // Sin estado cargado y sin cambios de la persona, el servidor evita por su cuenta las lineas cerradas.
      const ev = opts?.evitar ?? (evitarManual ?? (estado ? cerradas : null));
      if (ev) q.set("evitar", ev.join(","));
      const j = await (await fetch(`/api/ruta?${q}`)).json();
      setRuta(j);
      if (j.pasos?.[0]?.linea) setLineaVer(j.pasos[0].linea);
    } catch {
      setRuta({ error: "No pudimos calcular la ruta. Revisa tu conexión e intenta de nuevo." } as Ruta);
    }
    setCargando(false);
  }

  // Si ya hay una ruta, se recalcula al cambiar día, hora o preferencia.
  function cambiar(p: { dia?: Dia; hora?: number; modo?: Modo }) {
    if (p.dia) setDia(p.dia);
    if (p.hora != null) setHora(p.hora);
    if (p.modo) setModo(p.modo);
    if (ruta && !ruta.error) buscar(origen, destino, p);
  }

  function cambiarEvitar(l: string, si: boolean) {
    const nuevo = si ? [...new Set([...evitar, l])] : evitar.filter((x) => x !== l);
    setEvitarManual(nuevo);
    if (ruta) buscar(origen, destino, { evitar: nuevo });
  }

  function tocarEstacion(n: string) {
    setTab("ruta");
    if (!origen || (origen && destino)) { setOrigen(n); setDestino(""); setRuta(null); }
    else if (n !== origen) { setDestino(n); buscar(origen, n); }
  }

  // Cuando Tomy calcula una ruta, el formulario y el mapa muestran exactamente esa ruta.
  function usarRutaDeTomy(r: RutaTomy) {
    setOrigen(r.origen); setDestino(r.destino); setDia(r.tipo_dia); setHora(r.hora); setModo(r.modo);
    setRuta(r as unknown as Ruta);
    const primera = (r.pasos as Paso[] | undefined)?.find((p) => p.linea)?.linea;
    if (primera) setLineaVer(primera);
  }

  function intercambiar() {
    setOrigen(destino); setDestino(origen);
    if (origen && destino) buscar(destino, origen);
  }

  const afl = afluencia[lineaVer]?.[dia];
  const diaTxt = DIAS.find((d) => d[0] === dia)![2];

  return (
    <div className="flex min-h-dvh flex-col bg-white text-foreground lg:h-dvh">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-metro focus:px-4 focus:py-3 focus:font-semibold">
        Saltar al buscador de rutas
      </a>

      <header className="flex items-center justify-between gap-3 border-b border-borde px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <div className="min-w-0">
            <h1 className="text-[1.05rem] font-semibold leading-tight tracking-tight">Metro sin barreras</h1>
            <p className="truncate text-[0.8rem] text-suave">Viaja en el Metro de Medellín cuando hay menos gente</p>
          </div>
        </div>
        <button type="button" onClick={() => setGrande(!grande)} aria-pressed={grande}
          className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium transition-colors ${grande ? "border-metro-oscuro bg-metro-suave" : "border-borde hover:border-borde-fuerte"}`}>
          <span aria-hidden="true" className="font-semibold">A<span className="text-[0.7em]">A</span></span>
          <span className="sr-only sm:not-sr-only">Texto grande</span>
        </button>
      </header>

      <main className="grid flex-1 grid-cols-[minmax(0,1fr)] lg:min-h-0 lg:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
        <section id="contenido" aria-label="Planear viaje" className="flex flex-col border-borde lg:min-h-0 lg:border-r">
          <Tabs tab={tab} setTab={setTab} />

          <div className="flex-1 lg:overflow-y-auto">
            {/* Ruta */}
            <div role="tabpanel" id="panel-ruta" aria-labelledby="tab-ruta" hidden={tab !== "ruta"} className="space-y-5 p-4 sm:p-5">
              <h2 className="text-2xl font-semibold tracking-tight">¿A dónde vas?</h2>
              {estado && <AvisoServicio estado={estado} colores={colores} info={info} />}
              <form onSubmit={(e) => { e.preventDefault(); buscar(); }} className="space-y-5">
                <div className="relative rounded-2xl border border-borde-fuerte bg-white pr-12">
                  <EstacionCombo etiqueta="Estación de origen" placeholder="Estación de origen" marcador="origen" valor={origen}
                    onCambio={(v) => { setOrigen(v); if (!v) setRuta(null); }} grupos={grupos} lineasDe={lineasDe} colores={colores} tipos={info} />
                  <div className="ml-[3.2rem] mr-2 border-t border-borde" aria-hidden="true" />
                  <span aria-hidden="true" className="pointer-events-none absolute left-[1.45rem] top-[2.35rem] h-6 border-l-2 border-dotted border-borde-fuerte" />
                  <EstacionCombo etiqueta="Estación de destino" placeholder="Estación de destino" marcador="destino" valor={destino}
                    onCambio={(v) => { setDestino(v); if (!v) setRuta(null); }} grupos={grupos} lineasDe={lineasDe} colores={colores} tipos={info} />
                  <button type="button" onClick={intercambiar} aria-label="Intercambiar origen y destino" title="Intercambiar origen y destino"
                    className="absolute right-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-borde bg-white text-foreground shadow-sm transition hover:border-borde-fuerte active:scale-95">
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 3v12M6 3L3 6M6 3l3 3M12 15V3M12 15l-3-3M12 15l3-3" />
                    </svg>
                  </button>
                </div>

                <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                  <Segmentado nombre="dia" leyenda="Día" opciones={DIAS.map(([v, t]) => [v, t])} valor={dia} onCambio={(v) => cambiar({ dia: v as Dia })} />
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium text-suave">Hora de salida</span>
                    <span className="relative block">
                      <select value={hora} onChange={(e) => cambiar({ hora: +e.target.value })}
                        className="h-11 w-full appearance-none rounded-xl border border-borde-fuerte bg-white pl-3 pr-9 font-medium sm:w-36">
                        {Array.from({ length: 19 }, (_, i) => i + 4).map((h) => <option key={h} value={h}>{fmtHora(h)}</option>)}
                      </select>
                      <Chevron />
                    </span>
                  </label>
                </div>

                <Segmentado nombre="modo" leyenda="Prefiero" opciones={MODOS} valor={modo} onCambio={(v) => cambiar({ modo: v as Modo })} />

                <EvitarLineas evitar={evitar} estado={estado} colores={colores} info={info} onCambio={cambiarEvitar} />

                <button type="submit" disabled={cargando || !origen || !destino}
                  className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-metro text-[1.05rem] font-semibold text-foreground transition hover:bg-metro-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-superficie disabled:text-suave">
                  {cargando && <span aria-hidden="true" className="anim-girar h-4 w-4 rounded-full border-2 border-foreground/30 border-t-foreground" />}
                  {cargando ? "Buscando ruta…" : "Buscar ruta"}
                </button>
              </form>

              <div ref={resultado} aria-live="polite" aria-busy={cargando}>
                {ruta?.error && (
                  <p role="alert" className="anim-aparecer rounded-xl border border-[#f3c1bc] bg-[#fdf1f0] p-4 text-[#9b1c13]">{ruta.error}</p>
                )}
                {ruta && !ruta.error && <Resultado ruta={ruta} colores={colores} info={info} hora={hora} diaTxt={diaTxt} modo={modo} />}
                {!ruta && (
                  <p className="flex items-center gap-2 text-sm text-suave">
                    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="8" cy="8" r="6.5" /><path d="M8 7v4M8 5v.01" strokeLinecap="round" /></svg>
                    También puedes tocar dos estaciones en el mapa.
                  </p>
                )}
              </div>
            </div>

            {/* Horas tranquilas */}
            <div role="tabpanel" id="panel-horas" aria-labelledby="tab-horas" hidden={tab !== "horas"} className="space-y-5 p-4 sm:p-5">
              <h2 className="text-2xl font-semibold tracking-tight">¿A qué hora hay menos gente?</h2>
              <Segmentado nombre="dia-horas" leyenda="Día" opciones={DIAS.map(([v, t]) => [v, t])} valor={dia} onCambio={(v) => setDia(v as Dia)} />
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-suave">Línea</legend>
                <div className="flex flex-wrap gap-1.5">
                  {grupos.map(({ linea: l }) => (
                    <label key={l} title={`${info[l].tipo} ${l}: ${info[l].extremos}`}
                      className="cursor-pointer rounded-full p-1 ring-metro-oscuro transition has-[:checked]:ring-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-foreground">
                      <input type="radio" name="linea-ver" value={l} checked={lineaVer === l} onChange={() => setLineaVer(l)} className="sr-only" />
                      <LineaBadge linea={l} color={colores[l]} size="lg" />
                      <span className="sr-only">{info[l].tipo} {l}, {info[l].extremos}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <article key={`${lineaVer}-${dia}`} className="anim-aparecer space-y-4 rounded-2xl border border-borde p-4">
                <header className="flex items-center gap-3">
                  <LineaBadge linea={lineaVer} color={colores[lineaVer]} size="lg" />
                  <div>
                    <h3 className="font-semibold leading-tight">{info[lineaVer].tipo} {lineaVer}</h3>
                    <p className="text-sm text-suave">{info[lineaVer].extremos}</p>
                  </div>
                </header>
                {afl?.rec && !afl.rec.error ? (
                  <div>
                    <p className="text-sm text-suave">Mejor hora para viajar ({diaTxt})</p>
                    <p className="text-3xl font-semibold tracking-tight text-metro-oscuro">{fmtHora(afl.rec.horas_tranquilas![0])}</p>
                    <p className="mt-1 text-[0.95rem]">
                      {String(afl.rec.reduccion_vs_pico_pct).replace(".", ",")} % menos personas que a las {fmtHora(afl.rec.hora_pico!)}, la hora pico.
                    </p>
                    {afl.rec.horas_tranquilas!.length > 1 && (
                      <p className="mt-1 text-sm text-suave">También tranquilas: {afl.rec.horas_tranquilas!.slice(1).map(fmtHora).join(" y ")}</p>
                    )}
                  </div>
                ) : <p className="text-suave">No hay datos de afluencia para esta línea.</p>}
                {afl?.serie?.length ? <Grafica serie={afl.serie} hora={hora} tranquilas={afl.rec.horas_tranquilas ?? []} pico={afl.rec.hora_pico} diaTxt={diaTxt} /> : null}
              </article>

              <details className="group rounded-2xl border border-borde">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 font-medium">
                  Lo que dicen los datos
                  <Chevron className="static transition-transform group-open:rotate-180" />
                </summary>
                <ul className="space-y-2 px-4 pb-4 text-[0.95rem] text-suave">
                  {hallazgos.slice(0, 6).map((h) => <li key={h.linea} className="border-l-2 border-metro pl-3">{limpiarFrase(h.frase)}</li>)}
                </ul>
              </details>
            </div>

            {/* Asistente */}
            <div role="tabpanel" id="panel-asistente" aria-labelledby="tab-asistente" hidden={tab !== "asistente"} className="p-4 sm:p-5">
              <Tomy contexto={{ dia, hora, modo, origen, destino, evitar }} onRuta={usarRutaDeTomy} verRuta={() => setTab("ruta")}
                verHoras={(l, d) => { setLineaVer(l); setDia(d); setTab("horas"); }} />
            </div>
          </div>

          <footer className="border-t border-borde px-4 py-3 text-xs text-suave sm:px-5">
            <details>
              <summary className="cursor-pointer">Fuentes y accesibilidad</summary>
              <p className="mt-2 leading-relaxed">
                Datos abiertos del Metro de Medellín: afluencia 2019–2026 (corte {corte}), capas de estaciones y líneas (CC BY-SA 4.0) y lámina
                &quot;Datos del Sistema&quot;. El estado de las líneas sale del semáforo de metrodemedellin.gov.co y se consulta cada pocos minutos. Según el mapa oficial del Metro, todas las estaciones cuentan con al menos un ingreso accesible.
              </p>
            </details>
          </footer>
        </section>

        <section id="mapa" aria-label="Mapa" className="relative scroll-mt-2 h-[55vh] border-t border-borde lg:h-auto lg:border-t-0">
          <Mapa lineas={lineas} estaciones={estaciones} ruta={ruta && !ruta.error ? ruta.coordenadas : null}
            origen={origen} destino={destino} lineaResaltada={tab === "horas" ? lineaVer : null} onEstacion={tocarEstacion} />
          {tab === "horas" && (
            <p key={lineaVer} className="anim-aparecer pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-4.5rem)] items-center gap-2 rounded-full border border-borde bg-white/95 py-1 pl-1 pr-3 text-sm shadow-suave">
              <LineaBadge linea={lineaVer} color={colores[lineaVer]} />
              <span className="truncate"><span className="font-semibold">{info[lineaVer].tipo} {lineaVer}</span> · {info[lineaVer].extremos}</span>
            </p>
          )}
        </section>
      </main>
    </div>
  );
}

function Tabs({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function tecla(e: React.KeyboardEvent, i: number) {
    const n = TABS.length;
    const j = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (j < 0) return;
    e.preventDefault();
    setTab(TABS[j][0]);
    refs.current[j]?.focus();
  }
  return (
    <div role="tablist" aria-label="Secciones" className="grid grid-cols-[auto_auto_auto] justify-start gap-1 border-b border-borde px-2 sm:px-4">
      {TABS.map(([v, t], i) => (
        <button key={v} ref={(el) => { refs.current[i] = el; }} id={`tab-${v}`} role="tab" type="button" aria-selected={tab === v}
          aria-controls={`panel-${v}`} tabIndex={tab === v ? 0 : -1} onClick={() => setTab(v)} onKeyDown={(e) => tecla(e, i)}
          className={`relative -mb-px px-2.5 py-3.5 leading-tight sm:px-3 text-[0.95rem] font-medium transition-colors ${tab === v ? "text-foreground" : "text-suave hover:text-foreground"}`}>
          {t}
          <span aria-hidden="true" className={`absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-metro-oscuro transition-transform duration-200 ${tab === v ? "scale-x-100" : "scale-x-0"}`} />
        </button>
      ))}
    </div>
  );
}

function Segmentado({ nombre, leyenda, opciones, valor, onCambio }: {
  nombre: string; leyenda: string; opciones: readonly (readonly [string, string])[]; valor: string; onCambio: (v: string) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-suave">{leyenda}</legend>
      <div className="flex rounded-xl bg-superficie p-1">
        {opciones.map(([v, t]) => (
          <label key={v} className="relative flex-1 cursor-pointer rounded-lg px-2 py-2 text-center text-[0.95rem] font-medium text-suave transition
            has-[:checked]:bg-white has-[:checked]:font-semibold has-[:checked]:text-foreground has-[:checked]:shadow-sm has-[:checked]:ring-2 has-[:checked]:ring-metro-oscuro
            has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foreground">
            <input type="radio" name={nombre} value={v} checked={valor === v} onChange={() => onCambio(v)} className="sr-only" />
            {t}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Resultado({ ruta, colores, info, hora, diaTxt, modo }: {
  ruta: Ruta; colores: Record<string, string>; info: Info; hora: number; diaTxt: string; modo: Modo;
}) {
  const viajes = ruta.pasos.filter((p) => p.tipo === "viaje");
  return (
    <article key={`${ruta.origen}-${ruta.destino}-${ruta.minutos_totales}-${hora}-${modo}`} className="anim-aparecer rounded-2xl border border-borde">
      <header className="flex items-end justify-between gap-3 border-b border-borde p-4">
        <div>
          <h3 className="text-sm text-suave">{ruta.origen} → {ruta.destino}</h3>
          <p className="mt-0.5 text-3xl font-semibold tracking-tight">
            {ruta.minutos_totales} <span className="text-lg font-medium">min</span>
          </p>
          {ruta.minutos_espera != null && ruta.minutos_espera > 0 && (
            <p className="text-sm text-suave">
              Incluye ~{ruta.minutos_espera} min esperando el tren
              {ruta.minutos_hora_pico ? <> y ~{ruta.minutos_hora_pico} min extra por hora pico</> : null}
            </p>
          )}
          <p className="text-sm text-suave">
            {ruta.transbordos === 0 ? "Sin transbordos" : `${ruta.transbordos} transbordo${ruta.transbordos === 1 ? "" : "s"}`} · {fmtHora(hora)}, {diaTxt}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex -space-x-1">
          {[...new Set(viajes.map((p) => p.linea!))].map((l) => <span key={l} className="rounded-full ring-2 ring-white"><LineaBadge linea={l} color={colores[l]} size="lg" titulo={`Línea ${l}`} /></span>)}
          </div>
          <a href="#mapa" className="text-sm font-semibold text-metro-oscuro underline underline-offset-2 lg:hidden">Ver en el mapa</a>
        </div>
      </header>

      {!!ruta.evitadas?.length && (
        <div className="flex gap-3 border-b border-borde bg-[#fdf3d7] px-4 py-3 text-[0.95rem] text-[#5c3800]">
          <Alerta />
          <p>
            {ruta.evitadas.map((e, i) => (
              <span key={e.linea}>{i > 0 && " "}Evitamos la línea {e.linea} ({info[e.linea]?.tipo}): {e.motivo}.</span>
            ))}
            {ruta.minutos_extra ? ` Esta ruta toma unos ${ruta.minutos_extra} min más.` : ""}
          </p>
        </div>
      )}

      <ol className="p-4">
        {ruta.pasos.map((p, i) => {
          const ultimo = i === ruta.pasos.length - 1;
          if (p.tipo !== "viaje") {
            const mismo = p.desde === p.hasta;
            return (
              <li key={i} className="flex gap-3 py-1">
                <span className="flex w-8 justify-center" aria-hidden="true"><span className="w-0 border-l-2 border-dotted border-borde-fuerte" /></span>
                <p className="flex items-center gap-2 py-2 text-sm text-suave">
                  <Caminar />
                  {mismo
                    ? <>Cambia a la línea {p.linea_hacia} en {p.hasta} · ~{p.minutos} min</>
                    : <>Camina de {p.desde} a {p.hasta}{p.metros ? ` (${p.metros} m)` : ""} · ~{p.minutos} min</>}
                </p>
              </li>
            );
          }
          const n = NIVEL[p.nivel ?? "sin dato"];
          const color = colores[p.linea!];
          return (
            <li key={i} className="flex gap-3">
              <div className="flex w-8 flex-col items-center" aria-hidden="true">
                <LineaBadge linea={p.linea!} color={color} size="lg" />
                <span className="my-1 w-1 flex-1 rounded-full" style={{ background: color }} />
                {ultimo && <span className="h-3 w-3 rounded-[3px] bg-foreground" />}
              </div>
              <div className="min-w-0 flex-1 pb-3">
                <p className="text-sm text-suave"><span className="sr-only">Toma la </span>{info[p.linea!]?.tipo} {p.linea}</p>
                <p className="font-semibold">Sube en {p.desde}</p>
                {p.direccion && <p className="text-sm">Dirección {p.direccion}</p>}
                {p.espera != null && p.intervalo != null && (
                  <p className="mt-1 text-sm text-suave">
                    Espera ~{Math.max(1, p.espera)} min
                    {p.intervalo >= 1 ? <> · pasa cada ~{Math.round(p.intervalo)} min</> : null}
                    {p.trenes_dejar_pasar ? <> · <span className="font-medium text-foreground">puede que debas dejar pasar {p.trenes_dejar_pasar} {p.trenes_dejar_pasar === 1 ? "tren lleno" : "trenes llenos"}</span></> : null}
                  </p>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-suave">
                  <span>{p.estaciones} {p.estaciones === 1 ? "parada" : "paradas"} · {p.minutos} min</span>
                  {(
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${n.cls}`}>
                      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${n.dot}`} />{n.txt}
                    </span>
                  )}
                </p>
                {p.estado && (
                  <p className={`mt-2 flex gap-2 rounded-lg px-2.5 py-2 text-sm ${ESTADO_UI[p.estado.nivel].cls}`}>
                    <Alerta />
                    <span>
                      <strong className="font-semibold">{p.estado.texto} según el Metro.</strong>{" "}
                      {p.estado.nivel === "parcial"
                        ? "Puede que algunas estaciones no tengan servicio. Confírmalo con el personal antes de subir."
                        : "Marcaste usarla igual; confirma con el personal del Metro."}
                    </span>
                  </p>
                )}
                <p className="mt-2 font-semibold">Baja en {p.hasta}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="border-t border-borde px-4 py-3 text-xs leading-relaxed text-suave">
        <p>{ruta.nota}</p>
        {ruta.supuestos?.length ? (
          <details className="mt-2">
            <summary className="cursor-pointer font-medium text-foreground underline underline-offset-2">Qué parte del tiempo es estimada</summary>
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              {ruta.supuestos.map((s) => <li key={s}>{s}</li>)}
            </ul>
          </details>
        ) : null}
      </div>
    </article>
  );
}

const ESTADO_UI: Record<EstadoLinea["nivel"], { cls: string; chip: string }> = {
  cerrada: { cls: "bg-[#fde8e6] text-[#9b1c13]", chip: "bg-[#fde8e6] text-[#9b1c13]" },
  parcial: { cls: "bg-[#fdf3d7] text-[#5c3800]", chip: "bg-[#fdf3d7] text-[#7a4a00]" },
};
const ORDEN = ["A", "B", "T", "H", "J", "K", "L", "M", "P", "1", "2", "O"];
const horaCorta = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" });

/** Aviso arriba del buscador cuando el Metro reporta lineas cerradas o con operacion parcial. */
function AvisoServicio({ estado, colores, info }: { estado: EstadoRed; colores: Record<string, string>; info: Info }) {
  const ls = Object.entries(estado.lineas);
  if (!estado.ok || !ls.length) return null;
  const hayCerradas = ls.some(([, e]) => e.nivel === "cerrada");
  return (
    <section aria-labelledby="aviso-servicio" className={`anim-aparecer rounded-2xl border p-4 ${hayCerradas ? "border-[#f3c1bc] bg-[#fdf1f0]" : "border-[#f0d58c] bg-[#fdf8e8]"}`}>
      <h3 id="aviso-servicio" className="flex items-center gap-2 font-semibold"><Alerta />Novedades en el servicio</h3>
      <ul className="mt-2 space-y-1.5">
        {ls.map(([l, e]) => (
          <li key={l} className="flex items-center gap-2 text-[0.95rem]">
            <LineaBadge linea={l} color={colores[l]} />
            <span>{info[l]?.tipo} {l} <span className="text-suave">({info[l]?.extremos})</span>: <strong className="font-semibold">{e.texto.toLowerCase()}</strong></span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-suave">
        {hayCerradas && "Las rutas evitan las líneas fuera de servicio. "}
        Según el <a href={estado.fuente} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2">Metro de Medellín<span className="sr-only"> (abre en otra pestaña)</span></a> (consultado a las {horaCorta(estado.consultado)})
      </p>
    </section>
  );
}

/** Lineas que la ruta no debe usar. Las cerradas segun el Metro vienen marcadas; la persona puede cambiarlo. */
function EvitarLineas({ evitar, estado, colores, info, onCambio }: {
  evitar: string[]; estado: EstadoRed | null; colores: Record<string, string>; info: Info; onCambio: (l: string, si: boolean) => void;
}) {
  return (
    <details className="group rounded-xl border border-borde">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-3 text-[0.95rem] font-medium">
        <span>Evitar líneas{evitar.length ? <span className="ml-1.5 rounded-full bg-foreground px-2 py-0.5 text-xs text-white">{evitar.length}</span> : null}</span>
        <Chevron className="static transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-3 pb-3">
        <p className="mb-2 text-sm text-suave">
          Marca una línea si sabes que está cerrada o no te sirve. La ruta buscará otra forma de llegar.
          {estado && !estado.ok && " Ahora no pudimos consultar el estado del Metro."}
        </p>
        <fieldset>
          <legend className="sr-only">Líneas que la ruta no debe usar</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {ORDEN.filter((l) => info[l]).map((l) => {
              const e = estado?.lineas[l];
              return (
                <label key={l} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-borde px-2 py-1.5 text-sm transition
                  has-[:checked]:border-foreground has-[:checked]:bg-superficie has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-foreground">
                  <input type="checkbox" checked={evitar.includes(l)} onChange={(ev) => onCambio(l, ev.target.checked)}
                    className="h-4 w-4 shrink-0 accent-[#171717]" />
                  <LineaBadge linea={l} color={colores[l]} size="sm" />
                  <span className="min-w-0 leading-tight">
                    {info[l].tipo}<span className="sr-only"> {l}, {info[l].extremos}</span>
                    {e && <span className={`mt-0.5 block w-fit rounded px-1 text-[0.7rem] font-semibold ${ESTADO_UI[e.nivel].chip}`}>{e.nivel === "cerrada" ? "Cerrada" : "Por partes"}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
    </details>
  );
}

function Alerta() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="mt-0.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 2.5l7 12.5H2L9 2.5zM9 7.5v3.5M9 13.2v.01" />
    </svg>
  );
}

function Grafica({ serie, hora, tranquilas, pico, diaTxt }: {
  serie: { hora: number; pasajeros: number }[]; hora: number; tranquilas: number[]; pico?: number; diaTxt: string;
}) {
  const max = Math.max(1, ...serie.map((s) => s.pasajeros));
  return (
    <figure>
      <div className="flex h-36 items-end gap-[3px]" aria-hidden="true">
        {serie.map((s) => {
          const t = tranquilas.includes(s.hora);
          const sel = s.hora === hora;
          return (
            <div key={s.hora} className="group relative flex h-full flex-1 items-end">
              <div title={`${fmtHora(s.hora)}: ${fmtNum(s.pasajeros)} pasajeros`}
                className={`w-full rounded-t-[3px] transition-[height] duration-500 ease-out ${sel ? "bg-foreground" : t ? "bg-metro-oscuro" : "bg-[#949490] group-hover:bg-[#6f6f6a]"}`}
                style={{ height: `${Math.max(2, (100 * s.pasajeros) / max)}%` }} />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-suave" aria-hidden="true"><span>4 a. m.</span><span>12 m.</span><span>10 p. m.</span></div>
      <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-suave">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-metro-oscuro" aria-hidden="true" />Horas tranquilas</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-foreground" aria-hidden="true" />Tu hora ({fmtHora(hora)})</span>
        <span>Pasajeros por hora, {diaTxt} (promedio 2025–2026){pico != null ? `. Hora pico: ${fmtHora(pico)}` : "."}</span>
      </figcaption>
      <div className="sr-only"><table>
        <caption>Pasajeros promedio por hora, {diaTxt}</caption>
        <thead><tr><th scope="col">Hora</th><th scope="col">Pasajeros</th></tr></thead>
        <tbody>{serie.map((s) => <tr key={s.hora}><th scope="row">{fmtHora(s.hora)}</th><td>{fmtNum(s.pasajeros)}</td></tr>)}</tbody>
      </table></div>
    </figure>
  );
}

function limpiarFrase(f: string) {
  return f
    .replace(/la linea LINEA T-A/gi, "el tranvía").replace(/la linea LINEA /gi, "la línea ")
    .replace(/\bdia habil\b/gi, "día hábil").replace(/\bmas\b/g, "más").replace(/\blinea\b/g, "línea")
    .replace(/(\d)\.(\d)%/g, "$1,$2 %");
}

function Logo() {
  return (
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-metro">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#171717" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 16V5l7 7 7-7v11" />
      </svg>
    </span>
  );
}

function Chevron({ className = "pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" }: { className?: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`text-suave ${className}`}>
      <path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Caminar() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="2.5" r="1.3" /><path d="M7.5 5.5L6 9l2 1.5L9 14M7.5 5.5L10 7l2 .5M6 9l-1.5 5M7.5 5.5l-2 1.2L4.5 8.5" />
    </svg>
  );
}
