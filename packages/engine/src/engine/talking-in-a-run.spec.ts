/**
 * Whom the player has talked to, in a played project: when a talk counts, and
 * where a condition hears of it.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  conditionStateFor,
  emptyPlayerRecord,
  emptySaveRecord,
  EntityStatesComponent,
  GameSaveStateComponent,
  heldViewOf,
  PlacementIdComponent,
} from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { runConditionState } from '../services/run-condition-state.ts'
import { taskStatuses } from '../services/task-list.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import { evaluateCondition } from '../types/data/Condition.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heard } from '../utils/heard.fixture.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const say = (text: string) => ({ id: `say-${text}`, type: 'show-text', text })
const talkedTo = (entityId: string) => ({ type: 'talked-to', entityId }) as const

/** Granny stands in the room and in the cave, and says something else once she was talked to. */
async function play(actions: unknown[], components: unknown[] = [], editorData?: unknown) {
  const game = await open()
  const { engine, data, maps } = game
  applyEntityUpsert(data, {
    id: 'granny',
    name: 'Granny',
    components: [{ type: 'trigger', on: 'action-button' }, { type: 'actions', actions }, ...components],
    editorData,
    states: [{ id: 'again', when: talkedTo('granny'), components: [{ type: 'actions', actions: [say('Again!')] }] }],
  } as unknown as EntityDefinition)
  applyGameSystemsSet(data, { economy: { enabled: true } })
  maps.room.objectPlacements = [place('g1', 2, 'granny')]
  maps.cave.objectPlacements = [place('g2', 3, 'granny')]
  engine.projectChanged()
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  const said: string[] = []
  const speakers: unknown[] = []
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text, speaker }) => {
    said.push(heard(text))
    speakers.push(speaker)
  })
  const granny = () => game.entities().find((e) => e.isActive && e.get(PlacementIdComponent)?.entityId === 'granny')
  engine.setRuntimeMode(true)
  game.frame(3)
  const rig = {
    ...game,
    said,
    speakers,
    talk() {
      const entityId = granny()?.id
      if (entityId === undefined) throw new Error('no granny')
      engine.events.emit(EngineEvent.TRIGGER_FIRED, { entityId, by: 'action-button' } as never)
      game.frame(3)
    },
    read() {
      engine.events.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      game.frame(3)
    },
    /** Whom the save names, and whether her state and a task have heard. */
    known() {
      const record = SessionState.get(game.scene(), GameSaveStateComponent)?.record
      const task = { id: 't', title: 't', doneWhen: talkedTo('granny') }
      return [
        record?.players.local?.talkedTo ?? [],
        granny()?.get(EntityStatesComponent)?.activeStateId ?? null,
        taskStatuses([task], record, 'local').get('t'),
      ]
    },
  }
  return rig
}
const YES = [['granny'], 'again', 'done']
const NO = [[], null, 'open']

export default async () => {
  await describe('having talked to somebody', async () => {
    if (!DOM_AVAILABLE) return

    await it('counts when the talk is over, and once', async () => {
      const game = await play([say('Hello'), { id: 'g', type: 'change-gold', amount: 1 }])
      expect(game.known()).toStrictEqual(NO)
      game.talk()
      expect(game.known()).toStrictEqual(NO)
      game.read()
      expect(game.known()).toStrictEqual(YES)
      game.talk()
      game.read()
      expect([game.said, game.known()]).toStrictEqual([['Hello', 'Again!'], YES])
    })

    await it('counts however the list ends: stopped, skipped or with a question put aside', async () => {
      const stopped = await play([say('Hello'), { id: 'x', type: 'stop' }, say('never')])
      stopped.talk()
      stopped.read()
      expect(stopped.known()).toStrictEqual(YES)

      const skipped = await play([{ id: 'w', type: 'wait', ms: 500 }, say('Hello')])
      skipped.talk()
      skipped.engine.events.emit(EngineEvent.SKIP_REQUESTED, {})
      skipped.frame(3)
      expect([skipped.said, skipped.known()]).toStrictEqual([[], YES])

      const options = [
        { id: 'yes', label: 'Yes', actions: [] },
        { id: 'no', label: 'No', actions: [] },
      ]
      const asked = await play([{ id: 'q', type: 'ask', prompt: 'Well?', options, cancelOptionId: 'no' }])
      asked.talk()
      asked.engine.events.emit(EngineEvent.ASK_ANSWERED, { optionId: 'no' })
      asked.frame(3)
      expect(asked.known()).toStrictEqual(YES)
    })

    await it('counts when a door takes the hero away in the middle, and by the next map', async () => {
      const door = { id: 't', type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }
      const game = await play([say('Come!'), door, say('never')])
      game.talk()
      game.read()
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(3)
      expect(game.known()).toStrictEqual(YES)

      const other = await play([say('Hello'), say('and more')])
      other.talk()
      other.engine.events.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId: 'cave', targetTileX: 1, targetTileY: 1 })
      expect(other.known()[0]).toStrictEqual(['granny'])
    })

    await it('does not count without a word, nor when the test is stopped in the middle', async () => {
      const silent = await play([{ id: 'g', type: 'change-gold', amount: 1 }, say(' ')])
      silent.talk()
      silent.read()
      expect(silent.known()).toStrictEqual(NO)

      const game = await play([say('Hello')])
      game.talk()
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.frame(3)
      expect(game.known()).toStrictEqual(NO)
    })

    await it('counts for the person on every map, and in a save', async () => {
      const game = await play([say('Hello')])
      game.talk()
      game.read()
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(3)
      expect(game.known()).toStrictEqual(YES)
      game.engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      const file = structuredClone(content.file)
      await game.engine.newGame()
      game.frame(3)
      expect(game.known()).toStrictEqual(NO)
      expect(await game.engine.loadSave(file)).toBe(null)
      game.frame(3)
      expect(game.known()).toStrictEqual(YES)
    })

    await it('counts in a shop', async () => {
      const game = await play([], [{ type: 'shop', stock: [{ itemId: 'apple', price: 1 }] }])
      let leave: string | undefined
      game.engine.events.on(EngineEvent.ASK_REQUESTED, ({ cancelId }) => {
        leave = cancelId
      })
      game.talk()
      expect(leave).toBeDefined()
      game.engine.events.emit(EngineEvent.ASK_ANSWERED, { optionId: leave ?? '' })
      game.frame(3)
      expect(game.known()).toStrictEqual(YES)
    })

    await it('is asked of the player whose list or task it is, and of everybody by a gate', async () => {
      const record = emptySaveRecord()
      record.players = { me: emptyPlayerRecord(), you: { ...emptyPlayerRecord(), talkedTo: ['granny'] } }
      const holds = (state: Parameters<typeof evaluateCondition>[1]) => evaluateCondition(talkedTo('granny'), state)
      expect([
        holds(runConditionState(record, null, 'me')),
        holds(runConditionState(record, null, 'you')),
        holds(conditionStateFor(record.world, null, heldViewOf(record))),
      ]).toStrictEqual([false, true, true])
    })

    await it('names the person in the box, and nobody for a thing', async () => {
      const person = await play([say('Hello')], [], { template: 'npc' })
      person.talk()
      const thing = await play([say('Hello')])
      thing.talk()
      expect([person.speakers, thing.speakers]).toStrictEqual([['Granny'], [undefined]])
    })
  })
}
