/** A question in the answer of a question, on the screen of a run: what it takes from the player, and what it gives back. */

import { describe, expect, it } from '@gjsify/unit'
import { Keys } from 'excalibur'

import {
  ActionRunComponent,
  AskStateComponent,
  ControlLockComponent,
  DialogueStateComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DEVICES, DOM_AVAILABLE, type Playtest, playtest } from '../utils/playtest.fixture.ts'

const say = (text: string): ActionData => ({ id: `say-${text}`, type: 'show-text', text })
const ask = (id: string, yes: ActionData[], no: ActionData[] = []): ActionData => ({
  id,
  type: 'ask',
  prompt: `${id}?`,
  options: [
    { id: 'yes', label: 'Yes', actions: yes },
    { id: 'no', label: 'No', actions: no },
  ],
  cancelOptionId: 'no',
})
const TALK = [
  ask('help', [ask('swim', [say('Come along')], [say('Take the boat')]), say('Good luck')], [say('Pity')]),
  say('Bye'),
]
const BOTH = ['ask-rows', 'dialogue-box']

/** What the open box says, and `true` for a question. */
function shown({ scene }: Playtest): [string, boolean] | null {
  const box = SessionState.get(scene, DialogueStateComponent)
  return box ? [box.pages.flat().join(' '), box.hold] : null
}
const highlight = ({ scene }: Playtest) => SessionState.get(scene, AskStateComponent)?.highlight
const press = (game: Playtest, device: string) => {
  DEVICES[device](game, true)
  game.tick()
  DEVICES[device](game, false)
  game.tick()
}

export default async () => {
  if (!DOM_AVAILABLE) return
  await describe('a question in an answer', async () => {
    for (const device of Object.keys(DEVICES)) {
      await it(`is asked in a box of its own, and waits for a new press by ${device}`, async () => {
        const game = await playtest(TALK)
        game.tick()
        press(game, device)
        expect(shown(game)).toStrictEqual(['help?', true])
        DEVICES[device](game, true)
        game.tick(5)
        expect([shown(game), game.drawn()]).toStrictEqual([['swim?', true], BOTH])
        DEVICES[device](game, false)
        game.tick()
        DEVICES[device](game, true)
        game.tick(3)
        expect(shown(game)).toStrictEqual(['Come along', false])
      })
    }

    await it('takes a tap on its row, and the tap on the first one does not answer it too', async () => {
      const game = await playtest(TALK)
      game.tick()
      press(game, 'touch')
      game.tapRow(0, 2)
      game.tick(4)
      expect([shown(game), game.drawn()]).toStrictEqual([['swim?', true], BOTH])
      game.tapRow(1, 2)
      game.tick(3)
      expect(shown(game)).toStrictEqual(['Take the boat', false])
    })

    await it('begins at its first answer, also while the key that chose the one before is still down', async () => {
      const game = await playtest([ask('help', [], [ask('swim', [])])])
      game.tick()
      press(game, 'keyboard')
      game.keys.add(Keys.Down)
      game.tick()
      expect(highlight(game)).toBe(1)
      game.keys.add(Keys.Space)
      game.tick()
      game.keys.delete(Keys.Space)
      game.tick(3)
      expect([shown(game), highlight(game)]).toStrictEqual([['swim?', true], 0])
      game.keys.clear()
      game.tick()
      game.keys.add(Keys.Down)
      game.tick()
      expect(highlight(game)).toBe(1)
    })

    await it('keeps the hero where they are to the last word, then lets go', async () => {
      const game = await playtest(TALK)
      const hero = () => game.hero()?.get(TileTransformComponent)
      game.tick()
      press(game, 'keyboard')
      press(game, 'keyboard')
      const { tileX, tileY } = hero() ?? {}
      game.keys.add(Keys.Left)
      game.tick(5)
      expect([hero()?.tileX, hero()?.tileY]).toStrictEqual([tileX, tileY])
      game.keys.clear()
      const said: unknown[] = []
      for (let i = 0; i < 4; i++) {
        expect(SessionState.get(game.scene, ControlLockComponent) === null).toBe(false)
        press(game, 'keyboard')
        said.push(shown(game)?.[0])
      }
      expect(said).toStrictEqual(['Come along', 'Good luck', 'Bye', undefined])
      expect(SessionState.get(game.scene, ControlLockComponent)).toBe(null)
      expect(game.thing.has(ActionRunComponent)).toBe(false)
    })

    await it('is put aside by itself: what follows in the answer before it goes on', async () => {
      const game = await playtest(TALK)
      game.tick()
      press(game, 'keyboard')
      press(game, 'keyboard')
      game.events.emit(EngineEvent.ASK_LEAVE_REQUESTED, {})
      game.tick(2)
      expect(shown(game)).toStrictEqual(['Take the boat', false])
      press(game, 'keyboard')
      expect(shown(game)).toStrictEqual(['Good luck', false])
    })

    await it('goes with the run, and with the map', async () => {
      const ends = [(game: Playtest) => applyRuntimeMode(game.scene, false), (game: Playtest) => game.dispose()]
      for (const end of ends) {
        const game = await playtest(TALK)
        game.tick()
        press(game, 'keyboard')
        press(game, 'keyboard')
        expect(game.drawn()).toStrictEqual(BOTH)
        end(game)
        expect(game.drawn()).toStrictEqual([])
      }
    })

    await it('comes from a scene as well, whole', async () => {
      const inn = { id: 'inn', name: 'Inn', actions: [say('Pay'), ask('bed', [say('Sleep')]), say('Morning')] }
      const call: ActionData = { id: 'c', type: 'call-routine', routineId: 'inn' }
      const game = await playtest([ask('help', [call])], [], [inn])
      game.tick()
      press(game, 'keyboard')
      const said = Array.from({ length: 5 }, () => {
        press(game, 'keyboard')
        return shown(game)?.[0]
      })
      expect(said).toStrictEqual(['Pay', 'bed?', 'Sleep', 'Morning', undefined])
    })

    await it('is asked at the deepest level a list may have', async () => {
      let list: ActionData[] = [say('End')]
      for (let level = 8; level > 0; level--) list = [ask(`q${level}`, list)]
      const game = await playtest(list)
      game.tick()
      press(game, 'keyboard')
      for (let level = 1; level <= 8; level++) {
        expect(shown(game)).toStrictEqual([`q${level}?`, true])
        press(game, 'keyboard')
      }
      expect(shown(game)).toStrictEqual(['End', false])
    })
  })
}
