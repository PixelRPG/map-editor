/**
 * The last answer to a question, in a played project: who gave it, how long it
 * is remembered, and where a condition hears of it.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  conditionStateFor,
  emptyPlayerRecord,
  emptySaveRecord,
  GameSaveStateComponent,
  heldViewOf,
  PlacementIdComponent,
} from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { runConditionState } from '../services/run-condition-state.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import { type AnsweredCondition, type AskedBy, evaluateCondition } from '../types/data/Condition.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heard } from '../utils/heard.fixture.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const say = (text: string) => ({ id: `say-${text}`, type: 'show-text', text })
const GUARD: AskedBy = { kind: 'thing', id: 'guard' }
const answered = (optionId: string | null, askedBy: AskedBy = GUARD): AnsweredCondition => ({
  type: 'answered',
  askedBy,
  askId: 'q',
  optionId,
})
const when = (optionId: string | null, text: string) => ({
  id: text,
  type: 'if',
  condition: answered(optionId),
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  then: [say(text)],
})
const question = (prompt = 'May I?', then: unknown[] = []) => ({
  id: 'q',
  type: 'ask',
  prompt,
  options: [
    { id: 'yes', label: 'Yes', actions: then },
    { id: 'no', label: 'No', actions: [] },
  ],
  cancelOptionId: 'no',
})

/** A guard who asks, stands in both maps, and at `g2` asks something else; Ann tells what one has said to him. */
async function play() {
  const game = await open()
  const { engine, data, maps } = game
  const add = (id: string, actions: unknown[]) =>
    applyEntityUpsert(data, {
      id,
      name: id,
      components: [
        { type: 'trigger', on: 'action-button' },
        { type: 'actions', actions },
      ],
    } as unknown as EntityDefinition)
  add('guard', [question('May I?', [when('yes', 'at once')])])
  add('ann', [when(null, 'not yet'), when('yes', 'was yes'), when('no', 'was no')])
  const own = { components: [{ type: 'actions', actions: [question('Who are you?')] }] }
  maps.room.objectPlacements = [
    place('g1', 2, 'guard'),
    { ...place('g2', 3, 'guard'), overrides: own },
    place('a1', 4, 'ann'),
  ]
  maps.cave.objectPlacements = [place('a2', 4, 'ann')]
  engine.projectChanged()
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  const said: string[] = []
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => {
    said.push(heard(text))
    engine.events.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
  })
  engine.setRuntimeMode(true)
  game.frame(3)
  const talk = (id: string) => {
    const entityId = game.entities().find((e) => e.isActive && e.get(PlacementIdComponent)?.id === id)?.id
    if (entityId === undefined) throw new Error(`no ${id}`)
    engine.events.emit(EngineEvent.TRIGGER_FIRED, { entityId, by: 'action-button' } as never)
    game.frame(3)
  }
  return {
    ...game,
    talk,
    /** Ask at `id` and answer. */
    answer(id: string, optionId: string) {
      talk(id)
      engine.events.emit(EngineEvent.ASK_ANSWERED, { optionId })
      game.frame(3)
    },
    /** What Ann tells. */
    told(id = 'a1') {
      said.length = 0
      talk(id)
      return [...said]
    },
    said,
    answers: () => SessionState.get(game.scene(), GameSaveStateComponent)?.record.players.local?.answers,
  }
}

export default async () => {
  await describe('the answer to a question', async () => {
    if (!DOM_AVAILABLE) return

    await it('is known at once, and a new one takes its place', async () => {
      const game = await play()
      expect([game.told(), game.answers()]).toStrictEqual([['not yet'], undefined])
      game.answer('g1', 'yes')
      expect(game.said.at(-1)).toBe('at once')
      expect([game.told(), game.answers()]).toStrictEqual([['was yes'], { 'thing/guard/q': 'yes' }])
      game.answer('g1', 'no')
      expect([game.told(), game.answers()]).toStrictEqual([['was no'], { 'thing/guard/q': 'no' }])
    })

    await it('to what only one of them asks is another one', async () => {
      const game = await play()
      game.answer('g2', 'yes')
      expect([game.told(), game.answers()]).toStrictEqual([['not yet'], { 'placement/room/g2/q': 'yes' }])
    })

    await it('goes along to the next map and into a save', async () => {
      const game = await play()
      game.answer('g1', 'yes')
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(3)
      expect(game.told('a2')).toStrictEqual(['was yes'])
      game.engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      const file = structuredClone(content.file)
      await game.engine.newGame()
      game.frame(3)
      expect(game.answers()).toBe(undefined)
      expect(await game.engine.loadSave(file)).toBe(null)
      game.frame(3)
      expect(game.told('a2')).toStrictEqual(['was yes'])
    })

    await it('is that of the player whose list it is, and of anybody for a gate', async () => {
      const record = emptySaveRecord()
      record.players = { me: emptyPlayerRecord(), you: { ...emptyPlayerRecord(), answers: { 'thing/guard/q': 'yes' } } }
      const views = [
        runConditionState(record, null, 'me'),
        runConditionState(record, null, 'you'),
        conditionStateFor(record.world, null, heldViewOf(record)),
      ]
      const holds = (optionId: string | null) => views.map((view) => evaluateCondition(answered(optionId), view))
      expect([holds('yes'), holds('no'), holds(null)]).toStrictEqual([
        [false, true, true],
        [false, false, false],
        [true, false, false],
      ])
    })
  })
}
