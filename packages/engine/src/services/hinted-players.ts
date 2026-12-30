import type { Actor, Scene } from 'excalibur'
import type { HudLines } from '../components/hud-state.component.ts'
import { LearnedComponent } from '../components/learned.component.ts'
import { playerNumbers } from '../utils/players.ts'
import { canPlay, type KeyboardPart } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { heroOf } from './heroes.ts'
import { hasKeyboard, handOf, type PlayingHand, playingHand } from './keyboard-seen.ts'
import { looksOn } from './looks-on.ts'
import { namedPart, seatsOf } from './seats.ts'

/** Somebody the picture of this device tells how to play. */
export interface HintedPlayer {
  readonly playerId: string
  readonly hero: Actor
  /** What they go by; absent while one plays here alone, for then every word is meant for them. */
  readonly number?: number
  /** The device belongs to them: what it remembers of its player is about this one. */
  readonly isFirst: boolean
  readonly hand: PlayingHand
  readonly part: KeyboardPart
}

/**
 * Whom the hints on this picture are for, the lowest number first: everybody who
 * sits here and has something in their hands. Whoever plays at another device is
 * told there. `alone` = whose hero it is while nobody shares the device; `null` = nobody's.
 */
export function hintedPlayers(scene: Scene, alone: string | null): HintedPlayer[] {
  const { engine } = scene
  const all = looksOn(scene) ? [] : seatsOf(engine)
  const here = all.filter(({ source }) => source.kind !== 'line')
  if (here.length < 2) {
    const hero = heroOf(scene, alone)
    if (!hero || alone === null) return []
    return [{ playerId: alone, hero, isFirst: true, hand: playingHand(engine), part: namedPart(engine) }]
  }
  const numbers = playerNumbers(all)
  return here
    .flatMap((seat, i): HintedPlayer[] => {
      const { playerId, source } = seat
      const hero = heroOf(scene, playerId)
      const number = numbers.get(playerId)
      if (!hero || number === undefined || !canPlay(all, seat, hasKeyboard(engine))) return []
      const isFirst = i === 0
      return [
        {
          playerId,
          hero,
          number,
          isFirst,
          hand: isFirst ? playingHand(engine) : handOf(source),
          part: isFirst ? namedPart(engine) : source.kind === 'keyboard' ? source.part : 'whole',
        },
      ]
    })
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
}

/** The one to be told now of those who `want` it: whoever is being told already, else the first. */
export function whomToTell(wanting: readonly HintedPlayer[], told: string | null): HintedPlayer | null {
  return wanting.find(({ playerId }) => playerId === told) ?? wanting[0] ?? null
}

/** What the players here have found out in this run, to read and to add to. */
export function learnedIn(scene: Scene): LearnedComponent {
  const known = SessionState.get(scene, LearnedComponent)
  if (known) return known
  const learned = new LearnedComponent()
  SessionState.set(scene, learned)
  return learned
}

/** The run goes on in `scene`: nobody has to be told there what they knew in the one they `left`. */
export function handOnLearned(scene: Scene, left: Scene): void {
  const known = SessionState.get(left, LearnedComponent)
  if (!known) return
  const learned = learnedIn(scene)
  for (const playerId of known.swung) learned.swung.add(playerId)
  for (const playerId of known.walked) learned.walked.add(playerId)
  learned.company = known.company
}

/** `text` for `player`, with the plate of their number where there are several. */
export function toldTo({ number }: HintedPlayer, text: string): string | HudLines {
  return number === undefined ? text : { lines: [{ text, players: [number] }] }
}
