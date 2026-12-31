import {
  type ActionData,
  type EntityDefinition,
  type Facing,
  getComponentData,
  isFacing,
  type ObjectPlacement,
  resolvePlacementDefinition,
  startFlags,
  withNameText,
} from '@pixelrpg/engine'

import type { Asked } from '../asked.ts'
import type { Draft } from './draft.ts'
import { eachOf, Faults, refuse, shown } from './faults.ts'
import { emptyBeside, HERO, layerFor, type Place, placeAsked, roomFor } from './places.ts'
import { NO_ID } from './step-kin.ts'
import { withStepIds } from './step-ids.ts'
import { amountsOf } from './step-words.ts'
import { stepsFrom } from './talk.ts'
import { withPart } from './traits.ts'
import { putBack } from './whom.ts'
import type { ChangeKind, Work } from './work.ts'

const MOST_GOLD = 9999
/** What gives and says something as the game begins; a game has one, known by this id. */
const OPENING_ID = 'game-begins'
/** The person sees it on the map as any other thing. */
const OPENING_NAME: Readonly<Record<string, string>> = { en: 'The game begins', de: 'Das Spiel beginnt' }

/** Where the game begins, what the hero has then, and what is said. */
export const begin: ChangeKind = {
  itself:
    '["map", column, row], and "up", "down", "left" or "right" behind it is where the hero looks; or true: where it is',
  fields: {
    has: 'what the hero has then, "Lamp", ["Lamp", "Bread"] or {"Apple": 3}. What is worn or held is put on',
    gold: 'how much gold',
    talk: 'what is said and done then, once: words, or rows, see "talk"',
  },
  about: [
    '"has", "gold" and "talk" become a thing on that map called "The game begins". {"change": "The game begins", "talk": …} changes it later.',
    'Of several who play the first one gets it.',
  ],
  example: { begin: ['garden', 12, 12, 'up'], has: 'Cookie', talk: ['What a morning!', 'Where is everybody?'] },
  begin: (asked, work) => () => {
    const { draft } = work.names
    const faults = new Faults()
    const start = faults.try(() => (asked.value('begin') === true ? startNow(asked, draft) : moveStart(asked, work)))
    const steps = faults.try(() => firstSteps(asked, work)) ?? []
    faults.end()
    if (!start) return
    const old = openingOf(draft)
    if (old && steps.length > 0) {
      const { name, placement, map } = old
      const at = `${map.id} ${placement.tileX},${placement.tileY}`
      return refuse(
        asked.nameOf('begin'),
        `"${name}" at ${at} says and gives something already. {"change": "${name}", "talk": …} changes it`,
      )
    }
    if (old && old.map !== start.map) bring(old, start)
    if (steps.length > 0) layOpening(steps, start, draft)
  },
}

function firstSteps(asked: Asked, { names }: Work): ActionData[] {
  const faults = new Faults()
  const given = faults.try(() => {
    const at = asked.nameOf('has')
    return asked.has('has')
      ? eachOf(
          amountsOf(asked.value('has'), at),
          ([name, qty]): ActionData => ({ id: NO_ID, type: 'give-item', itemId: names.get('item', name, at), qty }),
        )
      : []
  })
  const gold = faults.try((): ActionData[] =>
    asked.has('gold') ? [{ id: NO_ID, type: 'change-gold', amount: asked.numberFrom('gold', 1, MOST_GOLD) }] : [],
  )
  const said = faults.try(() =>
    asked.has('talk') ? stepsFrom([], asked.value('talk'), asked.nameOf('talk'), { names }) : [],
  )
  faults.end()
  return [...withStepIds([...(given ?? []), ...(gold ?? [])]), ...(said ?? [])]
}

/** Where the game begins as it is. */
function startNow(asked: Asked, { data, maps }: Draft): Place {
  const map = maps.find(({ id }) => id === data.startup?.initialMapId)
  const [flag] = startFlags(map, data.entityLibrary ?? [])
  if (map && flag) return { map, x: flag.tileX, y: flag.tileY }
  return refuse(asked.nameOf('begin'), 'nobody said yet where it begins: expected ["map", column, row]')
}

/** Puts the start of the hero on a tile. A map has one, so one that is there moves. */
function moveStart(asked: Asked, work: Work): Place {
  const { draft } = work.names
  const [value, at] = [asked.value('begin'), asked.nameOf('begin')]
  const [facing, isLong] = Array.isArray(value) ? [value[3], value.length === 4] : []
  if (isLong && !isFacing(facing)) return refuse(at, `expected up, down, left or right, not ${shown(facing)}`)
  const place = placeAsked(isLong ? (value as unknown[]).slice(0, 3) : value, at, work.names)
  roomFor(HERO, place, at, work)
  const { map, x: tileX, y: tileY } = place
  const [flag] = startFlags(map, draft.data.entityLibrary ?? [])
  const placement = flag ? { ...flag, tileX, tileY } : newFlag(place, draft)
  const things = map.objectPlacements ?? []
  map.objectPlacements = flag ? things.map((one) => (one === flag ? placement : one)) : [...things, placement]
  if (isLong) looking(facing as Facing, { map, placement }, work)
  draft.data.startup = { ...draft.data.startup, initialMapId: map.id }
  return place
}

/** The kind of start the game has in its library, else one of its own. */
function newFlag({ map, x: tileX, y: tileY }: Place, draft: Draft): ObjectPlacement {
  const { data } = draft
  const placement = { id: draft.newPlacementId('start'), layerId: layerFor(map), tileX, tileY }
  const library = data.entityLibrary ?? []
  const known = library.find(({ id }) => startFlags({ objectPlacements: [{ ...placement, defId: id }] }, library)[0])
  if (known) return { ...placement, defId: known.id }
  const inline: EntityDefinition = {
    id: placement.id,
    name: 'Start',
    components: [{ type: 'spawn-point', spawnId: 'player' }],
    editorData: { template: 'spawn-point', icon: 'start-flag-symbolic' },
  }
  return { ...placement, inline }
}

function looking(facing: Facing, there: Pick<Place, 'map'> & { placement: ObjectPlacement }, { names }: Work): void {
  const entity = resolvePlacementDefinition(there.placement, names.draft.data.entityLibrary ?? [])
  const spawn = entity && getComponentData(entity, 'spawn-point')
  if (spawn) putBack({ entity, there }, withPart(entity, { ...spawn, facing }), names)
}

interface Opening extends Pick<Place, 'map'> {
  readonly placement: ObjectPlacement
  readonly name: string
}

function openingOf({ maps }: Pick<Draft, 'maps'>): Opening | null {
  for (const map of maps) {
    const placement = map.objectPlacements?.find(({ inline }) => inline?.id === OPENING_ID)
    if (placement?.inline) return { map, placement, name: placement.inline.name }
  }
  return null
}

function layOpening(actions: ActionData[], start: Place, draft: Draft): void {
  const { languages } = draft
  const known = Object.entries(OPENING_NAME).filter(
    ([code]) => code === languages.default || languages.others.includes(code),
  )
  const text = known.length > 0 ? Object.fromEntries(known) : OPENING_NAME.en
  const begun: EntityDefinition = {
    id: OPENING_ID,
    name: '',
    components: [
      // Once in the whole game, also when the hero comes back to this map.
      { type: 'trigger', on: 'auto', once: true },
      { type: 'actions', actions },
    ],
    editorData: { template: 'trigger', icon: 'media-playback-start-symbolic' },
  }
  const { map } = start
  const [tileX, tileY] = emptyBeside(start)
  const placement = { id: draft.newPlacementId(OPENING_ID), layerId: layerFor(map), tileX, tileY }
  map.objectPlacements = [
    ...(map.objectPlacements ?? []),
    { ...placement, inline: withNameText(begun, text, languages) },
  ]
}

/** What is said as the game begins goes along to the map it begins on now. */
function bring({ map: from, placement }: Opening, start: Place): void {
  const [tileX, tileY] = emptyBeside(start)
  from.objectPlacements = from.objectPlacements?.filter((one) => one !== placement)
  const { map } = start
  map.objectPlacements = [...(map.objectPlacements ?? []), { ...placement, layerId: layerFor(map), tileX, tileY }]
}
