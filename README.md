# Genres Section pour Jellyfin

Extension pour **Jellyfin 12.x** qui ajoute sur la page d'accueil une section **« Genres »** : une rangée de cartes,
chacune représentant un genre avec en arrière-plan l'image d'un film ou d'une série de ce genre. Un clic sur une carte
ouvre une page listant tous les films et séries du genre, **les films et les séries étant présentés séparément**.

L'extension est construite sur le [modèle officiel d'extension Jellyfin](https://github.com/jellyfin/jellyfin-plugin-template)
(`BasePlugin<PluginConfiguration>`, page de configuration intégrée, sauvegarde XML standard) et fonctionne **avec ou sans**
[File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation) et
[Home Screen Sections](https://github.com/IAmParadox27/jellyfin-plugin-home-sections).

## Fonctionnalités

- Section de cartes de genres sur l'accueil, à une position configurable parmi les sections existantes. Son titre, comme
  ceux des sections « Films » et « Séries » de la page de genre, a le balisage des titres des sections de l'accueil
  (`div.sectionTitleContainer.sectionTitleContainer-cards.padded-left > a.sectionTitleTextButton > h2.sectionTitle`) :
  mêmes espacements que « Films, ajouts récents », avec ou sans Home Screen Sections.
- L'accueil et la page de genre sont construits avec les classes CSS compilées par jellyfin-web (cartes, sections,
  `cardDefaultText`, `coveredImage-contain`, `flex`, `padded-*`, `hide`…) : les thèmes s'y appliquent comme aux pages
  de Jellyfin. La seule feuille de style de l'extension ne vise que le nom du genre écrit sur les cartes : sa taille
  (proportionnelle à la carte) et une protection contre les thèmes qui transforment `cardDefaultText` en « ? »
  (ElegantFin).
- Cartes construites avec les composants de jellyfin-web (`card overflowBackdropCard`, `cardBox`, `cardScalable`,
  `cardPadder-overflowBackdrop`, `cardText`, `emby-scroller`, `emby-itemscontainer`) : même taille, même effet au
  survol et mêmes boutons de défilement que les autres sections 16:9 de l'accueil, quelle que soit la taille de l'écran.
- Image de fond tirée d'un film ou d'une série du genre (fond, vignette ou affiche), choisie au hasard, la plus récente ou
  la mieux notée.
- L'image est toujours affichée en entier, sans être rognée ni zoomée, quelles que soient ses proportions (image en
  4:3, affiche…), avec la classe `coveredImage coveredImage-contain` de jellyfin-web : l'espace restant garde le fond
  par défaut des cartes.
- Nom du genre écrit en grand au centre de l'image, comme le nom des médiathèques sur les cartes « Mes médias ».
  Le serveur dessine ces images (`StripCollageBuilder`) avec un voile noir sur l'image et le nom en blanc et en gras,
  à 112 px sur 960 px de large : la carte reprend ce voile et ces proportions, avec la classe `cardDefaultText` de
  jellyfin-web. C'est le seul texte de la carte : ni texte en dessous, ni icône. Il est compatible avec les thèmes comme
  ElegantFin, ce que vérifient les tests de bout en bout. Le texte fait partie de la page : il reste lisible si l'image
  manque ou ne se charge pas (fond par défaut de Jellyfin). Le nombre de films et de séries apparaît dans l'infobulle
  de la carte.
- Mise en page TV (télécommande, flèches du clavier) : comme les cartes de Jellyfin, les cartes de la section et de la
  page de genre sont des boutons qui prennent le focus, mis en évidence par le client web et le thème (agrandissement) ;
  sur la page de genre, le focus est placé sur la première carte.
- La section ne se recharge pas d'elle-même : ses données sont relues seulement en revenant sur l'accueil, et elle n'est
  reconstruite que si son contenu change (titre, genres, position), pas pour un simple changement d'image aléatoire.
- Page de genre intégrée au client web (`#/genressection?genre=<id>`), sur le modèle des pages de Jellyfin : en-tête,
  menu, bouton retour, thème et transitions du client web. Elle est construite avec les composants de jellyfin-web :
  - sections « Films » et « Séries » séparées, avec les titres de section de l'accueil (`verticalSection`, `sectionTitle`) ;
  - grilles d'affiches identiques à celles des bibliothèques Films et Séries (`itemsContainer vertical-wrap`, cartes
    `portraitCard` de même taille), avec titre, année et indicateurs « vu » / épisodes restants ;
  - tri par nom, année, note ou date d'ajout, dans une liste déroulante `emby-select` (le choix est mémorisé) ;
  - au survol de la souris (mise en page desktop), les boutons des cartes de Jellyfin : lecture, vu, favori, menu.

  Dans la mise en page « legacy » (ancienne interface), le nom du genre s'affiche dans l'en-tête.
  Un clic sur une affiche ouvre la fiche Jellyfin de l'élément.
  Comme les cartes de Jellyfin, les cartes de l'accueil et les affiches passent par le routeur du client web
  (`appRouter`) : l'historique et le bouton retour de l'en-tête des applications (iOS, iPadOS, Android) fonctionnent
  comme sur les autres pages. La page n'a pas d'onglets (`noSecondaryNavPage`) : ni le client web ni les thèmes
  (ElegantFin) ne laissent d'espace vide en haut pour une rangée d'onglets.
- 16 genres proposés par défaut et pré-remplis : Action, Aventure, Animation, Comédie, Policier, Documentaire, Drame,
  Famille, Fantastique, Horreur, Mystère, Romance, Science-Fiction, Thriller, Guerre, Western.
- Les genres s'ajoutent, se retirent, se renomment, se désactivent et se réordonnent depuis les paramètres.
- Analyse des médiathèques depuis les paramètres : nombre de films et séries par genre, et liste des genres présents dans
  les métadonnées qu'aucun motif ne couvre encore (un clic les ajoute).
- Respect des droits : chaque utilisateur ne voit que les éléments des médiathèques auxquelles il a accès.

## Installation

### Depuis le dépôt d'extensions (recommandé)

1. **Tableau de bord → Extensions → Dépôts** (onglet *Repositories*), ajouter un dépôt :
   - Nom : `Genres Section`
   - URL : `https://raw.githubusercontent.com/0nano/jellyfin-genres-section/main/manifest.json`
2. Dans le **Catalogue**, installer **Genres Section**, puis redémarrer Jellyfin.

Les nouvelles versions apparaissent ensuite automatiquement (mise à jour automatique des extensions de Jellyfin).

### Depuis une release GitHub

Télécharger `genres-section_<version>.zip` depuis la page *Releases*, le décompresser dans un dossier `GenresSection`
du répertoire des extensions du serveur, puis redémarrer Jellyfin.

### Depuis les sources

Prérequis : [.NET SDK 10](https://dotnet.microsoft.com/download).

```bash
dotnet publish Jellyfin.Plugin.GenresSection/Jellyfin.Plugin.GenresSection.csproj -c Release -o build
```

Copier `build/Jellyfin.Plugin.GenresSection.dll` dans un dossier `GenresSection` du répertoire des extensions du serveur
(par exemple `/config/plugins/GenresSection/` avec l'image Docker officielle), puis redémarrer Jellyfin.

`scripts/package.sh <version>` produit le même paquet qu'une release : `artifacts/genres-section_<version>.zip`
(assembly + `meta.json`) et affiche sa somme MD5.

### Après l'installation

Recharger la page du client web (Ctrl+F5) pour qu'il charge le script de l'extension. La section apparaît sur l'accueil
dès qu'il y a au moins un genre à afficher.

## Configuration

**Tableau de bord → Extensions → Genres Section.**

| Paramètre | Rôle |
| --- | --- |
| Afficher la section | Active ou masque la section sur l'accueil. |
| Titre de la section | Titre affiché au-dessus des cartes (« Genres » par défaut). |
| Position | Index de la section parmi les sections de l'accueil (0 = en premier, 1 = après la première, …). |
| Inclure les films / les séries | Types d'éléments pris en compte. |
| Masquer les genres vides | Ne pas afficher de carte pour un genre sans élément. |
| Image de fond | Aléatoire, ajout le plus récent ou mieux noté. |
| Séparateur des variantes | Caractère séparant les variantes d'un motif (`;` par défaut). |
| Genres | Liste des genres : activé, nom affiché, motif, ordre. |

Boutons : **Ajouter un genre**, **Analyser les médiathèques**, **Restaurer les genres par défaut**. Les modifications sont
enregistrées avec le bouton **Enregistrer**, dans le fichier XML de configuration standard de l'extension.

### Motifs de genres

Un genre est relié aux films et séries par un **motif** comparé aux noms de genres des métadonnées. Un motif contient
plusieurs variantes séparées par le séparateur (`;` par défaut) :

```
Science Fiction;Science-Fiction;Sci-Fi;SF;Sci-Fi & Fantasy
```

- La comparaison ignore la casse, les accents et la ponctuation : `Comédie`, `comedie` et `COMEDIE` sont équivalents,
  de même que `Science-Fiction` et `science fiction`.
- `*` sert de joker : `*horreur*` couvre `Horreur`, `Épouvante-Horreur`, `Comédie horrifique`…
  Un `*` seul est ignoré, pour ne pas faire correspondre tous les genres par erreur.
- Un même genre de métadonnées peut appartenir à plusieurs genres configurés (`Action & Adventure` est dans Action et
  dans Aventure).
- Si le motif est vide, le nom du genre est utilisé comme motif.

## Compatibilité avec File Transformation et Home Screen Sections

Le client web de Jellyfin n'offre pas d'API pour ajouter une section à l'accueil : l'extension ajoute son script à
`index.html`.

- **Avec File Transformation** : le script est ajouté par une transformation enregistrée dans File Transformation, sur la
  même clé `index.html` que les autres extensions (dont Home Screen Sections), sans rien modifier sur disque.
- **Sans File Transformation** : un middleware ASP.NET de l'extension ajoute le script à la réponse d'`index.html`.
  Le même code d'injection sert aux deux cas, et l'injection n'a lieu qu'une seule fois.
- **Avec Home Screen Sections** : le script repère le conteneur de sections d'accueil, que l'accueil soit rendu par
  Jellyfin ou par Home Screen Sections. Il respecte l'ordre CSS (`order`) utilisé par Home Screen Sections et se
  replace quand les sections sont rechargées ou que l'utilisateur change.

## API

| Route | Accès | Description |
| --- | --- | --- |
| `GET /GenresSection/Section` | utilisateur | Cartes de la section pour l'utilisateur courant. |
| `GET /GenresSection/Genres/{id}/Items` | utilisateur | Films et séries d'un genre, séparés. |
| `POST /GenresSection/Analyze` | administrateur | Analyse des médiathèques pour une liste de genres. |
| `GET /GenresSection/DefaultGenres` | administrateur | Genres par défaut. |
| `GET /GenresSection/client.js`, `client.css` | public | Script ajouté au client web (section d'accueil et page de genre) et style du nom des genres sur les cartes. |
| `GET /GenresSection/Genre?id=…` | public | Ancienne adresse de la page de genre : redirige vers `web/#/genressection?genre=…`. |

La page de genre n'a pas de route dans jellyfin-web. Pour une adresse inconnue, jellyfin-web affiche sa page
« page introuvable » (`#fallbackPage`), dans sa mise en page avec l'en-tête. Le script de l'extension remplace le
contenu de cette page par celui du genre, avant le premier affichage. Le paramètre s'appelle `genre` et non `id`, car
le client web lit le paramètre `id` de toute page comme l'identifiant d'un élément.

## Intégration continue et publication

| Workflow | Déclencheur | Rôle |
| --- | --- | --- |
| `build.yaml` | chaque push et pull request | Compilation, tests .NET et JavaScript, paquet zip conservé comme artefact du workflow. |
| `release.yaml` | push d'un tag `vX.Y.Z` (ou lancement manuel avec le tag) | Tests, notes de version générées, paquet, release GitHub avec le zip, puis ajout de la version à `manifest.json`. |
| `e2e.yaml` | lancement manuel | Tests de bout en bout (Docker + Playwright), scénario au choix. |

**Publier une version** :

```bash
git tag v1.1.0
git push origin v1.1.0
```

Le tag donne le numéro de version (`v1.1.0` → `1.1.0.0`). Le workflow de release ajoute la version dans `manifest.json`
sur la branche par défaut, avec l'URL du zip de la release, sa somme MD5, la version d'ABI ciblée (`targetAbi` de
`build.yaml`), la date et les notes de version. **Les versions y sont listées de la plus récente à la plus ancienne**
(tri numérique : 1.10 passe avant 1.9). Republier une version la remplace au lieu de la dupliquer. Les informations de
l'extension (nom, description, propriétaire, catégorie) viennent de `build.yaml`.

Le workflow pousse un commit sur la branche par défaut avec le jeton `GITHUB_TOKEN` : si cette branche est protégée,
autoriser GitHub Actions à y pousser (ou adapter le workflow pour ouvrir une pull request).

`scripts/manifest.js` peut aussi s'utiliser à la main :

```bash
node scripts/manifest.js update --manifest manifest.json --version v1.1.0 \
  --url https://github.com/0nano/jellyfin-genres-section/releases/download/v1.1.0/genres-section_1.1.0.0.zip \
  --checksum <md5> --changelog-file notes.md
```

## Tests

| Suite | Commande | Contenu |
| --- | --- | --- |
| .NET (xUnit) | `dotnet test Jellyfin.Plugin.GenresSection.slnx` | Motifs, configuration (XML/JSON), service, contrôleur, injection (middleware via TestHost), intégration File Transformation (avec une fausse extension chargée dans son propre contexte de chargement). |
| JavaScript (Node) | `cd tests/js && npm ci && npm test` | Script de l'accueil (accueil standard et Home Screen Sections, position, changement d'utilisateur…), page de genre dans la page du client web (balisage natif, tri, navigation entre genres, erreurs) (jsdom) et scripts de publication (lecture de `build.yaml`, `meta.json`, tri et remplacement des versions du manifeste). |
| Bout en bout (Docker + Playwright) | `cd e2e && npm install && ./run.sh all` | Vrai serveur Jellyfin 12.4 avec médiathèques générées, dans quatre scénarios : `vanilla` (extension seule), `ft` (+ File Transformation), `hss` (+ File Transformation + Home Screen Sections) et `repository` (installation puis mise à jour depuis un dépôt : deux versions packagées comme une release, servies avec leur manifeste par un serveur web local). |

Les tests de bout en bout compilent File Transformation et Home Screen Sections depuis leurs dépôts GitHub
(ou depuis `FT_SOURCE` / `HSS_SOURCE`). Ils vérifient l'injection unique du script, l'analyse des genres, la séparation
films/séries, l'affichage et la position de la section, la page de genre (dans le client web, mises en page moderne et
legacy, cartes de la taille de celles de la bibliothèque Films sur ordinateur et téléphone, tri, retour, ancienne
adresse, thème ElegantFin), les espacements du titre de la section (sur l'accueil et la page de genre, identiques aux sections de l'accueil), le style du nom des
genres (identique au texte des cartes « Mes médias »), l'usage des seules classes de jellyfin-web, l'édition et la sauvegarde
des paramètres depuis la page de configuration, et la persistance après redémarrage. Variables utiles :
`JELLYFIN_IMAGE` (défaut `jellyfin/jellyfin:12.4`), `PORT` (défaut `8096`), `KEEP=1` pour garder le serveur démarré.
Les captures d'écran et les journaux du serveur sont écrits dans `e2e/.work/<scénario>/`.

## Licence

GPLv3, comme le modèle d'extension Jellyfin (voir [LICENSE](LICENSE)).
