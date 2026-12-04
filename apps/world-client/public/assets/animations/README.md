# Bibliothèque d'animations du personnage

Copier les fichiers binaires depuis la bibliothèque Etheria vers ce dossier en conservant exactement les noms :

- `idle_loop_blender.fbx` : repos debout.
- `walk_loop_blender.fbx` : marche classique.
- `walk_carry_loop_blender(1).fbx` : marche en portant un objet.
- `jump_loop_blender.fbx` : animation de saut.
- `push_loop_blender.fbx` : poussée.
- `sitting_idle_loop_blender.fbx` : repos assis.
- `sitting_talking_loop_blender.fbx` : conversation en position assise.
- `spell_simple_idle_loop_blender.fbx` : posture/action de sort au repos, déclenchée explicitement.
- `spell_simple_shoot_blender.fbx` : lancement de sort, déclenché explicitement.
- `zombie_idle_loop_blender.fbx` : posture de fatigue ou de blessure du personnage. Ce n'est pas une créature zombie.

Le fichier `a_tpose_blender.fbx` est une référence de pose/armature, pas un clip de mouvement à jouer.

## Variantes mises de côté pour éviter les doublons

- `walk_carry_loop_blender.fbx` et `walk_carry_loop_blender(1).fbx` ont le même nom de base et la même taille : une seule version est référencée par le client.
- `sword_regular_c_fit_anim_only.glb` existe deux fois dans la bibliothèque. Une seule copie est référencée.
- `idle_loop_copy_9a0f12adcf_unreal_anim_only.fbx` est conservé à part : il s'agit d'une autre exportation de repos, à comparer avec le rig avant de l'ajouter.
- `sword_regular_c_fit_inplace.glb` contient le mesh de l'épée, contrairement à la variante `anim_only`. Il reste séparé jusqu'à identification du socket de main et vérification de son rôle exact.

Le chargeur lit les clips FBX sur la hiérarchie du personnage et renvoie un rapport des fichiers absents sans bloquer le démarrage du client. Les clips ne seront réellement jouables que si leur armature et les noms de leurs os sont compatibles avec le modèle du personnage.

**Limites actuelles :** les fichiers binaires sont dans la bibliothèque, mais ne sont pas encore copiés dans le dépôt. Le modèle du personnage n'est pas encore instancié dans `main.ts`, donc cette bibliothèque est préparée mais pas encore reliée à un personnage visible. La marche et la course restent deux états distincts ; aucun clip de course compatible n'a encore été fourni.
