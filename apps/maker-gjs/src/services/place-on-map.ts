export interface PlaceOnMapContext {
  /** The map the editor was on last, or `null`. After another game was opened it may be one of the old game. */
  currentMapId(): string | null
  /** The project's maps, last used first, and which of them were ever opened here. */
  maps(): readonly { readonly id: string; readonly wasOpened: boolean }[]
  startMapId(): string | null
  /** Open a map; `ready` runs once a brush can be taken on it. */
  openMap(mapId: string, ready?: () => void): void
  /** Take the thing or character in hand. */
  arm(defId: string): void
  /** The same on a map that was opened for it. Nobody asked for that map by name, so it says which one it is. */
  armOnOpened(defId: string, mapId: string): void
  reportNoMap(): void
}

/** The map to put something on while none is open: the last used one, else the one the game starts on. */
export function mapToPlaceOn(maps: ReturnType<PlaceOnMapContext['maps']>, startMapId: string | null): string | null {
  const used = maps.find(({ wasOpened }) => wasOpened)
  return (used ?? maps.find(({ id }) => id === startMapId) ?? maps[0])?.id ?? null
}

/** "Place on map": go to the map with `defId` in hand, so that the next press puts it down. */
export function placeOnMap(ctx: PlaceOnMapContext, defId: string): void {
  const maps = ctx.maps()
  const current = ctx.currentMapId()
  if (current && maps.some(({ id }) => id === current)) {
    ctx.openMap(current)
    ctx.arm(defId)
    return
  }
  const mapId = mapToPlaceOn(maps, ctx.startMapId())
  if (!mapId) {
    ctx.reportNoMap()
    return
  }
  ctx.openMap(mapId, () => {
    // Somebody may have gone to another map while this one loaded.
    if (ctx.currentMapId() !== mapId) return
    ctx.armOnOpened(defId, mapId)
  })
}
