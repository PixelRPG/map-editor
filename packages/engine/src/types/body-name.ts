/**
 * Which body on a map an event is about, by a name that is the same on every
 * device and in every run: the hero of a player, or the thing of a placement.
 * Ids of placements are only unique on their map, so a friend who comes along
 * brings the map they live on.
 */
export type BodyName =
  | { readonly playerId: string }
  | { readonly placementId: string /** Set for a friend who comes along. */; readonly homeMapId?: string }
