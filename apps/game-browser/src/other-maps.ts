import type { GameProjectResource } from '@pixelrpg/engine'

export type MapsOfGame = Pick<GameProjectResource, 'loadMap'> & {
  readonly data: { readonly maps: readonly { readonly id: string }[] }
}

/**
 * Fetch the maps behind the doors while nobody waits for them: no door then
 * waits for the network, and the game goes on without one. The game itself
 * begins first, so this is for after the first picture, one map at a time and
 * each in a quiet moment. One that does not come is asked for again at its door.
 */
export async function fetchOtherMaps(
  game: MapsOfGame,
  quiet: () => Promise<void> = quietMoment,
  isOver: () => boolean = () => false,
): Promise<void> {
  for (const { id } of game.data.maps) {
    await quiet()
    if (isOver()) return
    await game.loadMap(id).catch(() => {})
  }
}

/** Safari knows no idle time; there a moment has to do. */
function quietMoment(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 2000 })
    else setTimeout(resolve, 200)
  })
}
