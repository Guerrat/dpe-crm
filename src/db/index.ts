/**
 * Accès à la base.
 * - Production (Vercel) : Postgres via DATABASE_URL (Neon, URL « pooled » conseillée).
 * - Local et tests : PGlite, un vrai Postgres en WASM, sans installation.
 * Les deux parlent le même SQL : un seul schéma, une seule série de migrations.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { normalizePgUrl } from "./url";

export type Db = NodePgDatabase<typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

async function createPostgresDb(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  // Fonctions serverless : petit pool par instance ; Neon mutualise derrière.
  const pool = new Pool({ connectionString: normalizePgUrl(url), max: 3, idleTimeoutMillis: 10_000 });
  return drizzle({ client: pool, schema });
}

/** PGlite : `dataDir` absent = base en mémoire (tests). Migrations appliquées à l'ouverture. */
export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (dataDir) mkdirSync(path.dirname(dataDir), { recursive: true });
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as Db;
}

const globalForDb = globalThis as unknown as { __dpeDb?: Promise<Db> };

/** Connexion partagée par processus (survit au rechargement à chaud en dev). */
export function getDb(): Promise<Db> {
  if (!globalForDb.__dpeDb) {
    const url = process.env.DATABASE_URL;
    const p = url ? createPostgresDb(url) : createPgliteDb(path.join(process.cwd(), "data", "pglite"));
    // En cas d'échec, ne pas garder la promesse rejetée : le prochain appel réessaie.
    p.catch(() => {
      if (globalForDb.__dpeDb === p) globalForDb.__dpeDb = undefined;
    });
    globalForDb.__dpeDb = p;
  }
  return globalForDb.__dpeDb;
}

export { schema };
