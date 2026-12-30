import type { Engine } from 'excalibur'
import type { Hand } from '../utils/coming-in.ts'
import type { GamepadNow, GamepadState } from '../utils/gamepad.ts'
import { followKnown, isKnown, type KnownPads, withKnown, withoutKnown } from '../utils/known-pads.ts'
import { isShared, padOf } from '../utils/seats.ts'
import { hasKeyboard, playingHand } from './keyboard-seen.ts'
import { seatsOf } from './seats.ts'

/** What an engine remembers of the hands of a game for several. */
interface Company {
  readonly most: number
  /** The gamepads of the one who plays alone. */
  readonly known: KnownPads
  /** Those nobody wants to play with, until they are pulled out. */
  readonly quiet: KnownPads
  /** Somebody has steered a hero, so there is a first player. */
  readonly hasBegun: boolean
  /** The place of the gamepad one of the players used last. */
  readonly lastPad: number | null
  /** What was held on each pad at the last look. */
  readonly held: readonly (GamepadState['held'] | undefined)[]
}

const FOR_ONE: Company = { most: 1, known: [], quiet: [], hasBegun: false, lastPad: null, held: [] }

/** Per engine, like the seats: a door makes nobody a stranger. */
const companies = new WeakMap<object, Company>()

const companyOf = (engine: object): Company => companies.get(engine) ?? FOR_ONE
const change = (engine: object, now: Partial<Company>) => void companies.set(engine, { ...companyOf(engine), ...now })

/** So many can play this game together. */
export function allowPlayers(engine: object, most: number): void {
  if (companyOf(engine).most !== most) change(engine, { most })
}

/** Whether somebody can play along at all. In a game for one every gamepad is that one's, and nobody is asked. */
export function isForSeveral(engine: object): boolean {
  return companyOf(engine).most > 1
}

/** How many more find room. */
export function placesLeft(engine: object): number {
  return Math.max(0, companyOf(engine).most - Math.max(1, seatsOf(engine).length))
}

/** Whether one more finds room. */
export function hasRoom(engine: object): boolean {
  return placesLeft(engine) > 0
}

/** The run is over: nobody knows who begins the next one, nor of what game it is. */
export function forgetCompany(engine: object): void {
  companies.set(engine, { ...FOR_ONE, held: companyOf(engine).held })
}

/** What the gamepads are to the people here in this step. */
export interface PadsAtHand {
  /** The places of those a button went down on or a stick was pushed, since the last look. */
  readonly used: readonly number[]
  /** The places of those that play nobody and were not asked about yet. */
  readonly strange: ReadonlySet<number>
}

const NOTHING_NEW: PadsAtHand = { used: [], strange: new Set() }

/**
 * Look at the gamepads of a game for several. The first thing that is used
 * belongs to the first player: a pad needs no question while nobody has steered.
 */
export function lookAtPads(engine: object, pads: readonly (GamepadNow | null)[]): PadsAtHand {
  const company = companyOf(engine)
  if (company.most < 2) return NOTHING_NEW
  const used = pads.flatMap((pad, place) => {
    const before = company.held[place]
    return pad && [...pad.held].some((button) => !before?.has(button)) ? [place] : []
  })
  const seats = seatsOf(engine)
  let known = followKnown(company.known, pads)
  const quiet = followKnown(company.quiet, pads).filter(({ place }) => place !== null)
  const [first] = used
  if (first !== undefined && !company.hasBegun && known.length === 0 && !isShared(seats)) {
    known = withKnown(known, first, pads[first]?.name ?? '')
  }
  const isTheirs = (place: number) =>
    isShared(seats) ? seats.some(({ source }) => padOf(source, pads) === pads[place]) : isKnown(known, place)
  const strange = new Set(
    pads.flatMap((pad, place) => (pad && !isTheirs(place) && !isKnown(quiet, place) ? [place] : [])),
  )
  const lastPad = used.findLast(isTheirs) ?? company.lastPad
  change(engine, { known, quiet, lastPad, held: pads.map((pad) => pad?.held) })
  return { used, strange }
}

/** A hero was steered: whatever turns up now may be somebody else's. */
export function noteBegun(engine: object): void {
  if (!companyOf(engine).hasBegun) change(engine, { hasBegun: true })
}

/** The pad at `place` belongs to the one who plays alone. */
export function noteOwnPad(engine: object, place: number, name: string): void {
  change(engine, { known: withKnown(companyOf(engine).known, place, name) })
}

/** Nobody plays with the pad at `place`. */
export function noteQuietPad(engine: object, place: number, name: string): void {
  change(engine, { quiet: withKnown(companyOf(engine).quiet, place, name) })
}

/** The people here have sat down anew: those who play have no pad that is strange, and one alone keeps theirs. */
export function noteCompany(engine: object, pads: readonly (GamepadNow | null)[], ownPad: number | null): void {
  const seats = seatsOf(engine)
  let { known } = companyOf(engine)
  for (const { source } of seats) if (source.kind === 'gamepad') known = withoutKnown(known, source.place)
  if (ownPad !== null) known = withKnown(known, ownPad, pads[ownPad]?.name ?? '')
  change(engine, { known, quiet: [], lastPad: ownPad })
}

/** What the one who plays alone has in their hands. A mouse lies beside a keyboard. */
export function handOfOne(engine: Engine, pads: readonly (GamepadNow | null)[]): Hand {
  const hand = playingHand(engine)
  const { lastPad } = companyOf(engine)
  if (hand === 'pad' && lastPad !== null && pads[lastPad]) return { kind: 'gamepad', place: lastPad }
  return hand === 'finger' || !hasKeyboard(engine) ? { kind: 'touch' } : { kind: 'keyboard' }
}
