/**
 * "Runaway Harvest" is the game that shows what the engine can do. This holds
 * it to that: whatever an author can switch on, set or put into a list is in
 * the game, or stands in `NOT_SHOWN` with a reason. What there is comes from the
 * registries; where the engine has only a type, `keysOf` has the type checker
 * ask for the new key.
 */

import { describe, expect, it } from '@gjsify/unit'

import { ENEMY_LEVELS, enemyLevelOf } from '../entity/enemy-level.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { BUILT_IN_GAME_SYSTEMS, effectiveGameSystems } from '../game-systems/registry.ts'
import { CARRYING_SOUND_ROLES, SOUND_ROLES } from '../services/sound-roles.ts'
import {
  ACTION_TYPES,
  type ActionData,
  CAMERA_LOOK_TARGETS,
  type Condition,
  COUNTER_OPERATORS,
  FLAG_KINDS,
  FLAG_SCOPES,
  FRIEND_TARGETS,
  type GameProjectData,
  GO_AWAY_TARGETS,
  GOODBYE_TARGETS,
  ITEM_KINDS,
  ITEM_SLOTS,
  ITEM_SWINGS,
  type ItemDefinition,
  LAYER_PLANES,
  MAP_MOODS,
  type MapData,
  MODIFIER_KEYS,
  MOVE_ROUTE_TARGETS,
  MUSIC_CHANGES,
  type ProjectUi,
  type TaskData,
  type TileProperties,
  type ZoneData,
} from '../types/data/index.ts'
import type { GameStartupConfig, TitleConfig } from '../types/GameStartupConfig.ts'
import { playersOf } from '../game-systems/how-many-players.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { type Json, read } from '../utils/shipped-game.fixture.ts'

/** What the game does without: why, and what. Whatever comes into the game has to leave this list. */
const NOT_SHOWN: readonly (readonly [why: string, ...names: string[]])[] = [
  [
    'nobody gets stronger by winning here: whoever is seven shall not have to practise first',
    'field hostile.expReward',
    'field stats.attack',
    'field stats.defense',
    'field stats.exp',
    'field stats.expToNext',
    'field stats.level',
    'item gives attack',
    'item gives defense',
  ],
  [
    'a touch costs one heart and no guard is a hard one, so that a small child can win',
    'enemy level hard',
    'field hostile.contactDamage',
  ],
  [
    'every guard is there to be splashed; how far and how fast one swings, the spoon and the watering can say themselves',
    'field weapon.animation',
    'field weapon.damage',
    'field weapon.knockbackTiles',
    'field weapon.reachTiles',
    'field weapon.sound',
    'field weapon.swingMs',
    'item swing steady',
  ],
  ['worn like the apron, and one thing to put on is enough for a short game', 'field outfit.charm', 'item slot charm'],
  ['who has a hat here has it in their own picture', 'field outfit.head'],
  [
    'for whoever makes the game: nobody who plays sees it',
    'field teleport.label',
    'setting item.note',
    'setting map.origin',
  ],
  [
    'needs a program of somebody, and this game shows what one can make without',
    'component custom-data',
    'component script',
    'field custom-data.data',
    'field script.params',
    'field script.scriptId',
    'field trigger.scriptId',
    'setting tile.custom',
  ],
  [
    'does the same as leaving it out',
    'field collision.blocking',
    'field spawn-point.spawnId',
    'field trigger.on=none',
    'setting tile.walkable',
  ],
  [
    'the story does the same by itself: somebody goes, comes or walks along who is spoken to',
    'choice friend-join.target=placement',
    'choice friend-leave.target=this',
    'choice go-away.target=placement',
    'field npc-route.behavior=follow',
    'step friend-join.targetPlacementId',
    'step go-away.targetPlacementId',
  ],
  [
    'every count of the story asks for "this many" or "at least this many"',
    'choice counter.op=>',
    'choice counter.op=≠',
    'choice counter.op=≤',
  ],
  ['what is remembered is a yes or a number; the answers to questions remember themselves', 'flag kind text'],
  [
    'what the story gives is for whoever plays, and never for one of two alone',
    'step equip.playerId',
    'step unequip.playerId',
  ],
  [
    'the game has one piece of music and one sound of steps, because the app brings no more',
    'choice change-music.to=sound',
    'setting tile.footstepSound',
    'step change-music.soundId',
  ],
  ['whatever one throws at an enemy there does something', 'field carriable.hit=nothing'],
  [
    'what is pulled out there leaves a hole, and a picture of its own would need a story that is not there',
    'field carriable.leaves=picture',
    'field carriable.spriteId',
    'field carriable.spriteSetId',
  ],
  [
    'sounds right without a choice of its own',
    'sound of hit',
    'sound of step',
    ...CARRYING_SOUND_ROLES.map((role) => `sound of ${role}`),
  ],
  ['most ways lead from path to path, where no door creaks', 'sound of door'],
  ['the game talks a lot, and a tone with every line would soon be too much', 'sound of words'],
  ['the fog of the forest comes and goes with the story, so a step brings it and no place has it', 'map mood fog'],
  ['only the light of the town hall is like that, and the map says so', 'choice change-mood.mood=cave'],
  ['no part of the engine reads it yet', 'setting tile.encounterTable'],
  ['the game has a title worth seeing', 'setting title.skip'],
  ['every map is painted full', 'setting map.backgroundColor'],
  ['only for sheets of older games', 'setting map.renderFromTopOfGraphic'],
  ['hearts, coins and picture size are good where they are on every screen', 'setting look.hud', 'setting look.screen'],
]

const NOT_SHOWN_NAMES = NOT_SHOWN.flatMap(([, ...names]) => names)

type OptionalKey<T> = T extends unknown
  ? { [K in keyof T]-?: object extends Pick<T, K> ? K & string : never }[keyof T]
  : never
type StepOption = ActionData extends infer A ? (A extends ActionData ? `${A['type']}.${OptionalKey<A>}` : never) : never
type ConditionKind = Extract<Condition, { type: string }>['type']

const keysOf = <K extends string>(keys: Readonly<Record<K, true>>) => Object.keys(keys)

const CONDITIONS = keysOf<ConditionKind>({
  'flag-is': true,
  counter: true,
  'has-item': true,
  'has-gold': true,
  'comes-along': true,
  'talked-to': true,
  'task-done': true,
  answered: true,
  players: true,
  all: true,
  any: true,
  not: true,
})

const STEP_OPTIONS = keysOf<Exclude<StepOption, `${string}.once`>>({
  'ask.cancelOptionId': true,
  'camera-look-at.easeMs': true,
  'camera-look-at.holdMs': true,
  'camera-look-at.targetPlacementId': true,
  'camera-look-at.tileX': true,
  'camera-look-at.tileY': true,
  'change-music.soundId': true,
  'end-game.text': true,
  'equip.playerId': true,
  'friend-join.helps': true,
  'friend-join.targetPlacementId': true,
  'friend-leave.entityId': true,
  'friend-leave.target': true,
  'give-item.qty': true,
  'go-away.targetPlacementId': true,
  'if.otherwise': true,
  'move-route.targetPlacementId': true,
  'leave-trace.spriteId': true,
  'leave-trace.spriteSetId': true,
  'move-route.throughWalls': true,
  'move-route.wait': true,
  'show-sign.spriteId': true,
  'show-sign.spriteSetId': true,
  'show-sign.targetPlacementId': true,
  'show-text.speaker': true,
  'take-item.qty': true,
  'teleport.facing': true,
  'unequip.playerId': true,
})

/** What may be set on a thing without its own registry. Left out: what only the editor reads. */
const SETTINGS: Readonly<Record<string, readonly string[]>> = {
  game: keysOf<Extract<OptionalKey<GameProjectData>, 'moreHeroes'>>({ moreHeroes: true }),
  start: keysOf<OptionalKey<GameStartupConfig>>({
    initialX: true,
    initialY: true,
    initialDirection: true,
    title: true,
  }),
  title: keysOf<OptionalKey<TitleConfig>>({ skip: true, image: true }),
  map: keysOf<
    Exclude<
      OptionalKey<MapData>,
      'name' | 'spriteSets' | 'pos' | 'properties' | 'objectPlacements' | 'meshingLookBehind' | 'editorData' | 'unread'
    >
  >({
    origin: true,
    renderFromTopOfGraphic: true,
    backgroundColor: true,
    floor: true,
    music: true,
    mood: true,
    zones: true,
  }),
  zone: keysOf<OptionalKey<ZoneData>>({ music: true, mood: true }),
  task: keysOf<OptionalKey<TaskData>>({ note: true, showWhen: true }),
  // `isGone` is in no file: only a run has it.
  item: keysOf<Exclude<OptionalKey<ItemDefinition>, 'isGone'>>({
    note: true,
    icon: true,
    price: true,
    stack: true,
    use: true,
    slot: true,
    modifiers: true,
    swing: true,
    look: true,
  }),
  tile: keysOf<OptionalKey<TileProperties>>({
    walkable: true,
    surface: true,
    swimmable: true,
    carries: true,
    footstepSound: true,
    encounterTable: true,
    custom: true,
  }),
  look: keysOf<OptionalKey<ProjectUi>>({ skin: true, screen: true, hud: true }),
}

/** The choices a step or a setting offers, by where they are written. */
const CHOICES: Readonly<Record<string, readonly string[]>> = {
  'change-music.to': MUSIC_CHANGES,
  'change-mood.mood': MAP_MOODS,
  'go-away.target': GO_AWAY_TARGETS,
  'friend-join.target': FRIEND_TARGETS,
  'friend-leave.target': GOODBYE_TARGETS,
  'move-route.target': MOVE_ROUTE_TARGETS,
  'camera-look-at.target': CAMERA_LOOK_TARGETS,
  'counter.op': COUNTER_OPERATORS,
}

const each = (what: string, names: readonly string[]) => names.map((name) => `${what} ${name}`)

/** Everything an author can use. */
function everything(components: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS): string[] {
  return [
    ...each('system', Object.keys(BUILT_IN_GAME_SYSTEMS)),
    ...each('step', [...ACTION_TYPES, ...STEP_OPTIONS]),
    'step once',
    ...each('condition', CONDITIONS),
    ...Object.entries(CHOICES).flatMap(([key, values]) => values.map((value) => `choice ${key}=${value}`)),
    ...Object.values(components).flatMap(({ type, fields }) => [
      `component ${type}`,
      ...fields.flatMap(({ key, options }) =>
        options ? options.map(({ value }) => `field ${type}.${key}=${value}`) : [`field ${type}.${key}`],
      ),
    ]),
    ...Object.entries(SETTINGS).flatMap(([what, keys]) =>
      each(
        'setting',
        keys.map((key) => `${what}.${key}`),
      ),
    ),
    ...each('map mood', MAP_MOODS),
    ...each('layer', LAYER_PLANES),
    ...each('sound of', SOUND_ROLES),
    ...each('item kind', ITEM_KINDS),
    ...each('item slot', ITEM_SLOTS),
    ...each('item swing', ITEM_SWINGS),
    ...each('item gives', MODIFIER_KEYS),
    ...each('flag kind', FLAG_KINDS),
    ...each('flag scope', FLAG_SCOPES),
    ...each('enemy level', Object.keys(ENEMY_LEVELS)),
    'several play together',
  ]
}

/** What the game uses, in the same words. */
function shown(): Set<string> {
  const project = read<GameProjectData>(`${GAME}/game-project.json`)
  const maps = project.maps.map(({ path }) => read<MapData>(`${GAME}/${path}`))
  const sheets = project.spriteSets.map(({ path }) => read<Json>(`${GAME}/${path}`))
  const used = new Set<string>()
  const set = (what: string, record: object | undefined) => {
    for (const [key, value] of Object.entries(record ?? {})) if (value !== undefined) used.add(`setting ${what}.${key}`)
  }
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== 'object') return
    const it = value as Json
    const type = String(it.type)
    const spec = it.id === undefined ? BUILT_IN_COMPONENT_SPECS[type] : undefined
    if (spec) {
      used.add(`component ${type}`)
      for (const { key, options, default: usual } of spec.fields) {
        const has = it[key] ?? usual
        if (options) used.add(`field ${type}.${key}=${has}`)
        else if (has !== usual && has !== '') used.add(`field ${type}.${key}`)
      }
    } else if (it.type !== undefined) {
      used.add(`${it.id === undefined ? 'condition' : 'step'} ${type}`)
      if (it.once) used.add('step once')
      for (const [key, set] of Object.entries(it)) {
        used.add(`step ${type}.${key}`)
        used.add(`choice ${type}.${key}=${set}`)
      }
    }
    if (it.tileProperties) set('tile', it.tileProperties as Json)
    Object.values(it).forEach(visit)
  }
  ;[project, maps, sheets].forEach(visit)

  for (const { id } of effectiveGameSystems(project)) used.add(`system ${id}`)
  for (const role of SOUND_ROLES)
    if (project.gameSystems?.audio?.config?.[role] !== undefined) used.add(`sound of ${role}`)
  set('game', { moreHeroes: project.moreHeroes })
  if (playersOf(project) > 1) used.add('several play together')
  set('start', project.startup)
  set('title', project.startup.title)
  set('look', project.ui)
  for (const task of project.tasks ?? []) set('task', task)
  for (const item of project.items ?? []) {
    set('item', item)
    used.add(`item kind ${item.kind}`).add(`item slot ${item.slot}`).add(`item swing ${item.swing}`)
    for (const key of Object.keys(item.modifiers ?? {})) used.add(`item gives ${key}`)
  }
  for (const { kind, scope } of project.flags ?? []) used.add(`flag kind ${kind}`).add(`flag scope ${scope}`)
  for (const map of maps) {
    set('map', map)
    used.add(`map mood ${map.mood ?? 'clear'}`)
    for (const zone of map.zones ?? []) {
      set('zone', zone)
      used.add(`map mood ${zone.mood}`)
    }
    for (const { plane } of map.layers) used.add(`layer ${plane ?? 'ground'}`)
    for (const placement of map.objectPlacements ?? []) {
      const { components = [] } = resolvePlacementDefinition(placement, project.entityLibrary ?? []) ?? {}
      if (components.some(({ type }) => type === 'hostile')) used.add(`enemy level ${enemyLevelOf(components)}`)
    }
  }
  return used
}

/** What is wrong with the list, one sentence each. */
function complaints(all: readonly string[], used: ReadonlySet<string>, without: readonly string[]) {
  return [
    ...all
      .filter((name) => !used.has(name) && !without.includes(name))
      .map(
        (name) =>
          `"${name}" is nowhere in games/${GAME}: give it a place there that a child enjoys, or put it into NOT_SHOWN with an honest reason.`,
      ),
    ...without
      .filter((name) => used.has(name))
      .map((name) => `"${name}" is in games/${GAME} now: take it out of NOT_SHOWN.`),
    ...without
      .filter((name) => !all.includes(name))
      .map((name) => `The engine has no "${name}": take it out of NOT_SHOWN.`),
  ]
}

export default async () => {
  await describe('What "Runaway Harvest" shows of the engine', async () => {
    await it('shows everything, or says why not', async () => {
      expect(complaints(everything(), shown(), NOT_SHOWN_NAMES).join('\n')).toBe('')
      expect(new Set(NOT_SHOWN_NAMES).size).toBe(NOT_SHOWN_NAMES.length)
    })

    await it('asks for a new feature that is neither shown nor on the list, and for a line that is not true any more', async () => {
      const kite: ComponentSpecRegistry = {
        kite: { ...BUILT_IN_COMPONENT_SPECS.item, type: 'kite', fields: [{ key: 'colour', label: '', input: 'text' }] },
      }
      const [first, ...rest] = complaints(
        [...everything(), ...everything(kite).filter((name) => name.includes(' kite'))],
        shown(),
        [...NOT_SHOWN_NAMES, 'step if', 'step fly'],
      )
      expect(first).toBe(
        '"component kite" is nowhere in games/harvest: give it a place there that a child enjoys, or put it into NOT_SHOWN with an honest reason.',
      )
      expect(rest.map((line) => line.split(':')[0])).toStrictEqual([
        '"field kite.colour" is nowhere in games/harvest',
        '"step if" is in games/harvest now',
        'The engine has no "step fly"',
      ])
    })
  })
}
