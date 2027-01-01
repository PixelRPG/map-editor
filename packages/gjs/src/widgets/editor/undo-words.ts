import {
  type Command,
  type EditZonePayload,
  N_,
  type PaintCellsPayload,
  type PaintZonePayload,
  type PlaceObjectCommand,
  roundStops,
} from '@pixelrpg/engine'

/** The stops drawn onto `placement` itself. */
function drawnStops(placement: PlaceObjectCommand['payload']['placement']) {
  return roundStops(placement.overrides?.components ?? [])
}

/**
 * What a change to a thing that stayed where it is did to its round, or `null`
 * for another change. Stops a kind brings along are not on the placement, so
 * from none only a first stop is told apart.
 */
function roundWords({ placement, replaced }: PlaceObjectCommand['payload']): string | null {
  if (!replaced) return null
  const [before, after] = [drawnStops(replaced), drawnStops(placement)]
  if (JSON.stringify(before) === JSON.stringify(after)) return null
  if (after.length === before.length + 1) return N_('Set stop')
  if (after.length === before.length - 1) return N_('Remove stop')
  return N_('Change round')
}

/** One entry per command kind; the spec fails for a kind that is missing here. */
const WORDS: Record<string, (payload: unknown) => string> = {
  'tile.paint': () => N_('Paint'),
  'tile.erase': () => N_('Erase'),
  'tile.fill': () => N_('Fill'),
  // One kind for every brush, so the payload says which.
  'tile.cells': (payload) =>
    ({ paint: N_('Paint'), erase: N_('Erase'), fill: N_('Fill'), stamp: N_('Paint'), move: N_('Move') })[
      (payload as PaintCellsPayload).label?.verb ?? 'paint'
    ],
  // Moving and editing put the thing down again, with what was there before.
  'object.place': (payload) => {
    const { placement, replaced } = payload as PlaceObjectCommand['payload']
    if (!replaced) return N_('Place thing')
    const moved = replaced.tileX !== placement.tileX || replaced.tileY !== placement.tileY
    if (moved) return N_('Move thing')
    return roundWords(payload as PlaceObjectCommand['payload']) ?? N_('Change thing')
  },
  'object.remove': () => N_('Delete thing'),
  'layer.add': () => N_('New layer'),
  'layer.remove': () => N_('Delete layer'),
  'layer.duplicate': () => N_('Copy layer'),
  'layer.rename': () => N_('Rename layer'),
  'layer.reorder': () => N_('Move layer'),
  'layer.set-plane': () => N_('Move layer'),
  'layer.set-visibility': () => N_('Show or hide layer'),
  'layer.set-locked': () => N_('Lock or unlock layer'),
  'map.floor': () => N_('Change ground of map'),
  'map.resize': () => N_('Change size of map'),
  'zone.paint': (payload) => ((payload as PaintZonePayload).zoneId === null ? N_('Erase zone') : N_('Paint zone')),
  'zone.edit': (payload) => {
    const { before, after } = payload as EditZonePayload
    if (!before) return N_('New zone')
    return after ? N_('Change zone') : N_('Delete zone')
  },
}

/**
 * The msgid for what `command` did, or `null` for an unknown kind. Untranslated,
 * so the module stays free of `gettext` and its spec also runs under node.
 */
export function commandWords(command: Pick<Command, 'kind' | 'payload'>): string | null {
  return WORDS[command.kind]?.(command.payload) ?? null
}
