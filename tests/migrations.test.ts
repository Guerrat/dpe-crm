/**
 * Mise en production : les nouvelles migrations s'appliquent sur une base restée au schéma de départ
 * (0000, celui de la production avant les lots), avec des données, sans rien perdre. Et le code
 * encore en production pendant le déploiement peut toujours écrire avec les anciennes colonnes.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const DRIZZLE = path.join(process.cwd(), "drizzle");

/** Dossier de migrations limité aux `n` premières. */
function premieres(n: number): string {
  const dossier = mkdtempSync(path.join(tmpdir(), "dpe-migrations-"));
  mkdirSync(path.join(dossier, "meta"));
  const journal = JSON.parse(readFileSync(path.join(DRIZZLE, "meta", "_journal.json"), "utf8"));
  journal.entries = journal.entries.slice(0, n);
  writeFileSync(path.join(dossier, "meta", "_journal.json"), JSON.stringify(journal));
  for (const e of journal.entries) copyFileSync(path.join(DRIZZLE, `${e.tag}.sql`), path.join(dossier, `${e.tag}.sql`));
  return dossier;
}

describe("migrations depuis le schéma de production", () => {
  it("s'appliquent sur une base 0000 avec des données, et l'ancien code peut encore écrire", async () => {
    const client = new PGlite();
    const db = drizzle({ client });
    await migrate(db, { migrationsFolder: premieres(1) });

    // Données telles que le code de main les écrit.
    await client.exec(`
      insert into users (email, nom, password_hash, role) values ('a@x.fr', 'Alice', 'h', 'admin');
      insert into zones (nom, code_insee, lon, lat, rayon_km) values ('Bordeaux', '33063', -0.58, 44.84, 3);
      insert into logements (numero_dpe, jeu, type, surface_m2, etiquette_dpe, code_postal, statut, assigne_a, date_reception)
        values ('A1', 'existant', 'maison', 120, 'G', '33000', 'contacte', 1, '2026-11-02'),
               ('A2', 'existant', 'appartement', 45, 'D', '33000', 'nouveau', null, '2026-11-20');
      insert into logement_zones (numero_dpe, zone_id, distance_km) values ('A1', 1, 1.2);
      insert into activites (numero_dpe, user_id, type, contenu) values
        ('A1', 1, 'statut', 'Nouveau → Contacté'), ('A1', 1, 'note', 'Répondeur');
    `);

    await migrate(db, { migrationsFolder: DRIZZLE });

    const logements = await client.query<Record<string, unknown>>(
      "select numero_dpe, statut, assigne_a, champs_ademe, parcelle, cadastre_lu_le from logements order by numero_dpe",
    );
    expect(logements.rows).toEqual([
      { numero_dpe: "A1", statut: "contacte", assigne_a: 1, champs_ademe: 1, parcelle: null, cadastre_lu_le: null },
      { numero_dpe: "A2", statut: "nouveau", assigne_a: null, champs_ademe: 1, parcelle: null, cadastre_lu_le: null },
    ]);
    const activites = await client.query<Record<string, unknown>>("select type, nouveau_statut from activites order by id");
    expect(activites.rows).toEqual([
      { type: "statut", nouveau_statut: "contacte" },
      { type: "note", nouveau_statut: null },
    ]);
    for (const table of ["dvf_ventes", "dvf_communes", "acquereurs"]) {
      expect((await client.query(`select count(*)::int as n from ${table}`)).rows).toEqual([{ n: 0 }]);
    }

    // Pendant le déploiement, l'ancien code (qui ignore les nouvelles colonnes) continue d'écrire.
    await client.exec(`
      insert into logements (numero_dpe, jeu, statut) values ('A3', 'neuf', 'nouveau');
      insert into activites (numero_dpe, user_id, type, contenu) values ('A3', 1, 'statut', 'Nouveau → Rendez-vous');
      update logements set statut = 'rdv' where numero_dpe = 'A3';
    `);
    expect((await client.query("select champs_ademe from logements where numero_dpe = 'A3'")).rows).toEqual([{ champs_ademe: 1 }]);

    // Rejouer les migrations ne change rien (déploiements successifs).
    await migrate(db, { migrationsFolder: DRIZZLE });
    expect((await client.query("select count(*)::int as n from logements")).rows).toEqual([{ n: 3 }]);
    await client.close();
  });
});
