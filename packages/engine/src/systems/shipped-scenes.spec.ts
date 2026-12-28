/**
 * The scenes the shipped projects open with, played on their real project
 * and map files: the first visit, a skip at any point of it, the second
 * visit, and what Stop, Play and Restart make of it.
 */

import { describe, expect, it } from '@gjsify/unit'

import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import type { GameProjectData, MapData, SpriteSetData } from '../types/data/index.ts'
import { DOM_AVAILABLE, FRAME_MS, open, read } from '../utils/shipped-game.fixture.ts'

export default async () => {
  await describe('where a shipped game begins', async () => {
    for (const game of ['blank-starter', 'zelda-like', 'harvest']) {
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

  await describe('shipped scenes: the snail race (zelda-like)', async () => {
    const DOOR = { x: 76, y: 68 }
    const met = (project: GameProjectData) => ({ [project.flags?.[0].id ?? '']: true })

    await it('plays on the first visit and ends with the coach three tiles on', async () => {
      const visit = await open('zelda-like')
      const frames = visit.settle()
      expect(visit.said).toStrictEqual([
        'Careful, please! My snail is in the middle of a race.',
        'You cannot see her? Yes. That is how fast she is.',
      ])
      expect(visit.after()).toStrictEqual({
        flags: met(visit.project),
        coach: [65, 54],
        hero: visit.after().hero,
        cameraAway: false,
        locked: false,
        textOpen: false,
      })
      // People test this map all day, so it has to be over quickly.
      expect((frames * FRAME_MS) / 1000 < 6).toBe(true)
      visit.dispose()
    })

    await it('leaves the same behind when it is skipped, wherever that happens', async () => {
      const played = await open('zelda-like')
      const frames = played.settle()
      const end = played.after()
      played.dispose()
      for (let part = 0; part < 8; part++) {
        const point = Math.floor((frames * part) / 8)
        const skipped = await open('zelda-like')
        skipped.settle((frame) => {
          if (frame === point) skipped.skip()
        })
        expect(skipped.after()).toStrictEqual(end)
        skipped.dispose()
      }
    })

    await it('is one line when the hero comes back through the door', async () => {
      const first = await open('zelda-like')
      first.settle()
      const second = await open('zelda-like', { record: first.save(), at: DOOR })
      second.settle()
      expect(second.said).toStrictEqual(['Still in the lead! Sorry, I know I am shouting. It is very exciting.'])
      expect(second.after().coach).toStrictEqual([62, 54])
      first.dispose()
      second.dispose()
    })

    await it('stays short after Stop and Play, and plays in full after Restart', async () => {
      const visit = await open('zelda-like')
      visit.settle()
      visit.stopAndPlay(false)
      visit.settle()
      expect(visit.said.length).toBe(1)
      visit.stopAndPlay(true)
      visit.settle()
      expect(visit.said.length).toBe(2)
      expect(visit.after().flags).toStrictEqual(met(visit.project))
      visit.dispose()
    })

    await it('says the same two lines at the sign and to the coach, in German too', async () => {
      const visit = await open('zelda-like', { locale: 'de' })
      visit.settle()
      const lines = [...visit.said]
      expect(lines).toStrictEqual([
        'Vorsicht, bitte! Meine Schnecke ist mitten in einem Rennen.',
        'Du siehst sie nicht? Tja. So schnell ist sie.',
      ])
      for (const who of ['sign', 'snail-coach']) {
        visit.said.length = 0
        visit.use(who)
        visit.settle()
        expect(visit.said).toStrictEqual(lines)
      }
      visit.dispose()
    })
  })

  await describe('shipped scenes: the pond (zelda-like)', async () => {
    await it('lets the hero walk in from the start, swim at half speed and hear the pond', async () => {
      const visit = await open('zelda-like')
      visit.settle()
      const forest = visit.music()
      expect(forest?.soundId).toBe('forest-ambience')
      expect(visit.swims()).toBe(false)
      const wet = (x: number, y: number) => visit.surfaceAt(x, y) === 'water'
      const speeds = visit.walk(visit.way(wet))
      // On, to where the water is all around.
      const deep = (x: number, y: number) =>
        [-2, -1, 0, 1, 2].every((dx) => [-2, -1, 0, 1, 2].every((dy) => wet(x + dx, y + dy)))
      for (const [ground, seen] of visit.walk(visit.way(deep))) {
        for (const speed of seen) speeds.set(ground, (speeds.get(ground) ?? new Set()).add(speed))
      }
      expect([...(speeds.get('land') ?? [])]).toStrictEqual([96])
      expect([...(speeds.get('water') ?? [])]).toStrictEqual([48])
      expect(visit.swims()).toBe(true)
      // The music waits to see that the hero stays.
      visit.frame(120)
      expect(visit.music()?.soundId).toBe('forest-ambience')
      expect((visit.music()?.volume ?? 1) < (forest?.volume ?? 0)).toBe(true)
      visit.dispose()
    })

    await it('covers every wet cell with the one zone', async () => {
      const visit = await open('zelda-like')
      const map = read<MapData>('zelda-like/maps/kokiri-forest.json')
      expect(map.zones?.map((zone) => zone.name)).toStrictEqual(['Pond'])
      const zoned: string[] = []
      for (const [row, first, last] of map.zones?.[0].cells ?? []) {
        for (let x = first; x <= last; x++) zoned.push(`${x},${row}`)
      }
      const wet: string[] = []
      for (let y = 0; y < map.rows; y++) {
        for (let x = 0; x < map.columns; x++) if (visit.surfaceAt(x, y) === 'water') wet.push(`${x},${y}`)
      }
      expect(zoned).toStrictEqual(wet)
      visit.dispose()
    })

    await it('has nothing to use or to touch in the water, on any map', async () => {
      const project = read<GameProjectData>('zelda-like/game-project.json')
      const inWater: string[] = []
      for (const ref of project.maps) {
        const visit = await open('zelda-like', {
          edit: (data) => {
            data.startup.initialMapId = ref.id
          },
        })
        for (const placement of read<MapData>(`zelda-like/${ref.path}`).objectPlacements ?? []) {
          if (visit.surfaceAt(placement.tileX, placement.tileY) !== 'water') continue
          const def = placement.inline ?? project.entityLibrary?.find((d) => d.id === placement.defId)
          const components = [...(def?.components ?? []), ...(placement.overrides?.components ?? [])]
          if (components.length > 0) inWater.push(placement.id)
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
