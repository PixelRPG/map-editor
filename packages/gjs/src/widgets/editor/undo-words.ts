import {
  type Command,
  type EditZonePayload,
  N_,
  type PaintCellsPayload,
  type PaintZonePayload,
  type PlaceObjectCommand,
} from '@pixelrpg/engine'

/** One entry per command kind; the spec fails for a kind that is missing here. */
const WORDS: Record<string, (payload: unknown) => string> = {
  'tile.paint': () => N_('Paint'),
  'tile.erase': () => N_('Erase'),
  'tile.fill': () => N_('Fill'),
  // One kind for every brush, so the payload says which.
  'tile.cells': (payload) =>
    ({ paint: N_('Paint'), erase: N_('Erase'), fill: N_('Fill'), stamp: N_('Paint') })[
      (payload as PaintCellsPayload).label?.verb ?? 'paint'
    ],
  // Moving and editing put the thing down again, with what was there before.
  'object.place': (payload) => {
    const { placement, replaced } = payload as PlaceObjectCommand['payload']
    if (!replaced) return N_('Place thing')
    const moved = replaced.tileX !== placement.tileX || replaced.tileY !== placement.tileY
    return moved ? N_('Move thing') : N_('Change thing')
  },
  'object.remove': () => N_('Remove thing'),
  'layer.add': () => N_('New layer'),
  'layer.remove': () => N_('Delete layer'),
  'layer.duplicate': () => N_('Copy layer'),
  'layer.rename': () => N_('Rename layer'),
  'layer.reorder': () => N_('Move layer'),
  'layer.set-plane': () => N_('Move layer'),
  'layer.set-visibility': () => N_('Show or hide layer'),
  'layer.set-locked': () => N_('Lock or unlock layer'),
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
