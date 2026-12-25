import type { EditorTool, MapData } from '@pixelrpg/engine'

/** Whether nothing is on the map yet, neither a tile nor a thing. */
export function isBlankMap(map: Pick<MapData, 'layers' | 'objectPlacements'>): boolean {
  return !map.objectPlacements?.length && map.layers.every(({ sprites }) => !sprites?.length)
}

/**
 * The tool to begin a new map with. An empty one wants a ground, and filling
 * lays that with one tap. Any other keeps the tool, but for the one that would
 * put a thing of the last map on it.
 */
export function toolForNewMap(isBlank: boolean, current: EditorTool | null): EditorTool | null {
  if (isBlank) return 'fill'
  return current === 'object' ? 'pencil' : current
}
