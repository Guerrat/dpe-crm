/**
 * Applique les migrations Drizzle sur la base Postgres de DATABASE_URL.
 * Lancé avant `next build` : sur Vercel, la base est donc à jour avant chaque déploiement.
 * Sans DATABASE_URL (local), ne fait rien : PGlite applique les migrations à l'ouverture.
 */
import { loadEnvConfig } from "@next/env";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { normalizePgUrl } from "../src/db/url";

loadEnvConfig(process.cwd());

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("DATABASE_URL absent : migrations ignorées (base locale PGlite).");
    return;
  }
  // Les migrations passent par la connexion directe si elle existe (pas de PgBouncer).
  const pool = new Pool({ connectionString: normalizePgUrl(process.env.DATABASE_URL_UNPOOLED || url), max: 1 });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: "drizzle" });
    console.log("Migrations appliquées.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
