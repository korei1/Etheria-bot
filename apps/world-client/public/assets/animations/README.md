# Bibliothèque d'animations du personnage

Copier les fichiers binaires depuis la bibliothèque Etheria vers ce dossier en conservant exactement les noms :

- `walk_loop_blender.fbx` : marche classique.
- `walk_carry_loop_blender(1).fbx` : marche en portant un objet.
- `spell_simple_idle_loop_blender.fbx` : animation spéciale liée au sort, déclenchée explicitement.
- `zombie_idle_loop_blender.fbx` : animation spéciale, déclenchée explicitement.
- `sword_regular_c_fit_anim_only.glb` : asset animé séparé, à attacher au socket de main après identification dans le rig.

Le fichier `a_tpose_blender.fbx` est une référence de pose/armature, pas un clip de mouvement à jouer.

Le chargeur `src/world/animation-library.ts` lit les quatre FBX comme clips du personnage et le GLB d'épée comme asset séparé. Il ne remplace jamais le modèle ni le squelette du personnage. L'épée n'est pas attachée automatiquement à un os : le socket exact doit être identifié sur le modèle validé.

Les fichiers eux-mêmes ne sont pas inclus dans le dépôt à ce stade. Le chargeur signale les fichiers absents sans bloquer le démarrage du client.
