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
  /** Ask which of several maps is meant, the likely one first. Without it the likely one is taken. */
  chooseMap?(mapIds: readonly string[], onChosen: (mapId: string) => void): void
}

/** The map to put something on while none is open: the last used one, else the one the game starts on. */
export function mapToPlaceOn(maps: ReturnType<PlaceOnMapContext['maps']>, startMapId: string | null): string | null {
  const used = maps.find(({ wasOpened }) => wasOpened)
  return (used ?? maps.find(({ id }) => id === startMapId) ?? maps[0])?.id ?? null
}

/**
 * "Place on map": go to the map with `defId` in hand, so that the next press
 * puts it down. With several maps and a way to ask, the person says which.
 */
export function placeOnMap(ctx: PlaceOnMapContext, defId: string): void {
  const maps = ctx.maps()
  const current = maps.find(({ id }) => id === ctx.currentMapId())?.id ?? null
  const likely = current ?? mapToPlaceOn(maps, ctx.startMapId())
  if (!likely) {
    ctx.reportNoMap()
    return
  }
  const goTo = (mapId: string, arm: () => void) => {
    // Asked again: another map may have been opened while the question was open.
    if (mapId === ctx.currentMapId()) {
      ctx.openMap(mapId)
      ctx.arm(defId)
      return
    }
    ctx.openMap(mapId, () => {
      // Somebody may have gone to another map while this one loaded.
      if (ctx.currentMapId() === mapId) arm()
    })
  }
  if (ctx.chooseMap && maps.length > 1) {
    const others = maps.map(({ id }) => id).filter((id) => id !== likely)
    ctx.chooseMap([likely, ...others], (mapId) => goTo(mapId, () => ctx.arm(defId)))
    return
  }
  goTo(likely, () => ctx.armOnOpened(defId, likely))
}
