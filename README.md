# Genres Section pour Jellyfin

Extension pour **Jellyfin 12.x** qui ajoute sur la page d'accueil une section **« Genres »** : une rangée de cartes,
chacune représentant un genre avec en arrière-plan l'image d'un film ou d'une série de ce genre. Un clic sur une carte
ouvre une page listant tous les films et séries du genre, **les films et les séries étant présentés séparément**.

L'extension est construite sur le [modèle officiel d'extension Jellyfin](https://github.com/jellyfin/jellyfin-plugin-template)
(`BasePlugin<PluginConfiguration>`, page de configuration intégrée, sauvegarde XML standard) et fonctionne **avec ou sans**
[File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation) et
[Home Screen Sections](https://github.com/IAmParadox27/jellyfin-plugin-home-sections).

## Fonctionnalités

- Section de cartes de genres sur l'accueil, à une position configurable parmi les sections existantes.
- Image de fond tirée d'un film ou d'une série du genre (fond, vignette ou affiche), choisie au hasard, la plus récente ou
  la mieux notée.
- Nombre de films et de séries affiché sur chaque carte (optionnel).
- Page de genre : sections « Films » et « Séries » distinctes avec compteurs, liens d'accès rapide et tri (nom, année,
  note, date d'ajout). Un clic sur une affiche ouvre la fiche Jellyfin de l'élément.
- 16 genres proposés par défaut et pré-remplis : Action, Aventure, Animation, Comédie, Policier, Documentaire, Drame,
  Famille, Fantastique, Horreur, Mystère, Romance, Science-Fiction, Thriller, Guerre, Western.
- Les genres s'ajoutent, se retirent, se renomment, se désactivent et se réordonnent depuis les paramètres.
- Analyse des médiathèques depuis les paramètres : nombre de films et séries par genre, et liste des genres présents dans
  les métadonnées qu'aucun motif ne couvre encore (un clic les ajoute).
- Respect des droits : chaque utilisateur ne voit que les éléments des médiathèques auxquelles il a accès.

## Installation

### Depuis les sources

Prérequis : [.NET SDK 10](https://dotnet.microsoft.com/download).

```bash
dotnet publish Jellyfin.Plugin.GenresSection/Jellyfin.Plugin.GenresSection.csproj -c Release -o build
```

Copier `build/Jellyfin.Plugin.GenresSection.dll` dans un dossier `GenresSection` du répertoire des extensions du serveur
(par exemple `/config/plugins/GenresSection/` avec l'image Docker officielle), puis redémarrer Jellyfin.

Le fichier `build.yaml` permet aussi de produire un paquet avec [JPRM](https://github.com/oddstr13/jellyfin-plugin-repository-manager),
comme pour toute extension issue du modèle.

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
| Afficher le nombre d'éléments | Affiche « 3 films · 1 série » sur les cartes. |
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
| `GET /GenresSection/Genre?id=…` | public (données chargées avec le jeton de l'utilisateur) | Page d'un genre. |
| `GET /GenresSection/client.js`, `client.css` | public | Script et style de la section. |

## Tests

| Suite | Commande | Contenu |
| --- | --- | --- |
| .NET (xUnit) | `dotnet test Jellyfin.Plugin.GenresSection.slnx` | Motifs, configuration (XML/JSON), service, contrôleur, injection (middleware via TestHost), intégration File Transformation (avec une fausse extension chargée dans son propre contexte de chargement). |
| JavaScript (jsdom) | `cd tests/js && npm ci && npm test` | Script de l'accueil (accueil standard et Home Screen Sections, position, changement d'utilisateur…) et page de genre. |
| Bout en bout (Docker + Playwright) | `cd e2e && npm install && ./run.sh all` | Vrai serveur Jellyfin 12.4 avec médiathèques générées, dans trois scénarios : `vanilla` (extension seule), `ft` (+ File Transformation), `hss` (+ File Transformation + Home Screen Sections). |

Les tests de bout en bout compilent File Transformation et Home Screen Sections depuis leurs dépôts GitHub
(ou depuis `FT_SOURCE` / `HSS_SOURCE`). Ils vérifient l'injection unique du script, l'analyse des genres, la séparation
films/séries, l'affichage et la position de la section, la navigation vers la page de genre, l'édition et la sauvegarde
des paramètres depuis la page de configuration, et la persistance après redémarrage. Variables utiles :
`JELLYFIN_IMAGE` (défaut `jellyfin/jellyfin:12.4`), `PORT` (défaut `8096`), `KEEP=1` pour garder le serveur démarré.
Les captures d'écran et les journaux du serveur sont écrits dans `e2e/.work/<scénario>/`.

## Licence

GPLv3, comme le modèle d'extension Jellyfin (voir [LICENSE](LICENSE)).
