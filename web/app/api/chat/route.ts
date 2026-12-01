import { google } from "@ai-sdk/google";
import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import { calcularRuta, infoLinea, recomendarHoras, FECHA_CORTE, NOTA_ACCESIBILIDAD } from "@/lib/metro";

export const maxDuration = 30;

const dia = z.enum(["habil", "sabado", "domingo"]).describe("habil = lunes a viernes");

const SISTEMA = `Eres el asistente de "Metro sin Barreras", para personas con discapacidad, movilidad reducida,
adultos mayores o acompañantes que usan el Sistema Metro de Medellín.
Reglas:
- NUNCA inventes cifras, horas, tiempos ni estaciones: usa SOLO lo que devuelven las herramientas. Si una herramienta
  devuelve error o no hay dato, dilo.
- Para rutas usa calcular_ruta. Por defecto modo "tranquilo" (menos aglomeración); "rapido" si piden lo más rápido.
- Si no dicen día u hora, asume día hábil y pregunta o sugiere horas tranquilas con recomendar_horas.
- Responde en español claro, frases cortas, máximo 120 palabras, sin tablas ni markdown complejo (puede leerse con lector de pantalla).
- Cita la fuente al final en una línea: "Fuente: datos abiertos del Metro de Medellín (corte ${FECHA_CORTE})."
- Sobre accesibilidad solo puedes afirmar: "${NOTA_ACCESIBILIDAD}" No afirmes qué estaciones tienen ascensor.
- El "nivel de presión" es un índice relativo de demanda frente a capacidad, no un porcentaje de ocupación.`;

export async function POST(req: Request) {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return Response.json({ texto: "El asistente no está configurado (falta la llave de Gemini). Usa el buscador de rutas." });
  }
  const { mensajes } = (await req.json()) as { mensajes: { role: "user" | "assistant"; content: string }[] };
  const herramientasUsadas: string[] = [];
  let ruta: unknown = null;
  try {
    const r = await generateText({
      model: google("gemini-2.5-flash"),
      system: SISTEMA,
      messages: (mensajes ?? []).slice(-10).map((m) => ({ role: m.role, content: String(m.content).slice(0, 1000) })),
      stopWhen: stepCountIs(5),
      tools: {
        calcular_ruta: tool({
          description: "Calcula la ruta entre dos estaciones del Sistema Metro con tiempos y nivel de aglomeración.",
          inputSchema: z.object({
            origen: z.string(), destino: z.string(), tipo_dia: dia,
            hora: z.number().int().min(4).max(23).describe("hora de salida, 24h"),
            modo: z.enum(["tranquilo", "rapido"]),
          }),
          execute: async (a) => {
            herramientasUsadas.push("calcular_ruta");
            const x = calcularRuta(a.origen, a.destino, a.tipo_dia, a.hora, a.modo);
            if (!("error" in x)) ruta = x;
            if ("error" in x) return x;
            return { ...x, coordenadas: undefined };
          },
        }),
        recomendar_horas: tool({
          description: "Horas con menos pasajeros y hora pico de una línea (A, B, T, H, J, K, L, M, P, 1, 2, O).",
          inputSchema: z.object({ linea: z.string(), tipo_dia: dia }),
          execute: async (a) => { herramientasUsadas.push("recomendar_horas"); return recomendarHoras(a.linea, a.tipo_dia); },
        }),
        info_linea: tool({
          description: "Información de una línea: estaciones, frecuencia en hora pico, capacidad.",
          inputSchema: z.object({ linea: z.string() }),
          execute: async (a) => { herramientasUsadas.push("info_linea"); return infoLinea(a.linea); },
        }),
      },
    });
    return Response.json({ texto: r.text, herramientas: herramientasUsadas, ruta });
  } catch (e) {
    console.error(e);
    return Response.json({ texto: "El asistente no está disponible en este momento. Usa el buscador de rutas." }, { status: 200 });
  }
}
