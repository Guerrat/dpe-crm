import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { runSync } from "@/lib/sync";

// Vercel Cron appelle cette route en GET une fois par jour (voir vercel.json).
export const maxDuration = 300;

const BUDGET_MS = Number(process.env.SYNC_BUDGET_SECONDS ?? 240) * 1000;

function autorise(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!autorise(request.headers.get("authorization"))) {
    return new Response("Non autorisé", { status: 401 });
  }
  const db = await getDb();
  const result = await runSync(db, { origine: "cron", deadline: Date.now() + BUDGET_MS });
  return Response.json(result, { status: result.statut === "erreur" ? 500 : 200 });
}
