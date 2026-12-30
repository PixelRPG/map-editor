/** The seat of somebody whose line broke: who has it, for how long, and what becomes of their things. Two whole engines and a real door over a made-up line. */

import { describe, expect, it } from '@gjsify/unit'
import { GameSaveStateComponent, MenuStateComponent, PausedComponent } from '../components/index.ts'
import type { Onlooker } from '../play-line/onlooker.ts'
import { AWAY_MS } from '../play-line/run-leader.ts'
import { sendLineAway } from '../services/line-seats.ts'
import { isMenuOverRun } from '../services/menu-state.ts'
import { GuestSeats } from '../sync/guest-seats.ts'
import type { DeviceLine } from '../sync/device-line.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

const RIGHT = { moveX: 1, moveY: 0 }

/** Two who play, with a door that keeps seats. Fox is in. */
async function withDoor(ground: TwoDevices = {}) {
  const rig = await playTwo(ground)
  const { engine } = rig.leader.game
  const { together } = engine
  rig.leave()
  // The door waits by the clock of this machine, so here it is told when it is over.
  const door = new GuestSeats(3, 600_000, (list) => together.doorKeeps(list))
  let along: Onlooker = rig.along
  /** Somebody comes in over a line of their own. */
  const comes = async (name: string, ticket?: string) => {
    const line = rig.newLine()
    const answer = door.admit({ events: line.host.events, replace: line.hangUp } as unknown as DeviceLine, ticket)
    if (!('ticket' in answer)) throw new Error(answer.refused)
    const { seat, isBack } = answer
    together.lead(line.host, { name, place: seat, isBack, onSentAway: () => door.giveUp(seat) })
    along = rig.guest.game.engine.together.playAlong(line.guest)
    await rig.pass(800)
    return { ...answer, line }
  }
  const fox = await comes('Fox')
  return {
    ...rig,
    engine,
    door,
    comes,
    fox,
    get plays() {
      return along.plays
    },
    seat: () => engine.seats.at(1)?.source ?? null,
    bags: () => [ME, GUEST].map((playerId) => engine.getRuntimeSnapshot()?.players[playerId]?.bag),
    /** For how many the riddles and doors are. */
    playing: () => SessionState.get(rig.leader.game.scene(), GameSaveStateComponent)?.playing,
    isOnMap: () => rig.hero(rig.leader, GUEST) !== null,
  }
}

export default async () => {
  await describe('the seat of somebody whose line broke', async () => {
    if (!DOM_AVAILABLE) return

    await it('waits with all that is theirs while their hero is off the map, and is theirs again', async () => {
      const run = await withDoor()
      run.engine.setBagItem(GUEST, 'apple', 2)
      run.fox.line.hangUp()
      await run.pass(100)
      expect([run.isOnMap(), run.playing()]).toStrictEqual([false, 1])
      expect(run.seat()).toStrictEqual({ kind: 'line', name: 'Fox', awayMs: 0 })
      await run.pass(AWAY_MS + 18_000)
      expect(run.seat()).toStrictEqual({ kind: 'line', name: 'Fox', awayMs: 20_000 })
      expect(run.bags()).toStrictEqual([{}, { apple: 2 }])
      const back = await run.comes('Fox', run.fox.ticket)
      expect([back.isBack, run.plays, run.isOnMap(), run.playing()]).toStrictEqual([true, GUEST, true, 2])
      expect(run.seat()).toStrictEqual({ kind: 'line', name: 'Fox' })
      const from = run.hero(run.leader, GUEST)?.pos.x ?? 0
      run.guest.wish = RIGHT
      await run.pass(500)
      expect((run.hero(run.leader, GUEST)?.pos.x ?? 0) > from + 10).toBe(true)
    })

    await it('is theirs also when they are back before anybody noticed', async () => {
      const run = await withDoor()
      run.engine.setBagItem(GUEST, 'apple', 1)
      const back = await run.comes('Fox', run.fox.ticket)
      expect([back.isBack, run.plays, run.engine.seats.length]).toStrictEqual([true, GUEST, 2])
      expect(run.bags()).toStrictEqual([{}, { apple: 1 }])
    })

    for (const [when, silentMs] of [
      ['before the line broke', 0],
      ['while they were looked for', 4000],
    ] as const) {
      await it(`is theirs also when they opened their own menu ${when}, which stays open`, async () => {
        const run = await withDoor()
        const { engine } = run.guest.game
        const isOpen = () => isMenuOverRun(run.guest.game.scene())
        if (silentMs === 0) engine.pauseRun()
        run.fox.line.hangUp()
        await run.pass(4000)
        if (silentMs > 0) engine.pauseRun()
        expect(isOpen()).toBe(true)
        await run.comes('Fox', run.fox.ticket)
        expect([run.plays, isOpen(), run.isOnMap()]).toStrictEqual([GUEST, true, true])
        engine.resumeRun()
        await run.pass(200)
        expect(SessionState.get(run.guest.game.scene(), MenuStateComponent)).toBe(null)
        expect(SessionState.get(run.guest.game.scene(), PausedComponent)).toBe(null)
        const from = run.hero(run.leader, GUEST)?.pos.x ?? 0
        run.guest.wish = RIGHT
        await run.pass(500)
        expect((run.hero(run.leader, GUEST)?.pos.x ?? 0) > from + 10).toBe(true)
      })
    }

    await it('is free when the door waits no longer, and their things go to the first player', async () => {
      const run = await withDoor()
      run.engine.setBagItem(GUEST, 'apple', 2)
      run.fox.line.hangUp()
      await run.pass(1000)
      run.door.giveUp(run.fox.seat)
      await run.pass(100)
      expect([run.engine.seats, run.bags()]).toStrictEqual([[], [{ apple: 2 }, {}]])
      expect((run.engine.together as unknown as { leader: unknown }).leader).toBe(null)
    })

    await it('is free at once after a goodbye', async () => {
      const run = await withDoor()
      run.fox.line.host.events.emit('ended', { by: 'peer' } as never)
      await run.pass(100)
      expect(run.engine.seats).toStrictEqual([])
    })

    await it('is free when they come back only to say goodbye, and nobody calls that being back', async () => {
      const run = await withDoor()
      run.engine.setBagItem(GUEST, 'apple', 2)
      run.fox.line.hangUp()
      await run.pass(1000)
      const { host } = run.newLine()
      const answer = run.door.admit({ events: host.events } as unknown as DeviceLine, run.fox.ticket)
      run.engine.together.lead(host, { name: 'Fox', place: run.fox.seat, isBack: true })
      await run.pass(100)
      expect(['ticket' in answer, run.isOnMap(), run.engine.seats.length]).toStrictEqual([true, false, 2])
      host.events.emit('ended', { by: 'peer' } as never)
      await run.pass(100)
      expect([run.engine.seats, run.bags()]).toStrictEqual([[], [{ apple: 2 }, {}]])
    })

    await it('is free when somebody at the leader waits no longer, and the ticket is worth nothing then', async () => {
      const run = await withDoor()
      run.engine.setBagItem(GUEST, 'apple', 2)
      run.fox.line.hangUp()
      await run.pass(1000)
      sendLineAway(run.leader.game.scene().engine, GUEST)
      await run.pass(100)
      expect([run.engine.seats, run.door.list, run.door.knows(run.fox.ticket)]).toStrictEqual([[], [], false])
      expect(run.bags()).toStrictEqual([{ apple: 2 }, {}])
    })

    await it('goes to somebody who is there when the game has no other, and whoever comes back later looks on', async () => {
      const run = await withDoor({ players: 2 })
      run.fox.line.hangUp()
      await run.pass(1000)
      const owl = await run.comes('Owl')
      expect([owl.seat, run.plays]).toStrictEqual([2, GUEST])
      expect(run.seat()).toStrictEqual({ kind: 'line', name: 'Owl' })
      const back = await run.comes('Fox', run.fox.ticket)
      expect([back.isBack, run.plays]).toStrictEqual([true, null])
    })

    await it('stays with whoever is there when somebody more comes, who looks on', async () => {
      const run = await withDoor({ players: 2 })
      await run.comes('Owl')
      expect([run.plays, run.engine.seats.length]).toStrictEqual([null, 2])
    })

    await it('is not mixed up when the door has given their place to somebody else', async () => {
      const run = await withDoor()
      const others = [await run.comes('Owl'), await run.comes('Cat')]
      expect(others.map(({ seat }) => seat)).toStrictEqual([2, 3])
      run.fox.line.hangUp()
      await run.pass(1000)
      const newcomer = await run.comes('Bee')
      expect([newcomer.seat, newcomer.isBack]).toStrictEqual([1, false])
      const names = run.engine.seats.slice(1).map(({ source }) => source.kind === 'line' && source.name)
      expect([...names].sort()).toStrictEqual(['Bee', 'Cat', 'Owl'])
      expect(run.engine.seats.length).toBe(4)
    })
  })
}
