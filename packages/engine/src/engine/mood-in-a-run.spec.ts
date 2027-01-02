/**
 * What colour lies over a run that is really played, and when. What is looked
 * at is the actor on the scene: where there is none, nothing is drawn.
 */
import { describe, expect, it } from '@gjsify/unit'
import { Actor, Color, CoordPlane, type ExcaliburGraphicsContext, ScreenElement } from 'excalibur'
import { TitleStateComponent } from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import type { MoodGraphic } from '../services/mood-graphic.ts'
import { MOOD_COLOURS } from '../services/mood-plan.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import { PICTURE_BORDER_Z } from '../systems/picture-border.system.ts'
import type { EntityDefinition, MapMood, ZoneData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, hero, open, place } from './played-project.ts'
import { settled } from './played-saves.ts'

/** 37 frames of 16 ms are just short of the 600 ms, and one more is past them. */
const ALMOST = 37

const zone = (id: string, first: number, last: number, mood?: MapMood): ZoneData => ({
  id,
  name: id,
  ...(mood && { mood }),
  cells: [0, 1, 2, 3, 4, 5].map((row) => [row, first, last]),
})
const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }

/** The room is in the evening and, from column 3 on, in a cave. The other map has no mood. */
async function game({ spawn = 1, on = true, still = false } = {}) {
  const played = await open()
  const { engine, data, maps } = played
  applyEntityUpsert(data, spawnPoint as unknown as EntityDefinition)
  const plain = hero('h1', 2)
  applyEntityUpsert(data, { ...plain, components: [...plain.components, { type: 'stats', maxHp: 3 }] } as never)
  applyGameSystemsSet(data, { atmosphere: { enabled: on }, 'combat-action': { enabled: true } })
  for (const map of Object.values(maps)) map.objectPlacements = [place('spawn', spawn)]
  maps.room.mood = 'evening'
  maps.room.zones = [zone('grotto', 3, 5, 'cave')]
  engine.setReducedMotion(still)
  await engine.loadMap('room')

  const views = () => played.entities().filter((e): e is Actor => e instanceof Actor && e.name === 'mood')
  const graphic = () => views()[0]?.graphics.current as MoodGraphic | undefined
  return {
    ...played,
    views,
    graphic,
    /** The mood that is fully there, `null` for nothing drawn, `'between'` in a change. */
    mood: () => {
      const now = graphic()
      if (!now) return null
      const is = Object.entries(MOOD_COLOURS).find(
        ([, { r, g, b, a }]) => now.opacity === a && now.tint?.equals(new Color(r, g, b)),
      )
      return is?.[0] ?? 'between'
    },
    amount: () => graphic()?.opacity ?? 0,
    stand(tileX: number, frames = 1) {
      ;(played.heroes()[0] as Actor).pos.x = tileX * 16 + 8
      played.frame(frames)
    },
    play(frames = 1) {
      engine.setRuntimeMode(true)
      played.frame(frames)
    },
    door: (mapId: string, tileX: number) =>
      engine.loadMap(mapId, { keepRuntimeMode: true, spawnOverride: { tileX, tileY: 3, facing: 'left' } }),
  }
}

/** A list on the map reaches a step for another mood. */
const change = ({ engine }: Awaited<ReturnType<typeof game>>, mood: MapMood | 'map') =>
  engine.mapEvents?.emit(EngineEvent.MOOD_CHANGE_REQUESTED, { mood })

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a mood that somebody who builds gives the map in a run', async () => {
    await it('comes over 600 ms while the hero stands still', async () => {
      const g = await game()
      g.play()
      g.maps.room.mood = 'night'
      g.engine.mapAirChanged('room')
      g.frame()
      expect(g.mood()).toBe('between')
      g.frame(ALMOST + 1)
      expect(g.mood()).toBe('night')
    })
  })

  await describe('a mood that an action changes', async () => {
    await it('comes over 600 ms while the hero stands still, and stays behind a door', async () => {
      const g = await game()
      g.play()
      change(g, 'night')
      g.frame()
      expect(g.mood()).toBe('between')
      g.frame(ALMOST + 1)
      expect(g.mood()).toBe('night')
      await g.door('cave', 1)
      g.frame()
      expect(g.mood()).toBe(null)
      await g.door('room', 1)
      g.frame()
      expect(g.mood()).toBe('night')
    })

    await it('gives way to an area with its own', async () => {
      const g = await game({ spawn: 4 })
      g.play()
      change(g, 'night')
      g.frame(60)
      expect(g.mood()).toBe('cave')
      g.stand(1, 60)
      expect(g.mood()).toBe('night')
    })

    await it('can be full light, and the own mood of the map again', async () => {
      const g = await game()
      g.play()
      change(g, 'clear')
      g.frame(60)
      expect(g.mood()).toBe(null)
      change(g, 'map')
      g.frame(60)
      expect(g.mood()).toBe('evening')
    })

    await it('is in the save, and gone with a new run', async () => {
      const g = await game()
      g.engine.setSaveStore(memorySaves())
      g.play()
      change(g, 'night')
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      await g.engine.newGame()
      g.frame()
      expect(g.mood()).toBe('evening')
      expect(await g.engine.loadSlot('1')).toBe(null)
      g.frame()
      expect(g.mood()).toBe('night')
    })

    await it('does nothing while moods are off', async () => {
      const g = await game({ on: false })
      g.play()
      change(g, 'night')
      g.frame(60)
      expect(g.mood()).toBe(null)
    })
  })

  await describe('the mood as the hero arrives', async () => {
    await it('is there in the first frame of a run, of the map or of the zone', async () => {
      const outside = await game()
      outside.play()
      expect(outside.mood()).toBe('evening')
      const inside = await game({ spawn: 4 })
      inside.play()
      expect(inside.mood()).toBe('cave')
    })

    await it('is there in the first frame behind a door, both ways', async () => {
      const g = await game()
      g.play()
      await g.door('cave', 1)
      g.frame()
      expect(g.views().length).toBe(0)
      await g.door('room', 4)
      g.frame()
      expect(g.mood()).toBe('cave')
    })

    await it('is the one of the place a save was made in', async () => {
      const g = await game()
      g.engine.setSaveStore(memorySaves())
      g.play()
      g.stand(4, 60)
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      g.engine.setRuntimeMode(false)
      expect(await g.engine.loadSlot('1')).toBe(null)
      g.frame()
      expect(g.mood()).toBe('cave')
    })

    await it('waits for the new game on the title page', async () => {
      const g = await game()
      await g.engine.openGame()
      g.frame(5)
      expect(SessionState.get(g.scene(), TitleStateComponent) === null).toBe(false)
      expect(g.views().length).toBe(0)
      expect(await g.engine.newGame()).toBe(true)
      g.frame()
      expect(g.mood()).toBe('evening')
    })
  })

  await describe('the mood as the hero walks', async () => {
    await it('changes over 600 ms', async () => {
      const g = await game()
      g.play()
      g.stand(3)
      expect(g.mood()).toBe('between')
      g.frame(ALMOST - 1)
      expect(g.mood()).toBe('between')
      g.frame(2)
      expect(g.mood()).toBe('cave')
      expect(g.views().length).toBe(1)
    })

    await it('never jumps while the hero goes back and forth over a border', async () => {
      const g = await game()
      g.play()
      const most = (0.6 * 16) / 600
      let last = g.amount()
      let moved = 0
      for (const frames of [3, 20, 1, 1, 40, 7, 30, 2, 50]) {
        for (const tileX of [3, 2]) {
          g.stand(tileX, 0)
          for (let i = 0; i < frames; i++) {
            g.frame()
            const step = Math.abs(g.amount() - last)
            expect(step <= most).toBe(true)
            moved += step
            last = g.amount()
          }
        }
      }
      expect(moved > 0.5).toBe(true)
      g.frame(60)
      expect(g.mood()).toBe('evening')
    })

    await it('goes on, and does not begin again, with a step inside the same mood', async () => {
      const g = await game()
      g.play()
      g.stand(3, 20)
      g.stand(4, ALMOST - 20)
      g.frame(1)
      expect(g.mood()).toBe('cave')
    })

    await it('leaves nothing behind in a zone in full light, and comes back', async () => {
      const g = await game()
      g.maps.room.zones = [zone('glade', 3, 5, 'clear')]
      g.play()
      g.stand(3, 60)
      expect(g.views().length).toBe(0)
      g.stand(2, 60)
      expect(g.mood()).toBe('evening')
    })

    await it('changes at once with reduced motion', async () => {
      const g = await game({ still: true })
      g.play()
      g.stand(3)
      expect(g.mood()).toBe('cave')
      const late = await game()
      late.play()
      late.stand(3, 5)
      late.engine.setReducedMotion(true)
      late.frame()
      expect(late.mood()).toBe('cave')
    })

    await it('stands still in a pause and goes on after it', async () => {
      const g = await game()
      g.play()
      g.stand(3, 20)
      const held = g.amount()
      g.engine.pauseRun()
      g.frame(100)
      expect(g.amount()).toBe(held)
      g.engine.resumeRun()
      g.frame(ALMOST - 20)
      expect(g.mood()).toBe('between')
      g.frame(2)
      expect(g.mood()).toBe('cave')
    })
  })

  await describe('what the mood covers', async () => {
    /** Where the colour is drawn: left, top, width and height in the world. */
    const covered = (g: Awaited<ReturnType<typeof game>>): number[] => {
      const drawn: number[][] = []
      const ctx = {
        save() {},
        restore() {},
        translate() {},
        multiply() {},
        opacity: 1,
        drawImage: (_image: unknown, ...at: number[]) => void drawn.push(at.slice(4)),
        drawRectangle: (at: { x: number; y: number }, w: number, h: number) => void drawn.push([at.x, at.y, w, h]),
      }
      g.graphic()?.draw(ctx as unknown as ExcaliburGraphicsContext, 0, 0)
      const [[x, y, width, height]] = drawn
      const { pos } = g.views()[0]
      return [pos.x + x, pos.y + y, width, height]
    }

    await it('is the map and nothing around it', async () => {
      const g = await game()
      g.play()
      expect(covered(g)).toStrictEqual([0, 0, 96, 96])
      expect(g.views()[0].graphics.localBounds.width).toBe(96)
    })

    await it('leaves the background colour around the map as it is', async () => {
      const g = await game()
      g.maps.room.backgroundColor = '#336633'
      g.play()
      expect(covered(g)).toStrictEqual([0, 0, 96, 96])
    })

    await it('stays on the map while the camera shakes and the zoom changes', async () => {
      const g = await game()
      g.play()
      const camera = g.views()[0].scene?.camera
      if (!camera) throw new Error('no scene')
      camera.shake(8, 8, 200)
      camera.zoom = 0.5
      g.frame(3)
      expect(covered(g)).toStrictEqual([0, 0, 96, 96])
      expect(g.views()[0].transform.coordPlane).toBe(CoordPlane.World)
    })

    await it('is over everything in the world and under everything on the screen', async () => {
      const g = await game()
      g.play(5)
      const mood = g.views()[0]
      const others = g.entities().filter((e): e is Actor => 'z' in e && 'graphics' in e && e !== mood)
      const screen = others.filter((e) => e instanceof ScreenElement)
      expect(screen.length).toBeGreaterThan(0)
      for (const each of others) expect(each.z > mood.z).toBe(each instanceof ScreenElement)
      expect(mood.z < PICTURE_BORDER_Z).toBe(true)
    })
  })

  await describe('where there is no mood', async () => {
    await it('nothing is drawn: no mood on the map, one nobody knows, or the system is off', async () => {
      const plain = await game()
      plain.maps.room.mood = undefined
      const unknown = await game()
      unknown.maps.room.mood = 'aurora' as MapMood
      for (const g of [plain, unknown, await game({ on: false })]) {
        g.play(3)
        g.stand(2, 3)
        expect(g.views().length).toBe(0)
      }
    })

    await it('the editor is in full light, before a run and after it, also in the middle of a change', async () => {
      const g = await game()
      g.frame(3)
      expect(g.views().length).toBe(0)
      g.play()
      g.stand(3, 10)
      expect(g.views().length).toBe(1)
      g.engine.setRuntimeMode(false)
      g.frame(3)
      expect(g.views().length).toBe(0)
      g.play()
      expect(g.mood()).toBe('evening')
    })
  })
}
