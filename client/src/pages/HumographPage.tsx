import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteEntry,
  fetchDayHistory,
  fetchSession,
  fetchYear,
  importData,
  login,
  logout,
  register,
  saveEntry,
} from "../services/humographClient";
import type { HumographUser, JournalEntry, YearEntries, HistoryPoint } from "../services/humographClient";
import {
  cancelOrRemove,
  fetchFriendYear,
  fetchFriendsActivity,
  fetchPendingRequests,
  respondToRequest,
  searchUsers,
  sendFriendRequest,
} from "../services/friendsClient";
import type {
  FriendActivity,
  FriendJournalEntry,
  FriendRequest,
  FriendUser,
  FriendYearEntries,
} from "../services/friendsClient";
import { getYearViewMode, setYearViewMode } from "../utils/viewModePreference";
import "./humograph.css";

/**
 * Humograph — le journal de bord annuel, porté depuis la version Python/tkinter.
 * Même grille (12 mois en colonnes, 31 jours en lignes), même palette, mêmes
 * paliers ; les données vivent maintenant en base plutôt que dans un data.json
 * local, et chaque compte ne voit que son propre journal.
 */

const TIERS: { min: number; name: string; color: string }[] = [
  { min: 9.5, name: "Journée parfaite", color: "#2f95d6" },
  { min: 8.5, name: "Excellente", color: "#1f7a49" },
  { min: 7.0, name: "Très bonne", color: "#2fa360" },
  { min: 5.5, name: "Correcte", color: "#d9a83c" },
  { min: 4.0, name: "Moyenne", color: "#d9853c" },
  { min: 2.0, name: "Difficile", color: "#d9524f" },
  { min: 0.0, name: "Terrible", color: "#9257c9" },
];

const MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
const MONTHS_FULL = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

function tierFor(score: number) {
  return TIERS.find((tier) => score >= tier.min) ?? TIERS[TIERS.length - 1];
}

function dayKey(monthIndex: number, day: number) {
  return `${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isoDay(year: number, monthIndex: number, day: number) {
  return `${year}-${dayKey(monthIndex, day)}`;
}

function daysInMonth(year: number, monthIndex: number) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function formatShort(key: string) {
  const [mm, dd] = key.split("-");
  return `${Number(dd)} ${MONTHS[Number(mm) - 1]}`;
}

/**
 * "aujourd'hui" / "hier" / "il y a N jours" pour les notes récentes, sinon une
 * date courte ("12 sept.", ou "12 sept. 2025" si une autre année) — utilisé
 * sur les cartes d'amis (étape 7).
 */
function formatRelative(isoDate: string, today: Date) {
  const date = new Date(`${isoDate}T00:00:00`);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diffDays = Math.round((startOfToday.getTime() - date.getTime()) / 86_400_000);

  if (diffDays <= 0) return "aujourd'hui";
  if (diffDays === 1) return "hier";
  if (diffDays < 7) return `il y a ${diffDays} jours`;

  const label = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === today.getFullYear() ? label : `${label} ${date.getFullYear()}`;
}

// ---------------------------------------------------------------------------
// Connexion / création de compte
// ---------------------------------------------------------------------------

function AuthPanel({ onAuthenticated }: { onAuthenticated: (user: HumographUser) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result =
        mode === "login"
          ? await login(username, password)
          : await register(username, password, inviteCode);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hg-auth">
      <div className="hg-auth-card">
        <h1 className="hg-auth-title">Humograph</h1>
        <p className="hg-auth-subtitle">
          Note tes journées de 0 à 10 et regarde ton année prendre forme.
        </p>

        <div className="hg-auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={mode === "login" ? "hg-auth-tab is-active" : "hg-auth-tab"}
            onClick={() => setMode("login")}
          >
            Se connecter
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={mode === "register" ? "hg-auth-tab is-active" : "hg-auth-tab"}
            onClick={() => setMode("register")}
          >
            Créer un compte
          </button>
        </div>

        <label className="hg-field">
          <span>Pseudo</span>
          <input
            value={username}
            autoComplete="username"
            onChange={(event) => setUsername(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && submit()}
          />
        </label>

        <label className="hg-field">
          <span>Mot de passe</span>
          <input
            type="password"
            value={password}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && submit()}
          />
        </label>

        {mode === "register" && (
          <label className="hg-field">
            <span>Code d'invitation</span>
            <input
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && submit()}
            />
          </label>
        )}

        {error && <p className="hg-error">{error}</p>}

        <button type="button" className="hg-primary-button" disabled={busy} onClick={submit}>
          {mode === "login" ? "Entrer dans mon journal" : "Créer mon journal"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fenêtre de notation d'une journée
// ---------------------------------------------------------------------------

interface DialogTarget {
  monthIndex: number;
  day: number;
}

function RatingDialog({
  year,
  target,
  entry,
  historyRefreshToken,
  onClose,
  onSave,
  onDelete,
}: {
  year: number;
  target: DialogTarget;
  entry: JournalEntry | undefined;
  // Incrémenté par le parent (`JournalView`) après chaque sauvegarde réussie
  // avec `addToHistory: true` (étape 6 du plan "courbe d'évolution"), pour
  // que cette modale sache qu'elle doit rafraîchir la courbe qu'elle affiche
  // déjà — sans que le parent ait besoin de connaître l'état interne (points,
  // chargement…) de la courbe, qui reste géré ici.
  historyRefreshToken: number;
  onClose: () => void;
  onSave: (score: number, note: string, addToHistory: boolean, reason: string) => void;
  onDelete: () => void;
}) {
  const [score, setScore] = useState(entry?.score ?? 5);
  const [note, setNote] = useState(entry?.note ?? "");
  // Choix "modifier seulement" (défaut) vs "modifier et ajouter au suivi",
  // étape 4 du plan "courbe d'évolution intra-journalière". Une case à
  // cocher plutôt que deux boutons séparés ("Modifier" / "Modifier et
  // suivre") : un seul bouton d'enregistrement reste sans ambiguïté sur ce
  // qui va être fait, et la case ne s'affiche que quand il y a vraiment un
  // choix à faire (voir `hasChanged` plus bas). Cochée par défaut : suivre
  // l'évolution de la journée est le comportement le plus utile la plupart
  // du temps, l'utilisateur peut toujours décocher s'il veut juste corriger
  // la note sans laisser de trace dans la courbe.
  const [addToHistory, setAddToHistory] = useState(true);
  const [reason, setReason] = useState("");
  const tier = tierFor(score);

  // Pas de choix à proposer lors de la toute première notation d'un jour : le
  // store ajoute déjà automatiquement un premier point à la courbe dans ce
  // cas (voir `humographStore.upsertEntry`), et il n'y a rien à "suivre"
  // puisqu'il n'y a pas encore de changement.
  const isEditing = entry !== undefined;
  const hasChanged = isEditing && (score !== entry.score || note !== entry.note);

  // ---------------------------------------------------------------------
  // Courbe d'évolution de la journée (étape 6 du plan) : chargée à la
  // demande (clic sur "Voir l'évolution de la journée") plutôt qu'à
  // l'ouverture systématique de la modale, comme recommandé par le plan,
  // pour ne pas alourdir l'ouverture de chaque jour déjà noté par un appel
  // réseau qui ne sert pas toujours.
  // ---------------------------------------------------------------------
  const dayIso = isoDay(year, target.monthIndex, target.day);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPoints, setHistoryPoints] = useState<HistoryPoint[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const { history } = await fetchDayHistory(dayIso);
      setHistoryPoints(history);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : "Chargement de la courbe impossible.");
    } finally {
      setHistoryLoading(false);
    }
  }, [dayIso]);

  function handleToggleHistory() {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next && historyPoints === null) {
      void loadHistory();
    }
  }

  // `historyRefreshToken` ne change que lorsque *cette* journée vient d'être
  // sauvegardée avec `addToHistory: true` (voir `JournalView.handleSave`) :
  // on ignore le premier rendu (la valeur initiale reçue à l'ouverture de la
  // modale ne correspond à rien de nouveau) et on rafraîchit la courbe à
  // chaque changement suivant, en la révélant si elle ne l'était pas déjà —
  // l'utilisateur voit ainsi le nouveau point sans fermer/rouvrir la modale.
  const isFirstHistoryRefresh = useRef(true);
  useEffect(() => {
    if (isFirstHistoryRefresh.current) {
      isFirstHistoryRefresh.current = false;
      return;
    }
    setHistoryOpen(true);
    void loadHistory();
    // Le choix "ajouter au suivi" + sa raison ne concernent que le
    // changement qui vient d'être enregistré ; on les réinitialise (à leur
    // valeur par défaut) pour la prochaine modification éventuelle dans la
    // même session de la modale.
    setAddToHistory(true);
    setReason("");
  }, [historyRefreshToken, loadHistory]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="hg-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="hg-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Noter cette journée"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="hg-modal-date">
          {target.day} {MONTHS_FULL[target.monthIndex]} {year}
        </p>
        <p className="hg-modal-question">Comment s'est passée cette journée ?</p>

        <p className="hg-modal-score" style={{ color: tier.color }}>
          {score.toFixed(1)}
        </p>
        <p className="hg-modal-tier">{tier.name}</p>

        <input
          className="hg-slider"
          type="range"
          min={0}
          max={10}
          step={0.5}
          value={score}
          style={{ accentColor: tier.color }}
          onChange={(event) => setScore(Number(event.target.value))}
          aria-label="Note de la journée"
        />

        <label className="hg-field hg-field-note">
          <span>Note (optionnel)</span>
          <textarea
            rows={3}
            value={note}
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        {isEditing && (
          <div className="hg-history-section">
            <button
              type="button"
              className="hg-link hg-history-toggle"
              aria-expanded={historyOpen}
              aria-controls={`hg-history-panel-${dayIso}`}
              onClick={handleToggleHistory}
            >
              {historyOpen ? "Masquer l'évolution de la journée" : "Voir l'évolution de la journée"}
            </button>

            {historyOpen && (
              <div id={`hg-history-panel-${dayIso}`}>
                {historyLoading && <p className="hg-history-loading">Chargement…</p>}
                {!historyLoading && historyError && <p className="hg-error">{historyError}</p>}
                {!historyLoading && !historyError && historyPoints && (
                  <DayHistoryChart points={historyPoints} />
                )}
              </div>
            )}
          </div>
        )}

        {hasChanged && (
          <div className="hg-history-choice">
            <label className="hg-toggle-field">
              <span
                className={`hg-toggle${addToHistory ? " hg-toggle-on" : ""}`}
                aria-hidden="true"
              >
                <span className="hg-toggle-knob" />
              </span>
              <input
                type="checkbox"
                className="hg-toggle-input"
                checked={addToHistory}
                onChange={(event) => setAddToHistory(event.target.checked)}
              />
              <span>Ajouter ce changement à la courbe de la journée</span>
            </label>

            {addToHistory && (
              <label className="hg-field hg-field-reason">
                <span>Raison du changement (optionnel)</span>
                <textarea
                  rows={2}
                  value={reason}
                  maxLength={500}
                  placeholder="Ex : une bonne nouvelle en fin de journée…"
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            )}
          </div>
        )}

        <div className="hg-modal-actions">
          <button type="button" className="hg-ghost-button" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="hg-soft-button" onClick={onDelete}>
            Effacer
          </button>
          <button
            type="button"
            className="hg-primary-button hg-modal-save"
            onClick={() => onSave(score, note.trim(), addToHistory, reason.trim())}
          >
            Enregistrer
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Courbe d'évolution intra-journalière (étape 5 du plan "courbe d'évolution")
// ---------------------------------------------------------------------------

const HISTORY_CHART_WIDTH = 320;
const HISTORY_CHART_HEIGHT = 140;
const HISTORY_CHART_PADDING_X = 16;
const HISTORY_CHART_PADDING_Y = 16;

function formatHistoryTime(isoDateTime: string) {
  return new Date(isoDateTime).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Courbe SVG faite main des points de suivi d'une journée (heure en
 * abscisse, note de 0 à 10 en ordonnée) — le projet n'a aucune librairie de
 * graphique, cohérent avec le reste de l'UI Humograph qui n'en utilise pas
 * non plus. Un point sélectionné (clic, survol ou focus clavier) affiche sa
 * raison dans un encart texte sous le graphique plutôt qu'une vraie tooltip
 * flottante : plus simple à styler, et ça marche aussi bien au clavier et au
 * tactile qu'à la souris.
 *
 * `points` n'a pas besoin d'être pré-trié par l'appelant : le composant trie
 * lui-même par `recordedAt`, en défense (le serveur trie déjà côté
 * `getDayHistory`, mais mieux vaut ne pas en dépendre ici).
 */
function DayHistoryChart({ points }: { points: HistoryPoint[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const sorted = useMemo(
    () => [...points].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)),
    [points],
  );

  if (sorted.length === 0) {
    return <p className="hg-history-empty">Pas encore de suivi pour cette journée.</p>;
  }

  const plotWidth = HISTORY_CHART_WIDTH - HISTORY_CHART_PADDING_X * 2;
  const plotHeight = HISTORY_CHART_HEIGHT - HISTORY_CHART_PADDING_Y * 2;

  const first = new Date(sorted[0].recordedAt).getTime();
  const last = new Date(sorted[sorted.length - 1].recordedAt).getTime();
  // `Math.max(…, 1)` : évite une division par zéro quand il n'y a qu'un seul
  // point (ou plusieurs points à la même milliseconde, en théorie possible).
  const span = Math.max(last - first, 1);

  const coords = sorted.map((point, index) => {
    const t = new Date(point.recordedAt).getTime();
    const x =
      sorted.length === 1
        ? HISTORY_CHART_WIDTH / 2
        : HISTORY_CHART_PADDING_X + ((t - first) / span) * plotWidth;
    const y = HISTORY_CHART_PADDING_Y + (1 - point.score / 10) * plotHeight;
    return { x, y, point, index };
  });

  const linePoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const selected = selectedIndex !== null ? sorted[selectedIndex] : null;

  return (
    <div className="hg-history-chart">
      <svg
        viewBox={`0 0 ${HISTORY_CHART_WIDTH} ${HISTORY_CHART_HEIGHT}`}
        role="img"
        aria-label="Évolution de la note au fil de la journée"
      >
        {/* Repères horizontaux (0, 2.5, 5, 7.5, 10) : juste une échelle
            visuelle discrète, pas de graduation chiffrée pour ne pas
            surcharger un si petit graphique. */}
        {[0, 2.5, 5, 7.5, 10].map((mark) => {
          const y = HISTORY_CHART_PADDING_Y + (1 - mark / 10) * plotHeight;
          return (
            <line
              key={mark}
              x1={HISTORY_CHART_PADDING_X}
              x2={HISTORY_CHART_WIDTH - HISTORY_CHART_PADDING_X}
              y1={y}
              y2={y}
              className="hg-history-gridline"
            />
          );
        })}

        {coords.length > 1 && (
          <polyline points={linePoints} className="hg-history-line" fill="none" />
        )}

        {coords.map(({ x, y, point, index }) => (
          <circle
            key={point.recordedAt}
            cx={x}
            cy={y}
            r={selectedIndex === index ? 6 : 4}
            fill={tierFor(point.score).color}
            className="hg-history-point"
            tabIndex={0}
            role="button"
            aria-label={`${formatHistoryTime(point.recordedAt)} — note ${point.score.toFixed(1)}`}
            aria-pressed={selectedIndex === index}
            onClick={() => setSelectedIndex(index)}
            onFocus={() => setSelectedIndex(index)}
            onMouseEnter={() => setSelectedIndex(index)}
            onKeyDown={(event) => {
              // `role="button"` sur un <circle> n'a pas d'activation clavier
              // native : le focus seul (`onFocus`) suffit déjà pour Tab, mais
              // on gère aussi Entrée/Espace pour rester correct vis-à-vis de
              // la sémantique ARIA du rôle (étape 8 — accessibilité).
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setSelectedIndex(index);
              }
            }}
          />
        ))}
      </svg>

      <div className="hg-history-detail">
        {selected ? (
          <>
            <span className="hg-history-detail-time">{formatHistoryTime(selected.recordedAt)}</span>
            <span className="hg-history-detail-score" style={{ color: tierFor(selected.score).color }}>
              {selected.score.toFixed(1)}
            </span>
            <span className="hg-history-detail-reason">
              {selected.reason || "Aucune raison précisée."}
            </span>
          </>
        ) : (
          <span className="hg-history-detail-hint">Survole ou touche un point pour voir la raison.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Courbe d'évolution annuelle (étape 2 du plan "courbe annuelle")
// ---------------------------------------------------------------------------

const YEAR_CHART_WIDTH = 900;
const YEAR_CHART_HEIGHT = 300;
const YEAR_CHART_PADDING_X = 36;
const YEAR_CHART_PADDING_TOP = 20;
// Un peu plus de marge en bas que les autres côtés : c'est là que vivent les
// labels de mois (Jan → Déc), qui n'existent pas dans `DayHistoryChart`.
const YEAR_CHART_PADDING_BOTTOM = 34;

// Espace horizontal minimal (en px, cf. `chartWidth` dans `YearChart`) qu'on
// veut garantir entre deux jours notés consécutifs, pour que des notes
// resserrées sur quelques semaines (début d'utilisation, toutes les notes du
// même mois...) ne se chevauchent pas visuellement en un amas illisible.
// `YEAR_CHART_WIDTH` reste la largeur plancher, utilisée telle quelle quand
// les notes sont déjà réparties sur l'année. `YEAR_CHART_MAX_WIDTH` évite un
// graphique démesurément large dans le pire des cas (année remplie jour après
// jour sans aucun trou).
const YEAR_CHART_MIN_DAY_GAP_PX = 10;
const YEAR_CHART_MAX_WIDTH = 4200;

/**
 * Entrée minimale dont `YearChart` a besoin — un sur-ensemble compatible à la
 * fois avec `JournalEntry` (`note: string`) et `FriendJournalEntry`
 * (`note: ""`), sans avoir besoin d'un `any` ni d'une union explicite des
 * deux types. Pour l'étape 4 (brancher côté ami) : `Record<string,
 * FriendJournalEntry>` se passe déjà tel quel en `entries` grâce à ça — à
 * vérifier en pratique à ce moment-là, mais rien ne devrait avoir besoin de
 * changer ici.
 */
interface YearChartEntry {
  score: number;
  note?: string;
}

interface YearChartPoint {
  key: string;
  monthIndex: number;
  day: number;
  /** Rang du jour dans l'année, 1 = 1er janvier — sert uniquement à placer
   * les points sur l'axe X et à détecter les jours consécutifs. */
  dayOfYear: number;
  score: number;
  note: string;
}

/**
 * Transforme `entries` (clé "MM-JJ" → note) en liste de points triés
 * chronologiquement, avec leur rang dans l'année. Fonction pure, séparée du
 * composant pour rester testable indépendamment du rendu SVG/React.
 */
function buildYearChartPoints(
  entries: Record<string, YearChartEntry>,
  monthLengths: number[],
): YearChartPoint[] {
  const monthStarts: number[] = [];
  let cumulative = 0;
  for (const length of monthLengths) {
    monthStarts.push(cumulative);
    cumulative += length;
  }

  const points: YearChartPoint[] = [];
  for (const [key, entry] of Object.entries(entries)) {
    const [mm, dd] = key.split("-").map(Number);
    const monthIndex = mm - 1;
    // Défense : une clé malformée ou hors de l'année affichée (ne devrait
    // pas arriver avec les données du serveur) est simplement ignorée
    // plutôt que de faire planter le graphique.
    if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) continue;
    if (!Number.isInteger(dd) || dd < 1 || dd > monthLengths[monthIndex]) continue;

    points.push({
      key,
      monthIndex,
      day: dd,
      dayOfYear: monthStarts[monthIndex] + dd,
      score: entry.score,
      note: entry.note ?? "",
    });
  }

  return points.sort((a, b) => a.dayOfYear - b.dayOfYear);
}

/**
 * Courbe SVG faite main de l'évolution de la note sur une année complète —
 * même esprit que `DayHistoryChart` (pas de librairie de graphique, encart
 * de détail sous le SVG plutôt qu'une tooltip flottante), mais à l'échelle
 * de l'année plutôt que d'une journée.
 *
 * Comportement des "trous" (décision explicite, cf. étape 2 du plan) : les
 * jours non notés ne sont jamais reliés par une ligne inventée. Deux points
 * ne sont reliés par un segment que s'ils correspondent à deux jours
 * *consécutifs* du calendrier (`dayOfYear` qui se suit) ; dès qu'au moins un
 * jour manque entre deux jours notés, aucun segment n'est dessiné entre eux
 * — la courbe présente alors un vrai trou visuel, plutôt qu'un pont qui
 * laisserait croire à une évolution lissée sur la période manquante.
 *
 * Couleur : chaque point reprend `tierFor(score).color`, comme la grille et
 * la légende. Un segment relie deux points de notes potentiellement
 * différentes ; il est coloré avec `tierFor` de la *moyenne* des deux notes,
 * pour refléter une transition plutôt que de figer arbitrairement la couleur
 * d'un des deux bords.
 */
function YearChart({
  year,
  monthLengths,
  entries,
  onPointActivate,
}: {
  year: number;
  monthLengths: number[];
  entries: Record<string, YearChartEntry>;
  /**
   * Optionnel, non utilisé à cette étape (le composant est validé isolément,
   * cf. plan étape 2) : prévu pour l'étape 3, où un clic sur un point devra
   * probablement ouvrir la même modale que le clic sur une case de la grille
   * (`RatingDialog` côté journal perso). Câblé dès maintenant pour éviter de
   * retoucher `YearChart` à l'étape 3 — un simple `onClick` suffira côté
   * appelant.
   */
  onPointActivate?: (monthIndex: number, day: number) => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const totalDays = useMemo(() => monthLengths.reduce((sum, length) => sum + length, 0), [monthLengths]);

  const points = useMemo(() => buildYearChartPoints(entries, monthLengths), [entries, monthLengths]);

  // Remis à zéro si l'année change et que le point sélectionné n'existe plus
  // (ex. bascule vers une année où ce jour n'est pas noté) : évite un encart
  // de détail qui resterait affiché pour un point qui n'est plus sur l'écran.
  useEffect(() => {
    if (selectedKey && !points.some((point) => point.key === selectedKey)) {
      setSelectedKey(null);
    }
  }, [points, selectedKey]);

  // Plus petit écart (en jours) entre deux notes consécutives une fois
  // triées : sert à détecter des notes resserrées (ex. un mois rempli
  // d'affilée) pour élargir le graphique en conséquence, cf. `chartWidth`.
  const minDayGap = useMemo(() => {
    if (points.length < 2) return null;
    let min = Infinity;
    for (let i = 1; i < points.length; i++) {
      const gap = points[i].dayOfYear - points[i - 1].dayOfYear;
      if (gap > 0 && gap < min) min = gap;
    }
    return Number.isFinite(min) ? min : null;
  }, [points]);

  const chartWidth = useMemo(() => {
    if (!minDayGap) return YEAR_CHART_WIDTH;
    const needed = (YEAR_CHART_MIN_DAY_GAP_PX * totalDays) / minDayGap + YEAR_CHART_PADDING_X * 2;
    return Math.min(YEAR_CHART_MAX_WIDTH, Math.max(YEAR_CHART_WIDTH, needed));
  }, [minDayGap, totalDays]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Quand `chartWidth` dépasse la largeur plancher (notes resserrées), le
  // graphique défile horizontalement (cf. `.hg-year-chart-scroll`) — on
  // recentre alors le défilement sur la période notée au lieu de laisser
  // l'utilisateur face à un janvier vide si ses notes sont plus loin dans
  // l'année.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || points.length === 0) return;
    const avgDayOfYear = points.reduce((sum, point) => sum + point.dayOfYear, 0) / points.length;
    const plotWidth = chartWidth - YEAR_CHART_PADDING_X * 2;
    const x = YEAR_CHART_PADDING_X + ((avgDayOfYear - 0.5) / totalDays) * plotWidth;
    el.scrollTo({ left: Math.max(0, x - el.clientWidth / 2), behavior: "auto" });
  }, [year, chartWidth, points, totalDays]);

  if (points.length === 0) {
    return <p className="hg-year-chart-empty">Aucune journée notée sur {year}.</p>;
  }

  const plotWidth = chartWidth - YEAR_CHART_PADDING_X * 2;
  const plotHeight = YEAR_CHART_HEIGHT - YEAR_CHART_PADDING_TOP - YEAR_CHART_PADDING_BOTTOM;

  // `daysElapsed` place un point au milieu de son "créneau" d'un jour plutôt
  // qu'à son bord gauche (d'où le -0.5) : le 1er janvier n'est ainsi pas collé
  // au bord gauche du graphique, et les labels de mois (calculés avec la même
  // fonction, cf. plus bas) restent bien centrés sur leur mois.
  const xForDaysElapsed = (daysElapsed: number) =>
    YEAR_CHART_PADDING_X + (daysElapsed / totalDays) * plotWidth;
  const xForDayOfYear = (dayOfYear: number) => xForDaysElapsed(dayOfYear - 0.5);
  const yForScore = (score: number) => YEAR_CHART_PADDING_TOP + (1 - score / 10) * plotHeight;

  const coords = points.map((point) => ({
    point,
    x: xForDayOfYear(point.dayOfYear),
    y: yForScore(point.score),
  }));

  const segments = coords.slice(1).flatMap((coord, index) => {
    const previous = coords[index];
    if (coord.point.dayOfYear - previous.point.dayOfYear !== 1) return [];
    return [
      {
        key: `${previous.point.key}--${coord.point.key}`,
        x1: previous.x,
        y1: previous.y,
        x2: coord.x,
        y2: coord.y,
        color: tierFor((previous.point.score + coord.point.score) / 2).color,
      },
    ];
  });

  let monthCumulative = 0;
  const monthTicks = monthLengths.map((length, monthIndex) => {
    const x = xForDaysElapsed(monthCumulative + length / 2);
    monthCumulative += length;
    return { monthIndex, x };
  });

  const selected = selectedKey ? points.find((point) => point.key === selectedKey) ?? null : null;

  return (
    <div className="hg-year-chart">
      {/*
        Étape 5 (finitions/responsive) : le SVG est en `viewBox`, donc son
        contenu — y compris le texte des labels de mois — rétrécit de façon
        proportionnelle à la largeur disponible, contrairement à du texte
        HTML classique. Sur un écran étroit (mobile, `.hg-shell` en colonne),
        la largeur de la zone principale peut descendre bien en dessous de
        `YEAR_CHART_WIDTH` et rendre les labels illisibles. Plutôt que de
        laisser le texte rétrécir à l'infini, on reprend exactement le
        pattern déjà utilisé pour `.hg-grid-wrap` : un contenu de taille
        minimale fixe (`min-width` sur le <svg>, calculée ici via
        `chartWidth` plutôt que la constante fixe — cf. plus haut) dans un
        conteneur qui défile horizontalement au besoin, pour rester lisible
        à toute taille d'écran *et* quand les notes sont resserrées dans le
        temps.
      */}
      <div className="hg-year-chart-scroll" ref={scrollRef}>
        <svg
          viewBox={`0 0 ${chartWidth} ${YEAR_CHART_HEIGHT}`}
          style={{ minWidth: `${chartWidth}px` }}
          role="img"
          aria-label={`Évolution de la note au fil de l'année ${year}`}
        >
          {[0, 2.5, 5, 7.5, 10].map((mark) => {
            const y = yForScore(mark);
            return (
              <line
                key={mark}
                x1={YEAR_CHART_PADDING_X}
                x2={chartWidth - YEAR_CHART_PADDING_X}
                y1={y}
                y2={y}
                className="hg-year-chart-gridline"
              />
            );
          })}

          {segments.map((segment) => (
            <line
              key={segment.key}
              x1={segment.x1}
              y1={segment.y1}
              x2={segment.x2}
              y2={segment.y2}
              stroke={segment.color}
              className="hg-year-chart-segment"
            />
          ))}

          {coords.map(({ point, x, y }) => (
            <circle
              key={point.key}
              cx={x}
              cy={y}
              r={selectedKey === point.key ? 6 : 4}
              fill={tierFor(point.score).color}
              className="hg-year-chart-point"
              tabIndex={0}
              role="button"
              aria-label={`${point.day} ${MONTHS_FULL[point.monthIndex]} — note ${point.score.toFixed(1)}`}
              aria-pressed={selectedKey === point.key}
              onClick={() => {
                setSelectedKey(point.key);
                onPointActivate?.(point.monthIndex, point.day);
              }}
              onFocus={() => setSelectedKey(point.key)}
              onMouseEnter={() => setSelectedKey(point.key)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setSelectedKey(point.key);
                  onPointActivate?.(point.monthIndex, point.day);
                }
              }}
            />
          ))}

          {monthTicks.map(({ monthIndex, x }) => (
            <text
              key={monthIndex}
              x={x}
              y={YEAR_CHART_HEIGHT - YEAR_CHART_PADDING_BOTTOM + 20}
              textAnchor="middle"
              className="hg-year-chart-month-label"
            >
              {MONTHS[monthIndex]}
            </text>
          ))}
        </svg>
      </div>

      <div className="hg-year-chart-detail">
        {selected ? (
          <>
            <span className="hg-year-chart-detail-date">
              {selected.day} {MONTHS_FULL[selected.monthIndex]} {year}
            </span>
            <span className="hg-year-chart-detail-score" style={{ color: tierFor(selected.score).color }}>
              {selected.score.toFixed(1)}
            </span>
            {selected.note && <span className="hg-year-chart-detail-note">{selected.note}</span>}
          </>
        ) : (
          <span className="hg-year-chart-detail-hint">Survole ou touche un point pour voir le détail.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Amis — recherche, demandes reçues/envoyées (étape 6 du plan)
// ---------------------------------------------------------------------------

/**
 * Debounce + garde anti-course : si l'utilisateur retape avant la fin d'une
 * recherche précédente, la réponse la plus ancienne est ignorée (via le
 * flag `cancelled` posé par le nettoyage de l'effet précédent). Moins de 2
 * caractères → pas d'appel réseau du tout, cohérent avec la règle déjà
 * appliquée côté serveur.
 */
function useDebouncedUserSearch(query: string) {
  const [results, setResults] = useState<FriendUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setSearching(true);

    const timer = setTimeout(() => {
      searchUsers(trimmed)
        .then((payload) => {
          if (cancelled) return;
          setResults(payload.users);
          setError(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : "Recherche impossible.");
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return { results, searching, error };
}

function FriendRequestsPanel({
  onReceivedCountChange,
  onFriendsChanged,
}: {
  onReceivedCountChange: (count: number) => void;
  /** Appelé quand une amitié vient d'être créée (demande acceptée, dans un
   * sens ou dans l'autre), pour que la liste d'amis (étape 7) se rafraîchisse
   * sans avoir à changer d'onglet. */
  onFriendsChanged: () => void;
}) {
  const [query, setQuery] = useState("");
  const { results, searching, error: searchError } = useDebouncedUserSearch(query);

  const [received, setReceived] = useState<FriendRequest[]>([]);
  const [sent, setSent] = useState<FriendRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Pseudos avec une action en cours (empêche les double-clics pendant l'aller-retour réseau).
  const [busy, setBusy] = useState<Set<string>>(new Set());

  const reloadRequests = useCallback(async () => {
    setLoadingRequests(true);
    try {
      const payload = await fetchPendingRequests();
      setReceived(payload.received);
      setSent(payload.sent);
      setRequestsError(null);
      onReceivedCountChange(payload.received.length);
    } catch (err) {
      setRequestsError(err instanceof Error ? err.message : "Chargement impossible.");
    } finally {
      setLoadingRequests(false);
    }
  }, [onReceivedCountChange]);

  useEffect(() => {
    void reloadRequests();
  }, [reloadRequests]);

  function withBusy(username: string, run: () => Promise<void>) {
    setBusy((previous) => new Set(previous).add(username));
    run()
      .catch((err) => {
        setRequestsError(err instanceof Error ? err.message : "Une erreur est survenue.");
      })
      .finally(() => {
        setBusy((previous) => {
          const next = new Set(previous);
          next.delete(username);
          return next;
        });
      });
  }

  function handleSendRequest(target: FriendUser) {
    setNotice(null);
    setRequestsError(null);
    withBusy(target.username, async () => {
      const result = await sendFriendRequest(target.username);
      setNotice(
        result.status === "accepted"
          ? `Vous êtes maintenant ami·e avec ${result.friend.displayName}.`
          : `Demande envoyée à ${result.friend.displayName}.`,
      );
      setQuery("");
      await reloadRequests();
      if (result.status === "accepted") onFriendsChanged();
    });
  }

  function handleAccept(request: FriendRequest) {
    setNotice(null);
    withBusy(request.username, async () => {
      await respondToRequest(request.username, "accept");
      setNotice(`Vous êtes maintenant ami·e avec ${request.displayName}.`);
      await reloadRequests();
      onFriendsChanged();
    });
  }

  function handleDecline(request: FriendRequest) {
    setNotice(null);
    withBusy(request.username, async () => {
      await respondToRequest(request.username, "decline");
      await reloadRequests();
    });
  }

  function handleCancel(request: FriendRequest) {
    setNotice(null);
    withBusy(request.username, async () => {
      await cancelOrRemove(request.username, "sent-request");
      await reloadRequests();
    });
  }

  // Un pseudo trouvé par la recherche mais déjà présent dans une des deux
  // listes de demandes n'a pas besoin d'un bouton "Ajouter" actif.
  const pendingUsernames = useMemo(
    () => new Set([...received.map((r) => r.username), ...sent.map((r) => r.username)]),
    [received, sent],
  );

  return (
    <section className="hg-friends-manage">
      <h2 className="hg-friends-manage-title">Ajouter un ami</h2>

      <section className="hg-friends-search">
        <label className="hg-field">
          <span>Chercher un pseudo</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ex. mathilde"
            autoComplete="off"
          />
        </label>

        {searching && <p className="hg-friends-hint">Recherche…</p>}
        {searchError && <p className="hg-error">{searchError}</p>}

        {query.trim().length >= 2 && !searching && !searchError && results.length === 0 && (
          <p className="hg-friends-hint">Aucun pseudo ne correspond.</p>
        )}

        {results.length > 0 && (
          <ul className="hg-friends-list">
            {results.map((result) => {
              const alreadyPending = pendingUsernames.has(result.username);
              return (
                <li key={result.username} className="hg-friends-row">
                  <span className="hg-friends-name">{result.displayName}</span>
                  <button
                    type="button"
                    className="hg-soft-button"
                    disabled={alreadyPending || busy.has(result.username)}
                    onClick={() => handleSendRequest(result)}
                  >
                    {alreadyPending ? "Déjà en attente" : "Ajouter"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {notice && <p className="hg-notice">{notice}</p>}
      {requestsError && <p className="hg-error">{requestsError}</p>}

      <section className="hg-friends-requests">
        <h2 className="hg-friends-subhead">
          Demandes reçues
          {received.length > 0 && <span className="hg-badge">{received.length}</span>}
        </h2>
        {loadingRequests ? (
          <p className="hg-friends-hint">Chargement…</p>
        ) : received.length === 0 ? (
          <p className="hg-friends-hint">Aucune demande reçue pour l'instant.</p>
        ) : (
          <ul className="hg-friends-list">
            {received.map((request) => (
              <li key={request.username} className="hg-friends-row">
                <span className="hg-friends-name">{request.displayName}</span>
                <div className="hg-friends-actions">
                  <button
                    type="button"
                    className="hg-primary-button hg-friends-action-button"
                    disabled={busy.has(request.username)}
                    onClick={() => handleAccept(request)}
                  >
                    Accepter
                  </button>
                  <button
                    type="button"
                    className="hg-soft-button"
                    disabled={busy.has(request.username)}
                    onClick={() => handleDecline(request)}
                  >
                    Refuser
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hg-friends-requests">
        <h2 className="hg-friends-subhead">Demandes envoyées</h2>
        {loadingRequests ? (
          <p className="hg-friends-hint">Chargement…</p>
        ) : sent.length === 0 ? (
          <p className="hg-friends-hint">Aucune demande envoyée pour l'instant.</p>
        ) : (
          <ul className="hg-friends-list">
            {sent.map((request) => (
              <li key={request.username} className="hg-friends-row">
                <span className="hg-friends-name">{request.displayName}</span>
                <button
                  type="button"
                  className="hg-soft-button"
                  disabled={busy.has(request.username)}
                  onClick={() => handleCancel(request)}
                >
                  Annuler
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Amis — liste + vue détaillée du journal d'un ami (étape 7 du plan)
// ---------------------------------------------------------------------------

/**
 * Une carte par ami : dernière note (couleur `TIERS` + date relative),
 * moyenne, assiduité. Toute la carte est cliquable (ouvre la vue détaillée).
 */
function FriendCard({ friend, today, onSelect }: { friend: FriendActivity; today: Date; onSelect: () => void }) {
  const hasEntries = friend.lastEntry !== null;

  return (
    <button type="button" className="hg-friend-card" onClick={onSelect}>
      <span
        className="hg-friend-card-badge"
        style={{
          background: friend.lastEntry ? tierFor(friend.lastEntry.score).color : "var(--hg-empty)",
          color: friend.lastEntry ? "#fff" : "var(--hg-text-faint)",
        }}
      >
        {friend.lastEntry ? friend.lastEntry.score.toFixed(1) : "—"}
      </span>

      <span className="hg-friend-card-info">
        <span className="hg-friend-card-name">{friend.displayName}</span>
        <span className="hg-friend-card-meta">
          {friend.lastEntry ? `Dernière note ${formatRelative(friend.lastEntry.date, today)}` : "Pas encore de note"}
        </span>
      </span>

      <span className="hg-friend-card-stats">
        <span
          className="hg-friend-card-average"
          style={{ color: friend.averageAllTime === null ? "var(--hg-text-faint)" : tierFor(friend.averageAllTime).color }}
        >
          {friend.averageAllTime === null ? "—" : friend.averageAllTime.toFixed(1)}
        </span>
        <span className="hg-friend-card-count">
          {hasEntries
            ? `${friend.entriesCount} jour${friend.entriesCount > 1 ? "s" : ""} noté${friend.entriesCount > 1 ? "s" : ""} au total`
            : "Aucun jour noté"}
        </span>
      </span>
    </button>
  );
}

/**
 * Liste d'amis triée par activité la plus récente en premier. `refreshKey`
 * force un rechargement (nouvel ami accepté depuis le panneau en dessous)
 * sans que ce composant ait besoin de connaître ce panneau.
 *
 * Note sur l'assiduité : le plan suggérait un indicateur du type "17 jours
 * notés ce mois-ci", mais `GET /friends/activity` (étape 4) ne renvoie
 * volontairement qu'un total toutes années confondues (`entriesCount`), pas
 * de décompte par mois — ajouter ça aurait demandé soit une deuxième
 * agrégation SQL par ami, soit un appel par ami (le N+1 que l'étape 4
 * cherchait justement à éviter). Décision : afficher le total plutôt que
 * d'appeler `fetchFriendYear` pour chaque carte.
 */
function FriendsList({ onSelect, refreshKey }: { onSelect: (friend: FriendUser) => void; refreshKey: number }) {
  const today = useMemo(() => new Date(), []);
  const [friends, setFriends] = useState<FriendActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetchFriendsActivity()
      .then((payload) => {
        if (!cancelled) setFriends(payload.friends);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Chargement impossible.");
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const sorted = useMemo(() => {
    if (!friends) return [];
    return [...friends].sort((a, b) => {
      if (a.lastEntry && b.lastEntry) return b.lastEntry.date.localeCompare(a.lastEntry.date);
      if (a.lastEntry) return -1;
      if (b.lastEntry) return 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [friends]);

  return (
    <section className="hg-friends-list-section">
      <header className="hg-main-header">
        <h1>Amis</h1>
      </header>

      {error && <p className="hg-error">{error}</p>}

      {friends === null && !error ? (
        <p className="hg-friends-hint">Chargement…</p>
      ) : sorted.length === 0 ? (
        <p className="hg-friends-empty">Tu n'as pas encore d'amis, cherche un pseudo ci-dessous.</p>
      ) : (
        <ul className="hg-friend-cards">
          {sorted.map((friend) => (
            <li key={friend.username}>
              <FriendCard friend={friend} today={today} onSelect={() => onSelect(friend)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Note chiffrée d'un ami pour une journée : lecture seule, pas de texte, pas d'édition/suppression. */
function FriendDayDialog({
  year,
  target,
  entry,
  onClose,
}: {
  year: number;
  target: DialogTarget;
  entry: FriendJournalEntry;
  onClose: () => void;
}) {
  const tier = tierFor(entry.score);

  // Volontairement pas de lien "Voir l'évolution de la journée" ici,
  // contrairement à `RatingDialog` (étape 7 du plan "courbe d'évolution") :
  // l'historique intra-journalier d'un ami n'est accessible par aucune route
  // (voir le commentaire dans `server/src/routes/humograph.ts` au-dessus du
  // groupe de routes `/friends/*`, et celui au-dessus de `addHistoryPoint`
  // dans le store), donc rien à proposer ici — même logique que l'absence du
  // texte des notes, déjà vide dans `entry.note`.

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="hg-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="hg-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Note de cette journée"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="hg-modal-date">
          {target.day} {MONTHS_FULL[target.monthIndex]} {year}
        </p>
        <p className="hg-modal-score" style={{ color: tier.color }}>
          {entry.score.toFixed(1)}
        </p>
        <p className="hg-modal-tier">{tier.name}</p>

        <button type="button" className="hg-primary-button" onClick={onClose}>
          Fermer
        </button>
      </div>
    </div>
  );
}

/**
 * Vue affichée dans la colonne principale : la grille de cases habituelle
 * (`YearGrid`) ou une courbe de l'évolution de la note sur l'année.
 *
 * Étape 1 du plan "courbe d'évolution annuelle" : seul l'interrupteur existe
 * pour l'instant, la vraie courbe (`YearChart`) arrive à l'étape 2 — en
 * attendant, `"chart"` affiche un simple placeholder texte.
 */
type ViewMode = "grid" | "chart";

/**
 * Interrupteur "Journal / Courbe" : deux boutons dans un même conteneur
 * (pattern "segmented control"), le bouton actif repris en `--hg-accent`.
 * Volontairement discret (petite taille, pas de `hg-primary-button`) pour
 * rester cohérent avec le reste de la sidebar plutôt que d'attirer l'œil.
 */
function ViewModeToggle({
  value,
  onChange,
}: {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
}) {
  return (
    <div className="hg-view-toggle" role="group" aria-label="Mode d'affichage">
      <button
        type="button"
        className={value === "grid" ? "is-active" : undefined}
        aria-pressed={value === "grid"}
        onClick={() => onChange("grid")}
      >
        Journal
      </button>
      <button
        type="button"
        className={value === "chart" ? "is-active" : undefined}
        aria-pressed={value === "chart"}
        onClick={() => onChange("chart")}
      >
        Courbe
      </button>
    </div>
  );
}

/**
 * Journal complet d'un ami, en lecture seule : même grille que le journal
 * perso (`YearGrid` en mode `readOnly`), même sélecteur d'année, mêmes
 * paliers de couleur — seul le texte des notes n'existe jamais côté client
 * (le serveur le vide déjà, cf. `FriendJournalEntry`).
 */
function FriendJournalDetail({
  friend,
  onBack,
  onRemoved,
}: {
  friend: FriendUser;
  onBack: () => void;
  /** Appelé une fois le retrait confirmé côté serveur : fait revenir à la
   * liste (qui se rafraîchit via `friendsVersion`, cf. `FriendsPanel`). */
  onRemoved: () => void;
}) {
  const today = useMemo(() => new Date(), []);
  const [year, setYear] = useState(today.getFullYear());
  const [entries, setEntries] = useState<FriendYearEntries>({});
  const [firstEntryDate, setFirstEntryDate] = useState<string | null>(null);
  const [dialogTarget, setDialogTarget] = useState<DialogTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  // Initialisé depuis la préférence mémorisée (étape 5) plutôt que toujours
  // "grid" : si la personne a choisi "Courbe" sur son propre journal, elle
  // retrouve ce choix ici aussi (préférence partagée, cf. viewModePreference.ts).
  const [viewMode, setViewModeState] = useState<ViewMode>(getYearViewMode);
  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    setYearViewMode(mode);
  }, []);

  const reload = useCallback(
    async (targetYear: number) => {
      setLoading(true);
      try {
        const payload = await fetchFriendYear(friend.username, targetYear);
        setEntries(payload.entries);
        setFirstEntryDate(payload.firstEntryDate);
        setError(null);
      } catch (err) {
        // Message générique côté serveur (pseudo inconnu / plus ami / amitié
        // retirée entre-temps sont indiscernables, par design) : on vide la
        // grille pour ne pas laisser d'anciennes données à l'écran et on
        // affiche l'erreur à la place, avec un retour possible vers la liste.
        setEntries({});
        setFirstEntryDate(null);
        setError(err instanceof Error ? err.message : "Impossible d'accéder à ce journal.");
      } finally {
        setLoading(false);
      }
    },
    [friend.username],
  );

  useEffect(() => {
    void reload(year);
  }, [reload, year]);

  const monthLengths = useMemo(
    () => Array.from({ length: 12 }, (_, month) => daysInMonth(year, month)),
    [year],
  );

  const stats = useMemo(() => {
    const list = Object.entries(entries);
    const yearLength = daysInMonth(year, 1) === 29 ? 366 : 365;
    if (list.length === 0) {
      return { average: null, count: 0, yearLength, best: null, worst: null };
    }

    const average = list.reduce((sum, [, entry]) => sum + entry.score, 0) / list.length;
    const best = list.reduce((a, b) => (b[1].score > a[1].score ? b : a));
    const worst = list.reduce((a, b) => (b[1].score < a[1].score ? b : a));
    return { average, count: list.length, yearLength, best, worst };
  }, [entries, year]);

  const lockedBefore = firstEntryDate ? new Date(`${firstEntryDate}T00:00:00`) : null;
  const dialogEntry = dialogTarget ? entries[dayKey(dialogTarget.monthIndex, dialogTarget.day)] : undefined;

  async function handleRemove() {
    if (!window.confirm(`Retirer ${friend.displayName} de tes amis ?`)) return;
    setRemoveError(null);
    setRemoving(true);
    try {
      await cancelOrRemove(friend.username, "friend");
      onRemoved();
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : "Retrait impossible.");
      setRemoving(false);
    }
  }

  return (
    <div className="hg-shell">
      <aside className="hg-sidebar">
        <button type="button" className="hg-link hg-back-link" onClick={onBack}>
          ← Retour aux amis
        </button>

        <p className="hg-sidebar-kicker">Journal de {friend.displayName}</p>

        <div className="hg-year-nav">
          <button type="button" onClick={() => setYear((value) => value - 1)} aria-label="Année précédente">
            ‹
          </button>
          <span className="hg-year">{year}</span>
          <button type="button" onClick={() => setYear((value) => value + 1)} aria-label="Année suivante">
            ›
          </button>
        </div>

        <p
          className="hg-average"
          style={{ color: stats.average === null ? "#eeece6" : tierFor(stats.average).color }}
        >
          {stats.average === null ? "—" : stats.average.toFixed(1)}
        </p>
        <p className="hg-average-label">moyenne de l'année</p>

        <div className="hg-divider" />

        <dl className="hg-stats">
          <div>
            <dt>jours notés</dt>
            <dd>
              {stats.count} / {stats.yearLength}
            </dd>
          </div>
          <div>
            <dt>meilleur jour</dt>
            <dd>
              {stats.best ? (
                <>
                  <span className="hg-dot" style={{ background: tierFor(stats.best[1].score).color }} />
                  {formatShort(stats.best[0])} · {stats.best[1].score.toFixed(1)}
                </>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt>jour le plus dur</dt>
            <dd>
              {stats.worst ? (
                <>
                  <span className="hg-dot" style={{ background: tierFor(stats.worst[1].score).color }} />
                  {formatShort(stats.worst[0])} · {stats.worst[1].score.toFixed(1)}
                </>
              ) : (
                "—"
              )}
            </dd>
          </div>
        </dl>

        <ViewModeToggle value={viewMode} onChange={handleViewModeChange} />

        <div className="hg-sidebar-spacer" />

        {removeError && <p className="hg-error">{removeError}</p>}

        <div className="hg-sidebar-footer hg-sidebar-footer-end">
          <button type="button" className="hg-soft-button" disabled={removing} onClick={handleRemove}>
            {removing ? "Retrait…" : "Retirer cet ami"}
          </button>
        </div>
      </aside>

      <main className="hg-main">
        {error ? (
          <div className="hg-friend-detail-error">
            <p className="hg-error">{error}</p>
            <button type="button" className="hg-soft-button" onClick={onBack}>
              ← Retour aux amis
            </button>
          </div>
        ) : (
          <>
            <header className="hg-main-header">
              <h1>{friend.displayName} — vue annuelle</h1>
              <ul className="hg-legend">
                {TIERS.map((tier) => (
                  <li key={tier.name}>
                    <span className="hg-dot" style={{ background: tier.color }} />
                    {tier.name}
                  </li>
                ))}
              </ul>
            </header>

            {/*
              `key={viewMode}` force un remontage à chaque bascule
              grille/courbe : c'est ce qui relance l'animation
              `hg-year-view-fade-in` (cf. humograph.css) à chaque changement
              de vue plutôt qu'une seule fois au montage du composant
              (étape 5, "petite transition propre au changement de vue").
            */}
            <div key={viewMode} className="hg-year-view-fade">
              {viewMode === "grid" ? (
                <YearGrid
                  year={year}
                  monthLengths={monthLengths}
                  entries={entries}
                  lockedBefore={lockedBefore}
                  today={today}
                  loading={loading}
                  readOnly
                  onCellClick={(monthIndex, day) => setDialogTarget({ monthIndex, day })}
                />
              ) : (
                <div className={loading ? "hg-year-chart-wrap is-loading" : "hg-year-chart-wrap"}>
                  <YearChart
                    year={year}
                    monthLengths={monthLengths}
                    entries={entries}
                    onPointActivate={(monthIndex, day) => setDialogTarget({ monthIndex, day })}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {dialogTarget && dialogEntry && (
        <FriendDayDialog
          year={year}
          target={dialogTarget}
          entry={dialogEntry}
          onClose={() => setDialogTarget(null)}
        />
      )}
    </div>
  );
}

/**
 * Orchestrateur de l'onglet "Amis" : la liste (étape 7) au-dessus, le
 * panneau recherche/demandes (étape 6) en dessous — pas de sous-section
 * repliable : plus simple et plus sûr à livrer sans aperçu visuel en direct
 * pour trancher le rendu, cf. la note laissée en suspens à l'étape 6. Un clic
 * sur une carte bascule vers la vue détaillée du journal de cet ami.
 */
function FriendsPanel({ onReceivedCountChange }: { onReceivedCountChange: (count: number) => void }) {
  const [detailFriend, setDetailFriend] = useState<FriendUser | null>(null);
  const [friendsVersion, setFriendsVersion] = useState(0);

  if (detailFriend) {
    return (
      <FriendJournalDetail
        friend={detailFriend}
        onBack={() => setDetailFriend(null)}
        onRemoved={() => {
          setDetailFriend(null);
          setFriendsVersion((value) => value + 1);
        }}
      />
    );
  }

  return (
    <div className="hg-friends-shell">
      <FriendsList onSelect={setDetailFriend} refreshKey={friendsVersion} />
      <FriendRequestsPanel
        onReceivedCountChange={onReceivedCountChange}
        onFriendsChanged={() => setFriendsVersion((value) => value + 1)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grille annuelle — factorisée pour servir au journal perso (éditable) et à
// la vue en lecture seule du journal d'un ami (étape 7 du plan).
// ---------------------------------------------------------------------------

interface GridEntry {
  score: number;
  note?: string;
}

interface YearGridProps {
  year: number;
  monthLengths: number[];
  entries: Record<string, GridEntry>;
  lockedBefore: Date | null;
  today: Date;
  loading: boolean;
  onCellClick: (monthIndex: number, day: number) => void;
  /**
   * Mode ami : les jours non notés ne sont plus cliquables (rien à afficher,
   * pas d'édition possible) — seuls les jours déjà notés ouvrent le dialogue
   * de détail. En mode "own" (par défaut), toutes les cases restent
   * cliquables pour permettre d'ajouter une note.
   */
  readOnly?: boolean;
}

function YearGrid({
  year,
  monthLengths,
  entries,
  lockedBefore,
  today,
  loading,
  onCellClick,
  readOnly = false,
}: YearGridProps) {
  return (
    <div className={loading ? "hg-grid-wrap is-loading" : "hg-grid-wrap"}>
      <div className="hg-grid">
        <div className="hg-corner" />
        {MONTHS.map((month) => (
          <div key={month} className="hg-month-head">
            {month}
          </div>
        ))}

        {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
          <div className="hg-row" key={day} style={{ display: "contents" }}>
            <div className="hg-day-number">{day}</div>
            {MONTHS.map((month, monthIndex) => {
              if (day > monthLengths[monthIndex]) {
                return <div key={month} className="hg-cell hg-cell-void" />;
              }

              const key = dayKey(monthIndex, day);
              const entry = entries[key];
              const date = new Date(year, monthIndex, day);
              const locked = Boolean(lockedBefore && date < lockedBefore && !entry);
              const isToday =
                year === today.getFullYear() &&
                monthIndex === today.getMonth() &&
                day === today.getDate();

              if (locked) {
                return <div key={month} className="hg-cell hg-cell-locked" aria-hidden="true" />;
              }

              const classNames = ["hg-cell"];
              if (entry) classNames.push("hg-cell-rated");
              if (isToday) classNames.push("hg-cell-today");

              const label = `${day} ${MONTHS_FULL[monthIndex]}${
                entry ? ` — ${entry.score.toFixed(1)}` : " — non noté"
              }`;

              // Ami + jour non noté : rien à montrer ni à éditer, donc pas de
              // bouton (évite un clic qui n'ouvrirait rien d'utile).
              if (readOnly && !entry) {
                classNames.push("hg-cell-static");
                return <div key={month} className={classNames.join(" ")} aria-label={label} />;
              }

              return (
                <button
                  key={month}
                  type="button"
                  className={classNames.join(" ")}
                  style={entry ? { background: tierFor(entry.score).color } : undefined}
                  title={entry?.note || undefined}
                  aria-label={label}
                  onClick={() => onCellClick(monthIndex, day)}
                >
                  {entry && <span className="hg-cell-score">{entry.score.toFixed(1)}</span>}
                  {entry?.note && <span className="hg-note-dot" />}
                </button>
              );
            })}
          </div>
        ))}

        <div className="hg-average-row-label">Moy.</div>
        {MONTHS.map((month, monthIndex) => {
          const scores = Array.from(
            { length: monthLengths[monthIndex] },
            (_, index) => entries[dayKey(monthIndex, index + 1)]?.score,
          ).filter((score): score is number => typeof score === "number");

          if (scores.length === 0) {
            return (
              <div key={month} className="hg-month-average hg-month-average-empty">
                —
              </div>
            );
          }

          const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
          return (
            <div key={month} className="hg-month-average" style={{ color: tierFor(average).color }}>
              {average.toFixed(1)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vue principale
// ---------------------------------------------------------------------------

function JournalView() {
  const today = useMemo(() => new Date(), []);
  const [year, setYear] = useState(today.getFullYear());
  const [entries, setEntries] = useState<YearEntries>({});
  const [firstEntryDate, setFirstEntryDate] = useState<string | null>(null);
  const [dialogTarget, setDialogTarget] = useState<DialogTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  // Initialisé depuis la préférence mémorisée (étape 5, cf. FriendJournalDetail
  // plus haut pour le même mécanisme et sa justification).
  const [viewMode, setViewModeState] = useState<ViewMode>(getYearViewMode);
  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    setYearViewMode(mode);
  }, []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Simple compteur transmis à `RatingDialog` : incrémenté après chaque
  // sauvegarde réussie avec `addToHistory: true`, pour lui signaler de
  // rafraîchir la courbe qu'elle affiche (étape 6 du plan "courbe
  // d'évolution"). La donnée elle-même (points, chargement, erreur) reste
  // entièrement gérée dans la modale ; le parent n'a besoin de rien savoir
  // de plus que "quelque chose de nouveau a été ajouté".
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);

  const reload = useCallback(
    async (targetYear: number) => {
      setLoading(true);
      try {
        const payload = await fetchYear(targetYear);
        setEntries(payload.entries);
        setFirstEntryDate(payload.firstEntryDate);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Chargement impossible.");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void reload(year);
  }, [reload, year]);

  const monthLengths = useMemo(
    () => Array.from({ length: 12 }, (_, month) => daysInMonth(year, month)),
    [year],
  );

  const stats = useMemo(() => {
    const list = Object.entries(entries);
    const yearLength = daysInMonth(year, 1) === 29 ? 366 : 365;
    if (list.length === 0) {
      return { average: null, count: 0, yearLength, best: null, worst: null };
    }

    const average = list.reduce((sum, [, entry]) => sum + entry.score, 0) / list.length;
    const best = list.reduce((a, b) => (b[1].score > a[1].score ? b : a));
    const worst = list.reduce((a, b) => (b[1].score < a[1].score ? b : a));
    return { average, count: list.length, yearLength, best, worst };
  }, [entries, year]);

  /**
   * Avant la toute première journée notée, les cases sont "verrouillées" :
   * ces jours-là ne seront jamais renseignés, autant ne pas afficher un mur
   * de journées manquées.
   */
  const lockedBefore = firstEntryDate ? new Date(`${firstEntryDate}T00:00:00`) : null;

  async function handleSave(score: number, note: string, addToHistory: boolean, reason: string) {
    if (!dialogTarget) return;
    const key = dayKey(dialogTarget.monthIndex, dialogTarget.day);
    const savedTarget = dialogTarget;
    const previous = entries;

    // Mise à jour optimiste : la case se colore immédiatement, on revient en
    // arrière si le serveur refuse.
    setEntries({ ...entries, [key]: { score, note } });

    // Fermeture immédiate de la modale, comme avant — sauf quand on ajoute un
    // point au suivi : dans ce cas (étape 6 du plan), on la laisse ouverte
    // pour que la courbe se rafraîchisse sous les yeux de l'utilisateur,
    // plutôt que de le forcer à la rouvrir pour voir le résultat.
    if (!addToHistory) {
      setDialogTarget(null);
    }

    try {
      await saveEntry(
        isoDay(year, savedTarget.monthIndex, savedTarget.day),
        score,
        note,
        addToHistory,
        reason,
      );
      if (!firstEntryDate) await reload(year);
      if (addToHistory) {
        setHistoryRefreshToken((token) => token + 1);
      }
    } catch (err) {
      setEntries(previous);
      setError(err instanceof Error ? err.message : "Enregistrement impossible.");
      // La modale était restée ouverte pour ce chemin (`addToHistory`) : on
      // la ferme aussi en cas d'échec, pour que le message d'erreur
      // ci-dessus reste visible plutôt que caché derrière elle.
      if (addToHistory) {
        setDialogTarget(null);
      }
    }
  }

  async function handleDelete() {
    if (!dialogTarget) return;
    const key = dayKey(dialogTarget.monthIndex, dialogTarget.day);
    const previous = entries;
    const next = { ...entries };
    delete next[key];

    setEntries(next);
    setDialogTarget(null);

    try {
      await deleteEntry(isoDay(year, dialogTarget.monthIndex, dialogTarget.day));
    } catch (err) {
      setEntries(previous);
      setError(err instanceof Error ? err.message : "Suppression impossible.");
    }
  }

  async function handleImportFile(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      const result = await importData(parsed);
      setNotice(
        `${result.imported} journée(s) importée(s) sur ${result.found} trouvée(s) dans le fichier.`,
      );
      await reload(year);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import impossible.");
    }
  }

  const todayTarget =
    today.getFullYear() === year
      ? { monthIndex: today.getMonth(), day: today.getDate() }
      : { monthIndex: 0, day: 1 };

  const dialogEntry = dialogTarget
    ? entries[dayKey(dialogTarget.monthIndex, dialogTarget.day)]
    : undefined;

  return (
    <div className="hg-shell">
      <aside className="hg-sidebar">
        <p className="hg-sidebar-kicker">Journal de bord</p>

        <div className="hg-year-nav">
          <button type="button" onClick={() => setYear((value) => value - 1)} aria-label="Année précédente">
            ‹
          </button>
          <span className="hg-year">{year}</span>
          <button type="button" onClick={() => setYear((value) => value + 1)} aria-label="Année suivante">
            ›
          </button>
        </div>

        <p
          className="hg-average"
          style={{ color: stats.average === null ? "#eeece6" : tierFor(stats.average).color }}
        >
          {stats.average === null ? "—" : stats.average.toFixed(1)}
        </p>
        <p className="hg-average-label">moyenne de l'année</p>

        <div className="hg-divider" />

        <dl className="hg-stats">
          <div>
            <dt>jours notés</dt>
            <dd>
              {stats.count} / {stats.yearLength}
            </dd>
          </div>
          <div>
            <dt>meilleur jour</dt>
            <dd>
              {stats.best ? (
                <>
                  <span className="hg-dot" style={{ background: tierFor(stats.best[1].score).color }} />
                  {formatShort(stats.best[0])} · {stats.best[1].score.toFixed(1)}
                </>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt>jour le plus dur</dt>
            <dd>
              {stats.worst ? (
                <>
                  <span className="hg-dot" style={{ background: tierFor(stats.worst[1].score).color }} />
                  {formatShort(stats.worst[0])} · {stats.worst[1].score.toFixed(1)}
                </>
              ) : (
                "—"
              )}
            </dd>
          </div>
        </dl>

        <ViewModeToggle value={viewMode} onChange={handleViewModeChange} />

        <div className="hg-sidebar-spacer" />

        {notice && <p className="hg-notice">{notice}</p>}
        {error && <p className="hg-error">{error}</p>}

        <button
          type="button"
          className="hg-primary-button"
          onClick={() => {
            if (today.getFullYear() !== year) setYear(today.getFullYear());
            setDialogTarget(todayTarget);
          }}
        >
          + Noter aujourd'hui
        </button>

        <div className="hg-sidebar-footer">
          <button type="button" className="hg-link" onClick={() => fileInputRef.current?.click()}>
            Importer mon data.json
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleImportFile(file);
              event.target.value = "";
            }}
          />
        </div>
      </aside>

      <main className="hg-main">
        <header className="hg-main-header">
          <h1>Vue annuelle</h1>
          <ul className="hg-legend">
            {TIERS.map((tier) => (
              <li key={tier.name}>
                <span className="hg-dot" style={{ background: tier.color }} />
                {tier.name}
              </li>
            ))}
          </ul>
        </header>

        {/* Cf. FriendJournalDetail plus haut pour le rôle de `key={viewMode}`
            et de `.hg-year-view-fade` (transition au changement de vue,
            étape 5). */}
        <div key={viewMode} className="hg-year-view-fade">
          {viewMode === "grid" ? (
            <YearGrid
              year={year}
              monthLengths={monthLengths}
              entries={entries}
              lockedBefore={lockedBefore}
              today={today}
              loading={loading}
              onCellClick={(monthIndex, day) => setDialogTarget({ monthIndex, day })}
            />
          ) : (
            <div className={loading ? "hg-year-chart-wrap is-loading" : "hg-year-chart-wrap"}>
              <YearChart
                year={year}
                monthLengths={monthLengths}
                entries={entries}
                onPointActivate={(monthIndex, day) => setDialogTarget({ monthIndex, day })}
              />
            </div>
          )}
        </div>
      </main>

      {dialogTarget && (
        <RatingDialog
          year={year}
          target={dialogTarget}
          entry={dialogEntry}
          historyRefreshToken={historyRefreshToken}
          onClose={() => setDialogTarget(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function HumographPage() {
  const [user, setUser] = useState<HumographUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [view, setView] = useState<"journal" | "friends">("journal");
  const [receivedCount, setReceivedCount] = useState(0);

  useEffect(() => {
    fetchSession()
      .then((result) => setUser(result.user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    // La page a son propre fond sombre, indépendant du reste du site.
    document.body.classList.add("humograph-body");
    return () => document.body.classList.remove("humograph-body");
  }, []);

  // Charge le compteur de demandes reçues dès la connexion, indépendamment
  // de l'onglet actif : sinon le badge de l'onglet "Amis" resterait vide
  // tant qu'on n'a pas déjà ouvert cet onglet une première fois (FriendsPanel
  // ne serait pas encore monté), ce qui viderait le badge de son intérêt.
  // Échec silencieux ici : ce n'est qu'un indicateur, l'onglet Amis affiche
  // l'erreur explicitement s'il y en a une au moment d'y accéder.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetchPendingRequests()
      .then((payload) => {
        if (!cancelled) setReceivedCount(payload.received.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function handleLogout() {
    try {
      await logout();
    } finally {
      setUser(null);
    }
  }

  if (checking) return <div className="hg-boot" />;
  if (!user) return <AuthPanel onAuthenticated={setUser} />;

  return (
    <div className="hg-app">
      <nav className="hg-app-nav" aria-label="Navigation Humograph">
        <div className="hg-auth-tabs hg-app-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === "journal"}
            className={view === "journal" ? "hg-auth-tab is-active" : "hg-auth-tab"}
            onClick={() => setView("journal")}
          >
            Journal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "friends"}
            className={view === "friends" ? "hg-auth-tab is-active" : "hg-auth-tab"}
            onClick={() => setView("friends")}
          >
            Amis
            {receivedCount > 0 && <span className="hg-badge">{receivedCount}</span>}
          </button>
        </div>

        <span className="hg-account">
          {user.displayName}
          <button type="button" className="hg-link" onClick={handleLogout}>
            déconnexion
          </button>
        </span>
      </nav>

      {view === "journal" ? <JournalView /> : <FriendsPanel onReceivedCountChange={setReceivedCount} />}
    </div>
  );
}

export default HumographPage;
