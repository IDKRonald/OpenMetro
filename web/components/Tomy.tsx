"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

type Dia = "habil" | "sabado" | "domingo";
type Modo = "tranquilo" | "rapido";
type Msg = { role: "user" | "assistant"; content: string; ruta?: boolean; horas?: { linea: string; dia: Dia } | null; error?: boolean };
export type Contexto = { dia: Dia; hora: number; modo: Modo; origen: string; destino: string; evitar?: string[] };
// La ruta que devuelve el servidor (misma forma que /api/ruta) con el dia, hora y modo con que se calculo.
export type RutaTomy = { origen: string; destino: string; tipo_dia: Dia; hora: number; modo: Modo } & Record<string, unknown>;

const DIA_CORTO: Record<Dia, string> = { habil: "entre semana", sabado: "un sábado", domingo: "un domingo" };

export function AvatarTomy({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <Image src={size > 48 ? "/tomy/tomy-cara-192.webp" : "/tomy/tomy-cara-96.webp"} alt="" width={size} height={size}
      className={`shrink-0 rounded-full bg-white ring-2 ring-metro-oscuro ${className}`} />
  );
}

/** Quita el markdown que a veces cuela el modelo, para que el texto se lea limpio (tambien con lector de pantalla). */
function limpiar(t: string) {
  return t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|\n)\s*[*•]\s+/g, "$1- ").replace(/(^|\n)#+\s*/g, "$1").replace(/`/g, "");
}

export default function Tomy({ contexto, onRuta, verRuta, verHoras }: {
  contexto: Contexto;
  onRuta: (r: RutaTomy) => void;
  verRuta: () => void;
  verHoras: (linea: string, dia: Dia) => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [txt, setTxt] = useState("");
  const [cargando, setCargando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (msgs.length || cargando) fin.current?.scrollIntoView({ block: "nearest" }); }, [msgs, cargando]);

  const ejemplos = [
    contexto.origen && contexto.destino
      ? `¿A qué hora hay menos gente de ${contexto.origen} a ${contexto.destino}?`
      : "Voy en silla de ruedas de Niquía a Poblado el martes, ¿a qué hora me conviene?",
    "¿Cuándo hay menos gente en el cable K un sábado?",
    "¿El tranvía va muy lleno a las 5 de la tarde?",
  ];

  async function enviar(texto: string) {
    const t = texto.trim();
    if (!t || cargando) return;
    const nuevos: Msg[] = [...msgs, { role: "user", content: t }];
    setMsgs(nuevos); setTxt(""); setCargando(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mensajes: nuevos.filter((m) => !m.error).map(({ role, content }) => ({ role, content })),
          contexto: { ...contexto, origen: contexto.origen || undefined, destino: contexto.destino || undefined },
        }),
      });
      const r = await res.json();
      setMsgs([...nuevos, { role: "assistant", content: limpiar(String(r.texto ?? "")), ruta: !!r.ruta, horas: r.horas, error: !res.ok }]);
      if (r.ruta) onRuta(r.ruta);
    } catch {
      setMsgs([...nuevos, { role: "assistant", content: "No pude conectarme. Revisa tu conexión e intenta de nuevo.", error: true }]);
    }
    setCargando(false);
  }

  function nueva() {
    setMsgs([]); setTxt("");
    campo.current?.focus();
  }

  return (
    <section aria-labelledby="t-tomy" className="flex flex-col gap-4">
      <header className="flex items-center gap-3">
        <AvatarTomy size={56} />
        <div className="min-w-0 flex-1">
          <h2 id="t-tomy" className="text-2xl font-semibold tracking-tight">Hola, soy Tomy</h2>
          <p className="text-[0.95rem] text-suave">Te ayudo a planear tu viaje con los datos del Metro. No invento cifras.</p>
        </div>
      </header>

      {msgs.length === 0 && (
        <div className="space-y-2">
          <p id="t-ejemplos" className="text-sm font-medium text-suave">Puedes preguntarme, por ejemplo:</p>
          <ul aria-labelledby="t-ejemplos" className="space-y-2">
            {ejemplos.map((e) => (
              <li key={e}>
                <button type="button" onClick={() => enviar(e)}
                  className="block w-full rounded-xl border border-borde p-3 text-left text-[0.95rem] transition hover:border-borde-fuerte hover:bg-superficie">
                  {e}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div role="log" aria-live="polite" aria-label="Conversación con Tomy" className="space-y-3">
        {msgs.map((m, i) => m.role === "user" ? (
          <div key={i} className="anim-aparecer flex justify-end">
            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-metro-suave px-4 py-3 text-[0.95rem] leading-relaxed">
              <span className="sr-only">Tú: </span>
              <p className="whitespace-pre-line break-words">{m.content}</p>
            </div>
          </div>
        ) : (
          <div key={i} className="anim-aparecer flex items-end gap-2">
            <AvatarTomy size={32} />
            <div className={`max-w-[85%] rounded-2xl rounded-bl-md border px-4 py-3 text-[0.95rem] leading-relaxed ${m.error ? "border-[#f3c1bc] bg-[#fdf1f0] text-[#9b1c13]" : "border-borde bg-superficie"}`}>
              <span className="sr-only">Tomy: </span>
              <p className="whitespace-pre-line break-words">{m.content}</p>
              {(m.ruta || m.horas) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.ruta && (
                    <button type="button" onClick={verRuta}
                      className="rounded-lg border border-metro-oscuro bg-white px-3 py-2 text-sm font-semibold text-metro-oscuro transition hover:bg-metro-suave">
                      Ver la ruta paso a paso
                    </button>
                  )}
                  {m.horas && (
                    <button type="button" onClick={() => verHoras(m.horas!.linea, m.horas!.dia)}
                      className="rounded-lg border border-metro-oscuro bg-white px-3 py-2 text-sm font-semibold text-metro-oscuro transition hover:bg-metro-suave">
                      Ver horas de la línea {m.horas.linea} {DIA_CORTO[m.horas.dia]}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {cargando && (
          <div className="flex items-end gap-2">
            <AvatarTomy size={32} />
            <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-borde bg-superficie px-4 py-3.5">
              <span className="sr-only">Tomy está escribiendo…</span>
              {[0, 1, 2].map((k) => (
                <span key={k} aria-hidden="true" className="anim-punto h-2 w-2 rounded-full bg-suave" style={{ animationDelay: `${k * 0.15}s` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={fin} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); enviar(txt); }}
        className="flex items-end gap-2 rounded-2xl border border-borde-fuerte bg-white p-1.5 pl-4 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-foreground">
        <label htmlFor="pregunta" className="sr-only">Escríbele a Tomy</label>
        <textarea id="pregunta" ref={campo} value={txt} rows={1} maxLength={500} placeholder="Escríbele a Tomy" autoComplete="off"
          onChange={(e) => setTxt(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(txt); } }}
          className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 leading-6 focus:outline-none focus-visible:outline-none" />
        <button type="submit" disabled={cargando || !txt.trim()}
          className="h-11 shrink-0 rounded-xl bg-metro px-4 font-semibold text-foreground transition hover:bg-metro-hover disabled:bg-superficie disabled:text-suave">
          Enviar
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-suave">
        <p>Tomy usa IA (Gemini) y puede equivocarse. Confirma en la estación.</p>
        {msgs.length > 0 && (
          <button type="button" onClick={nueva} className="rounded-md px-1 py-1 font-semibold text-metro-oscuro underline underline-offset-2">
            Nueva conversación
          </button>
        )}
      </div>
    </section>
  );
}
