/**
 * Two people who do whatever comes to their mind in one game, over a slow
 * line. A seed says what: the same one gives the same deeds, though not to the
 * millisecond.
 */

import { dice } from '@pixelrpg/engine/dice'

import { deeds, spoil, touched } from './random-deeds.test-data.ts'
import { gameOnDisk, type Person, personOf } from './random-game.test-data.ts'
import { compare, lacks, tornCell } from './same-game.test-data.ts'
import { type Side, twoGames, wait } from './two-games.test-data.ts'

/** Everything is there long before, also on a busy machine; what is missing then is a difference. */
const LIMIT_MS = 20_000

export interface RandomRun {
  /** Everything done, in order, for whoever looks for a fault. */
  readonly log: readonly string[]
  /** What was not the same afterwards. */
  readonly differences: readonly string[]
  /** How often the two were told that their games are not the same. */
  readonly saidToDiffer: number
}

/**
 * @param rounds after each one both wait until all is there, and compare.
 * @param delay how many ms a message is on its way, at most.
 * @param friends how many build along with the host. The first is there from the beginning, the others come in one round after the other.
 * @param comeBack in every round after the first a guest goes in the middle of it, and comes back while the others go on.
 * @param spoils now and then a map of a guest is changed behind the back of everybody.
 * @param only the deeds to choose from, all by default.
 */
export async function twoAtRandom({
  seed = 1,
  rounds = 4,
  deedsPerRound = 60,
  delay = 30,
  only = [] as readonly string[],
  friends = 1,
  comeBack = false,
  spoils = false,
}): Promise<RandomRun> {
  const random = dice(seed)
  const rig = await twoGames({ friends })
  rig.host.resource = await gameOnDisk()
  const host = personOf(rig.host)
  rig.host.attach = (session) => host.store.setCollabSession(session)
  let guests: Person[] = []
  let everybody = [host]
  const able = (person: Person) => ({
    ...person,
    can: Object.entries(deeds(person, random, undoAfter)).filter(([name]) => only.length === 0 || only.includes(name)),
  })
  const undoAfter = 80 + 2 * delay
  let people = [able(host)]
  const letIn = async (side: Side): Promise<void> => {
    let guest: Person | null = null
    side.attach = (session) => {
      guest = personOf(side)
      guest.store.setCollabSession(session)
    }
    await rig.join(side)
    if (!guest) throw new Error(`${side.name} has no game`)
    guests.push(guest)
    everybody.push(guest)
    people.push(able(guest))
  }
  const goAndComeBack = async (person: Person): Promise<void> => {
    const { side } = person
    const isOther = (one: Person) => one.side !== side
    ;[guests, everybody, people] = [guests.filter(isOther), everybody.filter(isOther), people.filter(isOther)]
    await side.service.leaveSession()
    side.closeMap()
    await letIn(side)
  }
  await letIn(rig.guest)
  const isUnderWay = rig.slow(() => random() * delay)
  const isLoading = () => everybody.some(({ side }) => side.session?.projectRecord?.isLoading)
  const isMending = () => everybody.some(({ side }) => side.isMending)
  const isFetching = () => everybody.some(({ store }) => store.sounds().some(({ path }) => lacks(store, path)))
  const log: string[] = []
  const found: string[] = []
  for (let round = 0; round < rounds && found.length === 0; round++) {
    // The others go on while somebody comes in.
    const next = rig.guests[guests.length]
    let coming = next && round > 0 ? letIn(next) : null
    for (let i = 0; i < deedsPerRound; i++) {
      if (comeBack && round > 0 && i === Math.floor(deedsPerRound / 3)) {
        await coming
        coming = goAndComeBack(guests[Math.floor(random() * guests.length)])
      }
      const person = people[Math.floor(random() * people.length)]
      const [name, act] = person.can[Math.floor(random() * person.can.length)]
      log.push(`${person.side.name} ${name}`)
      touched.length = 0
      await act()
      log[log.length - 1] += ` ${touched.join(' ')}`
      const torn = everybody.map(tornCell).find((cell) => cell !== null)
      if (torn) {
        await coming
        await rig.close()
        return { log, differences: [`after ${log.at(-1)}, ${torn}`], saidToDiffer: 0 }
      }
      if (spoils && random() < 0.1) log.push(spoil(guests[Math.floor(random() * guests.length)], random))
      if (random() < 0.5) await wait(random() * 6)
    }
    await coming
    // Undo of a deleted sheet comes last.
    await wait(undoAfter + 20)
    const until = Date.now() + LIMIT_MS
    do await wait(Math.min(delay, 100))
    while ((isUnderWay() || isMending() || isLoading() || isFetching()) && Date.now() < until)
    await wait(20)
    for (const guest of guests)
      found.push(...compare(host, guest).map((one) => `round ${round}, ${guest.side.name}: ${one}`))
  }
  const saidToDiffer = everybody.reduce((sum, { side }) => sum + side.differs, 0)
  await rig.close()
  return { log, differences: found, saidToDiffer }
}
