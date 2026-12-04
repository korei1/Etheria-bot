/**
 * Contrat de présentation de la première exploration d'Etheria.
 *
 * La progression est commune aux continents. Ce fichier décrit uniquement
 * l'ordre des scènes et l'action qui permet d'atteindre chacune d'elles.
 * Il ne définit aucune coordonnée, aucun relief et aucun décor.
 *
 * La validation réelle reste côté serveur dans
 * src/modules/exploration/initial-exploration-service.ts.
 */

export type InitialExplorationScene =
  | "awakening"
  | "wind_perceived"
  | "cliff_overlook"
  | "cliff_foot"
  | "berries_collected"
  | "water_source_found"
  | "thirst_restored"
  | "plants_gathered"
  | "canteen_crafted"
  | "cave_found"
  | "cave_shelter"
  | "campfire_lit"
  | "berries_roasted"
  | "morning_outside_cave"
  | "ruins_found"
  | "ruins_explored"
  | "temporary_camp_established";

export type InitialExplorationAction =
  | "listen_wind"
  | "observe_surroundings"
  | "follow_wind"
  | "inspect_path"
  | "descend_path"
  | "collect_local_berries"
  | "discover_water_source"
  | "drink_from_hands"
  | "gather_canteen_plants"
  | "craft_initial_canteen"
  | "seek_shelter"
  | "enter_cave"
  | "light_campfire"
  | "roast_local_berries"
  | "wake_after_first_night"
  | "discover_nearby_ruins"
  | "explore_ruins"
  | "return_to_cave";

export interface InitialExplorationRouteNode {
  scene: InitialExplorationScene;
  /** Action serveur qui permet d'atteindre cette scène, absente au réveil. */
  enteredBy?: InitialExplorationAction;
}

/**
 * Ordre de présentation repris du service d'exploration existant.
 * Les actions d'observation et d'inspection qui ne changent pas de scène
 * restent des interactions locales et ne créent pas de nœud supplémentaire.
 */
export const INITIAL_EXPLORATION_ROUTE: readonly InitialExplorationRouteNode[] = [
  { scene: "awakening" },
  { scene: "wind_perceived", enteredBy: "listen_wind" },
  { scene: "cliff_overlook", enteredBy: "follow_wind" },
  { scene: "cliff_foot", enteredBy: "descend_path" },
  { scene: "berries_collected", enteredBy: "collect_local_berries" },
  { scene: "water_source_found", enteredBy: "discover_water_source" },
  { scene: "thirst_restored", enteredBy: "drink_from_hands" },
  { scene: "plants_gathered", enteredBy: "gather_canteen_plants" },
  { scene: "canteen_crafted", enteredBy: "craft_initial_canteen" },
  { scene: "cave_found", enteredBy: "seek_shelter" },
  { scene: "cave_shelter", enteredBy: "enter_cave" },
  { scene: "campfire_lit", enteredBy: "light_campfire" },
  { scene: "berries_roasted", enteredBy: "roast_local_berries" },
  { scene: "morning_outside_cave", enteredBy: "wake_after_first_night" },
  { scene: "ruins_found", enteredBy: "discover_nearby_ruins" },
  { scene: "ruins_explored", enteredBy: "explore_ruins" },
  { scene: "temporary_camp_established", enteredBy: "return_to_cave" },
] as const;

/** Identifiant de scène -> position dans la progression, pour l'interface uniquement. */
export function getInitialExplorationStepIndex(
  scene: InitialExplorationScene,
): number {
  return INITIAL_EXPLORATION_ROUTE.findIndex((step) => step.scene === scene);
}

/**
 * Les assets sont fournis séparément par chaque continent.
 * Les valeurs sont des identifiants de ressources, jamais des coordonnées.
 */
export interface InitialExplorationEnvironmentAssets {
  continentId: string;
  sceneAssetKeys: Partial<Record<InitialExplorationScene, string>>;
}
