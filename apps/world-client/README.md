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
- chargement d'une scène GLB via `GLTFLoader` ;
- repères techniques activables avec `?debug`.

Le modèle `public/assets/worlds/sylvaria/sylvaria.glb` n'est pas encore fourni. En son absence, le client reste volontairement sans terrain ni décor fictif. La géographie et la composition spatiale devront être construites à partir de références validées.

Aucun contenu concret n'est préchargé dans le profil : les noms de cours d'eau et de lacs sont des données canoniques, pas des coordonnées ni des placements sur une carte.

Le calendrier d'Etheria utilise cinq cycles de vingt-quatre jours et ne possède pas de saisons calendaires.
