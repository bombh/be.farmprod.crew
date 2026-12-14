# Bilan de la session « Android » (14-15 décembre 2026) et guide pour bien utiliser Claude

Le but est de réduire le temps d'attente entre deux prompts sans perdre en qualité.

---

## 1. En bref : ce qui m'a rendu lent

Le modèle (Opus) n'explique qu'une partie de l'attente. Sur cette session, le temps est surtout parti dans trois choses :

1. **Les tests sur le Nokia et le simulateur.** Chaque vérification recharge l'app dans Expo Go (20 à 30 s d'attente),
   puis demande des taps, des captures, des vidéos et leur découpage en images. Pour un bug visuel, c'est souvent la
   plus grosse part du temps, et un modèle plus rapide ne la réduit pas.
2. **Une session très longue.** Plus la conversation est longue, plus chaque réponse coûte à relire. Elle a même dû être
   résumée (compactée) en cours de route. Treize demandes différentes se sont enchaînées dans la même session.
3. **Les allers-retours courts.** « Yes, commit », puis « Push », puis « merge et push » : chacun relance le modèle
   et relit le contexte pour une commande de deux secondes.

Le choix du modèle compte, mais ces trois leviers comptent autant, voire plus.

---

## 2. Résumé des tâches du jour et des prompts

**Colonnes du tableau :**
- « Modèle idéal » : celui qui aurait suffi sans perte de qualité.
- **Opus** : diagnostic difficile, cause inconnue, plusieurs couches (natif, bibliothèques).
- **Sonnet** : changement clair et localisé, ou explication.
- **Haiku** : commande simple (git, renommage, petite modification mécanique).

| # | Votre prompt (résumé) | Ce qui a été fait | Difficulté réelle | Modèle idéal |
|---|---|---|---|---|
| 1 | « la pellicule marche très mal sur Android, les images flashent… dans works elles s'effacent » | Cause trouvée dans le code natif d'expo-image (rechargement à chaque redimensionnement, pas de cache mémoire), correctifs, en-tête Works affiché après chargement | Élevée : la cause n'était visible qu'en lisant le code Kotlin d'expo-image | **Opus** ✅ |
| 2 | « as-tu trouvé le Nokia 7.1… peux-tu l'utiliser » | Connexion adb, scripts de capture | Faible | Sonnet |
| 3 | « le pin s'efface quand il est sélectionné… l'agrandir, Android uniquement » | Pin plus grand et fixe sur Android | Moyenne (marqueur Google Maps) | Sonnet |
| 4 | « il doit être reconnecté » | – | – | – |
| 5 | « dans le bloc noir des tours, les km et la progression sont dans la barre native… remonte » | Marge de la barre de navigation Android | Faible | Sonnet |
| 6 | « Couper le zoom sur Android seulement dans works » | Fait, puis annulé par le n° 8 | Faible, mais travail jeté | Haiku / Sonnet |
| 7 | « retire le tag #import + date !!!! » | Les tags « # » de Ghost sont masqués (ils venaient des données, pas du code) | Faible | Sonnet |
| 8 | « même animation de transition entre la liste et le détail… comme sur iOS » | Zoom réactivé sur Android, fond de l'en-tête corrigé | Élevée | **Opus** ✅ |
| 9 | « légère saute sur le fond noir du titre quand les chevrons s'affichent » | Mesure au pixel sur vidéo : police système à 1,3 sur le Nokia, bandeaux à hauteur fixe | Moyenne à élevée | Opus (Sonnet si la cause avait été connue) |
| 10 | « si l'utilisateur met sa police plus grande… ne code rien, explique » | Explication, avantages et inconvénients | Faible (explication) | **Sonnet** |
| 11 | « ok fais le compromis et teste les deux extrêmes » | Plafond sur 32 textes, tests aux deux extrêmes sur iOS et Android | Moyenne, surtout mécanique | Sonnet + agents en parallèle (voir § 4) |
| 12 | « sur Android, quand on scrolle dans Works/detail, elle devient blanche… corrige sans faire planter le reste » | Longue recherche par élimination (une douzaine d'essais) : la liste dessinée sous la modale transparente bloquait l'affichage ; liste masquée pendant le détail | **Très élevée** | **Opus** ✅ |
| 13 | « Yes, commit » / « just push for the moment » | Commit, push | Triviale | Haiku (ou à inclure dans le prompt précédent) |
| 14 | « sur Android, le pin est affiché sous l'image ou en haut à gauche… comme sur iOS » | `moveOnMarkerPress={false}` (Google Maps recentrait la carte lui-même) | Moyenne | Sonnet aurait probablement suffi ; Opus reste un choix sûr |
| 15 | « continue » (après interruption), « It's reconnected » | Le Nokia s'était déconnecté | – | – |
| 16 | « Yes, commit » / « Push » | Commit, push | Triviale | Haiku |
| 17 | « retirer le bouton back en haut à gauche… vérifier le back natif d'Android… rien changer sur iOS » | Bouton masqué sur Android, le retour système ferme d'abord la fiche du parcours | Faible à moyenne | **Sonnet** |
| 18 | « Commit and push » / « merge AndroidBugs dans main et push » | Commit, push, fusion | Triviale | Haiku |
| 19 | Ce bilan | – | Faible | Sonnet |

**Bilan :** Opus était vraiment utile pour 4 demandes sur une quinzaine : n° 1, 8, 9 et 12. Ce sont aussi celles où
l'attente était la plus justifiée. Les autres demandes auraient tourné plus vite avec Sonnet, sans perte de qualité.

---

## 3. Choisir le modèle : règle simple

| Situation | Modèle |
|---|---|
| « Je ne sais pas pourquoi ça bug », bug natif, plusieurs essais à prévoir, architecture | **Opus** |
| Je sais ce que je veux et où (« masque ce bouton sur Android », « remonte ce bloc »), petite fonctionnalité, explication, revue de texte | **Sonnet** |
| Git (commit, push, merge), renommer, traduire, reformater, une recherche dans le code | **Haiku** |

À savoir :
- **Changer de modèle a un coût.** Le nouveau modèle doit relire toute la conversation, donc sa première réponse est plus
  lente. Ça ne vaut pas la peine pour un simple « push ». Changez plutôt en début de session, ou ouvrez une nouvelle
  session pour une nouvelle tâche.
- **Le mode rapide** (`/fast`) accélère l'écriture des réponses sur le même modèle quand celui-ci le permet. C'est utile
  pour les longues sessions de corrections simples.
- **Le niveau d'effort** de la session peut se baisser pour les tâches simples. Vous pouvez me demander de le changer,
  ainsi que le modèle de la session.
- **Les sous-agents** que je lance utilisent déjà Sonnet par défaut, comme vous l'avez demandé (voir la mémoire du projet).

---

## 4. Quand lancer des agents ou des sessions en parallèle

**Le point clé : il n'y a qu'un seul Nokia.** Deux agents qui touchent le même appareil en même temps se marchent
dessus. Le parallélisme est donc utile pour **écrire et analyser du code**, pas pour tester sur le téléphone.

Où le parallèle aurait aidé aujourd'hui :

- **N° 11 (plafond de la taille des textes).** Pendant que je modifiais les 32 textes, un agent aurait pu tester les
  extrêmes sur le **simulateur iOS** et un autre sur le **Nokia** : ce sont deux appareils différents, donc pas de conflit.
- **N° 14 et 17 (pin des parcours, bouton retour).** Ce sont deux tâches indépendantes, dans des fichiers différents.
  Dans un seul prompt (« fais A et B »), je les aurais traitées ensemble et testées en une seule passe sur le Nokia.
  C'est plus rapide que deux allers-retours.
- **N° 12 (page blanche).** Pendant la recherche par élimination, un agent aurait pu lire en parallèle le code de
  react-native-screens (modale transparente sur Android) pendant que je testais sur le téléphone.

Où **une autre session** aurait été mieux :
- **Une tâche sans lien avec la précédente** (par exemple ce bilan, ou le bouton retour après le pin) : une nouvelle
  session part d'un contexte court, donc elle répond plus vite. Gardez la même session seulement pour une suite directe.
- Je peux aussi vous proposer de lancer une tâche dans sa propre session (avec sa propre copie du projet, un
  « worktree ») pendant que l'on continue ici.

---

## 5. Mieux écrire les prompts

### Ce que vous faites déjà bien
- Vous précisez la plateforme et ce qui ne doit pas bouger : « Android uniquement », « ne rien changer sur iOS »,
  « sans faire planter le reste ». C'est exactement ce qu'il faut.
- Vous décrivez ce que vous voyez (« parfois en dessous de l'image, parfois en haut à gauche ») plutôt qu'une solution.
- « Ne code rien, explique-moi » : parfait pour séparer réflexion et action.

### Ce qui ferait gagner du temps

1. **Joindre une capture d'écran ou une courte vidéo** pour un bug visuel. Je dois sinon reproduire le bug moi-même
   sur le Nokia, ce qui est souvent l'étape la plus longue.
   > « Sur Android, Works/detail, après avoir scrollé 2 écrans, la page est blanche (capture jointe). »

2. **Dire le niveau de vérification voulu.**
   - « Corrige, je teste moi-même » : le plus rapide, pour les changements simples.
   - « Corrige et vérifie sur le Nokia » : plus lent, plus sûr.
   - « Vérifie aussi iOS » : seulement si nécessaire.

3. **Donner l'accord pour la suite dès le départ**, pour éviter les tours « Yes, commit » puis « Push » :
   > « Corrige le pin sur Android. Si c'est vérifié sur le Nokia, commite et pousse sur AndroidBugs. »

4. **Regrouper les demandes indépendantes** dans un seul prompt, numérotées :
   > « Sur Android uniquement : 1) le pin sélectionné disparaît ; 2) les km sont sous la barre de navigation ;
   > 3) retire le bouton retour des écrans de détail. Teste les trois sur le Nokia, puis commite. »

5. **Décrire le but plutôt que la solution** quand vous n'êtes pas sûr. « Couper le zoom sur Android » (n° 6) a été fait
   puis annulé. « Le zoom est moche sur Android, que proposes-tu ? » aurait mené directement au n° 8.

6. **Une nouvelle session par sujet.** Quand un sujet est fini et commité, ouvrez une nouvelle session pour le suivant.
   Le contexte reste court, donc les réponses sont plus rapides, et `CLAUDE.md` + la mémoire gardent l'essentiel.

7. **Éviter d'interrompre puis d'écrire « continue ».** Si vous voulez ajouter une précision pendant que je travaille,
   écrivez-la directement : elle sera prise en compte, sans tout relancer.

### Autres idées
- **Garder le Nokia connecté et éveillé.** Activez « Rester activé » dans les options pour développeurs d'Android
  (l'écran ne s'éteint pas pendant la charge). Deux déconnexions ont coûté des allers-retours aujourd'hui.
- **Une autorisation durable pour git.** Si vous le souhaitez, dites-moi par exemple « sur les branches autres que main,
  tu peux commiter et pousser sans demander une fois que c'est testé ». Je l'enregistrerai dans la mémoire du projet
  (à la place de la règle actuelle « commit seulement après validation »).
- **Une commande `/ship`** existe pour commiter, pousser et ouvrir une pull request en une fois.

---

## 6. Aide-mémoire

| Je veux… | J'écris… | Modèle |
|---|---|---|
| Comprendre un bug inconnu | « Sur Android, [écran], [ce que je vois] (capture). Trouve la cause, corrige sans toucher iOS, vérifie sur le Nokia. » | Opus |
| Un petit changement clair | « Sur Android uniquement, [changement]. Je teste moi-même. » | Sonnet |
| Plusieurs petits changements | « 1) … 2) … 3) … Teste sur le Nokia, puis commite et pousse. » | Sonnet |
| Une explication | « Ne code rien : explique [sujet], avantages / inconvénients. » | Sonnet |
| Git | « Commite, pousse, fusionne dans main. » (ou l'inclure dans le prompt précédent) | Haiku |
