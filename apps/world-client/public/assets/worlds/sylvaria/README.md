# Ressources 3D de Sylvaria

Le client attend ici le modèle de scène validé :

- `sylvaria.glb`

Le modèle n'est pas encore fourni. Aucun terrain procédural ni décor de remplacement n'est généré automatiquement : la géographie et la composition spatiale doivent provenir de références validées.

Les modèles de personnages, compagnons, végétation, rochers, bâtiments et accessoires devront être rangés dans des sous-dossiers dédiés lorsqu'ils seront approuvés.


## Données de terrain

Le client dispose aussi d'un constructeur de terrain à partir d'un heightmap :
`src/world/terrain.ts`.

Le fichier de données devra fournir :
- la largeur et la profondeur réelles de la zone ;
- le nombre de segments sur les axes X et Z ;
- une hauteur par sommet, rangée ligne par ligne sur l'axe Z.

Aucune valeur de relief par défaut n'est fournie. Cela évite de fabriquer une topographie qui n'a pas été définie dans les références de Sylvaria.
