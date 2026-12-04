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


## Déplacement et animations du personnage

Les fichiers `src/world/player-controller.ts` et `src/world/player-animation.ts` posent les contrôleurs réutilisables du personnage : déplacement clavier relatif à la caméra, course, suivi de caméra et transitions d'animation. Les collisions restent obligatoirement déléguées à la géométrie réelle du continent.

La bibliothèque d'animations est décrite dans `src/world/animation-library.ts` :

- `idle_loop_blender.fbx` : repos debout ;
- `walk_loop_blender.fbx` : marche classique ;
- `walk_carry_loop_blender(1).fbx` : marche avec objet ;
- `jump_loop_blender.fbx` et `push_loop_blender.fbx` : actions de mouvement déclenchées explicitement ;
- `sitting_idle_loop_blender.fbx` et `sitting_talking_loop_blender.fbx` : repos et conversation assis ;
- `spell_simple_idle_loop_blender.fbx` et `spell_simple_shoot_blender.fbx` : animations de sort ;
- `zombie_idle_loop_blender.fbx` : posture de fatigue uniquement, pas une créature zombie ;
- `injured_idle` : état de blessure prévu dans le contrôleur, en attente de l'identification du fichier d'animation correspondant ;
- `sword_regular_c_fit_anim_only.glb` : asset animé séparé, avec son propre mixer.

Le fichier `a_tpose_blender.fbx` est une référence de pose/armature, pas une animation à jouer. Les animations spéciales ne sont jamais utilisées automatiquement comme marche ou repos. L'épée n'est pas attachée à un os au hasard : son socket devra être identifié sur le personnage existant.

Le chargeur conserve le modèle et le squelette fournis. Il charge les clips FBX sur la hiérarchie du personnage et renvoie les fichiers manquants dans un rapport sans bloquer le chargement du client.

**Limite actuelle :** les fichiers binaires n'ont pas pu être copiés depuis la bibliothèque vers le dépôt par l'accès disponible. Ils doivent être placés sous `public/assets/animations/` avec les noms exacts indiqués dans `public/assets/animations/README.md`. Le modèle GLB du personnage et le terrain/collisions ne sont pas encore présents dans le client ; le chargement et le contrôleur ne sont donc pas encore instanciés dans `main.ts`. Aucune compilation locale n'a été exécutée.
