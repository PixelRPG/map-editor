/**
 * The scenes the shipped projects open with, played on their real project
 * and map files: the first visit, a skip at any point of it, the second
 * visit, and what Stop, Play and Restart make of it.
 */

import { describe, expect, it } from '@gjsify/unit'

import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import type { GameSaveRecord } from '../components/index.ts'
import type { GameProjectData, MapData, SpriteSetData } from '../types/data/index.ts'
import { DOM_AVAILABLE, FRAME_MS, open, read, wholeGame } from '../utils/shipped-game.fixture.ts'

export default async () => {
  await describe('where a shipped game begins', async () => {
    for (const game of ['blank-starter', 'harvest']) {
      await it(`${game} says it with a spawn point on its start map`, async () => {
        const project = read<GameProjectData>(`${game}/game-project.json`)
        const mapRef = project.maps.find((map) => map.id === project.startup.initialMapId)
        const { objectPlacements = [] } = read<MapData>(`${game}/${mapRef?.path}`)
        const starts = objectPlacements.filter((placement) =>
          resolvePlacementDefinition(placement, project.entityLibrary ?? [])?.components.some(
            ({ type, spawnId }) => type === 'spawn-point' && spawnId === 'player',
          ),
        )
        expect(starts).toHaveLength(1)
      })
    }
  })

  await it('the first sign of a new game has its words on its own page', async () => {
    const { entityLibrary = [], flags, routines } = read<GameProjectData>('blank-starter/game-project.json')
    const sign = entityLibrary.find(({ id }) => id === 'sign')
    expect(sign?.components.map(({ type }) => type)).toStrictEqual(['visual', 'collision', 'trigger', 'dialogue'])
    // Nothing a beginner has to understand first.
    expect([flags, routines]).toStrictEqual([undefined, undefined])
  })

  if (!DOM_AVAILABLE) return

  await describe('shipped scenes: the village square (harvest)', async () => {
    const arrive = (record?: GameSaveRecord) => open('harvest', { mapId: 'village', at: { x: 16, y: 2 }, record })

    await it('is over quickly, and leaves everything to the player', async () => {
      const visit = await arrive()
      const frames = visit.settle()
      expect(visit.said.length).toBe(1)
      expect(visit.hold()).toStrictEqual({ cameraAway: false, locked: false, textOpen: false })
      // People test this map all day.
      expect((frames * FRAME_MS) / 1000 < 6).toBe(true)
      visit.dispose()
    })

    await it('stays away after Stop and Play, and plays in full after Restart', async () => {
      const visit = await arrive()
      visit.settle()
      const lines = [...visit.said]
      const { flags } = visit.save()?.world ?? {}
      visit.stopAndPlay(false)
      visit.settle()
      expect(visit.said).toStrictEqual([])
      visit.stopAndPlay(true)
      visit.settle()
      expect(visit.said).toStrictEqual(lines)
      expect(visit.save()?.world.flags).toStrictEqual(flags)
      visit.dispose()
    })
  })

  await describe('shipped scenes: the water (harvest)', async () => {
    await it('is swum through at half speed', async () => {
      const visit = await open('harvest', { mapId: 'forest', at: { x: 5, y: 27 } })
      visit.settle()
      expect(visit.swims()).toBe(false)
      const wet = (x: number, y: number) => visit.surfaceAt(x, y) === 'water'
      const speeds = visit.walk(visit.way(wet))
      // On, to where the water is all around.
      const deep = (x: number, y: number) => [-1, 0, 1].every((dx) => [-1, 0, 1].every((dy) => wet(x + dx, y + dy)))
      for (const [ground, seen] of visit.walk(visit.way(deep))) {
        for (const speed of seen) speeds.set(ground, (speeds.get(ground) ?? new Set()).add(speed))
      }
      expect([...(speeds.get('land') ?? [])]).toStrictEqual([96])
      expect([...(speeds.get('water') ?? [])]).toStrictEqual([48])
      expect(visit.swims()).toBe(true)
      visit.dispose()
    })

    await it('is heard from every cell the brush of the stream has made wet', async () => {
      const { zones = [], layers } = read<MapData>('harvest/maps/forest.json')
      const heard = new Set<string>()
      for (const [row, first, last] of zones.find(({ id }) => id === 'stream')?.cells ?? []) {
        for (let x = first; x <= last; x++) heard.add(`${x},${row}`)
      }
      const { terrains = [] } = read<SpriteSetData>('harvest/spritesets/forest.json')
      const brush = terrains.find(({ id }) => id === 'stream')
      const pieces = new Set([...Object.values(brush?.tiles ?? {}), ...(brush?.members ?? [])])
      const stream = layers
        .flatMap(({ sprites = [] }) => sprites)
        .filter(({ spriteSetId, spriteId }) => spriteSetId === 'forest' && pieces.has(spriteId))
      expect(stream.length).toBeGreaterThan(80)
      expect(stream.filter(({ x, y }) => !heard.has(`${x},${y}`))).toStrictEqual([])
    })

    await it('has nothing to use or to touch in it where one can get in, on any map', async () => {
      const { project, maps } = wholeGame('harvest')
      const inWater: string[] = []
      for (const map of maps) {
        const visit = await open('harvest', { mapId: map.id })
        for (const placement of map.objectPlacements ?? []) {
          const { tileX, tileY } = placement
          if (visit.surfaceAt(tileX, tileY) !== 'water') continue
          // A well or a fountain is a wall: what is there is used from beside it.
          if (visit.waterAt(tileX, tileY) === 'walled') continue
          const def = placement.inline ?? project.entityLibrary?.find((d) => d.id === placement.defId)
          const components = [...(def?.components ?? []), ...(placement.overrides?.components ?? [])]
          if (components.length > 0) inWater.push(`${map.id} ${placement.id}`)
        }
        visit.dispose()
      }
      expect(inWater).toStrictEqual([])
    })
  })

  await describe('shipped scenes: the talking sign (blank-starter)', async () => {
    await it('says its two lines, every time', async () => {
      const visit = await open('blank-starter')
      visit.settle()
      expect(visit.said).toStrictEqual([])
      const words = ['Hello! I am a sign. Today is my first day.', 'I only know a few words. Will you teach me more?']
      visit.use('sign')
      visit.settle()
      expect(visit.said).toStrictEqual(words)
      visit.use('sign')
      visit.settle()
      expect(visit.said).toStrictEqual([...words, ...words])
      visit.dispose()
    })

    await it('can be taken away without a scene that hangs', async () => {
      const visit = await open('blank-starter', {
        edit: (project, map) => {
          project.entityLibrary = project.entityLibrary?.filter((def) => def.id !== 'sign')
          map.objectPlacements = map.objectPlacements?.filter((p) => p.defId !== 'sign')
        },
      })
      visit.settle()
      expect(GameProjectFormat.validate(visit.project)).toBe(true)
      expect(visit.said).toStrictEqual([])
      visit.dispose()
    })

    await it('ships water in the blank starter that is a wall only until one can swim', async () => {
      const { sprites, terrains } = read<SpriteSetData>('blank-starter/spritesets/roguelike.json')
      const water = terrains?.find((t) => t.id === 'water')
      const ids = [...Object.values(water?.tiles ?? {}), ...(water?.members ?? [])]
      const rules = new Set(
        ids.map((id) => {
          const sprite = sprites.find((s) => s.id === id)
          return `${sprite?.solid} ${sprite?.tileProperties?.swimmable}`
        }),
      )
      expect([...rules]).toStrictEqual(['true true'])
      // And nobody can swim before the child wants it: the first lake is a lake.
      const { gameSystems } = read<GameProjectData>('blank-starter/game-project.json')
      expect(gameSystems?.swimming?.enabled).toBe(false)
    })
  })
}
