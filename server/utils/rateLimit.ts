/**
 * Limiteur de débit très simple, en mémoire, par clé (typiquement une IP).
 *
 * Volontairement basique (pas de dépendance externe type `express-rate-limit`) :
 * ce projet tourne sur une seule instance serveur (pas de scaling horizontal),
 * donc un compteur en mémoire suffit. Si l'app venait à tourner sur plusieurs
 * instances un jour, il faudrait migrer vers un stockage partagé (Redis...).
 *
 * Utilisé pour protéger les routes ouvertes au public (sans compte, sans
 * mot de passe admin) contre le spam : contributions de questions, upload de
 * médias associé. Ne remplace pas une vraie protection anti-bot (voir
 * TurnstileService pour ça), mais borne le débit même sans captcha configuré.
 */

interface Bucket {
  hits: number[];
}

const buckets = new Map<string, Bucket>();

// Purge périodique pour ne pas accumuler indéfiniment des entrées mortes en
// mémoire (une IP qui ne revient jamais reste sinon dans la Map pour
// toujours). Pas critique pour la mémoire vu le volume attendu, mais propre.
const ONE_HOUR_MS = 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 30 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    bucket.hits = bucket.hits.filter((t) => now - t < ONE_HOUR_MS);
    if (bucket.hits.length === 0) buckets.delete(key);
  }
}, CLEANUP_INTERVAL_MS).unref();

/**
 * Retourne `true` si l'appel est autorisé (et l'enregistre), `false` si la
 * limite est déjà atteinte pour cette clé sur la fenêtre glissante donnée.
 */
export function checkRateLimit(key: string, maxHits: number, windowMs: number): boolean {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { hits: [] };
    buckets.set(key, bucket);
  }

  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= maxHits) {
    return false;
  }

  bucket.hits.push(now);
  return true;
}

/**
 * Extrait une IP "raisonnable" de la requête pour servir de clé de limitation.
 * Render (comme la plupart des PaaS) place le service derrière un proxy : la
 * vraie IP du visiteur est dans `X-Forwarded-For` (premier élément de la
 * liste), `req.socket.remoteAddress` ne renverrait que l'IP du proxy interne.
 */
export function getClientIp(request: { headers: Record<string, unknown>; socket: { remoteAddress?: string } }): string {
  const forwarded = request.headers["x-forwarded-for"];
  const forwardedValue = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof forwardedValue === "string" && forwardedValue.trim()) {
    return forwardedValue.split(",")[0].trim();
  }
  return request.socket.remoteAddress ?? "unknown";
}
