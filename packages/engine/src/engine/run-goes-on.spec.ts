/** The device of whoever leads went out in the middle. Its last save goes on in another engine, and the guest comes back to it with the ticket they have. */

import { describe, expect, it } from '@gjsify/unit'
import type { SaveFile } from '../format/save-file.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { afterACrash, EDITOR_LOOKS } from './crash-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { CONTINUE_ROW } from '../services/menu-build.ts'
import { ARRIVED_PAGE } from '../services/save-menu.ts'

const RIGHT = { moveX: 1, moveY: 0 }
/** Everybody was on that map. */
const stoodOn = (mapId: string) => (file: SaveFile) => {
  for (const player of Object.values(file.record.players)) player.mapId = mapId
}

export default async () => {
  await describe('a run that goes on from its last save', async () => {
    if (!DOM_AVAILABLE) return

    await it('keeps the seat of a guest, who is not on the map until they are back', async () => {
      const run = await afterACrash()
      expect(run.expects()).toBe(true)
      expect(run.engine.seats.at(1)).toStrictEqual({
        playerId: GUEST,
        source: { kind: 'line', name: 'Fox', awayMs: 20_000 },
      })
      expect(run.engine.together.playerAt(run.fox.seat)).toBe(GUEST)
      await run.pass(500)
      expect(run.hero(run.leader, GUEST)).toBe(null)
      expect(run.bags()).toStrictEqual([{}, { apple: 2 }])

      const back = await run.comes(run.fox.ticket)
      expect([back.seat, back.isBack, back.plays]).toStrictEqual([run.fox.seat, true, GUEST])
      expect(run.bags()).toStrictEqual([{}, { apple: 2 }])
      const from = run.hero(run.leader, GUEST)?.pos.x ?? 0
      run.guest.wish = RIGHT
      await run.pass(500)
      expect((run.hero(run.leader, GUEST)?.pos.x ?? 0) > from + 10).toBe(true)
    })

    await it('goes on where the game begins when the map they stood on was deleted, with all they had', async () => {
      const run = await afterACrash({}, {}, { change: stoodOn('deleted') })
      run.expects()
      const back = await run.comes(run.fox.ticket)
      expect([run.engine.currentMapId, back.plays]).toStrictEqual(['room', GUEST])
      // It says so first. Whoever is back has no hero before that, and sees where the leader is.
      const [here, there] = [run.leader, run.guest].map(({ game }) => game.scene().camera.pos.toString())
      expect(there).toBe(here)
      run.engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: ARRIVED_PAGE, row: CONTINUE_ROW })
      await run.pass(300)
      expect(run.hero(run.leader, GUEST) !== null).toBe(true)
      const films = SessionState.get(run.guest.game.scene(), PlayerSessionComponent)?.films
      expect(films === run.hero(run.guest, GUEST)).toBe(true)
      expect(run.bags()).toStrictEqual([{}, { apple: 2 }])
    })

    await it('gives their things to the first player when the door waits for nobody', async () => {
      const run = await afterACrash()
      run.expects()
      await run.pass(100)
      run.engine.together.doorKeeps([])
      await run.pass(100)
      expect([run.engine.seats, run.bags()]).toStrictEqual([[], [{ apple: 2 }, {}]])
    })

    await it('leaves the editor where the game was seen last', async () => {
      const { engine, pass } = await afterACrash()
      await pass(200)
      const seen = () => {
        const { x, y, zoom } = engine.excalibur.currentScene.camera
        return { x, y, zoom }
      }
      const last = seen()
      expect(last.zoom === EDITOR_LOOKS.zoom).toBe(false)
      engine.setRuntimeMode(false)
      await pass(100)
      expect(seen()).toStrictEqual(last)
    })

    await it('gives them the hero they had, and not the lowest that is free', async () => {
      const run = await afterACrash()
      expect(run.expects('player-3')).toBe(true)
      expect(run.engine.together.playerAt(run.fox.seat)).toBe('player-3')
    })

    await it('lets them look on when the game is not for several any more', async () => {
      const run = await afterACrash({}, { players: 1 })
      expect([run.expects(), run.engine.seats]).toStrictEqual([false, []])
      const back = await run.comes(run.fox.ticket)
      expect([back.isBack, back.plays, run.engine.together.playerAt(run.fox.seat)]).toStrictEqual([true, null, null])
      // What they had may be what opens the next door.
      expect(run.bags()).toStrictEqual([{ apple: 2 }, {}])
    })
  })

  await describe('a save that is wished for', async () => {
    if (!DOM_AVAILABLE) return

    await it('is taken in the next calm moment, and not without a run', async () => {
      const texts: string[] = []
      const { leader, pass } = await playTwo()
      const { engine } = leader.game
      engine.setSaveStore(memorySaves((text) => texts.push(text)))
      await pass(6000)
      expect(texts.length).toBe(0)
      engine.wishSave()
      await pass(500)
      expect(texts.length).toBe(1)
    })
  })
}
