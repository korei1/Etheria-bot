# Client 3D Etheria

Application web indépendante du bot Discord, destinée au rendu du monde avec Three.js.

## Prérequis

- Node.js 20 ou supérieur
- npm

## Développement

Depuis ce dossier :

```bash
npm install
npm run dev
```

Le serveur Vite affiche l'adresse locale à ouvrir dans le navigateur.

## Vérifications

```bash
npm run typecheck
npm run build
npm run preview
```

## État actuel

La fondation comprend :

- renderer WebGL, caméra et contrôles OrbitControls ;
- éclairage et brume atmosphérique ;
- profil de données de Sylvaria basé sur les environnements, la végétation et l'hydrographie déjà validés ;
- chargement GLB via un chargeur d'environnement générique par continent ;
- repères techniques activables avec `?debug` ;
- contrat de présentation de l'exploration initiale commune aux continents.

Le chargeur `src/world/continent-environment.ts` reçoit un identifiant de continent, un nom d'affichage et le chemin de son modèle validé. Il ne contient aucune hypothèse sur la géographie : chaque modèle apporte son propre terrain, ses reliefs et ses décors.

Le modèle `public/assets/worlds/sylvaria/sylvaria.glb` n'est pas encore fourni. En son absence, le client reste volontairement sans terrain ni décor fictif.

Aucun contenu concret n'est préchargé dans le profil : les noms de cours d'eau et de lacs sont des données canoniques, pas des coordonnées ni des placements sur une carte.

## Exploration initiale commune

Le fichier `src/world/initial-exploration.ts` décrit l'ordre des scènes et les actions d'entrée de la première exploration. Il reprend les identifiants du service serveur existant `src/modules/exploration/initial-exploration-service.ts`.

Cette définition est commune aux continents. Chaque continent fournira séparément ses propres assets de scène via `InitialExplorationEnvironmentAssets`. Le contrat ne place aucun élément dans l'espace et ne fabrique pas de relief, de chemin ou de décor.

Le client utilise cette séquence pour présenter la progression. Le serveur reste l'autorité pour valider les actions, les besoins, les objets, les découvertes et la sauvegarde. La connexion à l'API du jeu n'est pas encore réalisée.

Le calendrier d'Etheria utilise cinq cycles de vingt-quatre jours et ne possède pas de saisons calendaires.
