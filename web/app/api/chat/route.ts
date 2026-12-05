// Ruta del servidor para Tomy. La llave de Gemini vive solo aqui (variable de entorno), nunca en el navegador.
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { APICallError, generateText, stepCountIs } from "ai";
import { z } from "zod";
import { herramientas, instrucciones, limpiarContexto, type Resultado } from "@/lib/tomy";
import { obtenerEstado } from "@/lib/estado";

export const maxDuration = 30;

const MODELO = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const LLAVE = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;

const TOMAS = "boff, Tomás era un gran ser humano, todo un chad";

const Cuerpo = z.object({
  mensajes: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })).min(1).max(40),
  contexto: z.unknown().optional(),
});

// Limite sencillo por IP para cuidar la cuota gratuita de Gemini (por instancia del servidor).
const VENTANA_MS = 60_000;
const MAX_POR_VENTANA = 10;
const visitas = new Map<string, number[]>();
function permitido(ip: string) {
  const ahora = Date.now();
  const v = (visitas.get(ip) ?? []).filter((t) => ahora - t < VENTANA_MS);
  if (v.length >= MAX_POR_VENTANA) { visitas.set(ip, v); return false; }
  v.push(ahora);
  visitas.set(ip, v);
  if (visitas.size > 5000) visitas.clear();
  return true;
}

const responder = (texto: string, extra: Record<string, unknown> = {}, status = 200) =>
  Response.json({ texto, ...extra }, { status });

export async function POST(req: Request) {
  if (!LLAVE) {
    return responder("Tomy todavía no está configurado en este servidor. Mientras tanto, puedes usar el buscador de rutas.",
      { configurado: false });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!permitido(ip)) {
    return responder("Me hiciste muchas preguntas seguidas. Espera un minuto y vuelve a intentarlo, por favor.", {}, 429);
  }

  let cuerpo: z.infer<typeof Cuerpo>;
  try {
    cuerpo = Cuerpo.parse(await req.json());
  } catch {
    return responder("No entendí la pregunta. Intenta escribirla de nuevo.", {}, 400);
  }

  // Solo los ultimos mensajes, recortados, y la conversacion siempre empieza por la persona.
  const mensajes = cuerpo.mensajes.slice(-10).map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));
  while (mensajes.length && mensajes[0].role !== "user") mensajes.shift();
  if (!mensajes.length) return responder("No entendí la pregunta. Intenta escribirla de nuevo.", {}, 400);

  // Easter egg: si preguntan por Tomás, respuesta fija (no gasta cuota de Gemini).
  const ultima = mensajes[mensajes.length - 1].content.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\btomas\b/.test(ultima)) return responder(TOMAS);

  const resultado: Resultado = { herramientas: [], ruta: null, horas: null };
  try {
    const google = createGoogleGenerativeAI({ apiKey: LLAVE });
    const ctx = limpiarContexto(cuerpo.contexto);
    const r = await generateText({
      model: google(MODELO),
      system: instrucciones(ctx, await obtenerEstado()),
      messages: mensajes,
      tools: herramientas(resultado, ctx),
      stopWhen: stepCountIs(6),
      maxRetries: 1,
      temperature: 0.3,
    });
    const texto = r.text.trim() ||
      "No logré armar una respuesta. ¿Puedes decirme la estación de origen, la de destino y a qué hora quieres viajar?";
    return responder(texto, { herramientas: resultado.herramientas, ruta: resultado.ruta, horas: resultado.horas });
  } catch (e) {
    const codigo = APICallError.isInstance(e) ? e.statusCode : undefined;
    console.error("[tomy]", codigo ?? "", e instanceof Error ? e.message : e);
    if (codigo === 429) {
      return responder("Tomy está atendiendo a mucha gente en este momento. Intenta de nuevo en un minuto, o usa el buscador de rutas.");
    }
    return responder("Tomy no está disponible en este momento. Puedes usar el buscador de rutas mientras tanto.");
  }
}
