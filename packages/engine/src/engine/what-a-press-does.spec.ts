/**
 * What a press of each button does, for everything one can stand before, with free and with full hands: for the
 * one who leads, and for somebody at a device of their own, who sees it before the leader has heard of it.
 */

import { describe, expect, it } from '@gjsify/unit'
import { ControlLockComponent, DialogueStateComponent, PlacementIdComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { lift, putDown } from '../services/carrying.ts'
import { heroOf } from '../services/heroes.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { note, stone, thingsOf } from './carry-rig.ts'
import { carriedOverLine, IDLE } from './carry-over-a-line-rig.ts'
import { FRAME_MS } from './over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'
import { type Field, ME, type Tile } from './two-heroes-rig.ts'

const PLAYERS = [ME, SECOND] as const
type Player = (typeof PLAYERS)[number]
type Run = Awaited<ReturnType<typeof carriedOverLine>>
type Scenes = readonly [led: MapScene, there: MapScene]

/** What is around somebody who stands at 0, 0 and looks to the right, and what comes of a press there. */
interface Row {
  readonly things?: readonly { readonly make: Make; readonly at: Tile }[]
  readonly walls?: readonly Tile[]
  readonly ponds?: readonly Tile[]
  readonly wells?: readonly Tile[]
  /** One can only wade in the water of this row, or has none. Deep water is a field of its own. */
  readonly isDeep?: boolean
  /** They have read the sign before. */
  readonly isSpent?: boolean
  /** A scene has the controls. */
  readonly isLocked?: boolean
  /** The action button, and the other one. */
  readonly free: readonly [action: string, other: string]
  readonly full: readonly [action: string, other: string]
  /** The word at the action button, with free hands and with full ones. */
  readonly words: readonly [free: string | null, full: string | null]
}

type Make = (id: string, at: Tile) => NonNullable<Field['things']>[number]
const TRIGGER = { type: 'trigger', on: 'action-button' }
const HELLO = { type: 'dialogue', lines: ['Hello'] }
const thingOf =
  (...components: readonly unknown[]): Make =>
  (id, at) => ({ id, at, components })
const SIGN = thingOf({ type: 'collision' }, TRIGGER, HELLO)
const WORDS_IN_THE_GROUND = thingOf(TRIGGER, HELLO)
const FRONT: Tile = [1, 0]
const LAKE: readonly Tile[] = [FRONT, [2, 0], [3, 0]]

const ROWS: Readonly<Record<string, Row>> = {
  nothing: { free: ['nothing', 'nothing'], full: ['throws 3 far', 'puts down 1,0'], words: [null, 'Throw'] },
  'a stone': {
    things: [{ make: stone, at: FRONT }],
    free: ['lifts stone', 'nothing'],
    full: ['puts down 0,-1', 'puts down 0,-1'],
    words: ['Lift', 'Put down'],
  },
  'a stone beside them': {
    things: [{ make: stone, at: [0, 1] }],
    free: ['nothing', 'nothing'],
    full: ['throws 3 far', 'puts down 1,0'],
    words: [null, 'Throw'],
  },
  'a sign one can lift': {
    things: [{ make: note, at: FRONT }],
    free: ['uses note', 'lifts note'],
    full: ['uses note', 'puts down 0,-1'],
    words: ['Read', 'Read'],
  },
  'a sign': {
    things: [{ make: SIGN, at: FRONT }],
    free: ['uses sign', 'nothing'],
    full: ['uses sign', 'puts down 0,-1'],
    words: ['Read', 'Read'],
  },
  'a sign that says no more': {
    things: [{ make: thingOf({ type: 'collision' }, { ...TRIGGER, once: true }, HELLO), at: FRONT }],
    isSpent: true,
    free: ['nothing', 'nothing'],
    full: ['puts down 0,-1', 'puts down 0,-1'],
    words: [null, 'Put down'],
  },
  'a sign beside them': {
    things: [{ make: SIGN, at: [0, 1] }],
    free: ['uses sign', 'nothing'],
    full: ['throws 3 far', 'puts down 1,0'],
    words: ['Read', 'Throw'],
  },
  'somebody who talks': {
    things: [{ make: thingOf({ type: 'collision' }, TRIGGER, { ...HELLO, speaker: 'Ida' }), at: FRONT }],
    free: ['uses sign', 'nothing'],
    full: ['uses sign', 'puts down 0,-1'],
    words: ['Talk', 'Talk'],
  },
  'something without words': {
    things: [{ make: thingOf({ type: 'collision' }, TRIGGER), at: FRONT }],
    free: ['uses sign', 'nothing'],
    full: ['puts down 0,-1', 'puts down 0,-1'],
    words: [null, 'Put down'],
  },
  'somebody whose words are not written yet': {
    things: [
      { make: thingOf({ type: 'collision' }, TRIGGER, { type: 'dialogue', speaker: 'Ida', lines: [] }), at: FRONT },
    ],
    free: ['uses sign', 'nothing'],
    full: ['puts down 0,-1', 'puts down 0,-1'],
    words: [null, 'Put down'],
  },
  'a stone on words in the ground': {
    things: [
      { make: WORDS_IN_THE_GROUND, at: FRONT },
      { make: stone, at: FRONT },
    ],
    free: ['uses sign, lifts stone', 'nothing'],
    full: ['uses sign', 'puts down 0,-1'],
    words: ['Read', 'Read'],
  },
  'a wall': {
    walls: [FRONT],
    free: ['nothing', 'nothing'],
    full: ['puts down 0,-1', 'puts down 0,-1'],
    words: [null, 'Put down'],
  },
  'deep water': {
    ponds: LAKE,
    isDeep: true,
    free: ['nothing', 'nothing'],
    full: ['throws into 3,0', 'puts down 0,-1'],
    words: [null, 'Throw'],
  },
  'water to wade in': {
    ponds: LAKE,
    free: ['nothing', 'nothing'],
    full: ['throws into 3,0', 'puts down 0,-1'],
    words: [null, 'Throw'],
  },
  'a wish at deep water': {
    ponds: LAKE,
    isDeep: true,
    things: [{ make: WORDS_IN_THE_GROUND, at: FRONT }],
    free: ['uses sign', 'nothing'],
    full: ['uses sign', 'puts down 0,-1'],
    words: ['Read', 'Read'],
  },
  'a well': {
    wells: [FRONT],
    free: ['nothing', 'nothing'],
    full: ['throws into 1,0', 'puts down 0,-1'],
    words: [null, 'Throw'],
  },
  'a wish at a well': {
    wells: [FRONT],
    things: [{ make: WORDS_IN_THE_GROUND, at: FRONT }],
    free: ['uses sign', 'nothing'],
    full: ['throws into 1,0', 'puts down 0,-1'],
    words: ['Read', 'Throw'],
  },
  'a well one step further': {
    wells: [[2, 0]],
    free: ['nothing', 'nothing'],
    full: ['throws into 2,0', 'puts down 1,0'],
    words: [null, 'Throw'],
  },
  'a stone, while a scene has the controls': {
    things: [{ make: stone, at: FRONT }],
    isLocked: true,
    free: ['nothing', 'nothing'],
    full: ['nothing', 'nothing'],
    words: [null, null],
  },
}

/** One row of the table below the other, and the one who leads to the left of whoever plays along. */
const HIGH = 4
const COLUMNS = { [ME]: 3, [SECOND]: 12 } as const
const placeIn = (row: number, who: Player): Tile => [COLUMNS[who], 2 + HIGH * row]

function fieldOf(rows: readonly Row[], hasLoads: boolean): Partial<Field> {
  const tiles = (which: 'walls' | 'ponds' | 'wells') => each((row, on) => (row[which] ?? []).map(on))
  const each = <T>(of: (row: Row, on: (tile: Tile) => Tile, name: string) => readonly T[]): T[] =>
    rows.flatMap((row, i) =>
      PLAYERS.flatMap((who) => {
        const [left, top] = placeIn(i, who)
        return of(row, ([x, y]) => [left + x, top + y], `${i} ${who}`)
      }),
    )
  return {
    start: [0, 0],
    size: [18, HIGH * rows.length + 2],
    walls: tiles('walls'),
    ponds: tiles('ponds'),
    wells: tiles('wells'),
    isDeep: rows.some(({ isDeep }) => isDeep),
    things: each(({ things = [] }, on, name) => [
      ...things.map(({ make, at }) =>
        make(`${make === stone ? 'stone' : make === note ? 'note' : 'sign'} ${name}`, on(at)),
      ),
      ...(hasLoads ? [stone(`load ${name}`, on([-2, 0]))] : []),
    ]),
  }
}

/** What `who` does on `scene` from now on, in words, as seen from `from`. */
function watch(scene: MapScene, who: Player, [left, top]: Tile) {
  const plain = (id: string) => id.split(' ')[0]
  const did: string[] = []
  const now = thingsOf(scene)
  const had = now.carried(who)
  const heard = [
    scene.mapEvents.on(EngineEvent.THING_THROWN, ({ playerId, aim, into, steps }) => {
      if (playerId !== who) return
      did.push(into && aim ? `throws into ${aim.tileX - left},${aim.tileY - top}` : `throws ${steps} far`)
    }),
    scene.mapEvents.on(EngineEvent.TRIGGER_FIRED, ({ entityId, by, playerId }) => {
      const id = scene.world.entityManager.getById(entityId)?.get(PlacementIdComponent)?.id
      if (by === 'action-button' && playerId === who && id) did.push(`uses ${plain(id)}`)
    }),
  ]
  return () => {
    for (const one of heard) one.close()
    const has = now.carried(who)
    // To lift something is a use of it, too, where the run is led.
    if (has && has !== had)
      return [...did.filter((one) => one !== `uses ${plain(has)}`), `lifts ${plain(has)}`].join(', ')
    const at = had && !has && !did.some((one) => one.startsWith('throws')) ? now.tileOfThing(had) : null
    if (at) did.push(`puts down ${at[0] - left},${at[1] - top}`)
    return did.join(', ') || 'nothing'
  }
}

/** `who` presses `button`. Tells what came of it, and what they saw of it at their own device at once. */
async function press(run: Run, [led, there]: Scenes, who: Player, at: Tile, button: 0 | 1) {
  const wish = who === ME ? run.mine : run.device(who).wish
  const [does, sees] = [watch(led, who, at), watch(there, who, at)]
  Object.assign(wish, button === 0 ? { actionHeld: true } : { attackHeld: true })
  await run.pass(2 * FRAME_MS)
  const seen = sees()
  await run.pass(2 * FRAME_MS)
  Object.assign(wish, IDLE)
  await run.pass(150)
  const did = does()
  // A text holds everybody up, at the other device a little longer.
  const isReading = () => SessionState.get(led, DialogueStateComponent) !== null
  const hasRead = isReading()
  for (let i = 0; i < 20 && isReading(); i++) {
    Object.assign(wish, { actionHeld: i % 2 === 0 })
    await run.pass(100)
  }
  Object.assign(wish, IDLE)
  if (hasRead) await run.pass(300)
  return { did, seen }
}

/** They go from row to row, and each presses `button` there. */
async function play(rows: readonly (readonly [string, Row])[], hands: 'free' | 'full', button: 0 | 1) {
  const run = await carriedOverLine(
    1,
    fieldOf(
      rows.map(([, row]) => row),
      hands === 'full',
    ),
  )
  const scenes: Scenes = [run.leader.scene(), run.devices[0].game.scene()]
  const [led, there] = scenes
  for (const [i, [name, row]] of rows.entries()) {
    for (const who of PLAYERS) {
      const hero = heroOf(led, who)
      if (hero) putDown(led.mapResource, hero)
      await run.stand(who, placeIn(i, who), 'right', FRAME_MS)
      if (row.isSpent) await press(run, scenes, who, placeIn(i, who), 0)
      const load = thingsOf(led).thing(`load ${i} ${who}`)
      if (hero && load) lift(led, led.mapResource, hero, load)
    }
    if (row.isLocked) SessionState.set(led, new ControlLockComponent())
    await run.pass(400)
    const words = [led, there].map((scene) => thingsOf(scene).word())
    const mine = await press(run, scenes, ME, placeIn(i, ME), button)
    const theirs = await press(run, scenes, SECOND, placeIn(i, SECOND), button)
    if (row.isLocked) SessionState.unset(led, ControlLockComponent)
    const does = row[hands][button]
    const word = row.words[hands === 'free' ? 0 : 1]
    // What is used there answers only once the leader has heard the press.
    const seen = does.split(', ').find((one) => !one.startsWith('uses')) ?? 'nothing'
    expect([name, words, mine.did, theirs.did, theirs.seen]).toStrictEqual([name, [word, word], does, does, seen])
  }
}

export default async () => {
  await describe('a press of a button', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
    const all = Object.entries(ROWS)
    const fields = [all.filter(([, { isDeep }]) => !isDeep), all.filter(([, { isDeep }]) => isDeep)]
    for (const hands of ['free', 'full'] as const)
      for (const button of [0, 1] as const)
        await it(
          `does the same for whoever leads and whoever plays along: ${hands} hands, the ${button === 0 ? 'action' : 'other'} button`,
          async () => {
            for (const rows of fields) await play(rows, hands, button)
          },
          { timeout: 30_000 },
        )

    await it('says what comes of it before a door to a map that is gone: every door has them put it down', async () => {
      const make = thingOf({ type: 'collision' }, TRIGGER, { type: 'teleport', targetMapId: 'gone' })
      const things = [
        make('door 1', [4, 2]),
        make('door 2', [9, 2]),
        stone('stone 1', [1, 2]),
        stone('stone 2', [6, 2]),
      ]
      const run = await carriedOverLine(1, { start: [0, 0], size: [12, 5], things })
      const scenes: Scenes = [run.leader.scene(), run.devices[0].game.scene()]
      const [led] = scenes
      for (const [who, at, id] of [
        [ME, [3, 2], 'stone 1'],
        [SECOND, [8, 2], 'stone 2'],
      ] as const) {
        await run.stand(who, at, 'right', FRAME_MS)
        const [hero, load] = [heroOf(led, who), thingsOf(led).thing(id)]
        if (hero && load) lift(led, led.mapResource, hero, load)
      }
      await run.pass(400)
      expect(scenes.map((scene) => thingsOf(scene).word())).toStrictEqual(['Put down', 'Put down'])
      expect((await press(run, scenes, ME, [3, 2], 0)).did).toBe('uses door, puts down 0,-1')
      expect((await press(run, scenes, SECOND, [8, 2], 0)).did).toBe('uses door, puts down 0,-1')
    })

    await it('takes the word off a switch for everybody once somebody has pressed it', async () => {
      const PRESSED = { type: 'actions', actions: [{ type: 'set-flag', flag: 'is-lit', value: true }] }
      const make = thingOf({ type: 'collision' }, { ...TRIGGER, once: true }, PRESSED)
      const run = await carriedOverLine(1, { start: [0, 0], size: [8, 5], things: [make('switch', [3, 2])] })
      const scenes: Scenes = [run.leader.scene(), run.devices[0].game.scene()]
      await run.stand(ME, [2, 2], 'right', FRAME_MS)
      await run.stand(SECOND, [4, 2], 'left', FRAME_MS)
      await run.pass(400)
      const words = () => scenes.map((scene) => thingsOf(scene).word())
      expect(words()).toStrictEqual(['Press', 'Press'])
      await press(run, scenes, ME, [2, 2], 0)
      await run.pass(400)
      expect(words()).toStrictEqual([null, null])
    })
  })
}
