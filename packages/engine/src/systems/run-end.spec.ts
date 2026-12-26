/**
 * What a run leaves behind when it ends: nothing to re-trigger from and
 * nothing on screen.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Keys, vec } from 'excalibur'

import { ActionRunComponent, CameraFocusComponent, ControlLockComponent } from '../components/index.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DEVICES, DOM_AVAILABLE, type Playtest, playtest } from '../utils/playtest.fixture.ts'

const SIGN: ActionData[] = [{ id: 't', type: 'show-text', text: 'Hi' }]
const QUESTION: ActionData[] = [
  {
    id: 'q',
    type: 'ask',
    prompt: 'Sure?',
    options: [
      { id: 'yes', label: 'Yes', actions: [] },
      { id: 'no', label: 'No', actions: [] },
    ],
  },
]

export default async () => {
  await describe('run end — one press does one thing', async () => {
    for (const closer of ['keyboard', 'touch', 'gamepad']) {
      await it(`a sign closed by ${closer} stays closed while the button is held`, async () => {
        if (!DOM_AVAILABLE) return
        const game = await playtest(SIGN)
        game.tick()
        DEVICES[closer](game, true)
        game.tick()
        expect(game.drawn()).toStrictEqual(['dialogue-box'])
        DEVICES[closer](game, false)
        game.tick()
        DEVICES[closer](game, true)
        game.tick(5)
        expect(game.drawn()).toStrictEqual([])
        expect(game.opened()).toBe(1)

        DEVICES[closer](game, false)
        game.tick()
        DEVICES[closer](game, true)
        game.tick()
        expect(game.opened()).toBe(2)
      })
    }

    await it('a button held as the scene begins waits for a fresh press', async () => {
      if (!DOM_AVAILABLE) return
      // The next map after a teleport, or a run started with Enter on a focused button.
      const game = await playtest(SIGN, [Keys.Enter])
      game.tick(3)
      expect(game.opened()).toBe(0)
      game.keys.clear()
      game.tick()
      game.keys.add(Keys.Enter)
      game.tick()
      expect(game.opened()).toBe(1)
    })
  })

  await describe('run end — nothing stays on screen', async () => {
    const stop = (game: Playtest) => applyRuntimeMode(game.scene, false)
    const restart = (game: Playtest) => {
      applyRuntimeMode(game.scene, false)
      applyRuntimeMode(game.scene, true)
    }

    for (const [name, end] of Object.entries({ Stop: stop, Restart: restart })) {
      for (const [what, actions, shown] of [
        ['a text box', SIGN, ['dialogue-box']],
        ['a question', QUESTION, ['ask-rows', 'dialogue-box']],
      ] as const) {
        for (const device of ['keyboard', 'touch']) {
          await it(`${name} ends ${what} opened by ${device}`, async () => {
            if (!DOM_AVAILABLE) return
            const game = await playtest([...actions])
            game.tick()
            DEVICES[device](game, true)
            game.tick()
            DEVICES[device](game, false)
            game.tick()
            expect(game.drawn()).toStrictEqual([...shown])
            SessionState.set(game.scene, new CameraFocusComponent('room', 0, 0, 0))
            game.scene.camera.pos = vec(0, 0)

            end(game)
            game.tick()

            expect(game.drawn()).toStrictEqual([])
            expect(game.thing.has(ActionRunComponent)).toBe(false)
            expect(SessionState.get(game.scene, ControlLockComponent)).toBe(null)
            expect(SessionState.get(game.scene, CameraFocusComponent)).toBe(null)
            // A stopped run puts the camera back on the hero; a restarted one follows them anyway.
            if (name === 'Stop') expect(game.scene.camera.pos.x > 0).toBe(true)
            // A press afterwards answers nothing that is gone: it is a new talk, if there is a run.
            DEVICES.gamepad(game, true)
            game.tick()
            expect(game.drawn()).toStrictEqual(name === 'Stop' ? [] : [...shown])
            expect(game.opened()).toBe(name === 'Stop' ? 1 : 2)
          })
        }
      }
    }

    await it('leaving the map takes the question with it', async () => {
      if (!DOM_AVAILABLE) return
      const game = await playtest(QUESTION)
      game.tick()
      DEVICES.keyboard(game, true)
      game.tick()
      expect(game.drawn()).toStrictEqual(['ask-rows', 'dialogue-box'])
      // What `retireScene` does to the map being left, through `clearSystems`.
      game.dispose()
      expect(game.drawn()).toStrictEqual([])
    })

    await it('Stop drops the steps still waiting behind a `wait`', async () => {
      if (!DOM_AVAILABLE) return
      const game = await playtest([
        { id: 'w', type: 'wait', ms: 100 },
        { id: 'g', type: 'give-item', itemId: 'key' },
      ])
      let given = 0
      game.events.on(EngineEvent.ITEM_PICKED_UP, () => given++)
      game.tick()
      game.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: game.thing.id, by: 'action-button' })
      applyRuntimeMode(game.scene, false)
      game.tick()
      expect(given).toBe(0)
    })
  })
}
