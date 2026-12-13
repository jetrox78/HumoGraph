import { Router } from "express";
import type { Request, Response } from "express";
import { humographStore } from "../data/humographStore.js";
import type { HumographUser } from "../data/humographStore.js";
import { checkRateLimit, getClientIp } from "../utils/rateLimit.js";

/**
 * API du journal de bord "Humograph" : petits comptes (pseudo + mot de passe,
 * création réservée aux personnes qui connaissent le code d'invitation),
 * notes de journées, historique intra-journalier ("courbe d'évolution" — un
 * point horodaté par changement suivi, voir la section dédiée plus bas) et
 * système d'amis (lecture seule, sans jamais le texte des notes ni
 * l'historique), le tout monté en base Postgres.
 *
 * Monté sur /api/humograph depuis server/src/index.ts.
 */

const SESSION_COOKIE = "humograph_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 jours

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,20}$/;
const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NOTE_LENGTH = 2000;
// Raison d'un changement ajouté à la courbe d'évolution : plus courte qu'une
// note (c'est un motif ponctuel, pas un journal libre), cf. étape 2 du plan
// "courbe d'évolution intra-journalière".
const MAX_REASON_LENGTH = 500;

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;

  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === name) return decodeURIComponent(rest.join("="));
  }

  return undefined;
}

function buildSessionCookie(token: string) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(
    token,
  )}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
}

function buildLogoutCookie() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

/** Valide une note : nombre entre 0 et 10, par pas de 0,5 (comme la molette). */
function parseScore(value: unknown): number {
  const score = Number(value);
  if (!Number.isFinite(score) || score < 0 || score > 10) {
    throw new Error("La note doit être comprise entre 0 et 10.");
  }
  return Math.round(score * 2) / 2;
}

function sendError(response: Response, error: unknown, status = 400) {
  response.status(status).json({
    message: error instanceof Error ? error.message : "Une erreur est survenue.",
  });
}

export const humographRouter = Router();

// Petit garde-fou : si la base n'est pas configurée, toutes les routes
// répondent la même chose plutôt que de lancer une erreur Postgres opaque.
humographRouter.use((_request, response, next) => {
  if (!humographStore.isAvailable()) {
    response.status(503).json({
      message: "Le journal est momentanément indisponible (base de données non configurée).",
    });
    return;
  }
  next();
});

async function currentUser(request: Request): Promise<HumographUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return humographStore.getUserByToken(token);
}

/**
 * Middleware d'authentification : dépose l'utilisateur sur `response.locals`
 * (plutôt que sur `request`, ce qui éviterait d'étendre les types d'Express).
 */
async function requireUser(request: Request, response: Response, next: () => void) {
  try {
    const user = await currentUser(request);
    if (!user) {
      response.status(401).json({ message: "Connecte-toi pour accéder à ton journal." });
      return;
    }
    response.locals.user = user;
    next();
  } catch (error) {
    sendError(response, error, 500);
  }
}

function userOf(response: Response): HumographUser {
  return response.locals.user as HumographUser;
}

// -- comptes ----------------------------------------------------------------

humographRouter.get("/session", async (request, response) => {
  try {
    const user = await currentUser(request);
    response.json({ user: user ? { username: user.username, displayName: user.displayName } : null });
  } catch (error) {
    sendError(response, error, 500);
  }
});

humographRouter.post("/register", async (request, response) => {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`humograph-register:${ip}`, 5, 60 * 60 * 1000)) {
      response.status(429).json({ message: "Trop de tentatives. Réessaie dans une heure." });
      return;
    }

    const inviteCode = process.env.HUMOGRAPH_INVITE_CODE?.trim();
    if (!inviteCode) {
      response.status(403).json({ message: "La création de comptes est désactivée." });
      return;
    }

    const body = request.body ?? {};
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");

    if (String(body.inviteCode ?? "").trim() !== inviteCode) {
      response.status(403).json({ message: "Code d'invitation invalide." });
      return;
    }
    if (!USERNAME_PATTERN.test(username)) {
      throw new Error("Le pseudo doit faire 3 à 20 caractères (lettres, chiffres, - et _).");
    }
    if (password.length < 8) {
      throw new Error("Le mot de passe doit faire au moins 8 caractères.");
    }

    const user = await humographStore.createUser(username, password);
    const token = await humographStore.createSession(user.id);
    response.setHeader("Set-Cookie", buildSessionCookie(token));
    response.json({ user: { username: user.username, displayName: user.displayName } });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.post("/login", async (request, response) => {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`humograph-login:${ip}`, 10, 15 * 60 * 1000)) {
      response.status(429).json({ message: "Trop de tentatives. Réessaie dans un quart d'heure." });
      return;
    }

    const body = request.body ?? {};
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");

    const user = await humographStore.verifyUser(username, password);
    if (!user) {
      response.status(401).json({ message: "Pseudo ou mot de passe incorrect." });
      return;
    }

    const token = await humographStore.createSession(user.id);
    response.setHeader("Set-Cookie", buildSessionCookie(token));
    response.json({ user: { username: user.username, displayName: user.displayName } });
  } catch (error) {
    sendError(response, error, 500);
  }
});

humographRouter.post("/logout", async (request, response) => {
  try {
    const token = readCookie(request, SESSION_COOKIE);
    if (token) await humographStore.deleteSession(token);
    response.setHeader("Set-Cookie", buildLogoutCookie());
    response.json({ ok: true });
  } catch (error) {
    sendError(response, error, 500);
  }
});

// -- journal ----------------------------------------------------------------

humographRouter.get("/year/:year", requireUser, async (request, response) => {
  try {
    const year = Number(request.params.year);
    if (!Number.isInteger(year) || year < 1970 || year > 2200) {
      throw new Error("Année invalide.");
    }

    const user = userOf(response);
    const [entries, firstEntryDate] = await Promise.all([
      humographStore.getYear(user.id, year),
      humographStore.getFirstEntryDate(user.id),
    ]);

    response.json({ year, entries, firstEntryDate });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.put("/entries/:day", requireUser, async (request, response) => {
  try {
    const day = String(request.params.day);
    if (!ISO_DAY_PATTERN.test(day)) throw new Error("Date invalide.");

    const body = request.body ?? {};
    const score = parseScore(body.score);
    const note = String(body.note ?? "").slice(0, MAX_NOTE_LENGTH);

    // Champs optionnels (étape 2 du plan "courbe d'évolution
    // intra-journalière") : absents, la route se comporte exactement comme
    // avant (simple mise à jour de la note du jour, sans toucher à
    // l'historique — le store ajoute quand même un point automatique s'il
    // s'agit de la toute première notation de ce jour).
    const addToHistory = body.addToHistory === true;
    const reason = String(body.reason ?? "").slice(0, MAX_REASON_LENGTH);

    if (addToHistory) {
      const ip = getClientIp(request);
      // Écriture dans l'historique : rate-limitée séparément de la simple
      // mise à jour de note, puisqu'un usage normal ne devrait déclencher ce
      // choix que ponctuellement dans la journée, pas à chaque frappe.
      if (!checkRateLimit(`humograph-history-add:${ip}`, 60, 60 * 60 * 1000)) {
        response.status(429).json({ message: "Trop de changements suivis. Réessaie plus tard." });
        return;
      }
    }

    await humographStore.upsertEntry(userOf(response).id, day, score, note, { addToHistory, reason });
    response.json({ ok: true, score, note });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.delete("/entries/:day", requireUser, async (request, response) => {
  try {
    const day = String(request.params.day);
    if (!ISO_DAY_PATTERN.test(day)) throw new Error("Date invalide.");

    await humographStore.deleteEntry(userOf(response).id, day);
    response.json({ ok: true });
  } catch (error) {
    sendError(response, error);
  }
});

// -- historique intra-journalier (étape 2 du plan "courbe d'évolution") -----

// Lecture seule, sur son propre journal uniquement (userId toujours déduit de
// la session, jamais d'un paramètre d'URL) : pas de rate limit dédié, comme
// GET /year/:year juste au-dessus, pour la même raison — aucune donnée
// sensible sur un tiers n'est exposée ici.
humographRouter.get("/entries/:day/history", requireUser, async (request, response) => {
  try {
    const day = String(request.params.day);
    if (!ISO_DAY_PATTERN.test(day)) throw new Error("Date invalide.");

    const history = await humographStore.getDayHistory(userOf(response).id, day);
    response.json({ history });
  } catch (error) {
    sendError(response, error);
  }
});

// -- amis (étape 2 du plan) --------------------------------------------------
//
// Sécurité (étape 7 du plan "courbe d'évolution") : aucune route ci-dessous
// n'expose l'historique intra-journalier d'un tiers. Seule
// `GET /entries/:day/history` (au-dessus) donne accès à un historique, et
// elle ne lit que le journal de `userOf(response).id` — jamais un pseudo pris
// en paramètre. Si une future route "historique d'un ami" est envisagée, il
// faudra explicitement vider les raisons (`reason`) comme `getFriendYear`
// vide déjà `note` aujourd'hui, plutôt que de renvoyer `humograph_entry_
// history` tel quel.

humographRouter.get("/users/search", requireUser, async (request, response) => {
  try {
    const ip = getClientIp(request);
    // Fenêtre volontairement large : une recherche tape plusieurs requêtes
    // par frappe (debounce côté front prévu à l'étape 6), mais reste bornée
    // pour limiter l'énumération de pseudos.
    if (!checkRateLimit(`humograph-users-search:${ip}`, 30, 60 * 1000)) {
      response.status(429).json({ message: "Trop de recherches. Réessaie dans une minute." });
      return;
    }

    const q = String(request.query.q ?? "").trim();
    if (q.length < 2) {
      // Pas assez de caractères pour une recherche utile : on renvoie une
      // liste vide plutôt qu'une erreur (évite un flash d'erreur pendant que
      // l'utilisateur tape).
      response.json({ users: [] });
      return;
    }
    if (q.length > 20) throw new Error("Recherche trop longue.");

    const users = await humographStore.searchUsers(userOf(response).id, q);
    response.json({
      users: users.map((user) => ({ username: user.username, displayName: user.displayName })),
    });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.post("/friends/requests", requireUser, async (request, response) => {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`humograph-friends-request:${ip}`, 20, 60 * 60 * 1000)) {
      response.status(429).json({ message: "Trop de demandes. Réessaie plus tard." });
      return;
    }

    const username = String((request.body ?? {}).username ?? "").trim();
    if (!username) throw new Error("Pseudo manquant.");

    const result = await humographStore.sendFriendRequest(userOf(response).id, username);
    response.json({
      status: result.status,
      friend: { username: result.friend.username, displayName: result.friend.displayName },
    });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.get("/friends/requests", requireUser, async (_request, response) => {
  try {
    const { received, sent } = await humographStore.getFriendRequests(userOf(response).id);
    response.json({
      received: received.map((u) => ({ username: u.username, displayName: u.displayName, requestedAt: u.requestedAt })),
      sent: sent.map((u) => ({ username: u.username, displayName: u.displayName, requestedAt: u.requestedAt })),
    });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.post("/friends/requests/:username/accept", requireUser, async (request, response) => {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`humograph-friends-accept:${ip}`, 30, 60 * 60 * 1000)) {
      response.status(429).json({ message: "Trop de tentatives. Réessaie plus tard." });
      return;
    }

    const username = String(request.params.username ?? "").trim();
    const friend = await humographStore.acceptFriendRequest(userOf(response).id, username);
    response.json({ friend: { username: friend.username, displayName: friend.displayName } });
  } catch (error) {
    sendError(response, error);
  }
});

// Refuse une demande reçue OU annule une demande envoyée : même route, le
// store vérifie que l'utilisateur courant est bien `requester` ou
// `addressee` d'une ligne `pending` avec ce pseudo, dans n'importe quel sens.
humographRouter.delete("/friends/requests/:username", requireUser, async (request, response) => {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`humograph-friends-request-delete:${ip}`, 30, 60 * 60 * 1000)) {
      response.status(429).json({ message: "Trop de tentatives. Réessaie plus tard." });
      return;
    }

    const username = String(request.params.username ?? "").trim();
    await humographStore.removeFriendRequest(userOf(response).id, username);
    response.json({ ok: true });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.delete("/friends/:username", requireUser, async (request, response) => {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`humograph-friends-delete:${ip}`, 30, 60 * 60 * 1000)) {
      response.status(429).json({ message: "Trop de tentatives. Réessaie plus tard." });
      return;
    }

    const username = String(request.params.username ?? "").trim();
    await humographStore.removeFriend(userOf(response).id, username);
    response.json({ ok: true });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.get("/friends", requireUser, async (_request, response) => {
  try {
    const friends = await humographStore.getFriends(userOf(response).id);
    response.json({
      friends: friends.map((u) => ({ username: u.username, displayName: u.displayName })),
    });
  } catch (error) {
    sendError(response, error);
  }
});

// -- amis (étape 4 du plan) --------------------------------------------------

// Pas de rate limit : lecture seule dérivée des propres amis de l'utilisateur
// (déjà vérifiés côté store), même logique que GET /friends.
// Déclarée avant la route paramétrée /friends/:username/year/:year : segments
// différents donc pas de conflit de routage, mais gardée groupée ici pour la
// lisibilité (et par cohérence avec la note de l'étape 3 sur l'ordre des
// routes /friends/*).
humographRouter.get("/friends/activity", requireUser, async (_request, response) => {
  try {
    const activity = await humographStore.getFriendsActivity(userOf(response).id);
    response.json({ friends: activity });
  } catch (error) {
    sendError(response, error);
  }
});

humographRouter.get("/friends/:username/year/:year", requireUser, async (request, response) => {
  try {
    const ip = getClientIp(request);
    // Route la plus sensible de toute la fonctionnalité amis (lit le journal
    // d'un autre compte) : rate-limitée même en lecture, contrairement à
    // /year/:year (son propre journal) et /friends qui n'exposent rien de
    // sensible chez un tiers.
    if (!checkRateLimit(`humograph-friend-year:${ip}`, 60, 60 * 60 * 1000)) {
      response.status(429).json({ message: "Trop de consultations. Réessaie plus tard." });
      return;
    }

    const year = Number(request.params.year);
    if (!Number.isInteger(year) || year < 1970 || year > 2200) {
      throw new Error("Année invalide.");
    }

    const username = String(request.params.username ?? "").trim();

    try {
      const result = await humographStore.getFriendYear(userOf(response).id, username, year);
      response.json({
        year,
        entries: result.entries,
        firstEntryDate: result.firstEntryDate,
        friend: { username: result.friend.username, displayName: result.friend.displayName },
      });
    } catch (error) {
      // 403 explicite (pas 400) : le pseudo peut très bien exister, on
      // refuse juste l'accès. Message générique déjà garanti par le store
      // (pseudo inconnu ou pas ami donne exactement le même message).
      sendError(response, error, 403);
    }
  } catch (error) {
    sendError(response, error);
  }
});

/**
 * Import d'un data.json de la version Python :
 *   { "2026": { "01-15": { "score": 7.5, "note": "..." }, ... }, ... }
 */
humographRouter.post("/import", requireUser, async (request, response) => {
  try {
    const data = (request.body ?? {}).data;
    if (!data || typeof data !== "object") throw new Error("Fichier illisible.");

    const rows: { isoDay: string; score: number; note: string }[] = [];

    for (const [yearKey, yearValue] of Object.entries(data as Record<string, unknown>)) {
      const year = Number(yearKey);
      if (!Number.isInteger(year) || year < 1970 || year > 2200) continue;
      if (!yearValue || typeof yearValue !== "object") continue;

      for (const [dayKey, entry] of Object.entries(yearValue as Record<string, unknown>)) {
        const match = /^(\d{2})-(\d{2})$/.exec(dayKey);
        if (!match || !entry || typeof entry !== "object") continue;

        const score = Number((entry as { score?: unknown }).score);
        if (!Number.isFinite(score) || score < 0 || score > 10) continue;

        rows.push({
          isoDay: `${year}-${match[1]}-${match[2]}`,
          score: Math.round(score * 2) / 2,
          note: String((entry as { note?: unknown }).note ?? "").slice(0, MAX_NOTE_LENGTH),
        });
      }
    }

    if (rows.length > 20000) throw new Error("Fichier trop volumineux.");

    const imported = await humographStore.importEntries(userOf(response).id, rows);
    response.json({ ok: true, found: rows.length, imported });
  } catch (error) {
    sendError(response, error);
  }
});
