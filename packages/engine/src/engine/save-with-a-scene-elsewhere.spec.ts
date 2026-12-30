/** Somebody saves while a scene is under way on another map: nothing of it is lost, and nothing is saved half done. */

import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'
import {
  AskStateComponent,
  ControlLockComponent,
  DialogueStateComponent,
  GameOverStateComponent,
  GameSaveStateComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { heroesIn } from '../services/heroes.ts'
import { whose } from '../services/hero-arrival.ts'
import { pauseRun } from '../services/run-pause.ts'
import { type SaveFailure, SaveRefusal, saveRefusal, whoHoldsUp } from '../services/save-refusal.ts'
import { type SaveSlotId, SaveWrite } from '../services/save-store.ts'
import { seatPlayers } from '../services/seats.ts'
import { isPutAway } from '../services/scene-life.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { type Apart, apart } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { ME } from './two-heroes-rig.ts'

const text = (id: string) => ({ id, type: 'show-text', text: id }) as ActionData
const flag = (name: string) => ({ id: `flag-${name}`, type: 'set-flag', flag: name, value: true }) as ActionData
const ask = (id: string, cancelOptionId?: string) =>
  ({
    id,
    type: 'ask',
    prompt: 'Well?',
    ...(cancelOptionId && { cancelOptionId }),
    options: [
      { id: 'yes', label: 'Yes', actions: [text('good'), flag(`${id}-yes`)] },
      { id: 'no', label: 'No', actions: [text('pity'), flag(`${id}-no`)] },
    ],
  }) as ActionData
const door = { id: 'out', type: 'teleport', targetMapId: 'room', targetTileX: 2, targetTileY: 3 } as ActionData
const WALK = {
  id: 'walk',
  type: 'move-route',
  target: 'player',
  steps: [{ kind: 'walk', dir: 'right', tiles: 2 }],
} as ActionData

/** Of everything a list leaves behind: things, gold, a flag, a task, a friend, a place. */
const STORY: readonly ActionData[] = [
  text('hello'),
  { id: 'gift', type: 'give-item', itemId: 'apple', qty: 2 } as ActionData,
  { id: 'gold', type: 'change-gold', amount: 7 } as ActionData,
  WALK,
  text('come'),
  flag('told'),
  { id: 'join', type: 'friend-join', target: 'this' } as ActionData,
  text('bye'),
  { id: 'wait', type: 'wait', ms: 3000 } as ActionData,
  { id: 'count', type: 'change-counter', flag: 'walks', amount: 1 } as ActionData,
]

const worldOf = (scene: Scene) => JSON.stringify(SessionState.get(scene, GameSaveStateComponent)?.world)

/** Somebody in the cave whose list is `actions`. */
const ann = (actions: readonly ActionData[], more: readonly unknown[] = []): Apart => ({
  tells: 'ann',
  figures: {
    ann: [
      { type: 'movement', tilesPerSec: 4 },
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions },
      ...more,
    ],
  },
  tasks: [{ id: 'meet', title: 'Meet Ann', doneWhen: { type: 'flag-is', flag: 'told' } }],
})

/** Ann in the cave, who is `more` than a person with words, tells `actions` to the second player, who has begun to listen. */
async function told(actions: readonly ActionData[], others = [SECOND], more: readonly unknown[] = []) {
  const game = await apart({ ...ann(actions, more), others })
  const { cave, frame, engine, saved } = game
  const failures: SaveFailure[] = []
  engine.events.on(EngineEvent.SAVE_FAILED, ({ reason }) => void failures.push(reason))
  const isOpen = () =>
    [DialogueStateComponent, AskStateComponent, ControlLockComponent].some((one) => SessionState.get(cave, one))
  game.tell()
  frame(2)
  return {
    ...game,
    failures,
    isOpen,
    /** As somebody does who is there: read every text, and give every question that answer. */
    watch(optionId = 'no') {
      for (let i = 0; i < 2000 && isOpen(); i++) {
        if (SessionState.get(cave, DialogueStateComponent))
          cave.mapEvents.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
        if (SessionState.get(cave, AskStateComponent)) cave.mapEvents.emit(EngineEvent.ASK_ANSWERED, { optionId })
        frame()
      }
      if (isOpen()) throw new Error('the scene does not end')
    },
    leave() {
      game.away(SECOND)
      frame()
    },
    async save(slotId: SaveSlotId = '1'): Promise<SaveFile | undefined> {
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId })
      return (await saved()).at(-1)
    },
  }
}

export default async () => {
  await describe('a save by hand while somebody is away in the middle of a scene', async () => {
    if (!DOM_AVAILABLE) return

    await it('holds the same as after the whole of it was watched', async () => {
      const watched = await told(STORY)
      watched.watch()
      const expected = (await watched.save())?.record
      expect(expected?.players[SECOND].gold).toBe(7)
      const world = JSON.stringify(expected?.world)
      expect(['told', 'walks'].filter((what) => !world.includes(what))).toStrictEqual([])
      const { talkedTo, friend } = expected?.players[SECOND] ?? {}
      expect([talkedTo, friend?.entityId, expected?.players[ME].doneTasks]).toStrictEqual([['ann'], 'ann', ['meet']])
      const left = await told(STORY)
      left.leave()
      // Who asks for it is on a page of the pause menu.
      pauseRun(left.scene())
      expect(left.isOpen()).toBe(true)
      const record = (await left.save())?.record
      expect(record?.players).toStrictEqual(expected?.players)
      expect(record?.world).toStrictEqual(expected?.world)
      expect(left.failures).toStrictEqual([])
    })

    await it('leaves a scene that is over to whoever comes back', async () => {
      const { leave, save, back, frame, isOpen, player } = await told(STORY)
      leave()
      await save()
      expect(isOpen()).toBe(false)
      back(SECOND)
      frame(60)
      expect([isOpen(), player(SECOND)?.bag]).toStrictEqual([false, { apple: 2 }])
    })

    await it('ends a text that no scene has opened', async () => {
      const { leave, save, say, watch, frame, text } = await told([])
      watch()
      say()
      frame()
      leave()
      expect((await save()) === undefined).toBe(false)
      expect(text() === null).toBe(true)
    })

    await it('answers a question with the way out, also one further on', async () => {
      const { leave, save } = await told([ask('first', 'no'), text('and'), ask('second', 'no')])
      leave()
      const flags = JSON.stringify((await save())?.record.world)
      expect(['first-no', 'second-no', 'first-yes', 'second-yes'].map((name) => flags.includes(name))).toStrictEqual([
        true,
        true,
        false,
        false,
      ])
    })

    await it('is refused with a question that has none, and nothing of the scene is passed over', async () => {
      for (const actions of [[ask('now')], [text('hm'), flag('begun'), ask('later')]]) {
        const { engine, leave, save, failures, isOpen, scene, cave } = await told(actions)
        leave()
        const before = worldOf(scene())
        const open = SessionState.get(cave, DialogueStateComponent)
        expect(await save()).toBeUndefined()
        expect(failures).toStrictEqual([SaveRefusal.Away])
        expect([isOpen(), SessionState.get(cave, DialogueStateComponent) === open]).toStrictEqual([true, true])
        expect(worldOf(scene())).toBe(before)
        expect(saveRefusal(scene(), { isGuest: false, localPlayerId: ME })).toBe(SaveRefusal.Away)
        expect(whoHoldsUp(scene(), ME)).toStrictEqual({ number: 2 })
        const seat = { playerId: SECOND, source: { kind: 'line', awayMs: 0, name: 'Ben' } } as const
        seatPlayers(engine.excalibur, [{ playerId: ME, source: { kind: 'keyboard', part: 'whole' } }, seat], ME)
        expect(whoHoldsUp(scene(), ME)).toStrictEqual({ number: 2, name: 'Ben' })
      }
    })

    await it('leaves the scene alone when the slot is not free for it', async () => {
      const { leave, save, store, failures, isOpen } = await told(STORY)
      leave()
      store.read = async () => ({ damaged: true }) as never
      expect(await save()).toBeUndefined()
      expect([failures, isOpen()]).toStrictEqual([[SaveWrite.HoldsDamaged], true])
    })

    await it('is not taken any more when the others have gone on meanwhile', async () => {
      const { leave, save, store, engine, cave, isOpen } = await told(STORY)
      leave()
      store.read = async () => {
        await engine.loadMap('cave', { keepRuntimeMode: true })
        return null
      }
      expect(await save()).toBeUndefined()
      expect([isPutAway(cave), isOpen()]).toStrictEqual([false, true])
    })

    await it('takes them through a door the scene leads to', async () => {
      const { leave, save, cave, back, frame, scene } = await told([text('go'), door])
      leave()
      const { mapId, tileX, tileY } = (await save())?.record.players[SECOND] ?? {}
      expect([mapId, tileX, tileY]).toStrictEqual(['room', 2, 3])
      frame(2)
      expect(isPutAway(cave)).toBe(true)
      back(SECOND)
      frame(2)
      expect(heroesIn(scene()).map(whose)).toStrictEqual([ME, SECOND])
    })

    await it('is refused when the scene is the end of the story', async () => {
      const { leave, save, failures, scene } = await told([
        text('so'),
        { id: 'end', type: 'end-game', text: 'The end' } as ActionData,
      ])
      leave()
      expect(await save()).toBeUndefined()
      expect([failures, SessionState.get(scene(), GameOverStateComponent)]).toStrictEqual([[SaveRefusal.Away], null])
    })
  })

  await describe('others on the map whose scene ended', async () => {
    if (!DOM_AVAILABLE) return

    await it('are saved by the game itself again when they are back', async () => {
      // A door takes whoever went through it, and a list that leads away would take both.
      const way = { type: 'teleport', targetMapId: 'room', targetTileX: 2, targetTileY: 3 }
      const game = await told([text('go')], [SECOND, THIRD], [way])
      const { leave, away, save, back, frame, cave, engine, saved, player } = game
      away(THIRD)
      leave()
      await save()
      frame(2)
      expect([isPutAway(cave), player(SECOND)?.mapId]).toStrictEqual([false, 'room'])
      back(THIRD)
      frame(2)
      cave.mapEvents.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1, playerId: THIRD })
      frame(3)
      engine.mapEvents?.emit(EngineEvent.PLAYER_LEAVES, {})
      expect((await saved()).length).toBe(1)
    })
  })

  await describe('a save the game takes by itself', async () => {
    if (!DOM_AVAILABLE) return

    await it('waits for the scene of somebody who is away, till it is over', async () => {
      const { leave, engine, saved, frame, back, watch, isOpen } = await told(STORY)
      leave()
      engine.mapEvents?.emit(EngineEvent.SAVE_POINT_REACHED, {})
      frame(60)
      expect([(await saved()).length, isOpen()]).toStrictEqual([0, true])
      back(SECOND)
      frame()
      watch()
      frame(30)
      expect((await saved()).length).toBe(1)
    })

    await it('does not end the scene, whoever wants it', async () => {
      const { leave, save, failures, isOpen } = await told(STORY)
      leave()
      expect(await save('auto')).toBeUndefined()
      expect([failures, isOpen()]).toStrictEqual([[SaveRefusal.Busy], true])
    })

    await it('comes too when they give up', async () => {
      const { leave, engine, saved, frame, sit } = await told(STORY)
      leave()
      engine.mapEvents?.emit(EngineEvent.SAVE_POINT_REACHED, {})
      frame()
      expect((await saved()).length).toBe(0)
      sit()
      frame(30)
      const [file] = await saved()
      expect(JSON.stringify(file?.record.world).includes('told')).toBe(true)
    })
  })

  await describe('a save while somebody plays a scene on another map', async () => {
    if (!DOM_AVAILABLE) return

    await it('is refused, and the scene goes on', async () => {
      const { save, failures, isOpen, watch } = await told(STORY)
      expect(await save()).toBeUndefined()
      expect([failures, isOpen()]).toStrictEqual([[SaveRefusal.Elsewhere], true])
      watch()
      expect((await save()) === undefined).toBe(false)
    })
  })

  await describe('the scene of somebody nobody waits for any more', async () => {
    if (!DOM_AVAILABLE) return

    await it('is brought to its end, with the first answer where there is no way out', async () => {
      const gift = { id: 'gift', type: 'give-item', itemId: 'apple', qty: 1 } as ActionData
      const { leave, sit, frame, cave, scene, player } = await told([ask('sure'), gift, ask('sorry', 'no')])
      leave()
      sit()
      frame(2)
      expect(isPutAway(cave)).toBe(true)
      const world = worldOf(scene())
      expect(['sure-yes', 'sorry-no', 'sure-no', 'sorry-yes'].map((name) => world.includes(name))).toStrictEqual([
        true,
        true,
        false,
        false,
      ])
      expect(player(ME)?.bag).toStrictEqual({ apple: 1 })
    })

    await it('uses nothing of a bag that is open, however full it is', async () => {
      const ids = ['pear', 'plum', 'fig', 'nut']
      const items = ids.map((id) => ({
        id,
        name: id,
        kind: 'thing' as const,
        use: { consumed: true, actions: [flag('eaten')] },
      }))
      const { cave, away, sit, frame, tell, player, scene } = await apart({
        ...ann([{ id: 'bag', type: 'open-bag' }]),
        items,
      })
      for (const itemId of ids) cave.mapEvents.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty: 1, playerId: SECOND })
      tell()
      frame(2)
      expect(SessionState.get(cave, AskStateComponent) === null).toBe(false)
      away(SECOND)
      frame()
      expect(saveRefusal(scene(), { isGuest: false, localPlayerId: ME })).toBe(null)
      sit()
      frame(2)
      expect([isPutAway(cave), player(ME)?.bag]).toStrictEqual([true, { pear: 1, plum: 1, fig: 1, nut: 1 }])
      expect(worldOf(scene()).includes('eaten')).toBe(false)
    })

    await it('comes past a rest point, and is saved by the map on the screen', async () => {
      const rest = { id: 'rest', type: 'save-game' } as ActionData
      const { leave, sit, frame, saved } = await told([text('sit'), rest])
      leave()
      sit()
      frame(2)
      expect((await saved()).length).toBe(1)
    })

    await it('ends the story for all when it is the end', async () => {
      const { leave, sit, frame, scene } = await told([{ id: 'end', type: 'end-game', text: 'The end' } as ActionData])
      leave()
      sit()
      frame(2)
      expect(SessionState.get(scene(), GameOverStateComponent) === null).toBe(false)
    })
  })
}
