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

Cette première fondation initialise le renderer WebGL, la scène, la caméra, l'éclairage, le redimensionnement et les contrôles d'inspection OrbitControls.

Aucun décor, lieu, biome, relief, personnage ou contenu géographique n'est préchargé. La scène reste volontairement neutre tant que les ressources 3D et les données du monde n'ont pas été validées.

L'option `?debug` affiche une grille et des axes de repérage techniques, qui ne font pas partie du monde canonique.
