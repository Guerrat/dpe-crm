import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Toutes les pages lisent la session et la base à chaque requête :
  // on garde le modèle dynamique classique plutôt que Cache Components.
  cacheComponents: false,
  // PGlite (Postgres en WASM, utilisé en local) doit être chargé tel quel.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
