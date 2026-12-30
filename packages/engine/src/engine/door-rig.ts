import type { Onlooker } from '../play-line/onlooker.ts'
import type { DeviceLine } from '../sync/device-line.ts'
import { GuestSeats } from '../sync/guest-seats.ts'
import type { playTwo } from './two-devices-rig.ts'

type Two = Pick<Awaited<ReturnType<typeof playTwo>>, 'leader' | 'guest' | 'leave' | 'newLine' | 'pass' | 'along'>

/** Puts a door that keeps seats between the two of `rig`. Whoever was in is out, and Fox comes in through it. */
export async function atADoor(rig: Two) {
  const { together } = rig.leader.game.engine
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
  return { door, comes, fox: await comes('Fox'), whoPlays: () => along.plays }
}
