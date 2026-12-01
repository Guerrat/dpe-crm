/**
 * Les URL Neon contiennent `sslmode=require`. Le pilote `pg` le traite déjà comme
 * `verify-full`, mais affiche à chaque connexion un avertissement de sécurité,
 * car ce comportement changera dans sa prochaine version majeure.
 * On écrit donc explicitement `verify-full` : même sécurité, sans l'avertissement.
 */
const MODES_ALIAS = new Set(["prefer", "require", "verify-ca"]);

export function normalizePgUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw; // format inattendu : on le laisse tel quel
  }
  const mode = url.searchParams.get("sslmode");
  if (mode && MODES_ALIAS.has(mode)) url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}
