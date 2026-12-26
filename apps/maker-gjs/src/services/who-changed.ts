/** Enough for a long afternoon; the oldest are forgotten first. */
const MAX_MARKS = 20_000

/**
 * Which friend was the last to change each tile, thing, layer and zone, by
 * name, for the sentence that an undo finds somebody else's work there.
 * Knows edits by their payload, which is the same on the wire and in a command.
 */
export class WhoChanged {
  private readonly marks = new Map<string, string>()

  constructor(private readonly max = MAX_MARKS) {}

  /** `who` just did this on the map. */
  note(mapId: string, payload: unknown, who: string | null): void {
    for (const place of placesOf(payload)) {
      const mark = `${mapId} ${place}`
      this.marks.delete(mark)
      if (who !== null) this.marks.set(mark, who)
    }
    for (const oldest of this.marks.keys()) {
      if (this.marks.size <= this.max) break
      this.marks.delete(oldest)
    }
  }

  /** Who changed what this edit is about; `null` when nobody is known, or when it was several. */
  find(mapId: string, payload: unknown): string | null {
    const names = new Set(placesOf(payload).flatMap((place) => this.marks.get(`${mapId} ${place}`) ?? []))
    const [first] = names
    return names.size === 1 ? first : null
  }
}

interface Cell {
  layerId?: string
  tileX: number
  tileY: number
}

/** What the payloads of the map's commands call the things they are about. */
interface Named extends Partial<Cell> {
  cells?: readonly Cell[]
  placement?: { id?: string }
  layer?: { id?: string }
  zoneId?: string | null
  previous?: readonly ({ zoneId?: string } | null)[]
}

/** The tiles an edit is about, or the thing, the layer or the zones. */
function placesOf(payload: unknown): string[] {
  if (typeof payload !== 'object' || payload === null) return []
  const { placement, zoneId, previous, cells, tileX, tileY, layer, layerId } = payload as Named
  // A thing says where it is as well, but not that it changed a tile.
  if (placement) return placement.id ? [`thing ${placement.id}`] : []
  if (zoneId !== undefined) {
    const lost = (Array.isArray(previous) ? previous : []).map((zone) => zone?.zoneId)
    return [zoneId, ...lost].filter((id) => typeof id === 'string').map((id) => `zone ${id}`)
  }
  if (Array.isArray(cells)) return cells.map((cell: Cell) => tile(cell.layerId ?? layerId, cell.tileX, cell.tileY))
  if (tileX !== undefined && tileY !== undefined) return [tile(layerId, tileX, tileY)]
  const id = layer?.id ?? layerId
  return id ? [`layer ${id}`] : []
}

function tile(layerId: string | undefined, tileX: number, tileY: number): string {
  return `tile ${layerId} ${tileX} ${tileY}`
}
