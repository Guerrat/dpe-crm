"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import type { MarkerClusterGroup as ClusterGroup } from "leaflet.markercluster";

export interface PointDpe {
  numero: string;
  lat: number;
  lon: number;
  adresse: string;
  complement: string | null;
  etiquette: string | null;
  statut: string;
  description: string;
  dateReception: string | null;
  nouveau: boolean;
}

export interface ZoneCarte {
  id: number;
  nom: string;
  lat: number;
  lon: number;
  rayonKm: number;
}

/** Sans zone : la France métropolitaine entière. */
const FRANCE: [number, number] = [46.6, 2.4];
const ZOOM_FRANCE = 6;
/** Terracotta du thème Foyer (sky-600 redéfini dans globals.css). */
const COULEUR_ZONE = "#c2583a";

/** Couleurs officielles de l'étiquette énergie (fond, texte). */
const COULEURS: Record<string, [string, string]> = {
  A: ["#009c6d", "#fff"],
  B: ["#52b153", "#fff"],
  C: ["#78bd76", "#0f172a"],
  D: ["#f4e70f", "#0f172a"],
  E: ["#f0b40f", "#0f172a"],
  F: ["#eb8235", "#fff"],
  G: ["#d7221f", "#fff"],
};

const echapper = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const dateFr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

function popupHtml(p: PointDpe): string {
  const [bg, fg] = COULEURS[p.etiquette ?? ""] ?? ["#94a3b8", "#fff"];
  return `
    <div class="dpe-popup">
      ${p.nouveau ? '<span class="dpe-popup-new">NEW</span>' : ""}
      <div class="dpe-popup-titre">${echapper(p.adresse)}</div>
      ${p.complement ? `<div class="dpe-popup-sous">${echapper(p.complement)}</div>` : ""}
      <div class="dpe-popup-ligne">
        <span class="dpe-popup-etiquette" style="background:${bg};color:${fg}">${echapper(p.etiquette ?? "?")}</span>
        <span>${echapper(p.description)}</span>
      </div>
      <div class="dpe-popup-sous">Reçu le ${dateFr(p.dateReception)} · ${echapper(p.statut)}</div>
      <a class="dpe-popup-lien" href="/logements/${encodeURIComponent(p.numero)}">Ouvrir la fiche →</a>
    </div>`;
}

export function CarteDpe({ points, zones }: { points: PointDpe[]; zones: ZoneCarte[] }) {
  const conteneur = useRef<HTMLDivElement>(null);
  const carte = useRef<Leaflet.Map | null>(null);
  const groupe = useRef<ClusterGroup | null>(null);
  const lib = useRef<typeof Leaflet | null>(null);
  const cercles = useRef<Leaflet.LayerGroup | null>(null);
  // Pins « nouveaux », pour afficher NEW aussi sur les regroupements qui en contiennent.
  const nouveaux = useRef(new WeakSet<Leaflet.Marker>());
  const [pret, setPret] = useState(false);

  // Création de la carte (une seule fois). Leaflet a besoin de `window` : import dynamique.
  useEffect(() => {
    let annule = false;
    (async () => {
      const L = await import("leaflet");
      const { MarkerClusterGroup } = await import("leaflet.markercluster");
      if (annule || !conteneur.current || carte.current) return;

      const map = L.map(conteneur.current, { center: FRANCE, zoom: ZOOM_FRANCE });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);

      const cluster = new MarkerClusterGroup({
        chunkedLoading: true,
        maxClusterRadius: 50,
        showCoverageOnHover: false,
        iconCreateFunction: (c) => {
          const enfants = c.getAllChildMarkers() as Leaflet.Marker[];
          const avecNouveau = enfants.some((m) => nouveaux.current.has(m));
          const n = c.getChildCount();
          const taille = n < 10 ? 34 : n < 100 ? 40 : 46;
          return L.divIcon({
            html: `<div class="dpe-cluster" style="width:${taille}px;height:${taille}px">${n}${
              avecNouveau ? '<span class="dpe-new">NEW</span>' : ""
            }</div>`,
            className: "",
            iconSize: [taille, taille],
          });
        },
      });
      // Les types de leaflet.markercluster v2 n'exposent pas addTo : on passe par la carte.
      map.addLayer(cluster as unknown as Leaflet.Layer);

      lib.current = L;
      carte.current = map;
      groupe.current = cluster;
      cercles.current = L.layerGroup().addTo(map);
      setPret(true);
    })();
    return () => {
      annule = true;
      carte.current?.remove();
      carte.current = null;
      groupe.current = null;
      cercles.current = null;
    };
  }, []);

  // Cercles des zones, et cadrage sur celles-ci (à l'ouverture et quand le filtre de zone change).
  const cleZones = zones.map((z) => `${z.id}:${z.lat}:${z.lon}:${z.rayonKm}`).join("|");
  useEffect(() => {
    const L = lib.current;
    const calque = cercles.current;
    if (!pret || !L || !calque) return;
    calque.clearLayers();
    for (const z of zones) {
      L.circle([z.lat, z.lon], {
        radius: z.rayonKm * 1000,
        color: COULEUR_ZONE,
        weight: 2,
        dashArray: "6 8",
        fillColor: COULEUR_ZONE,
        fillOpacity: 0.04,
        interactive: false,
      }).addTo(calque);
    }
    cadrerSurZones();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cleZones résume `zones`.
  }, [cleZones, pret]);

  // (Re)place les pins à chaque changement de filtres.
  useEffect(() => {
    const L = lib.current;
    const cluster = groupe.current;
    if (!pret || !L || !cluster) return;

    const icones = new Map<string, Leaflet.DivIcon>();
    const icone = (p: PointDpe) => {
      const cle = `${p.etiquette ?? "?"}|${p.nouveau}`;
      let i = icones.get(cle);
      if (!i) {
        const [bg, fg] = COULEURS[p.etiquette ?? ""] ?? ["#94a3b8", "#fff"];
        i = L.divIcon({
          html: `<div class="dpe-pin" style="--bg:${bg};--fg:${fg}"><span>${echapper(p.etiquette ?? "?")}</span></div>${
            p.nouveau ? '<span class="dpe-new">NEW</span>' : ""
          }`,
          className: "dpe-pin-wrap",
          iconSize: [28, 38],
          iconAnchor: [14, 36],
          popupAnchor: [0, -32],
        });
        icones.set(cle, i);
      }
      return i;
    };

    cluster.clearLayers();
    const marqueurs = points.map((p) => {
      const m = L.marker([p.lat, p.lon], { icon: icone(p), title: p.adresse, zIndexOffset: p.nouveau ? 1000 : 0 });
      m.bindPopup(() => popupHtml(p), { maxWidth: 280 });
      if (p.nouveau) nouveaux.current.add(m);
      return m;
    });
    cluster.addLayers(marqueurs);
  }, [points, pret]);

  const voirTout = () => {
    const b = groupe.current?.getBounds();
    if (b?.isValid()) carte.current?.fitBounds(b, { padding: [30, 30] });
  };
  function cadrerSurZones() {
    const L = lib.current;
    const map = carte.current;
    if (!L || !map) return;
    if (zones.length === 0) {
      map.setView(FRANCE, ZOOM_FRANCE);
      return;
    }
    // Rectangle englobant les cercles, calculé à la main : un cercle hors calque n'a pas de limites.
    const bornes = L.latLngBounds([]);
    for (const z of zones) {
      const dLat = z.rayonKm / 111.32;
      const dLon = z.rayonKm / (111.32 * Math.cos((z.lat * Math.PI) / 180));
      bornes.extend([z.lat - dLat, z.lon - dLon]).extend([z.lat + dLat, z.lon + dLon]);
    }
    map.fitBounds(bornes, { padding: [20, 20] });
  }

  return (
    // `isolate` : les z-index élevés de Leaflet restent confinés à la carte (sinon elle passe devant l'en-tête collant).
    <div className="card relative isolate overflow-hidden p-0">
      <div ref={conteneur} className="h-[70vh] min-h-[420px] w-full" aria-label="Carte des logements" />
      <div className="absolute top-3 right-3 z-[1000] flex flex-col items-end gap-2">
        <div className="flex gap-2">
          <button type="button" onClick={cadrerSurZones} className="btn shadow" disabled={zones.length === 0}>
            {zones.length === 1 ? zones[0].nom : "Mes zones"}
          </button>
          <button type="button" onClick={voirTout} className="btn shadow" disabled={points.length === 0}>
            Voir tous les résultats
          </button>
        </div>
      </div>
      <div className="absolute bottom-6 left-3 z-[1000] flex flex-wrap items-center gap-1.5 rounded-md bg-white/95 px-2.5 py-1.5 text-xs text-slate-600 shadow">
        {Object.entries(COULEURS).map(([e, [bg, fg]]) => (
          <span key={e} className="inline-flex h-5 w-5 items-center justify-center rounded font-bold" style={{ background: bg, color: fg }}>
            {e}
          </span>
        ))}
        <span className="ml-1 inline-flex items-center gap-1">
          <span className="rounded-full bg-red-600 px-1.5 py-px text-[9px] font-bold text-white">NEW</span>
          créé ou mis à jour aujourd’hui
        </span>
      </div>
      {points.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-[999] flex items-center justify-center">
          <p className="rounded-md bg-white/95 px-4 py-2 text-sm text-slate-600 shadow">Aucun logement géolocalisé pour ces filtres.</p>
        </div>
      )}
    </div>
  );
}
