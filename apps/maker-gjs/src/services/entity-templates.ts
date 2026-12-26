import {
  type ActionData,
  BUILT_IN_GAME_SYSTEMS,
  type EntityTemplate,
  effectiveGameSystems,
  type FlagData,
  type GameProjectData,
  type GameSystemSpec,
  N_,
} from '@pixelrpg/engine'

/**
 * Editor templates — the friendly "what kind of thing is this" front
 * door to the component model (database-style UX).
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

/** A template as the chooser shows it for one project. */
export type OfferedTemplate = EntityTemplate & {
  /** Set while the owning game system is off: picking the template switches it on. */
  turnsOn?: GameSystemSpec
  /** The sprite a new thing of this kind starts with, when the project has one that fits. */
  picture?: { spriteSetId: string; spriteId: number }
}

/**
 * The templates offered while their game system is off, so a beginner learns
 * they exist. Not the weapon: it is an item to find, and makes nobody fight.
 */
const OFFERED_WHILE_OFF: Readonly<Record<string, readonly string[]>> = {
  'combat-action': ['enemy'],
  economy: ['shop', 'inn'],
}

/** One memory per placed chest / door: two of them from one template open separately. */
const CHEST_OPEN_FLAG: FlagData = {
  id: 'chest-open',
  name: N_('Chest is open'),
  kind: 'yes-no',
  initial: false,
  scope: 'thing',
}
export const DOOR_OPEN_FLAG: FlagData = {
  id: 'door-open',
  name: N_('Door is open'),
  kind: 'yes-no',
  initial: false,
  scope: 'thing',
}
const GATE_OPEN_FLAG: FlagData = {
  id: 'gate-open',
  name: N_('Gate is open'),
  kind: 'yes-no',
  initial: false,
  scope: 'thing',
}

/** The template that asks what opens it; `createThing` fills in which key or switch. */
export const LOCK_TEMPLATE_ID = 'lock'

/** The template that is pressed; `createThing` gives each a memory of its own for the whole game. */
export const SWITCH_TEMPLATE_ID = 'switch'

/** The template that asks what is inside. */
export const CHEST_TEMPLATE_ID = 'chest'

/**
 * The v1 built-in template set. `character` is owned by the Cast view;
 * the rest are world objects placed on maps. Each seeds sensible defaults
 * the user then refines in the inspector.
 */
export const ENTITY_TEMPLATES: EntityTemplate[] = [
  {
    id: 'npc',
    label: N_('Person'),
    icon: 'avatar-default-symbolic',
    description: N_('A person who talks to your hero and can walk around.'),
    // The same group a demoted cast NPC keeps, so world NPCs and former
    // cast NPCs sit together under Things.
    category: 'npc',
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'movement', tilesPerSec: 3 },
      { type: 'npc-route', behavior: 'still' },
      // Plain text belongs to the game's own language, whichever that is.
      { type: 'dialogue', lines: [''] },
      { type: 'trigger', on: 'action-button' },
    ],
  },
  {
    id: 'item',
    label: N_('Item'),
    icon: 'starred-symbolic',
    description: N_('Your hero picks it up by walking onto it.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'item', itemId: '', qty: 1 },
      { type: 'trigger', on: 'walk-onto' },
    ],
  },
  {
    id: 'teleport',
    label: N_('Hidden door'),
    icon: 'mail-forward-symbolic',
    description: N_('Step on it and your hero is somewhere else. Players do not see it.'),
    components: [
      { type: 'trigger', on: 'walk-onto' },
      { type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 },
    ],
  },
  {
    id: 'event',
    label: N_('Event'),
    icon: 'preferences-system-symbolic',
    description: N_('A hidden spot that waits for your hero.'),
    components: [{ type: 'trigger', on: 'walk-onto' }],
    // "Trigger" does the same, with a list of actions to fill.
    fullViewOnly: true,
  },
  {
    id: CHEST_TEMPLATE_ID,
    label: N_('Chest'),
    icon: 'package-x-generic-symbolic',
    description: N_('Your hero opens it and finds something inside.'),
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
    description: N_('Your hero reads what you wrote on it.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      { type: 'dialogue', lines: [''] },
    ],
  },
  {
    id: 'door',
    label: N_('Door'),
    icon: 'go-next-symbolic',
    description: N_('Your hero goes through it to another place.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      {
        type: 'actions',
        actions: [{ id: 'a-open', type: 'set-flag', flag: DOOR_OPEN_FLAG.id, value: true }],
      },
      // The component and not the action: "Goes to" and the lines in World read it.
      { type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 },
    ],
    // Once opened it looks open and stops blocking; the way through stays.
    states: [
      {
        id: 'open',
        when: { flag: DOOR_OPEN_FLAG.id },
        components: [
          { type: 'visual', spriteSetId: '', spriteId: 0 },
          { type: 'collision', blocking: false },
          { type: 'actions', actions: [] },
        ],
      },
    ],
    flags: [DOOR_OPEN_FLAG],
  },
  {
    id: LOCK_TEMPLATE_ID,
    label: N_('Gate'),
    icon: 'changes-prevent-symbolic',
    description: N_('Blocks the way until a key or a switch opens it.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      {
        type: 'actions',
        actions: [
          {
            id: 'a-if',
            type: 'if',
            condition: { type: 'has-item', itemId: '' },
            // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
            then: [
              // A gate uses up its key. Without this step the hero keeps it.
              { id: 'a-take', type: 'take-item', itemId: '', qty: 1 },
              { id: 'a-open', type: 'set-flag', flag: GATE_OPEN_FLAG.id, value: true },
            ],
            otherwise: [
              { id: 'a-shut', type: 'show-text', text: { en: 'It is locked.', de: 'Es ist abgeschlossen.' } },
            ],
          },
        ],
      },
    ],
    states: [
      {
        id: 'open',
        when: { flag: GATE_OPEN_FLAG.id },
        components: [
          { type: 'visual', spriteSetId: '', spriteId: 0 },
          { type: 'collision', blocking: false },
          { type: 'actions', actions: [] },
        ],
      },
    ],
    flags: [GATE_OPEN_FLAG],
  },
  {
    id: SWITCH_TEMPLATE_ID,
    label: N_('Switch'),
    icon: 'switch-symbolic',
    description: N_('Your hero presses it, and a gate opens somewhere.'),
    components: [
      { type: 'visual', spriteSetId: '', spriteId: 0 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions: [{ id: 'a-press', type: 'set-flag', flag: '', value: true }] },
    ],
    // Pressed it looks pressed, and there is nothing more to press.
    states: [
      {
        id: 'on',
        when: { flag: '' },
        components: [
          { type: 'visual', spriteSetId: '', spriteId: 0 },
          { type: 'actions', actions: [] },
        ],
      },
    ],
  },
  {
    id: 'trigger',
    label: N_('Hidden spot'),
    icon: 'media-playback-start-symbolic',
    description: N_('Something happens when your hero walks here.'),
    components: [
      { type: 'trigger', on: 'walk-onto' },
      { type: 'actions', actions: [] },
    ],
  },
  {
    id: 'spawn-point',
    label: N_('Start'),
    icon: 'go-home-symbolic',
    description: N_('Where your hero starts on a map.'),
    components: [{ type: 'spawn-point', spawnId: 'player' }],
  },
  {
    id: 'custom',
    label: N_('Blank'),
    icon: 'view-grid-symbolic',
    description: N_('Empty. You choose what it can do.'),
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
 * A gate that a switch opens. It asks nothing: it is open as long as the switch
 * is on, wherever the two stand, and shut again when the switch goes off.
 */
export const GATE_BY_SWITCH: Pick<EntityTemplate, 'components' | 'states'> = {
  components: [
    { type: 'visual', spriteSetId: '', spriteId: 0 },
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    {
      type: 'actions',
      actions: [
        {
          id: 'a-shut',
          type: 'show-text',
          text: {
            en: 'It is locked. Something else opens it.',
            de: 'Es ist abgeschlossen. Etwas anderes öffnet es.',
          },
        },
      ],
    },
  ],
  states: [
    {
      id: 'open',
      when: { flag: '' },
      components: [
        { type: 'visual', spriteSetId: '', spriteId: 0 },
        { type: 'collision', blocking: false },
        { type: 'actions', actions: [] },
      ],
    },
  ],
}

/** What a switch does that goes on and off: pressed once more it is as before. */
export const PRESS_AGAIN: readonly ActionData[] = [{ id: 'a-press', type: 'set-flag', flag: '', value: false }]

const switchTemplate = ENTITY_TEMPLATES.find(({ id }) => id === SWITCH_TEMPLATE_ID)
/** What a thing can start as besides its template, by the id of that: a choice in "New thing" made it so. */
const OTHER_STARTS: readonly Pick<EntityTemplate, 'id' | 'states'>[] = [
  { id: LOCK_TEMPLATE_ID, states: GATE_BY_SWITCH.states },
  {
    id: SWITCH_TEMPLATE_ID,
    states: switchTemplate?.states?.map((state) => ({
      ...state,
      components: state.components?.map((c) => (c.type === 'actions' ? { ...c, actions: [...PRESS_AGAIN] } : c)),
    })),
  },
]

/** Every template there is, also those of systems that are switched off: things made from them stay in the project. */
export const EVERY_TEMPLATE: readonly Pick<EntityTemplate, 'id' | 'states'>[] = [
  ...ENTITY_TEMPLATES,
  ...OTHER_STARTS,
  ...Object.values(BUILT_IN_GAME_SYSTEMS).flatMap((system) => system.templates ?? []),
]

/**
 * What the chooser lists: {@link entityTemplatesFor}, then, last, the
 * templates of the {@link OFFERED_WHILE_OFF} systems that are still off.
 */
export function offeredTemplates(project?: Pick<GameProjectData, 'gameSystems'> | null): OfferedTemplate[] {
  const on = new Set(effectiveGameSystems(project).map((system) => system.id))
  const off = Object.entries(OFFERED_WHILE_OFF).flatMap(([id, offered]) => {
    if (on.has(id)) return []
    const system = BUILT_IN_GAME_SYSTEMS[id]
    const templates = (system.templates ?? []).filter((template) => offered.includes(template.id))
    return templates.map((template) => ({ ...template, turnsOn: system }))
  })
  return [...entityTemplatesFor(project), ...off]
}

/**
 * The templates one view tier offers: Full view every one, Simple view
 * all but the `fullViewOnly` ones. `entity-templates.spec.ts` pins that
 * every Simple-view template seeds only Simple-view components with
 * nothing hidden, so a child never meets the count row on a fresh object.
 */
export function templatesForView<T extends EntityTemplate>(templates: readonly T[], fullView: boolean): T[] {
  return fullView ? [...templates] : templates.filter((template) => template.fullViewOnly !== true)
}

/** Look a template up by id, among everything the chooser offers `project`. */
export function findEntityTemplate(
  id: string,
  project?: Pick<GameProjectData, 'gameSystems'> | null,
): OfferedTemplate | undefined {
  return offeredTemplates(project).find((t) => t.id === id)
}
