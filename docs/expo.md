# Expo ou natif (Swift / Kotlin) ? Analyse pour l'app FARMPROD

*Décembre 2026 — app sur Expo SDK 58, React Native 0.88, ~9 600 lignes de TypeScript (hors tests), 82 fichiers.*

## 1. En bref

**Recommandation : rester sur Expo, mais quitter Expo Go pour les tests** (build de développement et build
« preview » en mode release). Une réécriture native ne règle pas le vrai problème de fluidité, double le code à
maintenir, supprime la version Web et les mises à jour à distance, et coûterait plusieurs semaines de travail.

## 2. Un point important : « rester en Expo Go » n'est pas ce que l'on croit

Il faut distinguer trois choses :

| | Expo Go | Build de développement (dev client) | Build release (preview / production) |
|---|---|---|---|
| Ce que c'est | App générique d'Expo qui charge votre JS | Votre propre app, avec le menu de dev | Votre app finale, optimisée |
| JS | Mode développement (non minifié, vérifications en plus) | Mode développement | **Mode production, Hermes précompilé** |
| Modules natifs | Seulement ceux inclus dans Expo Go | Tous ceux du projet | Tous ceux du projet |
| Google Maps sur iOS | Non (Apple Maps) | Oui (clé dans `app.json`) | Oui |
| Fluidité | **La moins bonne** | Moyenne | **La meilleure** |

Le projet est déjà prêt pour les deux dernières colonnes : `eas.json` contient les profils `development`
(`developmentClient: true`), `preview` et `production`, et `expo-updates` est configuré.

**Conséquence :** ce que vous voyez aujourd'hui dans Expo Go (saccades, lenteurs) n'est pas la vitesse réelle de l'app.
En mode développement, React Native ajoute beaucoup de vérifications et le JS n'est pas optimisé. Avant toute décision,
il faut juger sur un build `preview`.

## 3. Option A — Rester sur Expo (recommandée)

### Ce que ça implique
- Garder le code actuel (expo-router, NativeWind, Reanimated 4, FlashList, TanStack Query).
- Tester sur un **build de développement** au quotidien (`eas build --profile development`, ou `npx expo run:ios` /
  `run:android` en local), et valider la fluidité sur un **build preview**.
- Corriger au cas par cas les points lents mesurés sur le build release.

### Les animations
Les animations de l'app passent déjà par **Reanimated** (worklets sur le thread UI) : zoom liste ↔ détail
(`useZoomTransition`), pellicules (`lib/filmstrip.ts`), vol des chips (`useChipFlight`), survol du parcours
(`useTourIntro`), marqueur actif. Elles ne dépendent pas du thread JS pendant qu'elles jouent : en release, elles sont
**très proches du natif**. Les saccades restantes viennent en général d'autre chose : rendu React au mauvais moment,
images rechargées (cas expo-image sur Android déjà corrigé), carte Google Maps, montage d'un gros écran pendant la
transition.

### Avantages
- Un seul code pour iOS, Android **et Web** (objectif du projet).
- Mises à jour à distance (EAS Update) sans repasser par les stores.
- Tout le travail déjà fait est conservé (correctifs Android, tests, design Penpot).
- Si un point précis reste lent, on peut écrire **un seul module natif** (Expo Modules API, Swift / Kotlin) pour ce
  point, ou utiliser `@expo/ui` (vrais composants SwiftUI / Jetpack Compose) — sans tout réécrire.

### Risques
- Faibles. Dépendance aux mises à jour des bibliothèques (Reanimated, gesture-handler, maps) à chaque SDK Expo.
- Certaines limites de Google Maps dans `react-native-maps` (marqueurs personnalisés sur Android).

## 4. Option B — Réécrire en natif (Swift + Kotlin)

### Ce que ça implique
Deux apps distinctes à écrire et à maintenir :
- **iOS** : Swift + SwiftUI, MapKit ou Google Maps SDK, `URLSession` pour Ghost, cache disque, animations SwiftUI
  (`matchedGeometryEffect` pour le zoom liste ↔ détail).
- **Android** : Kotlin + Jetpack Compose, Google Maps Compose, Retrofit / Ktor, Room ou DataStore, animations Compose
  (shared element transitions).
- **Web** : à refaire à part (ou abandonné). Les mises à jour à distance disparaissent : chaque correctif passe par
  TestFlight / Play Store.

### Volume de travail
~9 600 lignes de TypeScript à réécrire **deux fois**, avec un comportement identique au pixel (zoom, pellicules en
boucle, cascade du texte, fiche du parcours, parallax, galerie zoomable, mode sombre, hors ligne, taille de texte
système). Les écrans simples (About, Artists, listes) se portent vite ; les transitions (`useZoomTransition` 700 lignes,
`useWorkFilmstrip` ~490, `useTourFilmstrip` ~370, `MapModal` ~430) sont le gros du travail et du risque.

### Les animations seront-elles plus fluides ?
- **Par rapport à Expo Go : oui, nettement** — mais un build release Expo donne déjà presque le même gain.
- **Par rapport à un build release Expo : gain faible**, souvent invisible à l'œil (les deux tournent à 60 / 120 im/s
  quand les animations sont sur le thread UI). Le natif gagne surtout sur : démarrage de l'app un peu plus rapide,
  mémoire plus basse, taille de l'app plus petite, accès direct aux transitions système.
- Le natif peut aussi être **moins fluide** au début : les animations actuelles ont été réglées pendant des semaines,
  il faudra refaire ce réglage deux fois.

### Risques
1. **Durée** : plusieurs semaines de sessions, avec une période où l'app native fait moins que l'app actuelle.
2. **Double maintenance** : chaque nouvelle fonction (page artiste, design…) se code deux fois.
3. **Perte du Web** et des mises à jour à distance.
4. **Régressions** : comportements subtils déjà corrigés (Android back, cache images, taille de texte, liste masquée
   sous la modale…) à retrouver une deuxième fois.
5. **Boucle de test plus lente** : compiler Xcode / Gradle à chaque essai au lieu du rechargement à chaud.
6. **Compétences** : pour reprendre le code sans Claude, il faut lire Swift et Kotlin au lieu de TypeScript seul.

## 5. Claude peut-il faire les deux ?

**Option A** : oui, sans difficulté particulière ; c'est le travail déjà fait dans les sessions précédentes.

**Option B** : oui techniquement (Swift / SwiftUI et Kotlin / Compose sont bien connus, et le simulateur iOS et
l'émulateur / le Nokia Android sont accessibles pour tester). Mais c'est un **gros chantier** à découper en étapes
(un écran ou une transition par session), avec des tests visuels à chaque étape. Ce n'est pas une tâche « d'une
traite ».

### Quel modèle, quel niveau ?

| Travail | Modèle | Effort |
|---|---|---|
| Option A : passage au build de dev / preview, mesures de fluidité | Sonnet | moyen |
| Option A : corriger une saccade dont la cause est inconnue | Opus | élevé |
| Option A : écrire un module natif ciblé (si besoin) | Opus | élevé |
| Option B : architecture des deux apps (navigation, données, cache, thème) | Opus | élevé |
| Option B : écrans simples (About, Artists, listes, cartes) | Sonnet | moyen |
| Option B : transitions (zoom, pellicules, fiche du parcours, carte) | Opus | élevé / très élevé |
| Option B : port mécanique répétitif (types Ghost, utilitaires HTML) | Sonnet ou Haiku | faible |

## 6. Comparatif

| Critère | A — Expo (build release) | B — Natif Swift + Kotlin |
|---|---|---|
| Fluidité des animations | Très bonne | Excellente (gain faible vs A) |
| Démarrage, mémoire, taille | Bonne | Meilleure |
| Plateformes | iOS, Android, Web | iOS, Android (Web à part) |
| Code à maintenir | 1 | 2 (3 avec le Web) |
| Mises à jour sans store | Oui (EAS Update) | Non |
| Coût de mise en place | Quelques heures | Plusieurs semaines |
| Risque | Faible | Élevé |

## 7. Plan conseillé

1. Faire un **build preview** (Android d'abord, installable directement sur le Nokia ; iOS via un build interne)
   et comparer à Expo Go.
2. Passer les tests quotidiens sur un **build de développement** au lieu d'Expo Go.
3. Lister les animations encore saccadées **sur le build release** ; les corriger une par une (Opus si la cause est
   inconnue).
4. Seulement si une animation reste insatisfaisante après ça : un **module natif ciblé** pour ce point précis.
5. Réévaluer la réécriture native uniquement si l'app abandonne le Web et que les étapes 1 à 4 ne suffisent pas.
