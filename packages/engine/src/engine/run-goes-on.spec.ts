/** The device of whoever leads went out in the middle. Its last save goes on in another engine, and the guest comes back to it with the ticket they have. */

import { describe, expect, it } from '@gjsify/unit'
import type { SaveFile } from '../format/save-file.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { parseSlot } from '../services/save-store.ts'
import type { DeviceLine } from '../sync/device-line.ts'
import { GuestSeats } from '../sync/guest-seats.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { atADoor } from './door-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'
import { CONTINUE_ROW } from '../services/menu-build.ts'
import { ARRIVED_PAGE } from '../services/save-menu.ts'

const RIGHT = { moveX: 1, moveY: 0 }
const EDITOR_LOOKS = { x: 41, y: 23, zoom: 1.5 }

/** Fox played and had two apples when it happened. `begin` with another engine at the leader, where the save is loaded already. */
async function afterACrash(ground: TwoDevices = {}, next: TwoDevices = ground, stoodOn?: string) {
  const texts: string[] = []
  const rig = await playTwo(ground)
  const first = rig.leader.game.engine
  first.setSaveStore(memorySaves((text) => texts.push(text)))
  const { door, fox } = await atADoor(rig)
  first.setBagItem(GUEST, 'apple', 2)
  first.wishSave()
  await rig.pass(6000)
  const kept = door.tickets
  const parsed = parseSlot(texts.at(-1) ?? null, first.gameProjectResource?.data.id ?? '')
  if (!parsed || !('file' in parsed)) throw new Error('there is no save')
  if (stoodOn) for (const player of Object.values(parsed.file.record.players)) player.mapId = stoodOn
  fox.line.hangUp()

  const second = await playTwo(next)
  second.leave()
  const { game } = second.leader
  Object.assign(rig.leader, { game })
  const { engine } = game
  engine.setRuntimeMode(false)
  engine.setSaveStore(memorySaves())
  Object.assign(engine.excalibur.currentScene.camera, EDITOR_LOOKS)
  expect(await engine.loadSave(parsed.file as SaveFile, 'auto')).toBe(null)
  game.frame(2)
  const again = new GuestSeats(3, 600_000, (list) => engine.together.doorKeeps(list), kept)
  return {
    ...rig,
    engine,
    door: again,
    fox,
    expects: (playerId = GUEST) =>
      engine.together.waitFor({ place: fox.seat, playerId, name: 'Fox', silentMs: 20_000 }),
    comes: async (ticket?: string) => {
      const line = rig.newLine()
      const answer = again.admit({ events: line.host.events, replace: line.hangUp } as unknown as DeviceLine, ticket)
      if (!('ticket' in answer)) throw new Error(answer.refused)
      engine.together.lead(line.host, { name: 'Fox', place: answer.seat, isBack: answer.isBack })
      const along = rig.guest.game.engine.together.playAlong(line.guest)
      await rig.pass(800)
      return { ...answer, plays: along.plays }
    },
    bags: () => [ME, GUEST].map((playerId) => engine.getRuntimeSnapshot()?.players[playerId]?.bag),
  }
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
      const run = await afterACrash({}, {}, 'deleted')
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

    await it('leaves the editor where it looked before', async () => {
      const { engine, pass } = await afterACrash()
      await pass(200)
      engine.setRuntimeMode(false)
      await pass(100)
      const { x, y, zoom } = engine.excalibur.currentScene.camera
      expect({ x, y, zoom }).toStrictEqual(EDITOR_LOOKS)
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
