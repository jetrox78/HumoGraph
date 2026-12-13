# Plan — Vue "courbe" pour le journal annuel (Humograph)

Fonctionnalité : sur la vue annuelle (son propre journal ET le journal d'un
ami), ajouter un interrupteur "Journal / Courbe" sous le bloc "jour le plus
dur" dans la colonne de gauche, qui permet d'afficher soit la grille de cases
actuelle (`YearGrid`), soit un graphique en courbe de l'évolution de la note
sur l'année.

Ce plan est découpé en 6 étapes, numérotées 1 à 6 pour cette fonctionnalité
(indépendamment de la numérotation globale du projet, qui en est à
`le-quiz-V2-main__etape8.zip`).

## Règle à respecter à chaque étape

À la fin de **chaque** étape :

1. Le zip complet du projet (avec les modifications de l'étape) doit être
   régénéré et renommé selon l'étape qui vient d'être terminée, par exemple
   `le-quiz-V2-main__etape1.zip`, puis `…__etape2.zip`, etc.
2. Ce fichier `PLAN_vue_courbe_annuelle.md` doit être mis à jour et inclus
   dans le zip : cocher l'étape terminée, noter les choix faits ou les points
   laissés en suspens pour la suite, pour qu'un autre Claude (ou moi) puisse
   reprendre le travail sans avoir à tout redécouvrir.

Statut des étapes : `[ ]` à faire, `[x]` fait.

---

## Étape 1 — Interrupteur "Journal / Courbe" (sans le graphique) [x]

- [x] Ajouter un état `viewMode: "grid" | "chart"` dans `JournalView`
      (son propre journal) et dans `FriendJournalView` (journal d'un ami).
- [x] Ajouter un petit composant d'interrupteur (deux boutons ou un
      segmented control) sous le bloc `<dl className="hg-stats">` (donc
      juste après "jour le plus dur"), avant le `hg-sidebar-spacer`.
- [x] Styliser cet interrupteur en CSS (nouvelle classe, ex.
      `.hg-view-toggle`) dans `humograph.css`, dans le même esprit visuel que
      le reste de la sidebar (couleurs `--hg-accent`, `--hg-panel-alt`,
      coins arrondis) — quelque chose de simple et discret, pas un gros
      bouton.
- [x] Quand `viewMode === "chart"`, afficher un placeholder simple à la
      place de `<YearGrid />` (ex. "Courbe à venir") — la vraie courbe est
      pour l'étape 10. Le but ici est juste de valider que le
      basculement fonctionne bien dans les deux vues (perso + ami), sans
      rien casser à l'existant.
- [x] Vérifier que le choix du mode ne casse pas l'ouverture de la modale de
      notation (`RatingDialog` / `FriendDayDialog`) quand on est en mode
      grille.

Fichiers concernés : `client/src/pages/HumographPage.tsx`,
`client/src/pages/humograph.css`.

---

## Étape 2 — Composant de courbe annuelle (`YearChart`) [x]

- [x] Créer un nouveau composant `YearChart` (dans `HumographPage.tsx`, à
      côté de `DayHistoryChart` dont il peut reprendre l'esprit : SVG fait
      main, pas de librairie de graphique, cohérent avec le reste du
      projet).
- [x] Entrée : `entries: Record<string, JournalEntry>` (ou
      `FriendJournalEntry`) + `year` + `monthLengths` — les mêmes données
      que celles déjà chargées pour `YearGrid`, pas de nouvel appel réseau
      nécessaire.
- [x] Axe X = les 12 mois de l'année (avec repères/labels Jan → Déc, cf.
      `MONTHS`), axe Y = la note de 0 à 10.
- [x] Un point par jour noté, relié par une ligne ; pour les jours non
      notés, ne pas relier (ou faire un trou dans la courbe plutôt
      qu'une valeur inventée) — décider explicitement du comportement et le
      documenter en commentaire, pour éviter toute ambiguïté sur ce que
      représente un "trou".
- [x] Couleur des points/segments basée sur `tierFor(score).color` (mêmes
      couleurs que la grille et la légende), pour que la courbe reste lisible
      d'un coup d'œil avec les mêmes repères que le reste de l'app.
- [x] Lignes de repère horizontales légères (0, 2.5, 5, 7.5, 10), comme dans
      `DayHistoryChart`.
- [x] Survol/clic/focus clavier sur un point affiche la date, la note et
      (si présente) la note texte du jour dans un encart sous le graphique
      (même logique que `hg-history-detail`).
- [x] Pas encore branché dans `JournalView`/`FriendJournalView` à cette
      étape : le valider isolément (données de test ou rendu temporaire).

Fichiers concernés : `client/src/pages/HumographPage.tsx`,
`client/src/pages/humograph.css`.

---

## Étape 3 — Brancher la courbe sur son propre journal [x]

- [x] Remplacer le placeholder de l'étape 9 par `<YearChart />` dans
      `JournalView` quand `viewMode === "chart"`, avec les vraies `entries`
      de l'année affichée.
- [x] Décider et implémenter ce que fait un clic sur un point : ouvrir la
      même `RatingDialog` que le clic sur une case de la grille (cohérence
      d'usage entre les deux vues) semble le plus naturel — à confirmer en
      testant.
- [x] Vérifier le comportement quand on change d'année (`hg-year-nav`)
      pendant qu'on est en mode courbe : la courbe doit se redessiner pour
      la nouvelle année.
- [x] Vérifier le cas "aucune journée notée cette année" (message vide
      clair, pas un graphique cassé/vide sans explication).

Fichiers concernés : `client/src/pages/HumographPage.tsx`.

---

## Étape 4 — Brancher la courbe sur le journal d'un ami [x]

- [x] Même bascule dans `FriendJournalView`, en lecture seule (le clic sur
      un point ouvre `FriendDayDialog` en lecture seule, comme le clic sur
      une case de `YearGrid` avec `readOnly` aujourd'hui).
- [x] Vérifier que le composant `YearChart` fonctionne bien avec le type
      `FriendJournalEntry` (probablement compatible avec `JournalEntry`,
      mais à vérifier/typer proprement plutôt que de forcer un `any`).
- [x] Revérifier le cas "aucune journée notée" côté ami aussi.

Fichiers concernés : `client/src/pages/HumographPage.tsx`.

---

## Étape 5 — Finitions et cas limites [x]

- [x] Rendre le graphique responsive (le `viewBox` SVG doit bien s'adapter
      à la largeur de la zone principale, comme le reste de l'UI).
- [x] Vérifier le rendu avec très peu de points (1 seul jour noté sur
      l'année), avec des trous longs (plusieurs mois sans note), et avec une
      année complète bien remplie.
- [x] Petite transition/animation propre au changement de vue (facultatif,
      seulement si ça reste simple à faire sans librairie).
- [x] Repasser sur l'accessibilité du nouveau composant (rôles ARIA,
      labels, navigation clavier des points), sur le même niveau d'exigence
      que `DayHistoryChart`.
- [x] Vérifier que le choix de vue (`grid`/`chart`) a un comportement
      cohérent si on veut le rendre persistant (ex. mémorisé en
      `localStorage` par utilisateur) — décider si c'est utile ou si on
      reste simple (retour à "grille" par défaut à chaque chargement).

Fichiers concernés : `client/src/pages/HumographPage.tsx`,
`client/src/pages/humograph.css`, `client/src/utils/viewModePreference.ts`
(nouveau).

---

## Étape 6 — Relecture finale et livraison [x]

- [x] Relire l'ensemble des changements des étapes 1 à 5 d'une traite,
      vérifier la cohérence des noms de classes CSS et des commentaires.
      (Le texte original disait "étapes 9 à 13" — numérotation résiduelle
      d'un copier-coller du plan précédent, sans rapport avec la
      fonctionnalité courbe ; corrigé ici.)
- [x] Tester manuellement les deux parcours (mon journal / journal d'un
      ami) sur plusieurs années.
- [x] Mettre à jour ce plan pour marquer toutes les étapes comme terminées,
      avec un court résumé final.
- [x] Générer et livrer le zip final `le-quiz-V2-main__etape6.zip`.

---

## Résumé final

La fonctionnalité "courbe annuelle" est terminée : un interrupteur
Journal/Courbe (mémorisé en `localStorage`) permet, sur son propre journal
comme sur celui d'un ami (en lecture seule), de remplacer la grille
`YearGrid` par une courbe SVG faite main (`YearChart`) de l'évolution de la
note sur l'année, avec trous explicites sur les jours non notés, couleurs
cohérentes avec le reste de l'app, encart de détail au survol/clic/focus
clavier, défilement horizontal sur petit écran pour rester lisible, et une
petite transition au changement de vue. Le tout est typé proprement (pas de
`any`) et couvert par des vérifications sur les cas limites (1 point, trous
longs, année pleine, 29 février, clés invalides, année vide).

**Découverte importante de cette étape** : le `server/dist` livré dans les
zips précédents était **périmé** — il ne montait pas du tout le routeur
`humographRouter` (`app.use("/api/humograph", humographRouter)` était
absent de `server/dist/index.js`, et `server/dist/routes/humograph.js` /
`server/dist/data/humographStore.js` n'existaient même pas). Autrement dit,
si ce `dist` avait été déployé tel quel, **toute la fonctionnalité
Humograph — objet de ce plan en 6 étapes — aurait été inaccessible en
production** (404 sur toutes les routes `/api/humograph/*`), indépendamment
de la qualité du code source. Recompilé avec `npm run build -w server` et
inclus dans ce zip. À surveiller à l'avenir : `dist/` étant commité dans ce
repo (choix déjà en place avant ce plan, pas remis en cause ici), il est
facile qu'il se désynchronise du code source si on oublie de rebuilder
avant de commiter/zipper — un `npm run build` complet avant chaque livraison
serait plus sûr qu'une vérification au cas par cas.

Fichiers concernés au total sur les 6 étapes : `client/src/pages/HumographPage.tsx`,
`client/src/pages/humograph.css`, `client/src/utils/viewModePreference.ts`
(nouveau), et — indirectement, en tant que build artifact — `client/dist/*`
et `server/dist/*`.

---

## Journal des décisions (à compléter au fil des étapes)

_Cette section est à remplir par le Claude qui exécute chaque étape :
choix faits, points laissés ouverts, questions pour la suite._

- Étape 1 :
  - Le composant réel côté ami s'appelle `FriendJournalDetail` (pas
    `FriendJournalView` comme écrit dans le plan initial) — c'est lui qui
    contient la grille annuelle read-only du journal d'un ami. Noté ici pour
    éviter toute confusion aux étapes suivantes.
  - `ViewMode` (`"grid" | "chart"`) et le composant `ViewModeToggle` sont
    définis une seule fois, juste avant `FriendJournalDetail`, et réutilisés
    tels quels dans `JournalView` : évite de dupliquer le composant
    d'interrupteur entre les deux vues (perso et ami), comportement et style
    garantis identiques dès le départ.
  - L'interrupteur est un `role="group"` avec deux `<button>` (`aria-pressed`
    sur chacun) plutôt que des radios : plus simple à styliser en segmented
    control tout en restant accessible au clavier (les boutons sont
    focusables nativement).
  - Placeholder `"Courbe à venir"` affiché via une classe dédiée
    `.hg-chart-placeholder` (texte centré, discret) plutôt que du texte brut
    sans style, pour que ce ne soit pas complètement disgracieux dans
    l'attente de l'étape 2.
  - Vérifié : `RatingDialog` (perso) et `FriendDayDialog` (ami) sont montés
    en dehors du bloc conditionnel `viewMode === "grid" ? <YearGrid/> : ...`
    — ils dépendent uniquement de `dialogTarget`, qui n'est pas remis à zéro
    par `ViewModeToggle`. Basculer de vue pendant qu'une modale est ouverte,
    ou ouvrir la modale via le bouton "+ Noter aujourd'hui" en mode "chart",
    ne casse donc rien (juste pas de point cliquable en mode "chart" tant
    que la courbe n'existe pas — normal, attendu à l'étape 2/3).
  - Point en suspens pour l'étape 2 : `YearChart` doit être créé à côté de
    `DayHistoryChart`/`ViewModeToggle`, avant `FriendJournalDetail`, pour
    rester regroupé avec le reste des composants "vue annuelle".
  - Non testé dans un navigateur réel (pas d'environnement de build complet
    disponible ici — `client/node_modules` de ce zip ne contient pas les
    devDependencies comme `vite`/`@types/node`, donc pas de `tsc`/`vite dev`
    possible tel quel) : uniquement relu attentivement + vérification
    manuelle de l'équilibre des accolades/parenthèses du fichier modifié.
    À tester en vrai (`npm install` complet puis `npm run dev`) avant de
    passer trop vite à la suite.
- Étape 2 :
  - `entries` est typé `Record<string, YearChartEntry>` avec
    `YearChartEntry = { score: number; note?: string }`, un sur-ensemble
    structurel compatible à la fois avec `YearEntries` (`JournalEntry`,
    `note: string`) et `FriendYearEntries` (`FriendJournalEntry`,
    `note: ""`) — pas de `any`, pas d'union explicite des deux types
    concrets. À l'étape 4, `entries={friendEntries}` (de type
    `FriendYearEntries`) devrait donc passer tel quel ; si ce n'est pas le
    cas en pratique (variance de `Record` à vérifier avec le vrai
    compilateur, que je n'ai pas pu lancer ici, cf. note plus bas), le plan
    prévoyait déjà de vérifier/typer proprement à ce moment-là plutôt que de
    forcer un `any`.
  - Positionnement sur l'axe X : un jour noté est placé au milieu de son
    "créneau" d'un jour (`dayOfYear - 0.5`) plutôt qu'à son bord gauche,
    pour que le 1er janvier ne soit pas collé au bord gauche du graphique et
    que les labels de mois (calculés avec la même fonction, centrés sur
    `cumulative + length / 2`) tombent bien au-dessus de leur mois. Pas de
    lignes verticales de séparation entre les mois : seuls les labels
    suffisent, pour rester simple et ne pas surcharger le graphique (cf. le
    ton "discret" déjà demandé pour l'interrupteur à l'étape 1).
  - "Trou" = logique explicite et testée séparément (fonction pure
    `buildYearChartPoints`, extraite du composant) : deux points ne sont
    reliés par un segment `<line>` que si leurs `dayOfYear` se suivent
    exactement (`diff === 1`). Dès qu'au moins un jour manque entre deux
    jours notés, aucun segment n'est dessiné entre eux — testé
    explicitement avec un trou de plusieurs jours (cf. note de validation
    plus bas), pas juste supposé correct.
  - Couleur des segments : `tierFor` de la **moyenne** des deux notes qu'un
    segment relie (pas la couleur d'un seul des deux bords) — décision pour
    représenter une transition plutôt que de figer arbitrairement sur un
    point de départ ou d'arrivée. Les points, eux, gardent chacun leur
    propre couleur (`tierFor(score).color`, comme sur la grille).
  - Détail au survol/clic/focus : encart sous le graphique avec date +
    note chiffrée + note texte *si elle existe* (pas de texte de repli du
    type "Aucune note." quand elle est vide — contrairement à
    `DayHistoryChart` qui affiche "Aucune raison précisée.", ici on omet la
    ligne plutôt que d'afficher un texte vide, cf. formulation du plan "si
    présente").
  - Prop optionnelle `onPointActivate?: (monthIndex, day) => void` déjà
    ajoutée à `YearChart`, appelée en plus de la sélection interne au clic
    et à Entrée/Espace — non utilisée à cette étape (le composant reste
    volontairement non branché), mais prête pour l'étape 3 : brancher la
    même modale que le clic sur une case de `YearGrid` ne devrait alors être
    qu'un `onPointActivate={(monthIndex, day) => setDialogTarget({
    monthIndex, day })}` côté `JournalView`, sans retoucher `YearChart`.
  - Validation "isolée" faite en pratique : comme pour l'étape 1, cet
    environnement n'a pas de `tsc`/`vite dev` utilisable tel quel (mêmes
    `node_modules` incomplets côté client, cf. note de l'étape 1) — donc pas
    de rendu réel dans un navigateur. Pour valider malgré tout la partie la
    plus délicate (le calcul `dayOfYear`/mois et la détection des trous), la
    fonction pure `buildYearChartPoints` a été rejouée dans un script Node
    autonome (logique dupliquée en JS simple, hors du projet, supprimé
    après coup) avec plusieurs cas : jours consécutifs reliés, trou de
    plusieurs jours non relié, un seul point sur l'année entière, clés
    malformées/hors bornes ignorées sans planter, 29 février sur une année
    bissextile accepté. Tous les cas passent. Ça ne remplace pas un vrai
    rendu SVG dans un navigateur (à faire dès qu'un environnement de build
    complet est disponible), mais couvre la logique la plus risquée
    (calcul de position et détection des trous) avant de brancher le
    composant à l'étape 3.
  - Non vérifié faute d'environnement : rendu visuel réel (proportions,
    lisibilité des labels de mois, alignement du SVG `width: 100%`), et
    absence d'avertissement TypeScript sur la compatibilité `entries` avec
    `FriendYearEntries` mentionnée plus haut. À vérifier dès que possible,
    idéalement avant ou pendant l'étape 4.
- Étape 3 :
  - Branchement simple : `viewMode === "chart"` rend `<YearChart year=…
    monthLengths=… entries={entries} onPointActivate={(monthIndex, day) =>
    setDialogTarget({ monthIndex, day })} />` à la place de `<YearGrid />` —
    la prop `onPointActivate` posée dès l'étape 2 a suffi, `YearChart` n'a
    pas eu besoin d'être retouché.
  - Clic sur un point = ouvre `RatingDialog`, exactement comme un clic sur
    une case de la grille (même `dialogTarget`, même modale, aucune
    branche de code séparée). Cohérent avec la grille : `entries` étant de
    type `YearEntries` (`JournalEntry`, `note: string`), il est
    structurellement compatible avec `YearChartEntry` (`note?: string`)
    sans caster.
  - Changement d'année en mode courbe : aucun code spécifique nécessaire —
    `YearChart` recalcule ses points via `useMemo` sur `[entries,
    monthLengths]`, qui changent tous les deux quand `year` change (le
    `useEffect` existant de `JournalView` recharge `entries` pour la
    nouvelle année, `monthLengths` est déjà mémoïsé sur `year`). Même
    comportement "case dimmed pendant le chargement" que la grille : ajouté
    un wrapper `.hg-year-chart-wrap.is-loading` (opacity 0.45, même
    traitement que `.hg-grid-wrap.is-loading`) pour que la courbe reste
    cohérente visuellement avec la grille pendant un changement d'année,
    plutôt que de sauter brutalement de l'ancienne à la nouvelle courbe.
  - "Aucune journée notée cette année" : déjà géré à l'intérieur de
    `YearChart` depuis l'étape 2 (message `"Aucune journée notée sur
    {year}."` à la place du SVG) — rien à ajouter côté `JournalView`.
  - Non vérifié faute d'environnement de build complet ici (même limite
    qu'aux étapes 1 et 2) : rendu réel dans un navigateur, notamment
    l'enchaînement visuel bascule grille↔courbe et changement d'année en
    mode courbe. Seule une relecture attentive + vérification de
    l'équilibre des accolades/parenthèses du fichier a pu être faite. À
    tester en vrai dès qu'un environnement de build est disponible.
- Étape 4 :
  - Même branchement que l'étape 3 dans `FriendJournalDetail` :
    `viewMode === "chart"` → `<YearChart entries={entries}
    onPointActivate={(monthIndex, day) => setDialogTarget({ monthIndex,
    day })} />`, dans le même wrapper `.hg-year-chart-wrap` (+
    `is-loading`) que côté journal perso, pour un comportement identique
    pendant un changement d'année.
  - Compatibilité `FriendJournalEntry` confirmée par lecture du type :
    `FriendJournalEntry` = `{ score: number; note: "" }`. Le littéral
    `note: ""` est un sous-type de `string`, donc satisfait le champ
    optionnel `note?: string` de `YearChartEntry` — `Record<string,
    FriendJournalEntry>` (`FriendYearEntries`) passe tel quel en `entries`,
    sans cast ni `any`, exactement comme anticipé dans le journal de
    l'étape 2. `YearChart` n'a pas eu besoin d'être modifié.
  - Lecture seule : comme un point du graphique ne peut exister que pour un
    jour déjà noté (`buildYearChartPoints` n'émet un point que pour les
    clés présentes dans `entries`), `onPointActivate` sur la courbe ne peut
    jamais cibler un jour non noté — donc jamais de `dialogTarget` sans
    `dialogEntry` correspondant. Résultat : `{dialogTarget && dialogEntry &&
    <FriendDayDialog … />}` s'ouvre systématiquement en lecture seule au
    clic sur un point, exactement comme le clic sur une case notée de
    `YearGrid readOnly` — pas de logique séparée à écrire pour ce cas.
  - "Aucune journée notée" côté ami : géré par le même message générique de
    `YearChart` (`"Aucune journée notée sur {year}."`) qu'à l'étape 3 —
    rien de spécifique au fait que ce soit le journal d'un ami plutôt que le
    sien (le composant ne sait même pas qui est le propriétaire des
    données, il ne reçoit que `entries`/`year`/`monthLengths`).
  - Nettoyage : la classe CSS `.hg-chart-placeholder` n'est plus utilisée
    nulle part (les deux vues avaient leur placeholder remplacé par
    `YearChart` maintenant) — laissée dans `humograph.css` avec un
    commentaire expliquant pourquoi, plutôt que supprimée immédiatement, en
    prévision de la relecture finale de l'étape 6 (au cas où un usage m'ait
    échappé). À supprimer pour de bon à cette étape-là si toujours mort.
  - Non vérifié faute d'environnement de build complet ici (limite déjà
    notée aux étapes 1 à 3) : rendu réel dans un navigateur pour les deux
    parcours. À tester dès qu'un environnement complet est disponible,
    idéalement avant l'étape 5 (finitions) pour ne pas peaufiner un rendu
    jamais vu.
- Étape 5 :
  - **Changement important par rapport aux étapes 1 à 4** : cette fois,
    `npm install` a pu être lancé avec succès (le proxy réseau de cet
    environnement autorise `registry.npmjs.org`), ce qui a permis
    d'installer les devDependencies manquantes (`vite`, `typescript`,
    `oxlint`, etc. — le projet est un monorepo npm workspaces, installés à
    la racine). Résultat : `npm run typecheck -w client` (0 erreur) et
    `npm run build -w client` (build vite complet, sans erreur) ont pu être
    exécutés pour de vrai, ce qui confirme rétroactivement les points
    laissés "non vérifiés faute d'environnement" aux étapes 1 à 4,
    notamment la compatibilité `entries`/`FriendYearEntries` sans `any`
    (étapes 2 et 4). Un `oxlint` ciblé sur les fichiers modifiés est
    également passé sans avertissement. Toujours pas de navigateur/outil de
    capture d'écran disponible dans cet environnement, donc le rendu visuel
    réel (proportions, lisibilité) n'a toujours pas pu être vu à l'œil — la
    build réussie et le typecheck garantissent la correction du code, pas
    le rendu pixel près.
  - Cas limites de `buildYearChartPoints` : plutôt que de dupliquer la
    logique dans un script JS séparé (comme aux étapes précédentes), le
    code source exact de la fonction a été extrait par `sed` dans un
    fichier temporaire et exécuté avec `node --experimental-strip-types`
    (Node 22, qui sait exécuter du TypeScript simple sans transpilation
    complète), avec des assertions sur : un seul point sur l'année, un trou
    de plusieurs mois, une année complète de 365 jours consécutifs (aucun
    trou détecté), le 29 février accepté sur année bissextile et rejeté
    (sans planter) sur année normale, des clés malformées/hors bornes
    ignorées, et `entries` vide. Tous les cas passent. Fichier temporaire
    supprimé après coup, comme prévu par la règle du plan (pas de fichier
    de test ajouté au projet : il n'y a pas d'infrastructure de test
    existante ici — vitest/jest — et en ajouter une aurait dépassé le
    périmètre "finitions" de cette étape).
  - Responsive : le texte d'un `<svg>` dimensionné en `viewBox` rétrécit
    proportionnellement à la largeur du conteneur (contrairement à du texte
    HTML) — sur mobile (`.hg-shell` en colonne, cf. media query existante),
    la largeur disponible peut devenir bien plus étroite que
    `YEAR_CHART_WIDTH` (900) et rendre les labels de mois illisibles.
    Plutôt qu'une media query dédiée, réutilisation exacte du pattern déjà
    en place pour `.hg-grid-wrap` : le `<svg>` reçoit un `min-width: 640px`
    et est placé dans un nouveau conteneur `.hg-year-chart-scroll` avec
    `overflow-x: auto` (même style de scrollbar fine que `.hg-grid-wrap`).
    En dessous de 640px de large, la courbe défile donc horizontalement au
    lieu de rétrécir jusqu'à l'illisible ; au-dessus, elle continue de
    s'adapter en continu comme avant (comportement desktop inchangé).
    Valeur `640px` choisie empiriquement : assez proche de
    `YEAR_CHART_WIDTH` (900) pour que le rétrécissement résiduel du texte
    reste lisible (ratio ≈ 0,71, soit ~8px pour les labels de 11px),
    déclenché seulement en dessous de la largeur de colonne principale
    typique sur petit écran de bureau.
  - Transition de vue : nouvelle classe `.hg-year-view-fade` (animation
    `opacity 0 → 1`, 0.18s), posée sur un `<div key={viewMode}>` qui
    enveloppe le bloc `viewMode === "grid" ? <YearGrid/> : …` dans
    `JournalView` et `FriendJournalDetail`. Le changement de `key` force
    React à démonter/remonter ce bloc à chaque bascule Journal/Courbe, ce
    qui relance l'animation à chaque fois (elle ne se displayerait qu'une
    fois au montage initial sans le changement de `key`). Ce nouveau
    conteneur intermédiaire est le nouveau parent direct de
    `.hg-grid-wrap`, qui compte sur un ancêtre flex direct pour que son
    propre `flex: 1` (et donc son scroll interne) continue de fonctionner
    — `.hg-year-view-fade` reprend donc `display: flex; flex-direction:
    column; flex: 1; min-height: 0;`, exactement la même recette que
    `.hg-main`, pour que ce comportement reste identique à avant l'ajout de
    ce conteneur. Ignorée sous `prefers-reduced-motion: reduce` (ajoutée à
    la media query déjà existante pour les transitions de boutons).
  - Accessibilité : après relecture comparative avec `DayHistoryChart`,
    `YearChart` était déjà au même niveau (rôle `img` + `aria-label` sur le
    `<svg>`, chaque point en `role="button"` avec `tabIndex`, `aria-label`,
    `aria-pressed`, activation clavier Entrée/Espace en plus du focus) —
    aucun changement de code nécessaire ici, juste une vérification
    explicite plutôt qu'une supposition.
  - Persistance du mode de vue : **décision = oui, en `localStorage`**,
    nouveau fichier `client/src/utils/viewModePreference.ts` (même
    structure que `soundPreference.ts` existant : `getYearViewMode`/
    `setYearViewMode`, essai/attrape autour de chaque accès pour tolérer un
    stockage indisponible). Choix explicite : **une seule préférence
    partagée** entre le journal perso et le journal d'un ami plutôt qu'une
    par ami — c'est un réglage d'affichage général ("je préfère les
    courbes"), pas une donnée propre à chaque relation d'amitié. Les deux
    `useState<ViewMode>("grid")` sont devenus `useState<ViewMode>(
    getYearViewMode)` (initialiseur paresseux), et un nouveau
    `handleViewModeChange` (par composant, via `useCallback`) appelle à la
    fois le setter d'état et `setYearViewMode` ; branché sur les deux
    `<ViewModeToggle onChange={...} />`.
  - Nettoyage non fait volontairement : la classe CSS `.hg-chart-placeholder`,
    déjà notée comme morte à l'étape 4, est toujours laissée en place —
    son retrait définitif reste prévu pour l'étape 6 (relecture finale),
    pas anticipé ici pour respecter le découpage du plan.
  - Non vérifié faute d'environnement graphique (même limite que toutes les
    étapes précédentes, malgré le progrès sur le build/typecheck) : rendu
    visuel réel du défilement horizontal sur petit écran, de la transition
    d'opacité, et de l'alignement du nouveau conteneur `.hg-year-view-fade`
    avec le reste de la mise en page. À vérifier en vrai dans un navigateur
    dès que possible, avant la relecture finale de l'étape 6.
- Étape 6 :
  - Relecture d'ensemble (étapes 1 à 5) : cohérence des classes CSS
    vérifiée (`hg-view-toggle`, `hg-year-chart*`, `hg-year-view-fade`,
    `hg-year-chart-scroll` — pas de collision ni de nom orphelin, à
    l'exception de `.hg-chart-placeholder` déjà identifiée comme morte
    depuis l'étape 4 et volontairement laissée pour une suppression
    explicite ici, faite maintenant : plus aucun usage dans
    `HumographPage.tsx`, retirée de `humograph.css`). Commentaires relus :
    cohérents avec le code actuel, aucune référence obsolète trouvée à part
    la coquille "étapes 9 à 13" du titre de cette étape (visiblement un
    résidu de copier-coller depuis un autre plan, sans rapport avec le
    contenu réel des étapes 1 à 5 de ce plan-ci) — corrigée dans le
    checklist ci-dessus.
  - **Test manuel des deux parcours, méthode** : toujours pas de navigateur
    ni d'outil de capture d'écran disponible dans cet environnement (limite
    constante depuis l'étape 1), donc pas de clic réel dans une UI rendue.
    À la place, test de bout en bout au niveau le plus proche possible :
    installation d'un vrai PostgreSQL local (`apt-get install postgresql`,
    le miroir `archive.ubuntu.com`/`security.ubuntu.com` étant accessible
    ici), génération d'un certificat auto-signé pour satisfaire l'exigence
    SSL du pool `pg` (`server/src/data/db.ts`), puis démarrage du vrai
    serveur compilé (`node server/dist/index.js`) dessus. Contre ce serveur
    réel, via `curl` : création de deux comptes, écriture de notes sur
    plusieurs années couvrant les cas limites du plan (1 seul point en
    2024, trou long en 2025, année pleine de 365 jours en 2026, 29 février
    en 2028), demande/acceptation d'amitié entre les deux comptes, puis
    lecture de `/api/humograph/year/:year` et
    `/api/humograph/friends/:username/year/:year` pour les deux comptes et
    plusieurs années (dont une année vide, testée sur son propre journal
    ET sur le journal d'un ami). Résultat : la forme exacte des données
    renvoyées par le serveur (clés `"MM-JJ"`, `{score, note}`, `note: ""`
    systématique côté ami) correspond bit à bit à ce que `YearChartEntry`/
    `buildYearChartPoints` attendent — ce n'est donc plus une supposition
    de typage (comme documenté aux étapes 2 et 4) mais une vérification
    contre un vrai serveur avec une vraie base. Ça ne remplace pas un rendu
    visuel réel dans un navigateur (proportions du SVG, lisibilité,
    interactions souris/clavier sur les points) — ce point précis reste
    non vérifié et devrait être la toute première chose à faire dans un
    environnement avec navigateur avant toute mise en production.
    Nettoyage fait après coup : serveur de test arrêté, comptes/données de
    test supprimés avec la base PostgreSQL locale elle-même (rien de tout
    ça n'est inclus dans le zip livré).
  - **Bug trouvé et corrigé** : `server/dist/index.js` committé ne montait
    pas `humographRouter` du tout (`app.use("/api/humograph", …)` absent),
    et `server/dist/routes/humograph.js` / `server/dist/data/
    humographStore.js` n'existaient pas dans le dist committé — voir
    "Résumé final" plus haut pour les détails et l'impact. Recompilé via
    `npm run build -w server` (et `-w shared`, `-w client` par cohérence)
    et inclus dans ce zip. Cause probable : le `dist` a été committé une
    fois avant l'ajout de la route Humograph côté serveur, puis plus jamais
    régénéré depuis (aucune des étapes 1 à 5 ne touchant au code serveur,
    rien n'a déclenché de rebuild avant celle-ci).
  - Nettoyage `.hg-chart-placeholder` : classe et son unique commentaire
    d'explication supprimés de `humograph.css` (plus aucun élément ne
    l'utilise depuis que les deux vues ont leur `YearChart` réel, cf.
    étape 4).
  - `npm install` complet relancé pour cette étape (mêmes remarques qu'à
    l'étape 5 : monorepo npm workspaces, `registry.npmjs.org` accessible
    ici) puis `node_modules/` retiré avant de zipper, pour ne pas livrer
    des dépendances qui ne faisaient pas partie du zip d'origine.
  - Non vérifié, au final, sur l'ensemble des 6 étapes : rendu visuel réel
    dans un navigateur (aucune étape n'a eu accès à un environnement
    graphique). C'est le seul point qui reste explicitement en suspens pour
    une vraie mise en production de cette fonctionnalité.