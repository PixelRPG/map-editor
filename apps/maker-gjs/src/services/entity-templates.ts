import { effectiveGameSystems, type EntityTemplate, type FlagData, type GameProjectData } from '@pixelrpg/engine'

/**
 * Editor templates — the friendly "what kind of thing is this" front
 * door to the component model (RPG-Maker-style database UX).
 *
 * {@link EntityTemplate} itself now lives in `@pixelrpg/engine` because a
 * game system ships templates of its own, and the ownership guard checks
 * that a template only seeds components its system can actually render.
 * Re-exported here so the editor's existing imports keep working.
 *
 * See `docs/concepts/entity-and-appearance-model.md` and
 * `docs/concepts/game-systems.md`.
 */
export type { EntityTemplate }

/** Marks a msgid for extraction; the dialogs translate it when they render a template. */
const N_ = (msgid: string): string => msgid

/** One memory per placed chest / door: two of them from one template open separately. */
const CHEST_OPEN_FLAG: FlagData = {
  id: 'chest-open',
  name: N_('Chest is open'),
  kind: 'yes-no',
  initial: false,
  scope: 'thing',
}
const DOOR_OPEN_FLAG: FlagData = {
  id: 'door-open',
  name: N_('Door is open'),
  kind: 'yes-no',
  initial: false,
  scope: 'thing',
}

/**
 * The v1 built-in template set. `character` is owned by the Cast view;
 * the rest are world objects placed on maps. Each seeds sensible defaults
 * the user then refines in the inspector.
 */
export const ENTITY_TEMPLATES: EntityTemplate[] = [
  {
    id: 'npc',
    label: N_('NPC'),
    icon: 'avatar-default-symbolic',
    description: N_('A person who talks to your hero and can walk around.'),
    // The same group a demoted cast NPC keeps, so world NPCs and former
    // cast NPCs sit together under Things.
    category: 'npc',
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'movement', tilesPerSec: 3 },
      { type: 'npc-route', behavior: 'still' },
      { type: 'dialogue', lines: [{ en: '' }] },
      { type: 'trigger', on: 'action-button' },
    ],
  },
  {
    id: 'item',
    label: N_('Item'),
    icon: 'starred-symbolic',
    description: N_('A pickup the player collects by walking onto it.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'item', itemId: '', qty: 1 },
      { type: 'trigger', on: 'walk-onto' },
    ],
  },
  {
    id: 'teleport',
    label: N_('Teleport'),
    icon: 'mail-forward-symbolic',
    description: N_('A pad that moves the player to another map / tile.'),
    components: [
      { type: 'trigger', on: 'walk-onto' },
      { type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 },
    ],
  },
  {
    id: 'event',
    label: N_('Event'),
    icon: 'preferences-system-symbolic',
    description: N_('A trigger zone that fires a script (no sprite by default).'),
    components: [{ type: 'trigger', on: 'walk-onto' }],
  },
  {
    id: 'chest',
    label: N_('Chest'),
    icon: 'package-x-generic-symbolic',
    description: N_('A container the player opens to receive an item.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      {
        type: 'actions',
        actions: [
          { id: 'a-give', type: 'give-item', itemId: '', qty: 1 },
          { id: 'a-flag', type: 'set-flag', flag: CHEST_OPEN_FLAG.id, value: true },
        ],
      },
    ],
    // Once opened it looks open and no longer gives the item again.
    states: [
      {
        id: 'open',
        when: { flag: CHEST_OPEN_FLAG.id },
        components: [
          { type: 'visual', spriteSetId: '', spriteId: 0 },
          {
            type: 'actions',
            actions: [{ id: 'a-empty', type: 'show-text', text: { en: 'It is empty.', de: 'Sie ist leer.' } }],
          },
        ],
      },
    ],
    flags: [CHEST_OPEN_FLAG],
  },
  {
    id: 'sign',
    label: N_('Sign'),
    icon: 'view-list-symbolic',
    description: N_('A signpost that shows a line of text when read.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      { type: 'dialogue', lines: [{ en: '' }] },
    ],
  },
  {
    id: 'door',
    label: N_('Door'),
    icon: 'go-next-symbolic',
    description: N_('A door the player opens to travel to another map.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      {
        type: 'actions',
        actions: [
          { id: 'a-open', type: 'set-flag', flag: DOOR_OPEN_FLAG.id, value: true },
          { id: 'a-tp', type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 },
        ],
      },
    ],
    // Once opened it looks open and stops blocking; the way through stays.
    states: [
      {
        id: 'open',
        when: { flag: DOOR_OPEN_FLAG.id },
        components: [
          { type: 'visual', spriteSetId: '', spriteId: 0 },
          { type: 'collision', blocking: false },
          {
            type: 'actions',
            actions: [{ id: 'a-tp', type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 }],
          },
        ],
      },
    ],
    flags: [DOOR_OPEN_FLAG],
  },
  {
    id: 'trigger',
    label: N_('Trigger'),
    icon: 'media-playback-start-symbolic',
    description: N_('An invisible zone that runs an action list on entry.'),
    components: [
      { type: 'trigger', on: 'walk-onto' },
      { type: 'actions', actions: [] },
    ],
  },
  {
    id: 'spawn-point',
    label: N_('Spawn point'),
    icon: 'go-home-symbolic',
    description: N_('Marks where the player (or an NPC) enters a map.'),
    components: [{ type: 'spawn-point', spawnId: 'player' }],
  },
  {
    id: 'custom',
    label: N_('Blank'),
    icon: 'view-grid-symbolic',
    description: N_('An empty entity — add components yourself.'),
    components: [],
    fullViewOnly: true,
  },
]

/**
 * Every template the "New object" chooser offers for a project: the
 * built-in set plus the templates of each switched-on game system.
 *
 * A system's templates appear the moment it is enabled and disappear
 * when it is switched off — the chooser must never offer a template that
 * seeds components the project cannot render.
 */
export function entityTemplatesFor(project?: Pick<GameProjectData, 'gameSystems'> | null): EntityTemplate[] {
  const fromSystems = effectiveGameSystems(project).flatMap((system) => [...(system.templates ?? [])])
  return [...ENTITY_TEMPLATES, ...fromSystems]
}

/**
 * The templates one view tier offers: Full view every one, Simple view
 * all but the `fullViewOnly` ones. `entity-templates.spec.ts` pins that
 * every Simple-view template seeds only Simple-view components with
 * nothing hidden, so a child never meets the count row on a fresh object.
 */
export function templatesForView(templates: readonly EntityTemplate[], fullView: boolean): EntityTemplate[] {
  return fullView ? [...templates] : templates.filter((template) => template.fullViewOnly !== true)
}

/** Look a template up by id, across the built-ins and `project`'s systems. */
export function findEntityTemplate(
  id: string,
  project?: Pick<GameProjectData, 'gameSystems'> | null,
): EntityTemplate | undefined {
  return entityTemplatesFor(project).find((t) => t.id === id)
}
