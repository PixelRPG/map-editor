/**
 * One picture for a group. Two proofs carry it: with one hero every number is
 * the one of the camera a run has today, over the whole of "Runaway Harvest",
 * and whatever two to four heroes do, all of them are whole in the picture.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Engine, Scene } from 'excalibur'

import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { PlayCameraStrategy } from '../runtime/play-camera.strategy.ts'
import { advancePlayCamera, cutPlayCamera, stepPlayCamera } from '../services/play-camera.ts'
import type { GameProjectData, MapData } from '../types/data/index.ts'
import { EDITOR_CONSTANTS } from './constants.ts'
import { advanceGroupCamera, GROUP_GLIDE_MS, type GroupCamera, newGroupCamera } from './group-camera.ts'
import { type GroupMember, type GroupStage, mayStepInGroup, widestGroupStep } from './group-picture.ts'
import { GAME, playToTheKing, toTheFeast } from './harvest-game.fixture.ts'
import { mixStep } from './npc-walk.ts'
import {
  clampCameraAxis,
  type Extent,
  PLAY_ZOOM_MS,
  playSteps,
  restCameraAxis,
  transitionScale,
} from './play-camera.ts'
import { SessionState } from './session-state.ts'
import { DOM_AVAILABLE, FRAME_MS, playthrough, read, wholeGame } from './shipped-game.fixture.ts'

const TILE = 16
/** How fast a hero walks who has no other speed: six tiles a second. */
const PACE = (6 * TILE) / 1000

interface Surface {
  readonly resolution: Extent
  readonly pixelRatio: number
}
const surface = (width: number, height: number, pixelRatio = 1): Surface => ({
  resolution: { width, height },
  pixelRatio,
})
const DESKTOP = surface(1280, 720)
const SURFACES: Readonly<Record<string, Surface>> = {
  desktop: DESKTOP,
  'full HD': surface(1920, 1080),
  '4K': surface(1920, 1080, 2),
  'scaled by 125 %': surface(1536, 864, 1.25),
  'phone upright': surface(360, 640, 3),
  'phone sideways': surface(640, 360, 3),
  'small window': surface(480, 360),
}

const sizeOf = (columns: number, rows: number): Extent => ({ width: columns * TILE, height: rows * TILE })

function stageOf({ resolution, pixelRatio }: Surface, map: Extent, zoomBy = 0): GroupStage {
  const request = {
    ...{ resolution, pixelRatio, map },
    ...{ tile: { width: TILE, height: TILE }, maxZoom: EDITOR_CONSTANTS.MAX_ZOOM },
  }
  const { rest, min, max } = playSteps(request)
  const wish = Math.min(Math.max(rest + zoomBy, min), max)
  return { ...request, wish, widest: widestGroupStep(request) }
}

/** A hero with the feet on this place: one tile wide and a head higher. */
const heroAt = (id: string, x: number, y: number): GroupMember => ({
  ...{ id, x, y },
  ...{ left: x - TILE / 2, right: x + TILE / 2, top: y - TILE * 1.5, bottom: y + TILE / 2 },
})
const onTile = (id: string, column: number, row: number) => heroAt(id, (column + 0.5) * TILE, (row + 0.5) * TILE)

const viewOf = ({ x, y, scale }: GroupCamera, { resolution, pixelRatio }: GroupStage) => {
  const [width, height] = [(resolution.width * pixelRatio) / scale, (resolution.height * pixelRatio) / scale]
  return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2, width, height }
}

/** What is wrong with the picture now: whose figure it cuts off, void it shows, a step that is not whole. */
function faultsOf(camera: GroupCamera, members: readonly GroupMember[], stage: GroupStage): string[] {
  const view = viewOf(camera, stage)
  const { width, height } = stage.map
  // Half a device pixel is lost where the view stands on whole ones.
  const near = 0.51 / camera.scale
  const faults = members
    .filter(
      ({ left, top, right, bottom }) =>
        Math.max(left, 0) < view.left - near ||
        Math.min(right, width) > view.right + near ||
        Math.max(top, 0) < view.top - near ||
        Math.min(bottom, height) > view.bottom + near,
    )
    .map(({ id }) => `${id} is cut off`)
  if (view.width < width && (view.left < -near || view.right > width + near)) faults.push('void at a side')
  if (view.height < height && (view.top < -near || view.bottom > height + near)) faults.push('void above or below')
  if (camera.zoomMs >= PLAY_ZOOM_MS && !Number.isInteger(camera.scale)) faults.push('no whole step')
  return faults
}

/** Numbers that look like chance and are the same in every run. */
function dice(seed: number) {
  let step = 0
  return (sides: number) => mixStep(seed, step++) % sides
}

interface Walk {
  readonly stage: (zoomBy: number) => GroupStage
  readonly heroes: number
  readonly steps: number
  readonly seed: number
  /** Heroes come and go, too. */
  readonly isOpen?: boolean
}

/** Heroes who run where they like, stop, meet and part, and a player who zooms. Returns what was wrong, and when. */
function walk({ stage: stageAt, heroes, steps, seed, isOpen = false }: Walk) {
  const roll = dice(seed)
  let stage = stageAt(0)
  const { width, height } = stage.map
  const spot = (id: string, near?: GroupMember) => (near ? { ...near, id } : heroAt(id, roll(width), roll(height)))
  const first = spot('0')
  let members = [first, ...Array.from({ length: heroes - 1 }, (_, i) => spot(`${i + 1}`, first))]
  const ways = new Map<string, { x: number; y: number; frames: number }>()
  const camera = newGroupCamera()
  const faults: string[] = []
  const seen = { zooms: 0, held: 0, wide: 0 }
  let name = heroes
  for (let i = 0; i < steps; i++) {
    // One frame in fifty is a slow one.
    const ms = roll(50) === 0 ? 100 : FRAME_MS
    if (roll(900) === 0) stage = stageAt(roll(3) - 1)
    if (isOpen && roll(400) === 0) {
      if (members.length > 1 && roll(2) === 0) members = members.filter((_, at) => at !== 0)
      else if (members.length < 4) members = [...members, spot(`${name++}`, members[0])]
    }
    for (const [at, { id, x, y }] of members.entries()) {
      let way = ways.get(id)
      if (!way || way.frames-- <= 0) {
        way = { x: roll(3) - 1, y: roll(3) - 1, frames: 10 + roll(150) }
        ways.set(id, way)
      }
      const pace = (PACE * ms) / Math.max(1, Math.hypot(way.x, way.y))
      const nextX = Math.min(Math.max(x + way.x * pace, 0), width)
      const nextY = Math.min(Math.max(y + way.y * pace, 0), height)
      const may = mayStepInGroup(members, at, heroAt(id, nextX, nextY), stage)
      if (!may.x || !may.y) {
        seen.held++
        const back = mayStepInGroup(
          members,
          at,
          heroAt(id, may.x ? x : 2 * x - nextX, may.y ? y : 2 * y - nextY),
          stage,
        )
        if (!back.x || !back.y) faults.push(`step ${i}: ${id} is stuck`)
      }
      members[at] = heroAt(id, may.x ? nextX : x, may.y ? nextY : y)
    }
    const before = camera.step
    advanceGroupCamera(camera, members, stage, ms)
    if (before !== 0 && before !== camera.step) seen.zooms++
    if (camera.step === stage.widest) seen.wide++
    for (const fault of faultsOf(camera, members, stage)) faults.push(`step ${i}: ${fault}`)
  }
  return { faults, seen }
}

/** Where the hero stood in every frame of the whole game, by its shortest way. */
async function wayThroughHarvest() {
  const way: { map: MapData; x: number; y: number }[] = []
  const onFrame = (hero: Actor, map: MapData) => way.push({ map, x: hero.center.x, y: hero.center.y })
  const game = await playthrough(GAME, { onFrame })
  await playToTheKing(game)
  await toTheFeast(game)
  game.here.dispose()
  return way
}

/** The camera of a run, filming a hero on `map`. */
function runCamera(map: MapData, { resolution, pixelRatio }: Surface) {
  const scene = new Scene()
  const { camera } = scene
  const engine = {
    screen: { resolution, pixelRatio },
    get drawWidth() {
      return resolution.width / camera.zoom
    },
    get drawHeight() {
      return resolution.height / camera.zoom
    },
  } as unknown as Engine
  scene.engine = engine
  const area = sizeOf(map.columns, map.rows)
  const hero = new Actor({ width: TILE, height: TILE })
  camera.addStrategy(
    new PlayCameraStrategy(hero, scene, { id: map.id ?? '', area, tile: { width: TILE, height: TILE } }),
  )
  const play = new PlayCameraComponent(1)
  SessionState.set(scene, play)
  cutPlayCamera(scene, map)
  return {
    play,
    press: (direction: number) => stepPlayCamera(scene, direction),
    frame: (x: number, y: number) => {
      hero.pos.x = x
      hero.pos.y = y
      advancePlayCamera(scene, play, map, FRAME_MS)
      camera.runStrategies(engine, FRAME_MS)
      return { x: camera.pos.x, y: camera.pos.y, zoom: camera.zoom }
    },
  }
}

/** The camera a run had when there was only ever one hero, written down as it was: it is what theirs is held against. */
function cameraOfOne(map: MapData, { resolution, pixelRatio }: Surface) {
  const area = sizeOf(map.columns, map.rows)
  const tile = { width: TILE, height: TILE }
  const { rest, min, max } = playSteps({ resolution, pixelRatio, map: area, tile, maxZoom: EDITOR_CONSTANTS.MAX_ZOOM })
  let [fromK, toK, elapsedMs] = [rest, rest, PLAY_ZOOM_MS]
  let zoom = rest / pixelRatio
  return {
    press(direction: number) {
      const next = Math.min(Math.max(direction === 0 ? rest : toK + direction, min), max)
      if (next === toK) return
      ;[fromK, toK, elapsedMs] = [zoom * pixelRatio, next, 0]
    },
    frame(x: number, y: number) {
      if (elapsedMs < PLAY_ZOOM_MS) {
        elapsedMs += FRAME_MS
        zoom = transitionScale(fromK, toK, elapsedMs) / pixelRatio
      }
      const [width, height] = [resolution.width / zoom, resolution.height / zoom]
      return elapsedMs >= PLAY_ZOOM_MS
        ? { x: restCameraAxis(x, area.width, width, toK), y: restCameraAxis(y, area.height, height, toK), zoom }
        : { x: clampCameraAxis(x, area.width, width), y: clampCameraAxis(y, area.height, height), zoom }
    },
  }
}

export default async () => {
  await describe('one picture for a group: where it looks', async () => {
    const stage = stageOf(DESKTOP, sizeOf(80, 60))
    const film = (...members: GroupMember[]) => advanceGroupCamera(newGroupCamera(), members, stage, FRAME_MS)

    await it('looks at the middle of all, not at where most of them are', async () => {
      const three = [onTile('a', 30, 30), onTile('b', 30, 30), onTile('c', 30, 30)]
      expect(film(...three, onTile('d', 40, 30)).x).toBe(35.5 * TILE)
    })

    await it('stands on the centre of one hero alone, however tall they are', async () => {
      const { x, y, scale } = film(onTile('a', 30, 30))
      expect({ x, y, scale }).toStrictEqual({ x: 30.5 * TILE, y: 30.5 * TILE, scale: stage.wish })
    })

    await it('stays where it is while there is nobody', async () => {
      const camera = film(onTile('a', 30, 30))
      const { x, y, scale } = camera
      advanceGroupCamera(camera, [], stage, FRAME_MS)
      expect([camera.x, camera.y, camera.scale]).toStrictEqual([x, y, scale])
    })
  })

  await describe('one picture for a group: how much it shows', async () => {
    const stage = stageOf(DESKTOP, sizeOf(80, 60))
    const apart = (tiles: number) => [onTile('a', 30, 30), onTile('b', 30 + tiles, 30)]
    const filmed = (tiles: number) => advanceGroupCamera(newGroupCamera(), apart(tiles), stage, FRAME_MS)
    const go = (camera: GroupCamera, tiles: number, ms: number) => {
      for (let at = 0; at < ms; at += FRAME_MS) advanceGroupCamera(camera, apart(tiles), stage, FRAME_MS)
      return camera.step
    }

    await it('goes about twice as far out, by the screen and not by one step', async () => {
      const tilesAcross = (on: Surface) => {
        const { widest, wish } = stageOf(on, sizeOf(200, 200))
        const across = (k: number) => Math.floor((on.resolution.width * on.pixelRatio) / (k * TILE))
        return [across(wish), across(widest)]
      }
      expect(Object.fromEntries(Object.entries(SURFACES).map(([name, on]) => [name, tilesAcross(on)]))).toStrictEqual({
        desktop: [20, 40],
        'full HD': [20, 40],
        '4K': [18, 34],
        'scaled by 125 %': [20, 40],
        'phone upright': [16, 22],
        'phone sideways': [20, 40],
        'small window': [15, 30],
      })
    })

    await it('never goes beyond the whole map', async () => {
      const small = stageOf(DESKTOP, sizeOf(24, 14))
      expect(small.widest).toBe(3)
      const room = stageOf(DESKTOP, sizeOf(10, 8))
      expect(room.widest).toBe(room.wish)
    })

    await it('goes out at once and comes back after a while', async () => {
      const camera = filmed(4)
      expect(camera.step).toBe(4)
      expect(go(camera, 20, FRAME_MS)).toBe(3)
      expect(go(camera, 4, 900)).toBe(3)
      expect(go(camera, 4, 200)).toBe(4)
    })

    await it('does not flutter where somebody goes to and fro', async () => {
      const camera = filmed(4)
      let changes = 0
      for (let i = 0; i < 3000; i++) {
        const before = camera.step
        advanceGroupCamera(camera, apart(17 + Math.sin(i / 60)), stage, FRAME_MS)
        if (camera.step !== before) changes++
      }
      expect(changes).toBe(1)
    })

    await it('goes as many steps as it takes, where one step is small', async () => {
      const fine = stageOf(SURFACES['4K'], sizeOf(80, 60))
      const camera = advanceGroupCamera(newGroupCamera(), apart(4), fine, FRAME_MS)
      expect(camera.step).toBe(13)
      advanceGroupCamera(camera, apart(26), fine, FRAME_MS)
      expect(camera.step).toBe(8)
    })

    await it('comes nearer at once for a player who asks, as far as all have room', async () => {
      const camera = filmed(4)
      const zoomed = stageOf(DESKTOP, sizeOf(80, 60), 1)
      advanceGroupCamera(camera, apart(4), zoomed, FRAME_MS)
      expect(camera.step).toBe(5)
      advanceGroupCamera(camera, apart(16), zoomed, FRAME_MS)
      expect(camera.step).toBe(4)
    })
  })

  await describe('one picture for a group: somebody comes or goes', async () => {
    const stage = stageOf(DESKTOP, sizeOf(80, 60))
    const both = [onTile('a', 30, 30), onTile('b', 40, 30)]

    await it('glides to the others without a jump', async () => {
      const camera = advanceGroupCamera(newGroupCamera(), both, stage, FRAME_MS)
      let largest = 0
      let frames = 0
      while (camera.x !== both[0].x && frames < 100) {
        const { x } = camera
        advanceGroupCamera(camera, [both[0]], stage, FRAME_MS)
        largest = Math.max(largest, Math.abs(camera.x - x))
        frames++
      }
      expect(Math.abs(frames * FRAME_MS - GROUP_GLIDE_MS) <= FRAME_MS).toBe(true)
      expect(largest < TILE / 2).toBe(true)
    })

    await it('is there at once for whoever wants no motion', async () => {
      const camera = advanceGroupCamera(newGroupCamera(), both, stage, FRAME_MS)
      advanceGroupCamera(camera, [both[0]], stage, FRAME_MS, true)
      expect(camera.x).toBe(both[0].x)
      advanceGroupCamera(camera, [both[0], onTile('c', 52, 30)], stage, FRAME_MS, true)
      expect([camera.x, camera.scale]).toStrictEqual([41.5 * TILE, 3])
    })
  })

  await describe('one picture for a group: its edge', async () => {
    const stage = stageOf(DESKTOP, sizeOf(80, 60))
    const [left, right] = [onTile('a', 20, 30), onTile('b', 58, 30)]
    const may = (column: number, row: number) => mayStepInGroup([left, right], 1, onTile('b', column, row), stage)

    await it('holds whoever would leave it, and lets them walk along it and back', async () => {
      expect(may(59, 30)).toStrictEqual({ x: false, y: true })
      expect(may(59, 31)).toStrictEqual({ x: false, y: true })
      expect(may(58, 31)).toStrictEqual({ x: true, y: true })
      expect(may(57, 30)).toStrictEqual({ x: true, y: true })
    })

    await it('lets somebody who is out of it come back', async () => {
      const far = [left, onTile('b', 70, 30)]
      expect(mayStepInGroup(far, 1, onTile('b', 69, 30), stage).x).toBe(true)
      expect(mayStepInGroup(far, 1, onTile('b', 71, 30), stage).x).toBe(false)
    })

    await it('holds nobody who is alone', async () => {
      expect(mayStepInGroup([left], 0, onTile('a', 79, 59), stage)).toStrictEqual({ x: true, y: true })
    })
  })

  await describe('one picture for a group: whatever they do', async () => {
    const MADE_UP = { field: sizeOf(200, 200), corridor: sizeOf(120, 6), shaft: sizeOf(7, 90), closet: sizeOf(5, 4) }
    const maps: Record<string, Extent> = { ...MADE_UP }
    if (DOM_AVAILABLE) {
      for (const { path, id } of read<GameProjectData>(`${GAME}/game-project.json`).maps) {
        const { columns, rows } = read<MapData>(`${GAME}/${path}`)
        maps[id] = sizeOf(columns, rows)
      }
    }
    const names = Object.keys(SURFACES)

    for (const heroes of [2, 3, 4]) {
      await it(`shows all ${heroes} of them whole, on every map, for ten thousand steps`, async () => {
        const wrong: string[] = []
        const seen = { zooms: 0, held: 0, wide: 0 }
        for (const [at, [name, map]] of Object.entries(maps).entries()) {
          const on = names[(at + heroes) % names.length]
          const result = walk({
            stage: (zoomBy) => stageOf(SURFACES[on], map, zoomBy),
            ...{ heroes, steps: 10_000, seed: heroes * 100 + at },
          })
          if (result.faults.length > 0) wrong.push(`${name} on ${on}: ${result.faults.length}, ${result.faults[0]}`)
          seen.zooms += result.seen.zooms
          seen.held += result.seen.held
          seen.wide += result.seen.wide
        }
        expect(wrong).toStrictEqual([])
        // Or the walk would prove nothing: they did go far enough for each of these.
        expect(seen.zooms > 20 && seen.held > 100 && seen.wide > 100).toBe(true)
      })
    }

    await it('and on every screen, while they come and go', async () => {
      const wrong: string[] = []
      for (const [at, on] of names.entries()) {
        const { faults } = walk({
          stage: (zoomBy) => stageOf(SURFACES[on], sizeOf(80, 60), zoomBy),
          ...{ heroes: 2, steps: 10_000, seed: 900 + at, isOpen: true },
        })
        if (faults.length > 0) wrong.push(`${on}: ${faults.length}, ${faults[0]}`)
      }
      expect(wrong).toStrictEqual([])
    })
  })

  if (!DOM_AVAILABLE) return
  await describe('one picture for a group: one hero alone', async () => {
    await it('has every number of the camera a run had before, through the whole of Runaway Harvest', async () => {
      const way = await wayThroughHarvest()
      expect(way.length > 5000).toBe(true)
      expect(new Set(way.map(({ map }) => map.id)).size).toBe(wholeGame(GAME).project.maps.length)
      const wrong: string[] = []
      for (const [name, on] of Object.entries(SURFACES)) {
        let now: ReturnType<typeof runCamera> | null = null
        let before: ReturnType<typeof cameraOfOne> | null = null
        let last: MapData | null = null
        for (const [i, { map, x, y }] of way.entries()) {
          if (!now || !before || map !== last) {
            now = runCamera(map, on)
            before = cameraOfOne(map, on)
            last = map
          } else if (i % 97 === 0 || i % 103 === 0) {
            // A player who tries the zoom now and then, also while it still moves.
            now.press((i % 3) - 1)
            before.press((i % 3) - 1)
          }
          const [is, was] = [now.frame(x, y), before.frame(x, y)]
          if (is.x !== was.x || is.y !== was.y || is.zoom !== was.zoom) {
            wrong.push(`${name}, frame ${i}: ${[is.x, is.y, is.zoom]} for ${[was.x, was.y, was.zoom]}`)
          }
        }
      }
      expect([wrong.length, wrong[0]]).toStrictEqual([0, undefined])
    })
  })
}
