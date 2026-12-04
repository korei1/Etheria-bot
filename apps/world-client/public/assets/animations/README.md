# Bibliothèque d'animations du personnage

Les chemins ci-dessous sont les noms de destination prévus dans ce dossier. Le catalogue du code charge les FBX disponibles, mais les binaires doivent encore être copiés dans le dépôt.

- `idle_loop_blender.fbx` : repos debout.
- `walk_loop_blender.fbx` : marche classique.
- `walk_carry_loop_blender(1).fbx` : marche en portant un objet.
- `jump_loop_blender.fbx` : saut.
- `push_loop_blender.fbx` : poussée.
- `sitting_idle_loop_blender.fbx` : repos assis.
- `sitting_talking_loop_blender.fbx` : conversation assise.
- `spell_simple_idle_loop_blender.fbx` : posture de sort au repos.
- `spell_simple_shoot_blender.fbx` : lancement de sort.
- `zombie_idle_loop_blender.fbx` : **fatigue uniquement**. Ce n'est pas une créature zombie.
- Animation de blessure : état `injured_idle` prévu dans le contrôleur, mais fichier source à identifier avant de le relier.

Le fichier `a_tpose_blender.fbx` est une référence de pose/armature, pas un clip à jouer.

## Doublons et variantes

- Deux fichiers `walk_carry_loop_blender` existent avec et sans suffixe `(1)`, et ont la même taille. La version `(1)` est la seule référencée. Les deux contenus n'ont pas pu être comparés par empreinte, donc aucune suppression définitive n'est faite.
- Deux copies de `sword_regular_c_fit_anim_only.glb` ont la même taille. Une seule est référencée, mais la copie secondaire n'a pas pu être matérialisée pour comparaison binaire.
- `idle_loop_copy_9a0f12adcf_unreal_anim_only.fbx` est une autre exportation de repos, de taille différente : ce n'est pas un doublon vérifié.
- `sword_regular_c_fit_inplace.glb` contient le modèle de l'épée et reste distinct du fichier d'animation seul.

Les clips ne seront réellement jouables que si leur armature et les noms de leurs os sont compatibles avec le modèle du personnage. Le chargement de la bibliothèque n'est pas encore instancié dans `main.ts`.
