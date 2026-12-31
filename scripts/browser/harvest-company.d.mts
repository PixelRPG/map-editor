import type { Walker } from '../../packages/engine/src/utils/harvest-game.fixture.ts'
import type { Hands, PlayedPage } from './player.d.mts'

export const FIRST: string
export const SECOND: string

export interface Child {
  readonly who: string
  readonly hands: Hands
  /** That of another device; absent = the one of the whole company. */
  readonly page?: PlayedPage
}
export interface Company extends Walker {
  settle(): Promise<void>
  /** As `settle`, and whoever is on another map at a device of their own reads to the end, too. */
  settleAll(): Promise<void>
}
/** What somebody without a deed does until it is over. */
export type Meanwhile = (
  player: Child & { readonly page: PlayedPage },
  leader: Child & { readonly page: PlayedPage },
  isOver: () => boolean,
  place: { readonly mapId: string },
) => Promise<void>

export const comeAlong: Meanwhile
export function walkNear(
  player: Parameters<Meanwhile>[0],
  whereTo: () => Promise<{ readonly x: number; readonly y: number } | null | undefined>,
  isOver: () => boolean,
  place: { readonly mapId: string },
): Promise<void>
export function company(
  page: PlayedPage,
  picture: () => Promise<void>,
  players: readonly Child[],
  options?: { meanwhile?: Meanwhile; guess?: (ids: readonly string[]) => string; comeBack?: () => Promise<unknown> },
): Promise<Company>
export function readToTheEnd(page: PlayedPage, game: { settle(): Promise<void> }): Promise<void>
export function shareTheKeyboard(page: PlayedPage): Promise<Child[]>
export function stopTheSecond(page: PlayedPage): Promise<void>
