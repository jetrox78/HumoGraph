const YEAR_VIEW_MODE_KEY = "le-quiz:humographYearViewMode";

/**
 * Préférence "Journal / Courbe" pour la vue annuelle (étape 5 du plan
 * "courbe annuelle") — mémorisée en localStorage, comme les préférences son
 * (voir soundPreference.ts) : un réglage personnel qui doit rester valable
 * d'une session à l'autre, pas juste pour l'onglet en cours.
 *
 * Décision (cf. plan, étape 5) : une seule préférence partagée entre "mon
 * journal" et "le journal d'un ami" plutôt qu'une par ami — c'est un choix
 * d'affichage ("je préfère voir des courbes"), pas une donnée propre à
 * chaque ami. Reste simple : pas de valeur par défilement par utilisateur
 * connecté, juste par navigateur (même limite que les préférences son).
 */
export type YearViewMode = "grid" | "chart";

export function getYearViewMode(): YearViewMode {
  try {
    return localStorage.getItem(YEAR_VIEW_MODE_KEY) === "chart" ? "chart" : "grid";
  } catch {
    // Stockage indisponible (navigation privée stricte, quota...) : on
    // retombe simplement sur la grille par défaut, sans casser l'affichage.
    return "grid";
  }
}

export function setYearViewMode(mode: YearViewMode): void {
  try {
    localStorage.setItem(YEAR_VIEW_MODE_KEY, mode);
  } catch {
    // ignore
  }
}
