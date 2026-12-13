import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { pool, isDatabaseConfigured } from "./db.js";

/**
 * Stockage Humograph (le journal de bord) : comptes, sessions, notes de
 * journées, historique intra-journalier des changements suivis ("courbe
 * d'évolution") et système d'amis. Réutilise la base Postgres déjà connectée
 * pour le quiz plutôt que d'ajouter une dépendance ou un service
 * supplémentaire.
 *
 * Contrairement aux autres stores du projet, celui-ci EXIGE une base : des
 * notes personnelles ne peuvent pas être stockées en mémoire (elles
 * disparaîtraient à chaque redémarrage de Render). Sans DATABASE_URL, les
 * routes répondent proprement "indisponible" au lieu de faire semblant.
 */

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

export interface HumographUser {
  id: number;
  username: string;
  displayName: string;
}

export interface JournalEntry {
  score: number;
  note: string;
}

/** Clé "MM-JJ" → entrée, exactement comme le data.json de la version Python. */
export type YearEntries = Record<string, JournalEntry>;

/**
 * Un point de la "courbe" d'évolution d'une journée (étape 1 du plan courbe
 * intra-journalière) : une note horodatée, avec la raison du changement le
 * cas échéant. `recordedAt` est un ISO 8601 complet (avec l'heure), à ne pas
 * confondre avec les clés "MM-JJ"/"AAAA-MM-JJ" utilisées ailleurs pour les
 * jours.
 */
export interface HistoryPoint {
  recordedAt: string;
  score: number;
  reason: string;
}

/** Nombre max de points d'historique conservés par journée, pour éviter un abus. */
const MAX_HISTORY_POINTS_PER_DAY = 100;

const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 30; // 30 jours

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;

  const derived = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== derived.length) return false;

  return timingSafeEqual(derived, expected);
}

class HumographStore {
  private ready: Promise<void> | null = null;

  /** Crée les tables au premier appel seulement (puis réutilise la promesse). */
  private ensureTables(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        await pool!.query(`
          CREATE TABLE IF NOT EXISTS humograph_users (
            id SERIAL PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
        `);
        await pool!.query(`
          CREATE TABLE IF NOT EXISTS humograph_sessions (
            token TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES humograph_users(id) ON DELETE CASCADE,
            expires_at TIMESTAMPTZ NOT NULL
          );
        `);
        await pool!.query(`
          CREATE TABLE IF NOT EXISTS humograph_entries (
            user_id INTEGER NOT NULL REFERENCES humograph_users(id) ON DELETE CASCADE,
            day DATE NOT NULL,
            score NUMERIC(3,1) NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (user_id, day)
          );
        `);
        // Historique intra-journalier (étape 1 du plan "courbe d'évolution") :
        // une ligne par changement de note qu'on a choisi d'ajouter au suivi,
        // plus un point automatique lors de la toute première notation d'un
        // jour (voir `upsertEntry`) pour que la courbe ne soit jamais vide.
        // `id` en clé primaire plutôt que `(user_id, day, recorded_at)` : deux
        // changements pourraient techniquement arriver à la même seconde.
        await pool!.query(`
          CREATE TABLE IF NOT EXISTS humograph_entry_history (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES humograph_users(id) ON DELETE CASCADE,
            day DATE NOT NULL,
            recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            score NUMERIC(3,1) NOT NULL,
            reason TEXT NOT NULL DEFAULT ''
          );
        `);
        // Index pour la lecture "historique d'un jour donné, dans l'ordre
        // chronologique", qui est le seul pattern d'accès de cette table.
        await pool!.query(`
          CREATE INDEX IF NOT EXISTS humograph_entry_history_day_idx
            ON humograph_entry_history (user_id, day, recorded_at);
        `);
        // Système d'amis (étape 1 du plan) : une ligne par relation.
        // `status` vaut 'pending' (demande envoyée par requester_id, pas encore
        // répondue) ou 'accepted' (les deux se voient mutuellement). Un refus
        // ou un retrait d'ami supprime simplement la ligne : pas besoin d'un
        // statut 'declined' à conserver indéfiniment.
        await pool!.query(`
          CREATE TABLE IF NOT EXISTS humograph_friendships (
            requester_id INTEGER NOT NULL REFERENCES humograph_users(id) ON DELETE CASCADE,
            addressee_id INTEGER NOT NULL REFERENCES humograph_users(id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            responded_at TIMESTAMPTZ,
            PRIMARY KEY (requester_id, addressee_id),
            CHECK (requester_id <> addressee_id)
          );
        `);
        // La PRIMARY KEY ci-dessus empêche (A→B) en double, mais pas (A→B) +
        // (B→A) simultanément. Cet index unique sur la paire non-ordonnée
        // garantit qu'il n'existe jamais qu'UNE SEULE ligne par couple
        // d'utilisateurs, quel que soit le sens de la demande initiale.
        await pool!.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS humograph_friendships_pair_idx
            ON humograph_friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
        `);
        // Index pour les lookups fréquents de l'étape 2/3 : "mes demandes
        // reçues en attente" et "mes demandes envoyées en attente".
        await pool!.query(`
          CREATE INDEX IF NOT EXISTS humograph_friendships_addressee_idx
            ON humograph_friendships (addressee_id, status);
        `);
        await pool!.query(`
          CREATE INDEX IF NOT EXISTS humograph_friendships_requester_idx
            ON humograph_friendships (requester_id, status);
        `);
      })();
    }

    return this.ready;
  }

  isAvailable() {
    return isDatabaseConfigured();
  }

  private async db() {
    if (!isDatabaseConfigured()) {
      throw new Error("Le journal est indisponible : la base de données n'est pas configurée.");
    }
    await this.ensureTables();
    return pool!;
  }

  // -- comptes --------------------------------------------------------------

  async createUser(username: string, password: string): Promise<HumographUser> {
    const db = await this.db();
    const normalized = username.trim().toLowerCase();
    const passwordHash = await hashPassword(password);

    try {
      const result = await db.query<{ id: number }>(
        `INSERT INTO humograph_users (username, display_name, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [normalized, username.trim(), passwordHash],
      );
      return { id: result.rows[0].id, username: normalized, displayName: username.trim() };
    } catch (error) {
      // 23505 = violation de contrainte unique (pseudo déjà pris).
      if ((error as { code?: string }).code === "23505") {
        throw new Error("Ce pseudo est déjà utilisé.");
      }
      throw error;
    }
  }

  async verifyUser(username: string, password: string): Promise<HumographUser | null> {
    const db = await this.db();
    const result = await db.query<{
      id: number;
      username: string;
      display_name: string;
      password_hash: string;
    }>(
      `SELECT id, username, display_name, password_hash
         FROM humograph_users
        WHERE username = $1`,
      [username.trim().toLowerCase()],
    );

    const row = result.rows[0];
    if (!row) {
      // Petit délai constant pour ne pas révéler par le temps de réponse
      // qu'un pseudo n'existe pas.
      await scrypt(password, "decoy-salt", 64);
      return null;
    }

    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) return null;

    return { id: row.id, username: row.username, displayName: row.display_name };
  }

  // -- sessions --------------------------------------------------------------

  async createSession(userId: number): Promise<string> {
    const db = await this.db();
    const token = randomBytes(32).toString("hex");
    await db.query(
      `INSERT INTO humograph_sessions (token, user_id, expires_at)
       VALUES ($1, $2, now() + ($3 || ' milliseconds')::interval)`,
      [token, userId, String(SESSION_DURATION_MS)],
    );
    return token;
  }

  async getUserByToken(token: string): Promise<HumographUser | null> {
    const db = await this.db();
    const result = await db.query<{ id: number; username: string; display_name: string }>(
      `SELECT u.id, u.username, u.display_name
         FROM humograph_sessions s
         JOIN humograph_users u ON u.id = s.user_id
        WHERE s.token = $1 AND s.expires_at > now()`,
      [token],
    );

    const row = result.rows[0];
    return row ? { id: row.id, username: row.username, displayName: row.display_name } : null;
  }

  async deleteSession(token: string): Promise<void> {
    const db = await this.db();
    await db.query(`DELETE FROM humograph_sessions WHERE token = $1`, [token]);
    // Purge opportuniste des sessions périmées, pour ne pas faire grossir la
    // table indéfiniment sans avoir besoin d'une tâche planifiée.
    await db.query(`DELETE FROM humograph_sessions WHERE expires_at < now()`);
  }

  // -- notes de journées -----------------------------------------------------

  async getYear(userId: number, year: number): Promise<YearEntries> {
    const db = await this.db();
    const result = await db.query<{ day: Date; score: string; note: string }>(
      `SELECT day, score, note
         FROM humograph_entries
        WHERE user_id = $1
          AND day >= make_date($2, 1, 1)
          AND day <  make_date($2 + 1, 1, 1)`,
      [userId, year],
    );

    const entries: YearEntries = {};
    for (const row of result.rows) {
      // `day` revient en objet Date : on reformate en "MM-JJ" à partir des
      // composantes locales du champ DATE (pas d'heure, donc pas de décalage).
      const date = row.day instanceof Date ? row.day : new Date(row.day);
      const mm = String(date.getMonth() + 1).padStart(2, "0");
      const dd = String(date.getDate()).padStart(2, "0");
      entries[`${mm}-${dd}`] = { score: Number(row.score), note: row.note ?? "" };
    }

    return entries;
  }

  /** Première journée jamais notée, tous millésimes confondus (format ISO). */
  async getFirstEntryDate(userId: number): Promise<string | null> {
    const db = await this.db();
    const result = await db.query<{ day: Date }>(
      `SELECT MIN(day) AS day FROM humograph_entries WHERE user_id = $1`,
      [userId],
    );

    const day = result.rows[0]?.day;
    if (!day) return null;

    const date = day instanceof Date ? day : new Date(day);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
      date.getDate(),
    ).padStart(2, "0")}`;
  }

  /**
   * Enregistre la note d'une journée. Deux cas déclenchent un ajout à
   * l'historique (`humograph_entry_history`) :
   *  - c'est la toute première notation de ce jour (aucun choix à proposer à
   *    l'utilisateur : on veut juste que la courbe ne parte jamais de rien) ;
   *  - `options.addToHistory` vaut `true` (l'utilisateur a explicitement
   *    choisi "modifier et ajouter au suivi" dans la modale).
   * Pour distinguer création et mise à jour sans faire un SELECT séparé (donc
   * sans fenêtre de course), on utilise le tuple système `xmax` : une ligne
   * tout juste insérée a `xmax = 0`, une ligne mise à jour par le `DO UPDATE`
   * a un `xmax` non nul. C'est un détail interne à Postgres mais c'est la
   * façon standard de savoir "insert ou update ?" en une seule requête.
   */
  async upsertEntry(
    userId: number,
    isoDay: string,
    score: number,
    note: string,
    options?: { addToHistory?: boolean; reason?: string },
  ): Promise<void> {
    const db = await this.db();
    const result = await db.query<{ inserted: boolean }>(
      `INSERT INTO humograph_entries (user_id, day, score, note, updated_at)
       VALUES ($1, $2::date, $3, $4, now())
       ON CONFLICT (user_id, day)
       DO UPDATE SET score = EXCLUDED.score, note = EXCLUDED.note, updated_at = now()
       RETURNING (xmax = 0) AS inserted`,
      [userId, isoDay, score, note],
    );

    const wasFirstEntry = result.rows[0]?.inserted === true;
    const reason = options?.reason ?? "";

    if (wasFirstEntry) {
      // Premier point de la courbe : pas de raison, ce n'est pas un
      // "changement" mais l'état initial de la journée.
      await this.addHistoryPoint(userId, isoDay, score, "");
    } else if (options?.addToHistory) {
      await this.addHistoryPoint(userId, isoDay, score, reason);
    }
  }

  async deleteEntry(userId: number, isoDay: string): Promise<void> {
    const db = await this.db();
    await db.query(`DELETE FROM humograph_entries WHERE user_id = $1 AND day = $2::date`, [
      userId,
      isoDay,
    ]);
    // L'historique n'est pas lié par une FK à `humograph_entries` (seulement
    // à `humograph_users`), donc pas de CASCADE automatique ici : il faut le
    // supprimer explicitement pour ne pas laisser de données orphelines
    // consultables si le jour est renoté plus tard.
    await db.query(`DELETE FROM humograph_entry_history WHERE user_id = $1 AND day = $2::date`, [
      userId,
      isoDay,
    ]);
  }

  // -- historique intra-journalier (étape 1 du plan "courbe d'évolution") ----
  //
  // Sécurité (étape 7 du plan) : `addHistoryPoint` et `getDayHistory`
  // prennent toujours `userId` en premier paramètre, jamais déduit d'autre
  // chose qu'un `userOf(response).id` côté route — jamais un paramètre
  // d'URL. Il n'existe **volontairement aucune méthode équivalente pour
  // consulter l'historique d'un tiers** (pas de `getFriendDayHistory`), au
  // même titre que `getFriendYear` vide déjà systématiquement le champ
  // `note` : l'historique d'une journée (les raisons des changements en
  // particulier) est encore plus personnel qu'une note ponctuelle, donc il
  // ne doit jamais être exposé au-delà de son propriétaire, amis inclus.

  /**
   * Ajoute un point à la courbe d'évolution d'une journée. Lève une erreur si
   * la limite `MAX_HISTORY_POINTS_PER_DAY` est atteinte, pour éviter qu'un
   * usage abusif (ou un bug côté client) ne fasse grossir la table sans
   * limite.
   */
  async addHistoryPoint(
    userId: number,
    isoDay: string,
    score: number,
    reason: string,
  ): Promise<HistoryPoint> {
    const db = await this.db();

    const countResult = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM humograph_entry_history WHERE user_id = $1 AND day = $2::date`,
      [userId, isoDay],
    );
    if (Number(countResult.rows[0]?.count ?? 0) >= MAX_HISTORY_POINTS_PER_DAY) {
      throw new Error("Trop de changements suivis pour cette journée.");
    }

    const result = await db.query<{ recorded_at: Date; score: string; reason: string }>(
      `INSERT INTO humograph_entry_history (user_id, day, score, reason)
       VALUES ($1, $2::date, $3, $4)
       RETURNING recorded_at, score, reason`,
      [userId, isoDay, score, reason],
    );

    const row = result.rows[0];
    return {
      recordedAt: (row.recorded_at instanceof Date ? row.recorded_at : new Date(row.recorded_at)).toISOString(),
      score: Number(row.score),
      reason: row.reason,
    };
  }

  /** Historique d'une journée, trié chronologiquement (le plus ancien en premier). */
  async getDayHistory(userId: number, isoDay: string): Promise<HistoryPoint[]> {
    const db = await this.db();
    const result = await db.query<{ recorded_at: Date; score: string; reason: string }>(
      `SELECT recorded_at, score, reason
         FROM humograph_entry_history
        WHERE user_id = $1 AND day = $2::date
        ORDER BY recorded_at ASC`,
      [userId, isoDay],
    );

    return result.rows.map((row) => ({
      recordedAt: (row.recorded_at instanceof Date ? row.recorded_at : new Date(row.recorded_at)).toISOString(),
      score: Number(row.score),
      reason: row.reason,
    }));
  }

  // -- amis (étape 2 du plan) -------------------------------------------------

  /**
   * Recherche de pseudos par préfixe (max 10 résultats), jamais l'utilisateur
   * courant lui-même. Le `%`/`_`/`\` de la requête sont échappés pour qu'une
   * recherche ne se comporte pas comme un joker LIKE arbitraire.
   */
  async searchUsers(currentUserId: number, query: string): Promise<HumographUser[]> {
    const db = await this.db();
    const prefix = query.trim().toLowerCase();
    if (!prefix) return [];

    const escapedPrefix = prefix.replace(/[\\%_]/g, (char) => `\\${char}`);

    const result = await db.query<{ id: number; username: string; display_name: string }>(
      `SELECT id, username, display_name
         FROM humograph_users
        WHERE username LIKE $1 || '%' ESCAPE '\\'
          AND id <> $2
        ORDER BY username
        LIMIT 10`,
      [escapedPrefix, currentUserId],
    );

    return result.rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
    }));
  }

  /**
   * Envoie une demande d'ami de `requesterId` vers le pseudo `targetUsername`.
   * Retourne le nouveau statut de la relation :
   *  - `pending` si une nouvelle demande a été créée ;
   *  - `accepted` si l'autre personne avait déjà envoyé une demande dans
   *    l'autre sens (dans ce cas on accepte automatiquement plutôt que de
   *    créer une deuxième ligne, ce qui violerait de toute façon l'index
   *    unique sur la paire non-ordonnée posé à l'étape 1).
   * Lève une erreur si : pseudo inconnu, demande à soi-même, déjà amis, ou
   * demande déjà en attente dans le même sens.
   */
  async sendFriendRequest(
    requesterId: number,
    targetUsername: string,
  ): Promise<{ status: "pending" | "accepted"; friend: HumographUser }> {
    const db = await this.db();
    const normalized = targetUsername.trim().toLowerCase();
    if (!normalized) throw new Error("Pseudo manquant.");

    const targetResult = await db.query<{ id: number; username: string; display_name: string }>(
      `SELECT id, username, display_name FROM humograph_users WHERE username = $1`,
      [normalized],
    );
    const target = targetResult.rows[0];
    if (!target) throw new Error("Ce pseudo n'existe pas.");
    if (target.id === requesterId) throw new Error("Tu ne peux pas t'ajouter toi-même.");

    const existingResult = await db.query<{
      requester_id: number;
      addressee_id: number;
      status: "pending" | "accepted";
    }>(
      `SELECT requester_id, addressee_id, status
         FROM humograph_friendships
        WHERE (requester_id = $1 AND addressee_id = $2)
           OR (requester_id = $2 AND addressee_id = $1)`,
      [requesterId, target.id],
    );
    const existing = existingResult.rows[0];
    const friend: HumographUser = { id: target.id, username: target.username, displayName: target.display_name };

    if (existing) {
      if (existing.status === "accepted") {
        throw new Error("Vous êtes déjà amis.");
      }
      // status === "pending"
      if (existing.requester_id === requesterId) {
        throw new Error("Une demande est déjà en attente.");
      }
      // L'autre personne nous avait déjà demandé : on accepte directement au
      // lieu de créer une demande en double dans l'autre sens.
      await db.query(
        `UPDATE humograph_friendships
            SET status = 'accepted', responded_at = now()
          WHERE requester_id = $1 AND addressee_id = $2`,
        [existing.requester_id, existing.addressee_id],
      );
      return { status: "accepted", friend };
    }

    await db.query(
      `INSERT INTO humograph_friendships (requester_id, addressee_id, status)
       VALUES ($1, $2, 'pending')`,
      [requesterId, target.id],
    );
    return { status: "pending", friend };
  }

  // -- amis (étape 3 du plan) -------------------------------------------------

  /**
   * Trouve l'utilisateur cible par pseudo, ou lève une erreur générique.
   * Utilisé par les routes d'étape 3 : contrairement à `sendFriendRequest`
   * (action volontaire depuis les résultats de recherche), ici le pseudo dans
   * l'URL vient normalement d'une liste déjà affichée à l'utilisateur
   * (demandes en attente, liste d'amis) donc pas de risque d'énumération
   * supplémentaire à gérer différemment.
   */
  private async findUserByUsername(username: string): Promise<HumographUser> {
    const db = await this.db();
    const normalized = username.trim().toLowerCase();
    const result = await db.query<{ id: number; username: string; display_name: string }>(
      `SELECT id, username, display_name FROM humograph_users WHERE username = $1`,
      [normalized],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Ce pseudo n'existe pas.");
    return { id: row.id, username: row.username, displayName: row.display_name };
  }

  /**
   * Demandes en attente pour `userId` : reçues (les autres nous ont
   * demandé·e) et envoyées (on attend une réponse). Chaque entrée porte
   * l'utilisateur en face et la date de la demande.
   */
  async getFriendRequests(
    userId: number,
  ): Promise<{
    received: (HumographUser & { requestedAt: string })[];
    sent: (HumographUser & { requestedAt: string })[];
  }> {
    const db = await this.db();
    const result = await db.query<{
      requester_id: number;
      addressee_id: number;
      created_at: Date;
      other_id: number;
      other_username: string;
      other_display_name: string;
    }>(
      `SELECT f.requester_id, f.addressee_id, f.created_at,
              u.id AS other_id, u.username AS other_username, u.display_name AS other_display_name
         FROM humograph_friendships f
         JOIN humograph_users u
           ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
        WHERE f.status = 'pending'
          AND (f.requester_id = $1 OR f.addressee_id = $1)
        ORDER BY f.created_at DESC`,
      [userId],
    );

    const received: (HumographUser & { requestedAt: string })[] = [];
    const sent: (HumographUser & { requestedAt: string })[] = [];

    for (const row of result.rows) {
      const entry = {
        id: row.other_id,
        username: row.other_username,
        displayName: row.other_display_name,
        requestedAt: (row.created_at instanceof Date ? row.created_at : new Date(row.created_at)).toISOString(),
      };
      if (row.addressee_id === userId) {
        received.push(entry); // on est l'addressee : demande reçue
      } else {
        sent.push(entry); // on est le requester : demande envoyée
      }
    }

    return { received, sent };
  }

  /**
   * Accepte une demande reçue par `userId`, envoyée par `requesterUsername`.
   * Lève une erreur si aucune demande `pending` de ce sens n'existe.
   */
  async acceptFriendRequest(userId: number, requesterUsername: string): Promise<HumographUser> {
    const db = await this.db();
    const requester = await this.findUserByUsername(requesterUsername);

    const result = await db.query(
      `UPDATE humograph_friendships
          SET status = 'accepted', responded_at = now()
        WHERE requester_id = $1 AND addressee_id = $2 AND status = 'pending'`,
      [requester.id, userId],
    );
    if ((result.rowCount ?? 0) === 0) {
      throw new Error("Aucune demande en attente de ce pseudo.");
    }
    return requester;
  }

  /**
   * Supprime une demande `pending` entre `userId` et `otherUsername`, quel
   * que soit le sens : refuse une demande reçue, ou annule une demande
   * envoyée. Lève une erreur si aucune demande en attente n'existe entre les
   * deux, ou si `userId` n'est ni `requester` ni `addressee` de la ligne
   * trouvée (ce qui ne peut pas arriver vu la requête, gardé par sécurité).
   */
  async removeFriendRequest(userId: number, otherUsername: string): Promise<HumographUser> {
    const db = await this.db();
    const other = await this.findUserByUsername(otherUsername);

    const result = await db.query(
      `DELETE FROM humograph_friendships
        WHERE status = 'pending'
          AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
      [userId, other.id],
    );
    if ((result.rowCount ?? 0) === 0) {
      throw new Error("Aucune demande en attente avec ce pseudo.");
    }
    return other;
  }

  /**
   * Retire un ami existant (relation `accepted`) entre `userId` et
   * `friendUsername`. Lève une erreur si la relation n'existe pas ou n'est
   * pas encore acceptée (auquel cas c'est `removeFriendRequest` qu'il faut
   * utiliser).
   */
  async removeFriend(userId: number, friendUsername: string): Promise<HumographUser> {
    const db = await this.db();
    const friend = await this.findUserByUsername(friendUsername);

    const result = await db.query(
      `DELETE FROM humograph_friendships
        WHERE status = 'accepted'
          AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
      [userId, friend.id],
    );
    if ((result.rowCount ?? 0) === 0) {
      throw new Error("Vous n'êtes pas amis avec ce pseudo.");
    }
    return friend;
  }

  /** Liste simple des amis actuels (relations `accepted`), triée par pseudo. */
  async getFriends(userId: number): Promise<HumographUser[]> {
    const db = await this.db();
    const result = await db.query<{ id: number; username: string; display_name: string }>(
      `SELECT u.id, u.username, u.display_name
         FROM humograph_friendships f
         JOIN humograph_users u
           ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
        WHERE f.status = 'accepted'
          AND (f.requester_id = $1 OR f.addressee_id = $1)
        ORDER BY u.username`,
      [userId],
    );
    return result.rows.map((row) => ({ id: row.id, username: row.username, displayName: row.display_name }));
  }

  // -- amis (étape 4 du plan) --------------------------------------------------

  /** Vrai s'il existe une amitié `accepted` entre les deux comptes (symétrique). */
  private async areFriends(userId: number, otherId: number): Promise<boolean> {
    const db = await this.db();
    const result = await db.query(
      `SELECT 1
         FROM humograph_friendships
        WHERE status = 'accepted'
          AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
      [userId, otherId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Résumé d'activité de chaque ami accepté, pour alimenter la liste (carte
   * par ami). Une seule requête (CTE) plutôt que N+1 : `friends` isole les
   * amis de `userId`, `last_entries` prend la dernière journée notée de
   * chacun via `DISTINCT ON`, `aggregates` calcule le compteur et la moyenne
   * par `GROUP BY user_id`.
   *
   * Décision (notée par le plan à trancher ici) : une seule moyenne,
   * `averageAllTime`, pas de moyenne glissante sur 30 jours — plus simple,
   * suffisant pour une carte de liste, et évite une deuxième agrégation
   * filtrée par date. Le `streak` (jours consécutifs) n'est **pas fait** :
   * laissé de côté pour rester simple, à voir plus tard si demandé.
   */
  async getFriendsActivity(userId: number): Promise<
    {
      username: string;
      displayName: string;
      lastEntry: { date: string; score: number } | null;
      averageAllTime: number | null;
      entriesCount: number;
    }[]
  > {
    const db = await this.db();
    const result = await db.query<{
      username: string;
      display_name: string;
      last_day: Date | null;
      last_score: string | null;
      entries_count: string;
      average_all_time: string | null;
    }>(
      `WITH friends AS (
         SELECT u.id, u.username, u.display_name
           FROM humograph_friendships f
           JOIN humograph_users u
             ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
          WHERE f.status = 'accepted' AND (f.requester_id = $1 OR f.addressee_id = $1)
       ),
       last_entries AS (
         SELECT DISTINCT ON (e.user_id) e.user_id, e.day, e.score
           FROM humograph_entries e
           JOIN friends fr ON fr.id = e.user_id
          ORDER BY e.user_id, e.day DESC
       ),
       aggregates AS (
         SELECT e.user_id, COUNT(*) AS entries_count, AVG(e.score) AS average_all_time
           FROM humograph_entries e
           JOIN friends fr ON fr.id = e.user_id
          GROUP BY e.user_id
       )
       SELECT fr.username, fr.display_name,
              le.day AS last_day, le.score AS last_score,
              COALESCE(a.entries_count, 0) AS entries_count,
              a.average_all_time
         FROM friends fr
         LEFT JOIN last_entries le ON le.user_id = fr.id
         LEFT JOIN aggregates a ON a.user_id = fr.id
        ORDER BY fr.username`,
      [userId],
    );

    return result.rows.map((row) => {
      let lastEntry: { date: string; score: number } | null = null;
      if (row.last_day) {
        const date = row.last_day instanceof Date ? row.last_day : new Date(row.last_day);
        const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
          date.getDate(),
        ).padStart(2, "0")}`;
        lastEntry = { date: iso, score: Number(row.last_score) };
      }

      return {
        username: row.username,
        displayName: row.display_name,
        lastEntry,
        averageAllTime: row.average_all_time !== null ? Number(row.average_all_time) : null,
        entriesCount: Number(row.entries_count),
      };
    });
  }

  /**
   * Journal complet d'un ami pour une année (même format que `getYear` pour
   * soi-même), **sans jamais le texte des notes** : le champ `note` est
   * systématiquement vidé ici, côté serveur — ne jamais faire confiance au
   * front pour cacher un champ qu'il aurait reçu.
   *
   * Même principe pour l'historique intra-journalier (étape 7 du plan
   * "courbe d'évolution") : cette méthode ne renvoie que `score`/`note` par
   * jour, jamais la courbe d'évolution d'un ami. Aucune méthode du store, ni
   * aucune route, n'accepte un pseudo de tiers pour lire
   * `humograph_entry_history` — voir le commentaire au-dessus de
   * `addHistoryPoint`/`getDayHistory`.
   *
   * Vérifie que `friendUsername` est bien un ami accepté de `userId`. En cas
   * d'échec, lève **toujours le même message générique**, que le pseudo
   * n'existe pas ou que l'amitié n'existe pas (ou plus) : cette route ne doit
   * jamais permettre de deviner par le message d'erreur si un pseudo est pris,
   * contrairement à `sendFriendRequest` qui suit une recherche déjà affichée
   * à l'utilisateur. Vérifiée en direct à chaque appel (pas de cache), donc
   * un ami retiré perd l'accès immédiatement.
   */
  async getFriendYear(
    userId: number,
    friendUsername: string,
    year: number,
  ): Promise<{ friend: HumographUser; entries: YearEntries; firstEntryDate: string | null }> {
    const db = await this.db();
    const normalized = friendUsername.trim().toLowerCase();
    const DENY_MESSAGE = "Vous n'êtes pas ami avec ce compte.";

    const result = await db.query<{ id: number; username: string; display_name: string }>(
      `SELECT id, username, display_name FROM humograph_users WHERE username = $1`,
      [normalized],
    );
    const row = result.rows[0];
    if (!row) throw new Error(DENY_MESSAGE);

    const friend: HumographUser = { id: row.id, username: row.username, displayName: row.display_name };
    if (friend.id === userId) throw new Error(DENY_MESSAGE);

    const friends = await this.areFriends(userId, friend.id);
    if (!friends) throw new Error(DENY_MESSAGE);

    const [entries, firstEntryDate] = await Promise.all([
      this.getYear(friend.id, year),
      this.getFirstEntryDate(friend.id),
    ]);

    const strippedEntries: YearEntries = {};
    for (const [key, entry] of Object.entries(entries)) {
      strippedEntries[key] = { score: entry.score, note: "" };
    }

    return { friend, entries: strippedEntries, firstEntryDate };
  }

  /**
   * Import d'un ancien data.json (version Python). Les journées déjà notées
   * en ligne ne sont PAS écrasées : l'import ne peut donc rien détruire, même
   * lancé deux fois.
   *
   * Décision (étape 7 du plan "courbe d'évolution") : l'import ne crée
   * **aucun point d'historique**, ni automatique ni autrement — contrairement
   * à `upsertEntry` qui en ajoute toujours un à la toute première notation
   * d'un jour. Un import est une migration en masse (potentiellement
   * plusieurs centaines de journées d'un coup), pas un "suivi" au sens de
   * cette fonctionnalité : y ajouter systématiquement un point polluerait
   * `humograph_entry_history` de lignes sans intérêt (même heure d'import
   * pour tout un historique, aucune raison réelle) pour un gain nul, la
   * courbe d'un jour importé restera simplement vide jusqu'à la première
   * vraie modification suivie.
   */
  async importEntries(
    userId: number,
    rows: { isoDay: string; score: number; note: string }[],
  ): Promise<number> {
    const db = await this.db();
    let imported = 0;

    for (const row of rows) {
      const result = await db.query(
        `INSERT INTO humograph_entries (user_id, day, score, note)
         VALUES ($1, $2::date, $3, $4)
         ON CONFLICT (user_id, day) DO NOTHING`,
        [userId, row.isoDay, row.score, row.note],
      );
      imported += result.rowCount ?? 0;
    }

    return imported;
  }
}

export const humographStore = new HumographStore();
