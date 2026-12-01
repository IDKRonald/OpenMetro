import { NextRequest, NextResponse } from "next/server";
import { calcularRuta, type Modo, type TipoDia } from "@/lib/metro";

export function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const td = (["habil", "sabado", "domingo"].includes(q.get("dia") ?? "") ? q.get("dia") : "habil") as TipoDia;
  const hora = Math.min(23, Math.max(4, Number(q.get("hora") ?? 10) || 10));
  const modo = (q.get("modo") === "rapido" ? "rapido" : "tranquilo") as Modo;
  const r = calcularRuta(q.get("origen") ?? "", q.get("destino") ?? "", td, hora, modo);
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
