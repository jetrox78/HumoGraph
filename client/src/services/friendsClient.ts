/**
 * Appels à l'API "amis" d'Humograph (`/api/humograph/friends/*` et
 * `/api/humograph/users/search`). Même pattern que `humographClient.ts` :
 * cookies de session (`credentials: "include"`), gestion d'erreur uniforme,
 * types dupliqués ici plutôt que partagés via `shared/` (cohérent avec le
 * reste d'Humograph, qui ne partage rien avec le quiz — décision de
 * l'étape 2).
 */

export interface FriendUser {
  username: string;
  displayName: string;
}

/** Une ligne de `GET /friends/requests` (reçue ou envoyée). */
export interface FriendRequest extends FriendUser {
  /** Date ISO de la demande. */
  requestedAt: string;
}

/**
 * Une ligne de `GET /friends/activity`. `lastEntry`/`averageAllTime` sont
 * `null` quand l'ami n'a encore noté aucune journée — à gérer explicitement
 * côté UI (pas de valeur par défaut à 0 qui laisserait croire à une vraie
 * note).
 */
export interface FriendActivity extends FriendUser {
  lastEntry: { date: string; score: number } | null;
  averageAllTime: number | null;
  entriesCount: number;
}

/**
 * Une entrée du journal d'un ami. Même forme que `JournalEntry` du journal
 * perso, mais `note` est **garanti vide** par le serveur (jamais le texte
 * d'un ami, même si un jour le champ était par erreur envoyé par le front) :
 * type séparé pour que ça reste visible dans les signatures plutôt que de
 * réutiliser silencieusement `JournalEntry` de `humographClient.ts`.
 *
 * Pas d'équivalent `HistoryPoint`/`fetchDayHistory` dans ce fichier (étape 7
 * du plan "courbe d'évolution") : il n'existe côté serveur aucune route pour
 * lire l'historique intra-journalier d'un ami, volontairement — voir le
 * commentaire dans `server/src/routes/humograph.ts` au-dessus du groupe de
 * routes `/friends/*`. `FriendDayDialog` (`HumographPage.tsx`) n'affiche donc
 * jamais de courbe, contrairement à `RatingDialog`.
 */
export interface FriendJournalEntry {
  score: number;
  note: "";
}

/** Clé "MM-JJ" → entrée, comme `YearEntries` du journal perso. */
export type FriendYearEntries = Record<string, FriendJournalEntry>;

export interface FriendYearPayload {
  year: number;
  entries: FriendYearEntries;
  firstEntryDate: string | null;
  friend: FriendUser;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/humograph${path}`, {
    credentials: "include",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    ...init,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((payload as { message?: string }).message ?? "Une erreur est survenue.");
  }

  return payload as T;
}

/**
 * Recherche de pseudos par préfixe (max 10, jamais l'utilisateur courant).
 * Renvoie une liste vide si `query` fait moins de 2 caractères, exactement
 * comme le fait le serveur (pas d'appel réseau inutile pendant la frappe).
 */
export function searchUsers(query: string): Promise<{ users: FriendUser[] }> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return Promise.resolve({ users: [] });
  return request<{ users: FriendUser[] }>(`/users/search?q=${encodeURIComponent(trimmed)}`);
}

/**
 * Envoie une demande d'ami. `status` vaut `"accepted"` si l'autre personne
 * avait déjà envoyé une demande dans l'autre sens (acceptation automatique
 * côté serveur) — l'UI peut s'en servir pour afficher directement "Vous êtes
 * maintenant amis" plutôt que "Demande envoyée".
 */
export function sendFriendRequest(
  username: string,
): Promise<{ status: "pending" | "accepted"; friend: FriendUser }> {
  return request(`/friends/requests`, {
    method: "POST",
    body: JSON.stringify({ username }),
  });
}

/** Demandes en attente : reçues (à répondre) et envoyées (en attente d'une réponse). */
export function fetchPendingRequests(): Promise<{ received: FriendRequest[]; sent: FriendRequest[] }> {
  return request(`/friends/requests`);
}

/**
 * Répond à une demande **reçue** de `username` : `"accept"` l'accepte,
 * `"decline"` la refuse (ce qui, côté serveur, supprime simplement la ligne
 * `pending` — même route que l'annulation d'une demande envoyée, voir
 * `cancelOrRemove`).
 */
export function respondToRequest(
  username: string,
  action: "accept" | "decline",
): Promise<{ friend: FriendUser } | { ok: true }> {
  if (action === "accept") {
    return request<{ friend: FriendUser }>(`/friends/requests/${encodeURIComponent(username)}/accept`, {
      method: "POST",
    });
  }
  return request<{ ok: true }>(`/friends/requests/${encodeURIComponent(username)}`, {
    method: "DELETE",
  });
}

/**
 * Annule une demande **envoyée** à `username` (`kind: "sent-request"`) ou
 * retire un ami existant (`kind: "friend"`). Deux routes distinctes côté
 * serveur (`DELETE /friends/requests/:username` vs `DELETE /friends/:username`)
 * réunies ici sous un seul nom : l'appelant connaît déjà le contexte (liste
 * de demandes envoyées vs liste d'amis), donc pas d'ambiguïté possible.
 */
export function cancelOrRemove(username: string, kind: "sent-request" | "friend"): Promise<{ ok: true }> {
  const path =
    kind === "friend"
      ? `/friends/${encodeURIComponent(username)}`
      : `/friends/requests/${encodeURIComponent(username)}`;
  return request<{ ok: true }>(path, { method: "DELETE" });
}

/** Liste simple des amis actuels, sans données d'activité. */
export function fetchFriends(): Promise<{ friends: FriendUser[] }> {
  return request(`/friends`);
}

/** Résumé d'activité de chaque ami (pour la carte dans la liste). */
export function fetchFriendsActivity(): Promise<{ friends: FriendActivity[] }> {
  return request(`/friends/activity`);
}

/**
 * Journal complet d'un ami pour une année (grille seule, jamais le texte).
 * Peut rejeter avec un message générique si `username` n'est pas un ami
 * accepté (ou n'existe pas) — volontairement impossible à distinguer côté
 * client, cf. la route serveur : à afficher tel quel, sans essayer de deviner
 * lequel des deux cas s'est produit.
 */
export function fetchFriendYear(username: string, year: number): Promise<FriendYearPayload> {
  return request<FriendYearPayload>(`/friends/${encodeURIComponent(username)}/year/${year}`);
}
