import { NextRequest, NextResponse } from "next/server";
import { type Modo, type TipoDia } from "@/lib/metro";
import { obtenerEstado, rutaConEstado } from "@/lib/estado";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const td = (["habil", "sabado", "domingo"].includes(q.get("dia") ?? "") ? q.get("dia") : "habil") as TipoDia;
  const hora = Math.min(23, Math.max(4, Number(q.get("hora") ?? 10) || 10));
  const modo = (q.get("modo") === "rapido" ? "rapido" : "tranquilo") as Modo;
  // evitar=K,P -> lineas que la persona eligio evitar. Sin el parametro, se evitan las cerradas segun el Metro.
  const ev = q.get("evitar");
  const evitar = ev == null ? undefined : ev.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 12);
  const r = rutaConEstado(q.get("origen") ?? "", q.get("destino") ?? "", td, hora, modo, await obtenerEstado(), evitar);
  return NextResponse.json(r, { status: "error" in r && !("sin_alternativa" in r) ? 400 : 200 });
}
