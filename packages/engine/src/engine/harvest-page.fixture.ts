/**
 * "Runaway Harvest" in this process, as the page a child plays it on
 * (`scripts/browser/harvest-child.mjs`): the same hands and the same way as in
 * a browser, but the time goes with the frames, so nothing depends on the machine.
 */

import { readFileSync } from 'node:fs'
import { Buttons, type Keys, Logger, type Scene } from 'excalibur'
import { frames, type Hands, type PlayedPage, until } from '../../../../scripts/browser/player.mjs'
import { PlacementIdComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { wholeGame } from '../utils/shipped-game.fixture.ts'
import { type PageTime, pageTime } from './page-time.fixture.ts'
import { worked } from './play-along-rig.ts'
import { openProject } from './played-project.ts'
import { runtimeSnapshot } from './runtime-snapshot.ts'
import { ME, type Screen, showOn } from './two-heroes-rig.ts'

const DESKTOP: Screen = { width: 1280, height: 720 }
const FRAME_MS = 16
/** More than several players ask between two frames. */
const LOOKS_A_FRAME = 50
const STICK: Readonly<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

type Read = (window: object, requestAnimationFrame: (next: () => void) => void) => unknown
/** Whoever plays asks the same again and again, and a function made anew each time is a slow one. */
const known = new Map<string, Read>()
function compiled(expression: string): Read {
  const read =
    known.get(expression) ?? (new Function('window', 'requestAnimationFrame', `return (${expression})`) as Read)
  known.set(expression, read)
  return read
}

export interface PageOptions {
  /** What it throws ends the play. */
  readonly onFrame?: () => void
  readonly screen?: Screen
  /** Several pages by one clock. */
  readonly time?: PageTime
  readonly frameMs?: number
  /** Whose hero is played here in the run of another device; absent = the game begins here. */
  readonly me?: string
  /** Nothing in the game moves in the next frame, though the time goes on. */
  readonly isAtRest?: () => boolean
}

/** The game from its first map on, for up to `most` players. */
export async function harvestPage(
  most: number,
  {
    onFrame = () => {},
    screen = DESKTOP,
    time = pageTime(),
    frameMs = FRAME_MS,
    me,
    isAtRest = () => false,
  }: PageOptions = {},
) {
  Logger.getInstance().clearAppenders()
  await loadPixelFont()
  const { project, maps } = wholeGame(GAME)
  const opened = await openProject(project, Object.fromEntries(maps.map((map) => [map.id, map])))
  const { loader } = opened.engine as unknown as {
    loader: { resource: { spriteSetResources: Map<string, SpriteSetResource>; maps: Map<string, MapResource> } }
  }
  // What a tile is comes from its sheet; pictures nobody looks at here.
  for (const { id, path } of project.spriteSets) {
    const data = JSON.parse(readFileSync(`../../games/${GAME}/${path}`, 'utf8'))
    loader.resource.spriteSetResources.set(id, { data, sprites: {}, animations: {} } as unknown as SpriteSetResource)
  }
  // The first map was built before the sheets came, and had no walls.
  for (const map of loader.resource.maps.values()) {
    map.takeSpriteSets()
    map.refreshAllTileSolids()
  }
  showOn(opened.scene().engine, screen)
  const first = project.startup.initialMapId
  if (!first) throw new Error('The game begins nowhere')
  const game = await worked(opened as never, me === undefined ? first : null, most)

  let drawn = 0
  let looks = 0
  /** Whoever waits for a frame of a game that broke down would wait for ever. */
  let breakDown: (error: unknown) => void = () => {}
  const broken = new Promise<never>((_, reject) => {
    breakDown = reject
  })
  broken.catch(() => {})
  const requestAnimationFrame = time.add({
    frame(elapsedMs) {
      if (isAtRest()) game.rest(elapsedMs)
      else game.frame(1, elapsedMs)
      drawn++
      onFrame()
    },
    breakDown,
    frameMs,
  })
  const drawnOrBroken = (count: number): Promise<void> =>
    Promise.race([
      broken,
      new Promise<void>((resolve) => {
        let left = count
        const next = () => (left-- > 0 ? requestAnimationFrame(next) : resolve())
        next()
      }),
    ])
  /** With `own` it also tells of the map that `scene` says; by itself the engine tells of the one on the screen. */
  const engineOn = (scene: () => Scene, own: object = {}) =>
    new Proxy(game.engine, {
      get: (target, name) => {
        if (name === 'excalibur') return { currentScene: scene() }
        if (name in own) return Reflect.get(own, name)
        const value = Reflect.get(target, name, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  const engine = engineOn(game.scene)
  const pageOn = (shown: typeof engine): PlayedPage => ({
    clock: {
      now: () => drawn * frameMs,
      wait: (ms) => drawnOrBroken(Math.ceil(ms / frameMs)),
    },
    async evaluate(expression) {
      // Whoever only looks and never waits would stop the time; on a real page it goes on by itself.
      if (++looks % LOOKS_A_FRAME === 0) await drawnOrBroken(1)
      const read = compiled(expression)
      return Promise.race([read({ pixelrpg: shown, me }, requestAnimationFrame), broken])
    },
    keyDown: async (code) => game.keyDown(code as Keys),
    keyUp: async (code) => void game.held.delete(code as Keys),
  })
  const page = pageOn(engine)
  /** The hands of somebody with the gamepad at that place. Once it is put away nothing presses it: the game would ask whose it is. */
  const pad = (place: number, isPutAway = () => false): Hands => {
    let stick: [number, number] = [0, 0]
    const hold = (buttons: Buttons[]) => {
      if (!isPutAway()) game.hold(place, buttons, stick)
    }
    const press = async (button: Buttons) => {
      hold([button])
      await frames(page, 2)
      hold([])
      await frames(page, 2)
    }
    const push = async (way: [number, number]) => {
      stick = way
      hold([])
    }
    return {
      steer: ([code]) => push(STICK[code]),
      stop: () => push([0, 0]),
      act: () => press(Buttons.Face1),
      strike: async () => hold([Buttons.Face3]),
      struck: async () => hold([]),
      turnPage: () => press(Buttons.Face1),
      leave: () => press(Buttons.Face2),
      async answer(row) {
        const { ask } = await until(page, 'the answers', (run) => run.ask?.rowsOpen)
        for (let at = ask?.highlight ?? 0; at < row; at++) await press(Buttons.DpadDown)
        await press(Buttons.Face1)
      },
    }
  }
  /** The same run on the map that `scene` says, as a device shows it whose player is there. */
  const pageElsewhere = (scene: () => MapScene) =>
    pageOn(
      engineOn(scene, {
        getRuntimeSnapshot: () => runtimeSnapshot(scene(), ME),
        placementIdOf: (id: number) => scene().world.entityManager.getById(id)?.get(PlacementIdComponent)?.id ?? null,
      }),
    )
  return { ...game, page, pageElsewhere, pad, drawn: () => drawn }
}
