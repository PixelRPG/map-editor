/** The leader worked on the game and plays again: who was in follows over the same line. Two whole engines. */

import { describe, expect, it } from '@gjsify/unit'
import { LOOK_ON_KIND } from '../play-line/messages.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

/** Two were playing, and the leader has gone back to building. */
async function atWork(ground: TwoDevices = {}) {
  const rig = await playTwo(ground)
  const { engine } = rig.leader.game
  engine.setRuntimeMode(false)
  rig.leave()
  await rig.pass(200)
  /** The run is on again, and Fox may follow. */
  const goesOn = (place = 1) => {
    const line = rig.newLine()
    return { line, stop: engine.together.lead(line.host, { name: `at ${place}`, place, isAwaited: true }) }
  }
  const follows = (line: ReturnType<typeof rig.newLine>) => rig.guest.game.engine.together.playAlong(line.guest)
  return { ...rig, engine, goesOn, follows }
}

export default async () => {
  await describe('the next run after some building', async () => {
    if (!DOM_AVAILABLE) return

    await it('has a hero again for whoever was in, though it was begun as one of one player', async () => {
      const run = await atWork()
      expect(run.engine.seats).toStrictEqual([])
      run.engine.setRuntimeMode(true)
      const along = run.follows(run.goesOn().line)
      await run.pass(800)
      expect([along.plays, along.isLooking, run.engine.seats.length]).toStrictEqual([GUEST, true, 2])
    })

    await it('takes them to where the leader begins, on another map and in the middle of it', async () => {
      const run = await atWork()
      await run.engine.loadMap('cave')
      run.engine.setRuntimeMode(true)
      await run.engine.loadMap('cave', {
        keepRuntimeMode: true,
        spawnOverride: { tileX: 4, tileY: 4, facing: 'down' },
      })
      const along = run.follows(run.goesOn().line)
      await run.pass(1200)
      const at = [run.leader, run.guest].map(({ game }) => game.scene().mapResource.mapData.id)
      expect([along.isLooking, at]).toStrictEqual([true, ['cave', 'cave']])
      const [mine, theirs] = [ME, GUEST].map((id) => tileOf(run.hero(run.leader, id) as never) ?? [])
      expect(mine).toStrictEqual([4, 4])
      expect(Math.abs(theirs[0] - 4) + Math.abs(theirs[1] - 4) <= 2).toBe(true)
    })

    await it('has fewer places than before: the last one is for the lower seat, however slow they are', async () => {
      const run = await atWork({ players: 2 })
      run.engine.setRuntimeMode(true)
      const slow = run.goesOn(1)
      const fast = run.goesOn(2)
      const along = run.follows(fast.line)
      await run.pass(800)
      expect([along.plays, along.isLooking, run.engine.seats.length]).toStrictEqual([null, true, 0])
      run.eachFrame(() => slow.line.deliver())
      slow.line.guest.send({ kind: LOOK_ON_KIND, payload: { plays: true } })
      await run.pass(300)
      const names = run.engine.seats.map(({ source }) => (source.kind === 'line' ? source.name : source.kind))
      expect(names).toStrictEqual(['keyboard', 'at 1'])
      expect(along.plays).toBe(null)
    })

    await it('gives it to the lower seat at once, and waits for nobody behind them', async () => {
      const run = await atWork({ players: 2 })
      run.engine.setRuntimeMode(true)
      run.goesOn(2)
      const along = run.follows(run.goesOn(1).line)
      await run.pass(800)
      expect(along.plays).toBe(GUEST)
    })

    await it('gives that place to the next one when the first cannot follow', async () => {
      const run = await atWork({ players: 2 })
      run.engine.setRuntimeMode(true)
      const first = run.goesOn(1)
      const along = run.follows(run.goesOn(2).line)
      await run.pass(800)
      expect(along.plays).toBe(null)
      first.stop()
      await run.pass(800)
      expect([along.plays, along.isLooking]).toStrictEqual([GUEST, true])
    })

    await it('keeps no place back where there is one for everybody', async () => {
      const run = await atWork({ players: 3 })
      run.engine.setRuntimeMode(true)
      run.goesOn(1)
      const along = run.follows(run.goesOn(2).line)
      await run.pass(800)
      expect(along.plays).toBe(GUEST)
    })
  })
}
