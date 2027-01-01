import type { RuntimeSnapshot } from '../../packages/engine/src/engine/runtime-snapshot.ts'

/** A page with the game on it, as far as a play by keys needs it. */
export interface PlayedPage {
  evaluate(expression: string): Promise<unknown>
  keyDown(code: string): Promise<void>
  keyUp(code: string): Promise<void>
  /** Absent = the time of this machine. */
  readonly clock?: { now(): number; wait(ms: number): Promise<void> }
  readonly playerId?: string
}

/** What a player does with whatever they have in their hands. */
export interface Hands {
  steer(way: readonly [code: string, ...unknown[]]): Promise<void>
  stop(way: readonly [code: string, ...unknown[]]): Promise<void>
  act(): Promise<void>
  strike(): Promise<void>
  struck(): Promise<void>
  turnPage(): Promise<void>
  answer(row: number): Promise<void>
  leave(): Promise<void>
}

export interface KeyboardHands extends Hands {
  /** Open the menu, or shut it. */
  pause(): Promise<void>
  /** Go to a row of the menu and take it. */
  pick(row: string): Promise<void>
}

export function keyboard(page: PlayedPage, half?: 'left' | 'right'): KeyboardHands
/** The page as this player sees it: `look` tells of their own hero. */
export function pageOf(page: PlayedPage, playerId: string): PlayedPage
export function look(page: PlayedPage): Promise<RuntimeSnapshot | null>
/** The map the hero of that page is on. */
export function mapOf(run: RuntimeSnapshot | null): string | undefined
/** Wait until `is` holds for the run, for `ms` of the clock of the page at most. */
export function until(
  page: PlayedPage,
  what: string,
  is: (run: RuntimeSnapshot) => unknown,
  ms?: number,
): Promise<RuntimeSnapshot>
export function frames(page: PlayedPage, count: number): Promise<void>
export function framesOn(page: PlayedPage, count: number, map: string): Promise<void>
