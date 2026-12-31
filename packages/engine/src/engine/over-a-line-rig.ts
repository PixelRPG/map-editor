/** Whole engines, one that leads a run and one for each who plays along or looks on, with a line between them. */

import { expect } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { DialogueStateComponent, TouchInputComponent } from '../components/index.ts'
import { madeUpLine, type Weather } from '../play-line/made-up-line.fixture.ts'
import type { GuestOptions } from '../play-line/run-leader.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroOf } from '../services/heroes.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { EngineEvent } from '../types/index.ts'
import type { InputIntent } from '../utils/player-input.ts'
import { SessionState } from '../utils/session-state.ts'
import type { ProjectLoader } from './project-loader.ts'
import { later, SECOND, THIRD } from './seated-rig.ts'
import { type Field, field, ME, showOn, tileOf } from './two-heroes-rig.ts'

export const FRAME_MS = 16
const DELAY_MS = 30
export const AT = { tileX: 6, tileY: 5 }

async function oneGame(ground: Partial<Field>) {
  const game = await field({ start: [5, 5], ...ground })
  applyGameSystemsSet(game.data, { ...game.data.gameSystems, 'game-ui': { enabled: true, config: { players: 4 } } })
  game.engine.projectChanged()
  showOn(game.scene().engine, { width: 384, height: 384 })
  return game
}

/** The two words of a message that say which map it is about. */
export interface Told {
  readonly kind: string
  readonly scene?: number
  readonly map?: { readonly id: string } | null
  readonly byDoor?: boolean
  readonly jumps?: number
}

/** I lead, and so many play along, all of us in the room. */
export async function together(guests: number, ground: Partial<Field> = {}, weather: Weather = {}) {
  const clock = { now: 0 }
  const leader = await oneGame(ground)
  const { engine } = leader
  const { loader } = engine as unknown as { loader: ProjectLoader }
  // As `Engine` does it, whose constructor a played project goes without.
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  leader.frame(2)

  const devices: Awaited<ReturnType<typeof sit>>[] = []
  const sit = async (options?: GuestOptions, isPlaying = true) => {
    const game = await oneGame(ground)
    const line = madeUpLine(() => clock.now, { delayMs: DELAY_MS, ...weather })
    const told: Told[] = []
    const note = ({ kind, payload }: { kind: string; payload?: unknown }) =>
      void told.push({ ...(payload as Omit<Told, 'kind'>), kind })
    line.guest.events.on('message', note)
    line.guest.events.on('fast-message', note)
    const texts: unknown[] = []
    game.engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void texts.push(text))
    const leave = engine.together.lead(line.host, options)
    const { together: way } = game.engine
    const along = isPlaying ? way.playAlong(line.guest) : way.lookOn(line.guest)
    const wish: Partial<InputIntent> = {}
    return {
      game,
      line,
      along,
      leave,
      wish,
      texts,
      /** What came since the last time this was asked. */
      told: () => told.splice(0),
      isTextOpen: () => SessionState.get(game.scene(), DialogueStateComponent) !== null,
      /** Which map they see, and where on it everybody is. */
      sees: () => [game.engine.currentMapId, placesOn(game.scene())],
    }
  }
  const comes = async (options?: GuestOptions, isPlaying = true) => {
    const one = await sit(options, isPlaying)
    devices.push(one)
    await pass()
    return one
  }
  const mine: Partial<InputIntent> = {}
  const holds = (scene: MapScene, wish: Partial<InputIntent>) => {
    const touch = SessionState.get(scene, TouchInputComponent)
    if (touch) Object.assign(touch, { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }, wish)
  }
  const pass = async (ms = 600) => {
    for (let passed = 0; passed < ms; passed += FRAME_MS) {
      clock.now += FRAME_MS
      holds(leader.scene(), mine)
      leader.frame(1, FRAME_MS)
      for (const { line, game, wish } of devices) {
        line.deliver()
        holds(game.scene(), wish)
        game.frame(1, FRAME_MS)
      }
      if (passed % 64 === 0) await later()
    }
  }
  for (let i = 0; i < guests; i++) await comes({ place: i + 1 })
  const cave = () => loader.mapElsewhere('cave') as MapScene
  return {
    engine,
    leader,
    devices,
    /** What I ask of my hero, as `wish` of each device is what they ask of theirs. */
    mine,
    comes,
    pass,
    cave,
    loader,
    /** `playerIds` go on in the cave without the others, and are there when this is over. */
    async go(...playerIds: string[]) {
      let isOver = false
      const going = loader.playElsewhere('cave', playerIds, AT).finally(() => {
        isOver = true
      })
      for (let i = 0; i < 100 && !isOver; i++) await pass(FRAME_MS)
      expect(await going).toBe(true)
    },
    /** The same, and everybody sees it. */
    async part(...playerIds: string[]) {
      await this.go(...playerIds)
      await pass()
    },
    say: (scene: MapScene, text: string) => scene.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text } as never),
    sees: () => [engine.currentMapId, placesOn(leader.scene())],
    seesCave: () => ['cave', placesOn(cave())],
  }
}

export const placesOn = (scene: MapScene) =>
  [ME, SECOND, THIRD].flatMap((playerId) => {
    const hero = heroOf(scene, playerId) as Actor | null
    return hero ? [[playerId, ...tileOf(hero)]] : []
  })
