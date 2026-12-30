import type { GamepadNow } from './gamepad.ts'

/** A gamepad the game knows; `place` is `null` while it is gone. */
interface KnownPad {
  readonly name: string
  readonly place: number | null
}

/**
 * The gamepads of whoever plays alone. Any other one may be somebody else's,
 * so it is asked about before it steers.
 */
export type KnownPads = readonly KnownPad[]

/**
 * The list after a look at the pads, the same one while nothing changed. One that
 * is gone stays on it: a pad of its make that turns up is taken for it.
 */
export function followKnown(known: KnownPads, pads: readonly (GamepadNow | null)[]): KnownPads {
  const there = known.map((pad) => (pad.place !== null && pads[pad.place]?.name === pad.name ? pad : gone(pad)))
  const next = there.map((pad) => {
    if (pad.place !== null) return pad
    const place = pads.findIndex((one, i) => one?.name === pad.name && !there.some((other) => other.place === i))
    if (place < 0) return pad
    const found = { ...pad, place }
    there[there.indexOf(pad)] = found
    return found
  })
  return next.some((pad, i) => pad !== known[i]) ? next : known
}

const gone = (pad: KnownPad): KnownPad => (pad.place === null ? pad : { ...pad, place: null })

export function isKnown(known: KnownPads, place: number): boolean {
  return known.some((pad) => pad.place === place)
}

/** With the pad at `place`; the same list when it is there already. */
export function withKnown(known: KnownPads, place: number, name: string): KnownPads {
  return isKnown(known, place) ? known : [...known, { name, place }]
}

/** Without the pad at `place`, which is somebody else's from now on. */
export function withoutKnown(known: KnownPads, place: number): KnownPads {
  return known.filter((pad) => pad.place !== place)
}
