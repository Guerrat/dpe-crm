/**
 * Liens vers les sites publics utiles à la prospection, construits à partir des données du DPE.
 * Aucune donnée n'est envoyée par l'app : ce sont de simples liens, ouverts par l'utilisateur.
 * On n'y met ni adresse ni complément : seulement le numéro de DPE, l'identifiant RNB ou des coordonnées.
 * Formats vérifiés le 06/12/2026 (le Géoportail a fermé : le cadastre est sur cartes.gouv.fr).
 */

export interface LienExterne {
  cle: "dpe" | "carte" | "cadastre" | "rnb" | "georisques";
  libelle: string;
  aide: string;
  href: string;
}

interface Source {
  numeroDpe: string;
  idRnb: string | null;
  lat: number | null;
  lon: number | null;
  codeInsee: string | null;
}

/** Couches cartes.gouv.fr : photo aérienne + parcelles cadastrales. */
const COUCHES_CADASTRE =
  "ORTHOIMAGERY.ORTHOPHOTOS$GEOPORTAIL:OGC:WMTS(1;1;1;0),CADASTRALPARCELS.PARCELLAIRE_EXPRESS$GEOPORTAIL:OGC:WMTS(2;1;1;0)";

const url = (base: string, params: Record<string, string>) => `${base}?${new URLSearchParams(params).toString()}`;

export function liensExternes(l: Source): LienExterne[] {
  const liens: LienExterne[] = [
    {
      cle: "dpe",
      libelle: "DPE officiel",
      aide: "Le rapport complet sur l’observatoire de l’ADEME",
      href: `https://observatoire-dpe-audit.ademe.fr/afficher-dpe/${encodeURIComponent(l.numeroDpe)}`,
    },
  ];
  const coords = l.lat !== null && l.lon !== null;
  if (coords) {
    liens.push({
      cle: "carte",
      libelle: "Plan",
      aide: "OpenStreetMap, au plus près",
      href: `https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lon}#map=19/${l.lat}/${l.lon}`,
    });
    liens.push({
      cle: "cadastre",
      libelle: "Cadastre",
      aide: "Parcelles et photo aérienne (cartes.gouv.fr)",
      href: url("https://cartes.gouv.fr/explorer-les-cartes/", { c: `${l.lon},${l.lat}`, l: COUCHES_CADASTRE, z: "19" }),
    });
  }
  if (l.idRnb) {
    liens.push({
      cle: "rnb",
      libelle: "Bâtiment",
      aide: "Fiche du Référentiel national des bâtiments",
      href: url("https://rnb.beta.gouv.fr/carte", { q: l.idRnb }),
    });
  }
  if (coords && l.codeInsee) {
    liens.push({
      cle: "georisques",
      libelle: "Risques",
      aide: "Risques naturels et technologiques (Géorisques)",
      href: url("https://www.georisques.gouv.fr/mes-risques/connaitre-les-risques-pres-de-chez-moi/rapport2", {
        "form-adresse": "true",
        isCadastre: "false",
        type: "housenumber",
        typeForm: "adresse",
        propertiesType: "housenumber",
        codeInsee: l.codeInsee,
        lon: String(l.lon),
        lat: String(l.lat),
      }),
    });
  }
  return liens;
}
