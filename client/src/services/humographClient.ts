/**
 * Appels à l'API du journal de bord. Tout passe par des cookies de session
 * (`credentials: "include"`), donc aucun jeton à stocker côté navigateur.
 */

export interface HumographUser {
  username: string;
  displayName: string;
}

export interface JournalEntry {
  score: number;
  note: string;
}

/** Clé "MM-JJ" → entrée, comme dans le data.json de la version Python. */
export type YearEntries = Record<string, JournalEntry>;

export interface YearPayload {
  year: number;
  entries: YearEntries;
  firstEntryDate: string | null;
}

/**
 * Un point de la courbe d'évolution d'une journée (étape 3 du plan "courbe
 * d'évolution intra-journalière"). Miroir du type serveur `HistoryPoint`
 * (`server/src/data/humographStore.ts`) : gardé dupliqué ici plutôt que
 * partagé via `shared/`, comme le reste des types Humograph (`HumographUser`,
 * `JournalEntry`) qui ne passent pas non plus par `shared/` — ce module reste
 * indépendant du quiz.
 */
export interface HistoryPoint {
  recordedAt: string;
  score: number;
  reason: string;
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

export function fetchSession() {
  return request<{ user: HumographUser | null }>("/session");
}

export function login(username: string, password: string) {
  return request<{ user: HumographUser }>("/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function register(username: string, password: string, inviteCode: string) {
  return request<{ user: HumographUser }>("/register", {
    method: "POST",
    body: JSON.stringify({ username, password, inviteCode }),
  });
}

export function logout() {
  return request<{ ok: true }>("/logout", { method: "POST" });
}

export function fetchYear(year: number) {
  return request<YearPayload>(`/year/${year}`);
}

/**
 * `addToHistory`/`reason` sont optionnels et absents par défaut : les appels
 * existants qui ne passent que `(isoDay, score, note)` continuent de se
 * comporter exactement comme avant (simple mise à jour de la note du jour).
 * Les passer ajoute le changement à la courbe d'évolution (voir la route
 * serveur `PUT /entries/:day`).
 */
export function saveEntry(
  isoDay: string,
  score: number,
  note: string,
  addToHistory?: boolean,
  reason?: string,
) {
  return request<{ ok: true }>(`/entries/${isoDay}`, {
    method: "PUT",
    body: JSON.stringify({ score, note, addToHistory, reason }),
  });
}

export function deleteEntry(isoDay: string) {
  return request<{ ok: true }>(`/entries/${isoDay}`, { method: "DELETE" });
}

/** Courbe d'évolution d'une journée, triée chronologiquement par le serveur. */
export function fetchDayHistory(isoDay: string) {
  return request<{ history: HistoryPoint[] }>(`/entries/${isoDay}/history`);
}

export function importData(data: unknown) {
  return request<{ ok: true; found: number; imported: number }>("/import", {
    method: "POST",
    body: JSON.stringify({ data }),
  });
}
