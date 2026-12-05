import { NextResponse } from "next/server";
import { obtenerEstado } from "@/lib/estado";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await obtenerEstado(), { headers: { "cache-control": "public, max-age=60" } });
}
