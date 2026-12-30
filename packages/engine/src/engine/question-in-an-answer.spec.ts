/** A question in the answer of a question, in a played project: what the game remembers, and who may go meanwhile. */

import { describe, expect, it } from '@gjsify/unit'
import { ControlLockComponent, GameSaveStateComponent } from '../components/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { play, say } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const ask = (id: string, yes: unknown[], no: unknown[] = []) => ({
  id,
  type: 'ask',
  prompt: `${id}?`,
  options: [
    { id: 'yes', label: 'Yes', actions: yes },
    { id: 'no', label: 'No', actions: no },
  ],
  cancelOptionId: 'no',
})
const met = { id: 'met', type: 'set-flag', flag: 'met', value: true }
const AWAY = { id: 'away', type: 'go-away', target: 'this' }

/** Ann asks for help, and in "Yes" whether the hero can swim; `inner` is what "Yes" to that does. */
async function talk(inner: unknown[]) {
  const actions = [ask('help', [ask('swim', inner, [say('Boat')]), say('Good luck')]), say('Bye')]
  const game = await play({ actions })
  game.start()
  game.talk()
  return {
    ...game,
    answer(optionId: string) {
      game.engine.mapEvents?.emit(EngineEvent.ASK_ANSWERED, { optionId })
      game.frame(3)
    },
    answers: () => SessionState.get(game.scene(), GameSaveStateComponent)?.record.players.local?.answers,
    isHeld: () => SessionState.get(game.scene(), ControlLockComponent) !== null,
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a question in an answer of a played game', async () => {
    await it('is remembered beside the one around it, each from the moment it is answered', async () => {
      const game = await talk([say('Come')])
      expect(game.answers()).toBe(undefined)
      game.answer('yes')
      expect([game.said, game.answers()]).toStrictEqual([['help?', 'swim?'], { 'thing/ann/help': 'yes' }])
      game.answer('no')
      expect(game.answers()).toStrictEqual({ 'thing/ann/help': 'yes', 'thing/ann/swim': 'no' })
      for (let i = 0; i < 3; i++) game.read()
      expect(game.said).toStrictEqual(['help?', 'swim?', 'Boat', 'Good luck', 'Bye'])
      expect(game.isHeld()).toBe(false)
    })

    await it('is asked anew when it is answered the other way around', async () => {
      const game = await talk([])
      game.answer('no')
      expect([game.said, game.answers()]).toStrictEqual([['help?', 'Bye'], { 'thing/ann/help': 'no' }])
    })

    await it('lets nobody save in the middle, and a save after it has both answers', async () => {
      const game = await talk([])
      const heard: string[] = []
      game.engine.events.on(EngineEvent.SAVE_FAILED, ({ reason }) => void heard.push(reason))
      game.engine.events.on(EngineEvent.SAVE_WRITTEN, () => void heard.push('written'))
      const save = async () => {
        game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
        await settled()
        await settled()
      }
      game.answer('yes')
      await save()
      expect(heard).toStrictEqual(['busy'])
      game.answer('yes')
      game.read()
      game.read()
      await save()
      expect(heard).toStrictEqual(['busy', 'written'])
      const content = await game.engine.saveStore?.read('1')
      const file = content && 'file' in content ? content.file : null
      expect(file?.record.players.local?.answers).toStrictEqual({ 'thing/ann/help': 'yes', 'thing/ann/swim': 'yes' })
    })

    await it('is told to its end when whoever asked goes away in it', async () => {
      const game = await talk([AWAY, say('Gone'), ask('sure', [met])])
      game.answer('yes')
      game.answer('yes')
      expect(game.where('p-ann')).toStrictEqual([])
      game.read()
      expect(game.said.at(-1)).toBe('sure?')
      game.answer('yes')
      game.read()
      game.read()
      expect(game.said).toStrictEqual(['help?', 'swim?', 'Gone', 'sure?', 'Good luck', 'Bye'])
      expect(game.engine.getRuntimeSnapshot()?.flags.met).toBe(true)
      expect(game.isHeld()).toBe(false)
    })

    await it('knows who asked, also after they went away', async () => {
      const game = await talk([AWAY, ask('sure', [])])
      for (let i = 0; i < 3; i++) game.answer('yes')
      expect(game.answers()).toStrictEqual({
        'thing/ann/help': 'yes',
        'thing/ann/swim': 'yes',
        'thing/ann/sure': 'yes',
      })
    })

    await it('ends with the talk when a step in it leads to another map', async () => {
      const door = { id: 't', type: 'teleport', targetMapId: 'cave', targetTileX: 3, targetTileY: 3 }
      const game = await talk([door, say('never')])
      game.answer('yes')
      game.answer('yes')
      await settled()
      game.frame(3)
      expect([game.engine.currentMapId, game.heroAt()]).toStrictEqual(['cave', [3, 3]])
      expect(game.said).toStrictEqual(['help?', 'swim?'])
      expect(game.isHeld()).toBe(false)
      expect(game.answers()).toStrictEqual({ 'thing/ann/help': 'yes', 'thing/ann/swim': 'yes' })
    })
  })
}
