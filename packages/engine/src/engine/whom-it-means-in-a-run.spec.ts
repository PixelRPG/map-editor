/** Whom each step of a list and each condition means while several play: the table in the concept document, row by row. */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { Buttons } from 'excalibur'
import {
  CameraFocusComponent,
  conditionStateFor,
  emptyPlayerRecord,
  emptySaveRecord,
  GameSaveStateComponent,
  heldViewOf,
  PlacementIdComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { friendsOf, type PlayerRecord } from '../format/save-record.ts'
import { runConditionState } from '../services/run-condition-state.ts'
import { applyItemUpsert, applyRoutineUpsert } from '../sync/project-operations.ts'
import { ACTION_TYPES, type ActionData } from '../types/data/ActionData.ts'
import { type Condition, type ConditionLeaf, evaluateCondition, questionKey } from '../types/data/Condition.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { asks } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { ME, TWO, talk } from './talk-rig.ts'
import { tileOf } from './two-heroes-rig.ts'

const DOCUMENT = '../../docs/concepts/game-systems.md'
const HEADING = '### Whom a step or a condition means'

type Kind = ActionData['type']
type Asked = Extract<ConditionLeaf, { type: string }>['type']

const gold = (amount: number): ActionData => ({ id: `gold${amount}`, type: 'change-gold', amount })
const pears = (qty: number): Condition => ({ type: 'has-item', itemId: 'pear', qty })

/** What the document says of a step, a list with it, and what is other afterwards when the second player set it off. */
interface Row {
  readonly means: string
  readonly list: readonly Record<string, unknown>[]
  readonly changes: readonly string[]
}

/*
 * Before each list: both are hurt (1 of 5), have 10 gold and wear a cloak. The
 * first one has two pears and the second one has one.
 */
const STEPS: Readonly<Record<Kind, Row>> = {
  'leave-trace': {
    means: 'the starter',
    list: [{ type: 'leave-trace', spriteSetId: 'floor', spriteId: 1, tiles: 3 }],
    changes: ['a trace of number 2'],
  },
  'show-text': {
    means: 'everybody sees it, the turn reads on',
    list: [{ type: 'show-text', text: 'Hello' }],
    changes: ['a text for number 2'],
  },
  ask: {
    means: 'everybody sees it, the turn answers',
    list: [{ type: 'ask', prompt: 'Now?', options: [{ id: 'yes', label: 'Yes', actions: [gold(1)] }] }],
    changes: ['a question for number 2', 'two: 11 gold'],
  },
  // The first thing in the bag is the cloak they wear: they take it off.
  'open-bag': {
    means: 'the starter',
    list: [{ type: 'open-bag' }],
    changes: ['a question for number 2', 'two: wears nothing'],
  },
  'give-item': {
    means: 'the starter',
    list: [{ type: 'give-item', itemId: 'pear', qty: 3 }],
    changes: ['two: 4 pears'],
  },
  'take-item': {
    means: 'the starter first, then the others of the group',
    list: [{ type: 'take-item', itemId: 'pear', qty: 2 }],
    changes: ['me: 1 pears', 'two: 0 pears'],
  },
  'change-gold': { means: 'the starter', list: [gold(5)], changes: ['two: 15 gold'] },
  heal: {
    means: 'the starter; everybody who plays where nobody set the list off',
    list: [{ type: 'heal', amount: 'full' }],
    changes: ['two: 5 hearts'],
  },
  equip: {
    means: 'the starter',
    list: [
      { type: 'give-item', itemId: 'coat', qty: 1 },
      { type: 'equip', itemId: 'coat' },
    ],
    changes: ['two: wears coat'],
  },
  unequip: { means: 'the starter', list: [{ type: 'unequip', slot: 'body' }], changes: ['two: wears nothing'] },
  'move-route': {
    means: 'the starter’s hero, where it says the player',
    list: [{ type: 'move-route', target: 'player', steps: [{ kind: 'walk', dir: 'down', tiles: 2 }] }],
    changes: ['two: on 6,7'],
  },
  'friend-join': {
    means: 'the starter; three at most for the group',
    list: [{ type: 'friend-join', target: 'this' }],
    changes: ['two: 1 friends'],
  },
  'friend-leave': {
    means: 'whoever it names, whoever they walk with; all = all of the group',
    list: [{ type: 'friend-join', target: 'this' }, { type: 'friend-leave' }],
    changes: [],
  },
  'set-flag': {
    means: 'the world, once for all',
    list: [{ type: 'set-flag', flag: 'count', value: 7 }],
    changes: ['count is 7'],
  },
  'change-counter': {
    means: 'the world, once for all',
    list: [{ type: 'change-counter', flag: 'count', amount: 2 }],
    changes: ['count is 2'],
  },
  'go-away': {
    means: 'the world, once for all',
    list: [{ type: 'go-away', target: 'this' }],
    changes: ['olaf is gone'],
  },
  teleport: {
    means: 'everybody',
    list: [{ type: 'teleport', targetMapId: 'cave', targetTileX: 3, targetTileY: 3 }],
    changes: ['me: in the cave', 'two: in the cave'],
  },
  'save-game': { means: 'everybody', list: [{ type: 'save-game' }], changes: ['all: save-point-reached'] },
  'end-game': { means: 'everybody', list: [{ type: 'end-game' }], changes: ['all: ending-reached'] },
  'play-sfx': {
    means: 'everybody at this screen',
    list: [{ type: 'play-sfx', sound: 'builtin:open' }],
    changes: ['all: play-sfx-requested'],
  },
  'show-sign': {
    means: 'everybody at this screen; over the starter’s hero, where it says the player',
    list: [{ type: 'show-sign', target: 'player', sign: 'heart' }],
    changes: ['a heart over number 2'],
  },
  'change-music': {
    means: 'everybody at this screen',
    list: [{ type: 'change-music', to: 'none' }],
    changes: ['all: music-change-requested'],
  },
  'change-mood': {
    means: 'everybody at this screen',
    list: [{ type: 'change-mood', mood: 'night' }],
    changes: ['all: mood-change-requested'],
  },
  'camera-look-at': {
    means: 'everybody at this screen',
    list: [{ type: 'camera-look-at', target: 'tile', tileX: 1, tileY: 1 }],
    changes: ['all: look elsewhere'],
  },
  wait: { means: 'everybody at this screen', list: [{ type: 'wait', ms: 50 }, gold(1)], changes: ['two: 11 gold'] },
  if: {
    means: 'as the table below; what is in it keeps the starter',
    list: [asks(pears(3), [gold(1)], [])],
    changes: ['two: 11 gold'],
  },
  repeat: {
    means: 'keeps the starter',
    list: [{ type: 'repeat', times: 3, actions: [gold(1)] }],
    changes: ['two: 13 gold'],
  },
  stop: { means: 'keeps the starter', list: [gold(1), { type: 'stop' }, gold(1)], changes: ['two: 11 gold'] },
  'call-routine': {
    means: 'keeps the starter',
    list: [{ type: 'call-routine', routineId: 'pay' }],
    changes: ['two: 14 gold'],
  },
}

const askedBy = { kind: 'thing', id: 'olaf' } as const
/** A condition, what the document says of it, and how one single player makes it true; `null` = the world does. */
const CONDITIONS: Readonly<
  Record<Asked, { means: string; when: Condition; has: ((player: PlayerRecord) => void) | null; playing?: number }>
> = {
  'flag-is': { means: 'the world', when: { type: 'flag-is', flag: 'open' }, has: null },
  counter: { means: 'the world', when: { type: 'counter', flag: 'count', op: '≥', value: 3 }, has: null },
  'has-item': {
    means: 'the group, all bags together',
    when: pears(2),
    has: (player) => {
      player.bag.pear = 2
    },
  },
  'has-gold': {
    means: 'the starter; outside a list whoever has the most',
    when: { type: 'has-gold', amount: 5 },
    has: (player) => {
      player.gold = 5
    },
  },
  'comes-along': {
    means: 'the group: with anybody',
    when: { type: 'comes-along', entityId: 'ann' },
    has: (player) => {
      player.friend = { mapId: 'room', placementId: 'p-ann', entityId: 'ann' }
    },
  },
  'talked-to': {
    means: 'the group: anybody has',
    when: { type: 'talked-to', entityId: 'ann' },
    has: (player) => {
      player.talkedTo = ['ann']
    },
  },
  'task-done': {
    means: 'the group',
    when: { type: 'task-done', taskId: 'cake' },
    has: (player) => {
      player.doneTasks = ['cake']
    },
  },
  answered: {
    means: 'the group: the last answer anybody gave',
    when: { type: 'answered', askedBy, askId: 'q', optionId: 'yes' },
    has: (player) => {
      player.answers = { [questionKey(askedBy, 'q')]: 'yes' }
    },
  },
  players: {
    means: 'everybody with a hero in the game now, also who sits out',
    when: { type: 'players', atLeast: 2 },
    has: null,
    playing: 2,
  },
}

/** The two tables under the heading: what is in the first column, and what the second one says of it. */
function rowsOfDocument(): Record<string, string> {
  const [, after = ''] = readFileSync(DOCUMENT, 'utf8').split(`${HEADING}\n`)
  const [section] = after.split(/\n#{2,3} /)
  const rows = section.split('\n').filter((line) => line.startsWith('| `'))
  return Object.fromEntries(
    rows.flatMap((line) => {
      const [, kinds, means] = line.split('|').map((cell) => cell.trim())
      return [...kinds.matchAll(/`([^`]+)`/g)].map(([, kind]) => [kind, means])
    }),
  )
}

/** Told to everybody or to nobody in particular. */
const TOLD = [
  EngineEvent.SAVE_POINT_REACHED,
  EngineEvent.ENDING_REACHED,
  EngineEvent.PLAY_SFX_REQUESTED,
  EngineEvent.MUSIC_CHANGE_REQUESTED,
  EngineEvent.MOOD_CHANGE_REQUESTED,
] as const

/** Plays `list` as the second player, or as nobody, and says in words what is other than before. */
async function played(
  list: readonly Record<string, unknown>[],
  by: 'action-button' | 'auto' = 'action-button',
  richer?: readonly [playerId: string, amount: number],
) {
  // One that starts by itself waits until everything below is as it says.
  const ready: ActionData[] = [{ id: 'ready', type: 'wait', ms: by === 'auto' ? 500 : 1 }]
  const actions = list.map((step, i) => ({ id: `s${i}`, ...step }) as ActionData)
  const game = await talk(
    [...ready, ...actions],
    undefined,
    by,
    [{ type: 'movement', tilesPerSec: 4 }],
    false,
    (data) => {
      applyItemUpsert(data, { id: 'cloak', name: 'Cloak', kind: 'gear', slot: 'body' })
      applyItemUpsert(data, { id: 'coat', name: 'Coat', kind: 'gear', slot: 'body' })
      applyRoutineUpsert(data, { id: 'pay', name: 'Pay', actions: [gold(4)] })
    },
  )
  const { events } = game.engine
  const said = new Set<string>()
  for (const type of TOLD) {
    events.on(type, (event: object) => void said.add(`${'playerId' in event ? 'one' : 'all'}: ${type}`))
  }
  events.on(EngineEvent.SIGN_REQUESTED, ({ who, sign }) => {
    said.add(`a ${sign} over number ${'playerId' in who && who.playerId === TWO ? 2 : 1}`)
  })
  events.on(EngineEvent.TRACE_REQUESTED, ({ playerId }) => {
    said.add(`a trace of number ${playerId === TWO ? 2 : 1}`)
  })
  const now = () => {
    const save = SessionState.get(game.scene(), GameSaveStateComponent)?.record
    const people = [ME, TWO].flatMap((id) => {
      const { bag = {}, gold: coins, equipped } = save?.players[id] ?? {}
      const hero = game.find(id)
      return [
        `${coins} gold`,
        `${bag.pear ?? 0} pears`,
        `wears ${equipped?.body ?? 'nothing'}`,
        `${hero?.get(StatsRuntimeComponent)?.hp} hearts`,
        game.engine.currentMapId === 'room' ? `on ${hero && tileOf(hero)}` : `in the ${game.engine.currentMapId}`,
        `${save?.players[id] ? friendsOf(save.players[id]).length : 0} friends`,
      ].map((words) => `${id === ME ? 'me' : 'two'}: ${words}`)
    })
    const isElsewhere = game.engine.currentMapId !== 'room'
    const olaf =
      isElsewhere ||
      game.scene().world.entities.some((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'olaf')
    return [...people, `count is ${save?.world.flags.count}`, `olaf is ${olaf ? 'there' : 'gone'}`]
  }
  for (const [playerId, qty] of [
    [ME, 2],
    [TWO, 1],
  ] as const) {
    game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'pear', qty, playerId })
    game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'cloak', qty: 1, playerId })
    game.engine.mapEvents?.emit(EngineEvent.EQUIP_REQUESTED, { itemId: 'cloak', playerId })
    game.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 10, playerId })
    const live = game.find(playerId)?.get(StatsRuntimeComponent)
    if (live) live.hp = 1
  }
  if (richer) game.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: richer[1], playerId: richer[0] })
  said.clear()
  const before = new Set(now())
  if (by === 'action-button') game.begin(TWO)
  for (let i = 0; i < 90; i++) {
    const number = game.number()
    if (game.ask()) said.add(`a question for number ${number}`)
    else if (game.text() !== null) said.add(`a text for number ${number}`)
    if (SessionState.get(game.scene(), CameraFocusComponent)) said.add('all: look elsewhere')
    if (game.text() === null) game.frame()
    else if (number === undefined) game.press('keys', 'ok')
    else game.button(0, Buttons.Face1)
    await game.engine.whenSettled()
  }
  return [...said, ...now().filter((words) => !before.has(words))].sort()
}

export default async () => {
  await describe('whom a step or a condition means', async () => {
    await it('stands in the document for each there is, and nothing else does', async () => {
      const here = [...Object.entries(STEPS), ...Object.entries(CONDITIONS)].map(([kind, { means }]) => [kind, means])
      const document = rowsOfDocument()
      expect(Object.keys(document).sort()).toStrictEqual(here.map(([kind]) => kind).sort())
      expect(document).toStrictEqual(Object.fromEntries(here))
      expect(ACTION_TYPES.filter((type) => !(type in document))).toStrictEqual([])
    })

    await it('is the group for a condition, whoever of them it is and whoever asks', async () => {
      for (const [kind, { when, has, playing = 1 }] of Object.entries(CONDITIONS)) {
        const asked = (holder: string | null, isOn = holder !== null) => {
          const record = emptySaveRecord()
          record.world.flags = { open: isOn, count: isOn ? 3 : 0 }
          for (const id of [ME, TWO, 'player-3']) {
            record.players[id] = emptyPlayerRecord()
            if (id === holder) has?.(record.players[id])
          }
          const run = { ...record, playing: isOn ? playing : 1 }
          const list = evaluateCondition(when, runConditionState(run, null))
          const state = evaluateCondition(when, conditionStateFor(record.world, null, heldViewOf(run)))
          return [list, state]
        }
        expect([kind, asked(null)]).toStrictEqual([kind, [false, false]])
        for (const holder of [ME, TWO, 'player-3']) expect([kind, asked(holder)]).toStrictEqual([kind, [true, true]])
      }
    })
  })

  await describe('a list the second player set off', async () => {
    if (!DOM_AVAILABLE) return

    for (const [kind, { list, changes }] of Object.entries(STEPS)) {
      await it(`does for "${kind}" what the table says`, async () => {
        expect(await played(list)).toStrictEqual([...changes].sort())
      })
    }
  })

  await describe('a list that asks for coins', async () => {
    if (!DOM_AVAILABLE) return
    const toll = [asks({ type: 'has-gold', amount: 12 }, [gold(-12)], [gold(1)])]

    await it('looks into the purse it takes them from, not into a fuller one', async () => {
      expect(await played([gold(2), ...toll])).toStrictEqual(['two: 0 gold'])
      expect(await played(toll, 'action-button', [ME, 90])).toStrictEqual(['two: 11 gold'])
      expect(await played(toll, 'auto', [TWO, 90])).toStrictEqual(['me: 11 gold'])
    })
  })

  await describe('a list nobody set off', async () => {
    if (!DOM_AVAILABLE) return

    await it('heals everybody who plays, and gives to the first one', async () => {
      const list = [{ type: 'heal', amount: 'full' }, gold(5), { type: 'give-item', itemId: 'pear', qty: 1 }]
      expect(await played(list, 'auto')).toStrictEqual(['me: 15 gold', 'me: 3 pears', 'me: 5 hearts', 'two: 5 hearts'])
    })
  })
}
