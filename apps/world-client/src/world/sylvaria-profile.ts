/**
 * Données d'ambiance déjà validées pour Sylvaria.
 * Ce profil décrit des familles d'environnements, pas leur emplacement sur une carte.
 * Aucun relief, cours d'eau ou lieu n'est placé arbitrairement dans la scène.
 */

export const sylvariaProfile = {
  id: "sylvaria",
  displayName: "Sylvaria",
  atmosphere: {
    climate: "tempéré et humide",
    mist: "brumes possibles",
    character: "naturel, boisé et biodiversifié",
  },
  environments: [
    "forêts tempérées",
    "forêts anciennes et mixtes",
    "forêts montagnardes",
    "forêts humides et lacustres",
    "prairies et clairières",
    "vallées humides",
    "collines",
    "reliefs montagneux boisés",
  ],
  vegetation: [
    "arbres anciens",
    "conifères",
    "mousses",
    "fougères",
    "champignons",
    "plantes médicinales",
  ],
  waterways: {
    rivers: ["Aurel", "Vire", "Thyr", "Écorive", "Caldérive"],
    lakes: ["Elvar", "Brumelac", "Sept Sources"],
    basin: "Bassin des Sept Rivières",
  },
  calendar: {
    seasons: false,
    note: "Le calendrier d'Etheria utilise cinq cycles de vingt-quatre jours, sans saisons calendaires.",
  },
} as const;

export type SylvariaProfile = typeof sylvariaProfile;
