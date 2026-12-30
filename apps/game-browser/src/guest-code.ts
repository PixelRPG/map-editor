import { RETURN_MS } from '@pixelrpg/engine/line'

import type { Waiting } from './guest-visit.ts'

/** As it stands behind the address: somebody scanned it, or typed all of it. */
const CODE = /^\/([A-Za-z0-9]{8})$/

type Place = Pick<Location, 'pathname'>
type Past = Pick<History, 'state' | 'replaceState'>

/** What a page needs to come in, and to come back. */
export interface GuestPass {
  readonly code: string | null
  /** Theirs is a place that waits. */
  readonly ticket: string | null
  /** By the clock on the wall: when they were last known to be in the run. */
  readonly seenAt: number | null
  /** They have a place and go back to it by themselves: this page was loaded anew for the game. */
  readonly waiting: Waiting | null
}

/**
 * What this page was opened with. The code lets people in, so it goes out of
 * the address, where others see it and the browser would keep it. The page
 * itself still knows it when it is loaded once more.
 */
export function takePass({ pathname }: Place, history: Past): GuestPass {
  const inAddress = CODE.exec(pathname)?.[1]?.toLowerCase()
  const { code, ...rest } = passIn(history.state)
  // A ticket is good at the door it is from.
  const isSame = !inAddress || inAddress === code
  const pass = isSame ? { code, ...rest } : { code: inAddress, ...NOTHING }
  history.replaceState(pass, '', '/')
  return pass
}

/** Whether the place of `pass` is still kept for them, as far as this page can know. */
export function isPlaceKept({ seenAt }: GuestPass, now = Date.now()): boolean {
  return seenAt !== null && now - seenAt < RETURN_MS
}

/**
 * They are in the run. To be called now and then, for a page never hears for sure that it
 * ends: a phone just takes it away, and Firefox keeps nothing that is said while it is loaded anew.
 */
export function keepSeen(history: Past, now = Date.now()): void {
  history.replaceState({ ...passIn(history.state), seenAt: now }, '', '/')
}

/** For the next time this page is loaded. It ends with the tab. */
export function keepTicket(ticket: string | null, code: string | null, history: Past, now = Date.now()): void {
  history.replaceState({ ...NOTHING, code, ticket, seenAt: ticket === null ? null : now }, '', '/')
}

/** The page is loaded anew in a moment, and goes back in by itself then. */
export function keepWaiting(waiting: Waiting, history: Past): void {
  history.replaceState({ ...passIn(history.state), waiting }, '', '/')
}

const NOTHING = { ticket: null, seenAt: null, waiting: null } as const

function passIn(state: unknown): GuestPass {
  const { code, ticket, seenAt, waiting } = (state ?? {}) as Partial<Record<keyof GuestPass, unknown>>
  const { name, who, isBuilding } = (waiting ?? {}) as Partial<Record<keyof Waiting, unknown>>
  return {
    code: textOf(code),
    ticket: textOf(ticket),
    seenAt: typeof seenAt === 'number' ? seenAt : null,
    waiting: typeof name === 'string' ? { name, who: textOf(who), isBuilding: isBuilding === true } : null,
  }
}

const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null)
