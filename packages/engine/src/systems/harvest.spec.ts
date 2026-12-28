/**
 * The example game "Runaway Harvest" on its real files: its tile sheets, its
 * words in both languages, and its tasks played from the first word to the
 * last. A new map is looked at by the tests over `project.maps` by itself.
 */

import { describe, expect, it } from '@gjsify/unit'

import { zFor } from '../components/index.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { MapFormat } from '../format/MapFormat.ts'
import { resolveTerrainTile, TERRAIN_MASKS, terrainIndexOf, terrainMaskAt } from '../resource/terrain.ts'
import { terrainTilesForPreset } from '../resource/terrain-presets.ts'
import type { GameProjectData, MapData, SpriteSetData } from '../types/data/index.ts'
import { DOM_AVAILABLE, open, playthrough, read } from '../utils/shipped-game.fixture.ts'

const GAME = 'harvest'
/** What `scripts/draw-garden.py` draws, with the grounds each sheet has. */
const SHEETS = { garden: ['path', 'pond', 'soil', 'fence'], kitchen: ['wall-top'] }
const ALL_DONE = { 'feast-cake': 'done', 'cake-spoon': 'done', 'cake-sugar': 'done', 'cake-flour': 'done' }

const sheetOf = (id: string) => read<SpriteSetData>(`${GAME}/spritesets/${id}.json`)
const project = read<GameProjectData>(`${GAME}/game-project.json`)
const mapFiles = project.maps.map(({ path }) => read<MapData>(`${GAME}/${path}`))

export default async () => {
  for (const [name, grounds] of Object.entries(SHEETS)) {
    await describe(`the tile sheet of the ${name} (harvest)`, async () => {
      const sheet = sheetOf(name)
      const drawn = new Set(sheet.sprites.filter((sprite) => sprite.name).map(({ id }) => id))

      await it('has every piece of every ground, where its preset says', async () => {
        expect((sheet.terrains ?? []).map(({ id }) => id)).toStrictEqual(grounds)
        for (const { id, tiles, members = [], layout } of sheet.terrains ?? []) {
          // A fence is a line and never fills anything: every way its four sides can go on.
          const masks = id === 'fence' ? TERRAIN_MASKS.filter((mask) => (mask & 0b10101010) === 0) : TERRAIN_MASKS
          expect(
            Object.keys(tiles)
              .map(Number)
              .sort((a, b) => a - b),
          ).toStrictEqual([...masks])
          expect([...Object.values(tiles), ...members].filter((tile) => !drawn.has(tile))).toStrictEqual([])
          expect(tiles).toStrictEqual(terrainTilesForPreset(layout?.preset ?? '', layout?.parts ?? {}, sheet))
        }
      })

      await it('says of every picture what it is, and of every ground how it sounds', async () => {
        const named = sheet.sprites.filter(({ id }) => drawn.has(id))
        expect(named.filter(({ tags = [] }) => tags.length === 0)).toStrictEqual([])
        const floors = named.filter(({ tags = [] }) => tags.includes('terrain') || tags.includes('floor'))
        expect(floors.filter(({ tileProperties }) => !tileProperties?.surface)).toStrictEqual([])
      })
    })
  }

  await it('is painted with the edges a ground brush would paint, on every map (harvest)', async () => {
    const wrong: string[] = []
    for (const map of mapFiles) {
      for (const { id: setId } of map.spriteSets ?? []) {
        const terrainOf = terrainIndexOf(sheetOf(setId))
        for (const layer of map.layers) {
          const painted = new Map<string, number>()
          for (const { x, y, spriteId, spriteSetId } of layer.sprites ?? []) {
            const terrain = spriteSetId === setId ? terrainOf.get(spriteId) : undefined
            if (terrain) painted.set(`${terrain.id} ${x},${y}`, spriteId)
          }
          for (const [key, spriteId] of painted) {
            const terrain = terrainOf.get(spriteId)
            const [x, y] = key.split(' ')[1].split(',').map(Number)
            // A spare picture is the same ground with other specks on it.
            if (!terrain || terrain.members?.includes(spriteId)) continue
            const mask = terrainMaskAt(x, y, (nx, ny) => painted.has(`${terrain.id} ${nx},${ny}`), map)
            if (resolveTerrainTile(terrain, mask) !== spriteId) wrong.push(`${map.id} ${key}`)
          }
        }
      }
    }
    expect(wrong).toStrictEqual([])
  })

  await it('says everything in English and in German, on every map (harvest)', async () => {
    expect(GameProjectFormat.validate(project)).toBe(true)
    for (const map of mapFiles) MapFormat.validate(map)
    expect(project.properties?.['gameTitle.de']).toBe('Die Ernte ist los')
    expect(project.maps.map(({ names }) => names?.de)).toStrictEqual(['Garten', 'Omas Küche'])
    const own = mapFiles.flatMap(({ objectPlacements = [] }) => objectPlacements.flatMap(({ inline }) => inline ?? []))
    // The start is never seen, so its name is for the editor alone.
    const named = [...(project.entityLibrary ?? []), ...own].filter((def) => def.editorData?.template !== 'spawn-point')
    expect(named.filter(({ names }) => !names?.de)).toStrictEqual([])
    const half: unknown[] = []
    let texts = 0
    const look = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return
      const { en, de, text, lines } = value as Record<string, unknown>
      if (en !== undefined || de !== undefined) texts++
      if ('en' in value !== 'de' in value || en === '' || de === '') half.push(value)
      if (typeof text === 'string' || (Array.isArray(lines) && lines.some((line) => typeof line === 'string'))) {
        half.push(value)
      }
      // `names` stands beside an English `name`, and was looked at above.
      for (const [key, inner] of Object.entries(value)) if (key !== 'names') look(inner)
    }
    look([project, mapFiles])
    expect(half).toStrictEqual([])
    expect(texts).toBeGreaterThan(50)
  })

  if (!DOM_AVAILABLE) return

  await describe('Runaway Harvest: the garden', async () => {
    const PEOPLE = ['granny', 'merchant', 'plum', 'corn', 'pumpkin', 'beetle']

    await it('lets the hero walk up to everybody and the sign, who all have something to say', async () => {
      const heard: string[][] = []
      for (const locale of ['en', 'de']) {
        const game = await playthrough(GAME, { locale })
        const answers: Record<string, string[]> = { granny: ['not-yet'], plum: ['later'] }
        heard.push([...PEOPLE, 'garden-sign'].map((who) => game.talk(who, ...(answers[who] ?? [])).join(' ')))
        game.here.dispose()
      }
      const [english, german] = heard
      expect(new Set([...english, ...german]).size).toBe(14)
      expect([...english, ...german].filter((words) => words.length < 10)).toStrictEqual([])
    })

    await it('begins right below the sign: the action button reads it', async () => {
      const visit = await open(GAME)
      visit.settle()
      visit.press()
      visit.settle()
      expect(visit.said).toStrictEqual(["Granny's garden. Please do not tickle the cabbage."])
      visit.dispose()
    })

    await it('has free ground around the start, for the first things somebody paints and puts there', async () => {
      const visit = await open(GAME)
      visit.settle()
      const { tileX, tileY } = visit.tileOf()
      const shut: string[] = []
      for (let y = tileY + 1; y <= tileY + 5; y++) {
        for (let x = tileX; x <= tileX + 6; x++) if (!visit.isOpen(x, y)) shut.push(`${x},${y}`)
      }
      expect(shut).toStrictEqual([])
      visit.dispose()
    })

    await it('has a chest that gives its cookie once', async () => {
      const game = await playthrough(GAME)
      expect([game.talk('chest'), game.here.bag()]).toStrictEqual([[], { cookie: 1 }])
      expect([game.talk('chest'), game.here.bag()]).toStrictEqual([['It is empty.'], { cookie: 1 }])
      game.here.dispose()
    })

    await it('has a spoon on the island: swim there, take it and come out again', async () => {
      const visit = await open(GAME)
      visit.settle()
      const [x, y] = visit.tileOfThing('lost-spoon')
      const toSpoon = visit.way((tx, ty) => tx === x && ty === y)
      const wet = toSpoon.findIndex(([tx, ty]) => visit.surfaceAt(tx, ty) === 'water')
      visit.walk(toSpoon.slice(0, wet + 2))
      expect(visit.swims()).toBe(true)
      visit.walk(toSpoon.slice(wet + 2))
      visit.settle()
      expect([visit.swims(), visit.bag()]).toStrictEqual([false, { 'big-spoon': 1 }])
      visit.goTo('granny')
      expect(visit.swims()).toBe(false)
      visit.dispose()
    })

    await it('lets the hero walk behind the crown of a tree and the ridge of the house', async () => {
      const visit = await open(GAME)
      visit.settle()
      const covers = visit.map.layers.find(({ plane }) => plane === 'overlay')?.sprites ?? []
      for (const name of ['Tree', 'Apple tree', 'Fir', 'House']) {
        const ids = new Set(
          sheetOf('garden')
            .sprites.filter((sprite) => sprite.name === name)
            .map(({ id }) => id),
        )
        const under = new Set(covers.filter(({ spriteId }) => ids.has(spriteId)).map(({ x, y }) => `${x},${y}`))
        visit.walkTo((x, y) => under.has(`${x},${y}`))
        expect(visit.heroZ() < zFor('overlay')).toBe(true)
      }
      visit.dispose()
    })

    await it('ends in trees all around: nobody comes to the edge', async () => {
      const visit = await open(GAME)
      visit.settle()
      const { columns, rows } = visit.map
      const isEdge = (x: number, y: number) => x === 0 || y === 0 || x === columns - 1 || y === rows - 1
      expect(() => visit.way(isEdge)).toThrow()
      visit.dispose()
    })
  })

  await describe('Runaway Harvest: the feast cake', async () => {
    await it('leads into the kitchen and out again, to the place in front of the door', async () => {
      const game = await playthrough(GAME)
      await game.go('kitchen')
      expect([game.mapId, game.here.tileOf()]).toStrictEqual(['kitchen', { tileX: 5, tileY: 7 }])
      // Granny is still in the garden.
      expect(game.here.isThere('granny')).toBe(false)
      expect(game.here.music()?.soundId).toBe('forest-ambience')
      await game.go('garden')
      expect(game.here.tileOf()).toStrictEqual({ tileX: 7, tileY: 9 })
      expect(game.here.isThere('granny')).toBe(true)
      game.here.dispose()
    })

    await it('can be done as Granny asks: "not yet" first, then one thing after the other', async () => {
      const game = await playthrough(GAME)
      expect(game.talk('granny', 'not-yet').at(-1)).toBe(
        'That is fine. It is a long time until tonight. Just ask me again.',
      )
      expect([game.here.isThere('granny'), game.here.tasks()]).toStrictEqual([true, {}])
      // The story of this morning is told once.
      const asked = game.talk('granny', 'yes')
      expect(asked.some((words) => words.startsWith('Good morning'))).toBe(false)
      expect(asked.filter((words) => words.startsWith('I need')).length).toBe(3)
      expect(game.here.isThere('granny')).toBe(false)
      const open = { ...ALL_DONE, 'feast-cake': 'open' }
      expect(game.here.tasks()).toStrictEqual({
        ...open,
        'cake-spoon': 'open',
        'cake-sugar': 'open',
        'cake-flour': 'open',
      })

      await game.go('kitchen')
      expect(game.talk('granny').length).toBe(4)
      game.talk('p-flour-chest')
      expect(game.here.bag()).toStrictEqual({ flour: 1 })
      await game.saveAndLoad()
      expect(game.here.tasks()).toStrictEqual({ ...open, 'cake-spoon': 'open', 'cake-sugar': 'open' })
      expect(game.talk('granny').some((words) => words.includes('flour'))).toBe(false)

      await game.go('garden')
      expect(game.talk('plum', 'pumpkin').at(-1)).toBe('Hee hee! No! Think again and come back.')
      expect(game.here.bag()).toStrictEqual({ flour: 1 })
      game.talk('plum', 'carrot')
      game.take('lost-spoon')
      expect(game.here.tasks()).toStrictEqual(open)
      await game.go('kitchen')
      game.talk('granny')
      expect([game.here.bag(), game.here.tasks()]).toStrictEqual([{ lantern: 1 }, ALL_DONE])
      game.here.dispose()
    })

    await it('can be done with everything found before Granny asks, with a save in the middle', async () => {
      const game = await playthrough(GAME)
      await game.go('kitchen')
      game.talk('p-flour-chest')
      await game.go('garden')
      game.take('lost-spoon')
      expect(game.talk('plum', 'carrot')[0]).toBe('You found the big spoon! And your socks are all wet. Hee hee!')
      await game.saveAndLoad()
      expect([game.here.bag(), game.here.tasks()]).toStrictEqual([{ flour: 1, 'big-spoon': 1, sugar: 1 }, {}])
      expect(['lost-spoon', 'granny'].filter(game.here.isThere)).toStrictEqual(['granny'])
      // She asks for nothing that is in the bag.
      expect(game.talk('granny', 'yes').filter((words) => words.startsWith('I need'))).toStrictEqual([])
      expect(game.here.tasks()).toStrictEqual({ ...ALL_DONE, 'feast-cake': 'open' })
      await game.go('kitchen')
      game.talk('granny')
      expect([game.here.bag(), game.here.tasks()]).toStrictEqual([{ lantern: 1 }, ALL_DONE])

      // Afterwards nobody looks for a spoon any more, also after a load.
      await game.saveAndLoad()
      expect(game.talk('granny')).toStrictEqual(['The cake is ready for tonight. Do not nibble at it! I would see it.'])
      expect([game.talk('mixing-bowl'), game.here.bag()]).toStrictEqual([
        ['The feast cake! It has a little pumpkin on top.'],
        { lantern: 1 },
      ])
      await game.go('garden')
      expect(game.talk('plum')).toStrictEqual(['You found the spoon, and you solved my riddle. I have no tricks left!'])
      expect(game.talk('merchant')).toStrictEqual(['What smells so good here? I think I will stay for the feast.'])
      expect(game.here.isThere('granny')).toBe(false)
      game.here.dispose()
    })

    await it('shows Granny at the bowl, then at the oven, and ends the same when it is skipped anywhere', async () => {
      const ready = await playthrough(GAME)
      ready.take('lost-spoon')
      ready.talk('plum', 'carrot')
      ready.talk('granny', 'yes')
      await ready.go('kitchen')
      ready.talk('p-flour-chest')
      ready.here.goTo('granny')
      const record = ready.here.saveFile()
      const { tileX: x, tileY: y } = ready.here.tileOf()
      ready.here.dispose()
      const bake = async (skipAt?: number) => {
        const visit = await open(GAME, { mapId: 'kitchen', record: structuredClone(record), at: { x, y } })
        visit.settle()
        const stoodAt: string[] = []
        visit.use('granny')
        const frames = visit.settle((frame) => {
          if (frame === skipAt) visit.skip()
          const at = visit.tileOfThing('granny').join()
          if (stoodAt.at(-1) !== at) stoodAt.push(at)
        })
        const end = {
          bag: visit.bag(),
          tasks: visit.tasks(),
          flags: visit.save()?.world.flags,
          at: visit.tileOfThing('granny'),
        }
        visit.dispose()
        return { frames, stoodAt, end }
      }
      const { frames, stoodAt, end } = await bake()
      expect(stoodAt).toStrictEqual(['3,5', '3,4', '3,3', '3,4', '2,4', '3,4', '3,5'])
      expect(end.bag).toStrictEqual({ lantern: 1 })
      for (let part = 0; part < 6; part++) {
        expect((await bake(Math.floor((frames * part) / 6))).end).toStrictEqual(end)
      }
    })
  })
}
