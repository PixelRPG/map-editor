/**
 * The example game "Runaway Harvest" on its real files: its tile sheets, its
 * words in both languages, and its tasks played from the first word to the
 * last. A new map is looked at by the tests over `project.maps` by itself.
 */

import { describe, expect, it } from '@gjsify/unit'

import { EntityStatesComponent, PlacementIdComponent, zFor } from '../components/index.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { MapFormat } from '../format/MapFormat.ts'
import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import { twoDevices } from '../play-line/two-devices.fixture.ts'
import { resolveTerrainTile, TERRAIN_MASKS, terrainIndexOf, terrainMaskAt } from '../resource/terrain.ts'
import { terrainTilesForPreset } from '../resource/terrain-presets.ts'
import type { GameProjectData, MapData, SpriteSetData } from '../types/data/index.ts'
import { bagMenu } from '../services/bag-menu.ts'
import { bakeTheCake, GAME, HIDDEN, PAY, SEEK_DONE, seekAndFind } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, open, playthrough, read } from '../utils/shipped-game.fixture.ts'

/** The sheets with tiles, and the grounds each one has. */
const SHEETS = {
  garden: ['path', 'pond', 'soil', 'fence'],
  kitchen: ['wall-top'],
  village: ['cobbles'],
  forest: ['moss', 'trail', 'stream'],
  glasshouse: ['gravel', 'bed', 'glass-wall', 'pipe'],
  hall: ['hall-wall', 'carpet'],
}
/** Those of them that are one line of tiles, not an area. */
const LINES = new Set(['fence', 'glass-wall', 'pipe'])
const CAKE_DONE = { 'feast-cake': 'done', 'cake-spoon': 'done', 'cake-sugar': 'done', 'cake-flour': 'done' }

const sheetOf = (id: string) => read<SpriteSetData>(`${GAME}/spritesets/${id}.json`)
const project = read<GameProjectData>(`${GAME}/game-project.json`)
const mapFiles = project.maps.map(({ path }) => read<MapData>(`${GAME}/${path}`))

/** Where a door of another map puts the hero on `mapId`. */
function arrivalOn(mapId: string): { x: number; y: number } {
  const door = mapFiles
    .flatMap(({ objectPlacements = [] }) => objectPlacements)
    .flatMap(({ inline }) => inline?.components ?? [])
    .find(({ type, targetMapId }) => type === 'teleport' && targetMapId === mapId)
  return { x: Number(door?.targetTileX), y: Number(door?.targetTileY) }
}

/** What a question of the merchant is answered with, once he can also buy something. */
const BUY = { candle: ['shop-buy', 'shop-buy-candle'], bubbles: ['shop-buy', 'shop-buy-soap-bubbles'] }

export default async () => {
  for (const [name, grounds] of Object.entries(SHEETS)) {
    await describe(`the tile sheet of the ${name} (harvest)`, async () => {
      const sheet = sheetOf(name)
      const drawn = new Set(sheet.sprites.filter((sprite) => sprite.name).map(({ id }) => id))

      await it('has every piece of every ground, where its preset says', async () => {
        expect((sheet.terrains ?? []).map(({ id }) => id)).toStrictEqual(grounds)
        for (const { id, tiles, members = [], layout } of sheet.terrains ?? []) {
          // A fence is a line and never fills anything: every way its four sides can go on.
          const masks = LINES.has(id) ? TERRAIN_MASKS.filter((mask) => (mask & 0b10101010) === 0) : TERRAIN_MASKS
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

  await it('has only sheets the engine can open (harvest)', async () => {
    const refused = project.spriteSets
      .map(({ id }) => id)
      .filter((id) => {
        try {
          return !SpriteSetFormat.validate(sheetOf(id))
        } catch {
          return true
        }
      })
    expect(refused).toStrictEqual([])
  })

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
    expect(project.maps.map(({ names }) => names?.de)).toStrictEqual([
      'Garten',
      'Omas Küche',
      'Dorfplatz',
      'Gasthaus',
      'Bäckerei',
      'Keller der Bäckerei',
      'Rathaus',
      'Flüsterwald',
      'Glashaus',
      'Der Saal vom König',
    ])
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
    expect(texts).toBeGreaterThan(100)
  })

  if (!DOM_AVAILABLE) return

  await it('is closed on every side of every map: only a door leads on (harvest)', async () => {
    for (const { id: mapId, objectPlacements = [] } of mapFiles) {
      const doors = objectPlacements.filter(({ inline }) => inline?.components.some(({ type }) => type === 'teleport'))
      expect(doors.length).toBeGreaterThan(0)
      const [door] = doors
      const visit = await open(GAME, { mapId, at: arrivalOn(mapId) })
      visit.settle()
      const { columns, rows } = visit.map
      const isEdge = (x: number, y: number) => x === 0 || y === 0 || x === columns - 1 || y === rows - 1
      const isDoor = new Set(doors.map(({ tileX, tileY }) => `${tileX},${tileY}`))
      expect(visit.way((x, y) => x === door.tileX && y === door.tileY).length).toBeGreaterThan(0)
      expect(() => visit.way(isEdge, isDoor)).toThrow('the hero finds no way there')
      visit.dispose()
    }
  })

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
      for (const name of ['Tree', 'Apple tree', 'Fir', 'Red house']) {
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
      const open = { ...CAKE_DONE, 'feast-cake': 'open' }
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
      expect([game.here.bag(), game.here.tasks()]).toStrictEqual([{ lantern: 1 }, CAKE_DONE])
      game.here.dispose()
    })

    await it('has the spoon in the hand from the island to the bowl, where nobody can be hit with it', async () => {
      const game = await playthrough(GAME)
      const hand = () => game.here.save()?.players.me.equipped.hand
      expect(hand()).toBe(undefined)
      game.take('lost-spoon')
      expect(hand()).toBe('big-spoon')
      game.talk('plum', 'carrot')
      game.talk('granny', 'yes')
      await game.go('kitchen')
      expect(hand()).toBe('big-spoon')
      game.talk('p-flour-chest')
      game.talk('granny')
      // With the lantern, which one gets for the spoon, the way to the first enemy begins.
      expect([hand(), game.here.bag()]).toStrictEqual([undefined, { lantern: 1 }])
      game.here.dispose()
    })

    await it('keeps the spoon of a save from before it could be held', async () => {
      const game = await playthrough(GAME)
      game.take('lost-spoon')
      const record = structuredClone(game.here.saveFile())
      game.here.dispose()
      delete record.players.me.equipped.hand
      const visit = await open(GAME, { mapId: 'garden', record })
      visit.settle()
      expect([visit.bag(), visit.save()?.players.me.equipped]).toStrictEqual([{ 'big-spoon': 1 }, {}])
      const [menu] = bagMenu(project, record, 'me')
      expect(JSON.stringify(menu)).toContain('"type":"equip","itemId":"big-spoon"')
      visit.dispose()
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
      expect(game.here.tasks()).toStrictEqual({ ...CAKE_DONE, 'feast-cake': 'open' })
      await game.go('kitchen')
      game.talk('granny')
      expect([game.here.bag(), game.here.tasks()]).toStrictEqual([{ lantern: 1 }, CAKE_DONE])

      // Afterwards nobody looks for a spoon any more, also after a load.
      await game.saveAndLoad()
      expect(game.talk('granny')).toStrictEqual(['The cake is ready for tonight. Do not nibble at it! I would see it.'])
      expect([game.talk('mixing-bowl'), game.here.bag()]).toStrictEqual([
        ['The feast cake! It has a little pumpkin on top.'],
        { lantern: 1 },
      ])
      await game.go('garden')
      expect(game.talk('plum')).toStrictEqual(['You found the spoon, and you solved my riddle. I have no tricks left!'])
      expect(['merchant', 'granny'].filter(game.here.isThere)).toStrictEqual([])
      game.here.dispose()
    })

    await it('has a cold oven until Granny has gone in to light it, also after a load', async () => {
      const game = await playthrough(GAME)
      const fires = () =>
        (game.here.map.objectPlacements ?? []).filter(({ id }) => id.startsWith('p-fire-') && game.here.isThere(id))
      await game.go('kitchen')
      expect(game.talk('p-oven')).toStrictEqual(['The oven is cold. The wood is waiting for somebody.'])
      expect(fires().length).toBe(0)
      await game.go('garden')
      game.talk('granny', 'yes')
      await game.go('kitchen')
      expect(game.talk('p-oven')).toStrictEqual(['The oven is lovely and warm.'])
      await game.saveAndLoad()
      expect(fires().length).toBe(4)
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

  await describe('Runaway Harvest: the village square', async () => {
    await it('is reached by the path of the garden, on both its halves, and leads back', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      expect([game.mapId, game.here.tileOf().tileY]).toStrictEqual(['village', 2])
      await game.go('garden')
      expect(game.here.tileOf().tileY).toBe(20)
      game.here.dispose()
      // Whoever goes in on the left comes out on the left.
      for (const [from, to] of [
        ['garden', 'village'],
        ['village', 'garden'],
      ]) {
        const shifts = (mapFiles.find(({ id }) => id === from)?.objectPlacements ?? []).flatMap(({ inline, tileX }) =>
          (inline?.components ?? [])
            .filter(({ targetMapId }) => targetMapId === to)
            .map(({ targetTileX }) => Number(targetTileX) - tileX),
        )
        expect(shifts.length).toBe(2)
        expect(shifts[0]).toBe(shifts[1])
      }
    })

    await it('shows the square once, up to the mayor and back, and ends the same when it is skipped anywhere', async () => {
      const arrive = async (skipAt?: number, record?: ReturnType<Awaited<ReturnType<typeof open>>['saveFile']>) => {
        const visit = await open(GAME, { mapId: 'village', at: { x: 16, y: 2 }, record })
        const seen: string[] = []
        const frames = visit.settle((frame) => {
          if (frame === skipAt) visit.skip()
          const at = visit.looksAt()
          if (at && seen.at(-1) !== at) seen.push(at)
        })
        visit.frame()
        const end = { at: visit.tileOf(), looksAt: visit.looksAt(), world: visit.save()?.world }
        const file = visit.saveFile()
        visit.dispose()
        return { frames, seen, end, said: [...visit.said], file }
      }
      const whole = await arrive()
      expect(whole.seen.length).toBe(3)
      expect(whole.seen[0]).toBe('16,14')
      expect(whole.seen[2]).toBe('player')
      expect(whole.said).toStrictEqual(['Oh dear, oh dear! The feast is tonight, and my singers are gone!'])
      expect([whole.end.at, whole.end.looksAt]).toStrictEqual([{ tileX: 16, tileY: 2 }, null])
      for (let part = 0; part < 6; part++) {
        expect((await arrive(Math.floor((whole.frames * part) / 6))).end).toStrictEqual(whole.end)
      }
      expect((await arrive(undefined, whole.file)).said).toStrictEqual([])
    })

    await it('has the shut gate and everybody say something of their own', async () => {
      const heard: string[] = []
      for (const locale of ['en', 'de']) {
        const game = await playthrough(GAME, { locale })
        await game.go('village')
        for (const who of ['p-gate', 'p-stall-note', 'flute-boy']) {
          heard.push(game.talk(who).join(' '))
        }
        heard.push(game.talk('mayor', 'not-yet').join(' '))
        game.here.dispose()
      }
      expect(heard.filter((words) => words.length < 10)).toStrictEqual([])
      expect(new Set(heard).size).toBe(8)
    })

    await it('lets the hero hide where a carrot hides, behind a crown and behind a roof', async () => {
      const visit = await open(GAME, { mapId: 'village', at: { x: 16, y: 2 } })
      visit.settle()
      const covers = visit.map.layers.filter(({ plane }) => plane === 'overlay').flatMap(({ sprites = [] }) => sprites)
      for (const id of ['p-carrot-tree', 'p-carrot-house']) {
        const [x, y] = visit.tileOfThing(id)
        expect(covers.some((tile) => tile.x === x && tile.y === y)).toBe(true)
      }
      expect(visit.heroZ() < zFor('overlay')).toBe(true)
      visit.dispose()
    })
  })

  await describe('Runaway Harvest: hide and seek', async () => {
    await it('can be done as the mayor asks: every carrot is counted, runs home and sings there', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      expect(game.talk('mayor', 'not-yet').at(-1)).toBe('No hurry. They are very good at hiding.')
      expect(game.here.tasks()).toStrictEqual({})
      // Who he is is told once.
      expect(game.talk('mayor', 'yes').at(-1)).toBe('All four are still missing.')
      const isOpen = Object.fromEntries(Object.keys(SEEK_DONE).map((id) => [id, 'open']))
      expect(game.here.tasks()).toStrictEqual(isOpen)

      const [tree, barrel, house, tub] = HIDDEN
      expect(game.talk(tree).at(-1)).toBe('One carrot runs home. Three are still hiding.')
      expect(game.here.isThere(tree)).toBe(false)
      expect(game.talk(barrel).at(-1)).toBe('Two carrots are found. Two are still hiding.')
      expect(game.here.isThere('p-carrot-barrel')).toBe(false)
      // Once is once.
      expect(game.talk(barrel)).toStrictEqual(['The barrel is empty. It smells of carrot.'])
      await game.saveAndLoad()
      expect(game.here.tasks()).toStrictEqual({ ...isOpen, 'carrot-tree': 'done', 'carrot-barrel': 'done' })
      expect(game.talk('mayor')[0]).toBe('Two are still missing.')

      await game.go('garden')
      const names = ['tree', 'barrel', 'house', 'tub']
      const home = names.map((name) => `p-carrot-${name}`)
      const holes = names.map((name) => `p-hole-${name}`)
      expect(home.filter(game.here.isThere)).toStrictEqual(home.slice(0, 2))
      expect(holes.map(game.here.isThere)).toStrictEqual([false, false, true, true])
      expect(game.talk(holes[2])).toStrictEqual(['A small hole, as wide as a carrot. Nobody is at home.'])
      await game.go('village')
      game.talk(house)
      expect(game.talk(tub).at(-1)).toBe('That was the last carrot! Go and tell the mayor.')
      expect([game.here.gold(), game.here.tasks()['hide-and-seek']]).toStrictEqual([0, 'open'])
      game.talk('mayor')
      expect([game.here.gold(), game.here.tasks()]).toStrictEqual([PAY, SEEK_DONE])
      expect(game.talk('mayor')).toStrictEqual(['Look at the lights! And the carrots sing better than ever.'])
      expect(game.here.gold()).toBe(PAY)

      await game.go('garden')
      expect(home.filter(game.here.isThere)).toStrictEqual(home)
      expect(new Set(home.map((who) => game.talk(who).join())).size).toBe(4)
      // Each sits in its own hole, for good: whoever talks to it does not pull it out again.
      const places = game.here.map.objectPlacements ?? []
      for (const [i, who] of home.entries()) {
        const hole = places.find(({ id }) => id === holes[i])
        expect(game.here.tileOfThing(who)).toStrictEqual([hole?.tileX, hole?.tileY])
      }
      expect([home.every(game.here.isThere), holes.some(game.here.isThere)]).toStrictEqual([true, false])
      await game.saveAndLoad()
      expect([home.every(game.here.isThere), holes.some(game.here.isThere)]).toStrictEqual([true, false])
      // The earth before its feet is drawn after the carrot, or it would stand on top of it.
      for (const name of names) {
        const at = (id: string) => places.findIndex((place) => place.id === id)
        expect(at(`p-hole-front-${name}`) > at(`p-carrot-${name}`)).toBe(true)
      }
      game.here.dispose()
    })

    await it('has a carrot jump out of its barrel and its tub where one sees it, from whichever side one asks', async () => {
      let sides = 0
      for (const [box, guest] of [
        ['carrot-barrel', 'p-carrot-barrel'],
        ['carrot-tub', 'p-carrot-tub'],
      ]) {
        const at = mapFiles
          .find(({ id }) => id === 'village')
          ?.objectPlacements?.find(({ defId }) => defId === box) ?? { tileX: 0, tileY: 0 }
        for (const [dx, dy] of [
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
        ]) {
          const [x, y] = [at.tileX + dx, at.tileY + dy]
          const visit = await open(GAME, { mapId: 'village', at: { x: 16, y: 2 } })
          visit.settle()
          if (visit.isOpen(x, y)) {
            sides++
            visit.walkTo((tx, ty) => tx === x && ty === y)
            visit.use(box)
            const ran = new Set<string>()
            visit.settle(() => void (visit.isThere(guest) && ran.add(visit.tileOfThing(guest).join())))
            visit.frame(3)
            expect(ran.size > 5).toBe(true)
            expect(visit.isThere(guest)).toBe(false)
          }
          visit.dispose()
        }
      }
      expect(sides).toBe(5)
    })

    await it('can be done with every carrot found before the mayor asks, in the other order', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      const [tree, barrel, house, tub] = HIDDEN
      for (const place of [tub, house]) game.talk(place)
      await game.saveAndLoad()
      for (const place of [barrel, tree]) game.talk(place)
      expect(game.here.tasks()).toStrictEqual({})
      expect(game.talk('mayor')[0]).toBe('All four carrots are back! You are the best seeker in the whole village.')
      expect([game.here.gold(), game.here.tasks()]).toStrictEqual([PAY, SEEK_DONE])
      game.here.dispose()
    })

    await it('puts up the flags, lights the lamps and the windows and turns the square to evening, also after a load', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      const feast = (game.here.map.objectPlacements ?? []).filter(
        ({ id, layerId, defId }) =>
          defId === 'window-light' ||
          (layerId === 'layer_feast' && defId !== 'open-gate' && !id.startsWith('p-feast-')),
      )
      // All three houses have light: two windows upstairs, and what is downstairs.
      expect(feast.filter(({ defId }) => defId === 'window-light').length).toBe(28)
      const isUp = () => feast.filter(({ id }) => game.here.isThere(id)).length
      expect([feast.length > 10, isUp(), game.here.save()?.world.mapMood]).toStrictEqual([true, 0, undefined])
      await seekAndFind(game)
      expect([isUp(), game.here.save()?.world.mapMood]).toStrictEqual([feast.length, { village: 'evening' }])
      await game.saveAndLoad()
      expect([isUp(), game.here.save()?.world.mapMood]).toStrictEqual([feast.length, { village: 'evening' }])
      expect(game.talk('flute-boy')).toStrictEqual(['That was the song of the four carrots. Tootle-too!'])
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: things that answer in the garden and on the square', async () => {
    const TREES = [
      { map: 'garden', name: 'bed' },
      { map: 'garden', name: 'well' },
      { map: 'village', name: 'square' },
    ]

    await it('has one apple fall from each tree, good for one heart, and no more on the same visit', async () => {
      for (const { map, name } of TREES) {
        const game = await playthrough(GAME)
        game.here.remember({ 'carrot-tree': true })
        if (map !== game.mapId) await game.go(map)
        await game.saveAndLoad((record) => {
          const components = record.players.me.components as Record<string, { hp: number }>
          components.stats.hp = 1
        })
        const apple = `p-apple-${name}`
        const grass = game.here.pictureOf(apple)
        const lies = () => game.here.pictureOf(apple) !== grass
        const hangs = game.here.pictureOf(`p-apple-tree-${name}-1`)
        expect(game.talk(`p-apple-tree-${name}-2`)).toStrictEqual([])
        expect([lies(), game.here.hearts()]).toStrictEqual([true, 1])
        expect(game.here.pictureOf(`p-apple-tree-${name}-1`)).not.toBe(hangs)
        // It lies there until somebody wants it.
        expect(game.talk(`p-apple-tree-${name}-1`)).toStrictEqual(['An apple is lying in the grass.'])
        const [x, y] = game.here.tileOfThing(apple)
        game.here.walkTo((tx, ty) => tx === x && ty === y)
        game.here.settle()
        expect([lies(), game.here.hearts()]).toStrictEqual([false, 2])
        for (const side of [1, 2]) {
          expect(game.talk(`p-apple-tree-${name}-${side}`)).toStrictEqual(['The other apples are not ripe yet.'])
        }
        expect(game.here.hearts()).toBe(2)
        await game.go(map === 'garden' ? 'village' : 'garden')
        await game.go(map)
        expect(game.here.pictureOf(`p-apple-tree-${name}-1`)).toBe(hangs)
        game.here.dispose()
      }
    })

    await it('has the tree with the carrot in it giggle until it is found', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      const grass = game.here.pictureOf('p-apple-square')
      expect(game.talk('p-apple-tree-square-1')).toStrictEqual([
        'Hee hee! Somebody is giggling up there. That is not an apple.',
      ])
      expect(game.here.pictureOf('p-apple-square')).toBe(grass)
      game.talk('p-carrot-tree')
      expect(game.talk('p-apple-tree-square-1')).toStrictEqual([])
      expect(game.here.pictureOf('p-apple-square')).not.toBe(grass)
      game.here.dispose()
    })

    await it('has water in the well and in the fountain, which nobody gets into', async () => {
      const game = await playthrough(GAME)
      /** What is water of a place and around it, and whether one can step on any of that. */
      const look = (left: number, top: number, columns: number, rows: number) => {
        const tiles = Array.from({ length: columns * rows }, (_, i) => [
          left + (i % columns),
          top + Math.floor(i / columns),
        ])
        const wet = tiles.filter(([x, y]) => game.here.waterAt(x, y) === 'walled')
        return [
          wet.map(String),
          wet.filter(([x, y]) => game.here.isOpen(x, y)).length,
          tiles.length - wet.length,
        ] as const
      }
      expect(look(8, 14, 4, 4)).toStrictEqual([['9,16', '10,16'], 0, 14])
      // One goes behind the well, below its roof, and swims nowhere there.
      expect([game.here.isOpen(9, 15), game.here.surfaceAt(9, 15) === 'water']).toStrictEqual([true, false])
      await game.go('village')
      expect(look(14, 13, 5, 4)).toStrictEqual([['15,14', '16,14', '17,14', '15,15', '16,15', '17,15'], 0, 14])
      game.here.dispose()
    })

    await it('takes a coin for a wish only from whoever says yes, and keeps it in the water', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      const basin = [1, 2, 3].map((n) => `p-fountain-${n}`)
      const empty = basin.map(game.here.pictureOf)
      const changed = () => basin.filter((id, i) => game.here.pictureOf(id) !== empty[i]).length
      await game.saveAndLoad((record) => {
        record.players.me.gold = 4
      })
      game.talk('p-fountain-1', 'no')
      expect([game.here.gold(), changed(), game.flag('wishes') ?? 0]).toStrictEqual([4, 0, 0])
      for (const [i, id] of basin.entries()) {
        expect(game.talk(id, 'yes').at(-1)?.startsWith('Plop!')).toBe(true)
        expect([game.here.gold(), changed()]).toStrictEqual([3 - i, i + 1])
      }
      const three = basin.map(game.here.pictureOf)
      await game.saveAndLoad()
      expect(basin.map(game.here.pictureOf)).toStrictEqual(three)
      game.talk('p-fountain-2', 'yes')
      expect(game.here.pictureOf('p-fountain-2')).not.toBe(three[1])
      // Whoever has none left is not asked.
      const wishes = game.flag('wishes')
      expect(game.talk('p-fountain-2')).toStrictEqual(['Your purse is empty. The fountain can wait.'])
      expect([game.here.gold(), game.flag('wishes')]).toStrictEqual([0, wishes])
      game.here.dispose()
    })

    await it('shows a guest the apple in the grass and the coins, also one who comes later', async () => {
      const LOOK = ['p-apple-tree-square-1', 'p-apple-square', 'p-fountain-1', 'p-fountain-2', 'p-fountain-3']
      const game = await playthrough(GAME)
      await game.go('village')
      const { tileX: x, tileY: y } = game.here.tileOf()
      await game.saveAndLoad(({ players, world }) => {
        players.me.gold = 3
        world.flags['carrot-tree'] = true
      })
      const rig = await twoDevices(GAME, { mapId: 'village', record: game.here.saveFile(), at: { x, y } })
      const early = rig.device()
      early.join()
      rig.played.talk('p-fountain-1', 'yes')
      rig.played.talk('p-fountain-2', 'yes')
      rig.played.talk('p-apple-tree-square-1')
      rig.rest()
      const late = rig.device()
      late.join()
      rig.rest()
      const states = [rig.scene, early.stage?.scene, late.stage?.scene].map((scene) =>
        LOOK.map((id) => {
          const one = scene?.world.entities.find((entity) => entity.get(PlacementIdComponent)?.id === id)
          return one?.get(EntityStatesComponent)?.activeStateId
        }),
      )
      expect(states[0].slice(0, 4)).toStrictEqual(['fallen', 'apple', 'one-coin', 'one-coin'])
      expect(states.slice(1)).toStrictEqual([states[0], states[0]])
      for (const one of [early, late]) rig.drop(one)
      for (const one of [rig.played, game]) one.here.dispose()
    })

    await it('has the scarecrow say something else after each part of the story, in both languages', async () => {
      const PARTS = [
        'cake-begun',
        'feast-cake-done',
        'hide-and-seek-done',
        'forest-done',
        'water-stopped',
        'king-fell',
        'feast-on',
      ]
      for (const locale of ['en', 'de']) {
        const game = await playthrough(GAME, { locale })
        const heard = [game.talk('p-scarecrow-1').join()]
        for (const flag of PARTS) {
          game.here.remember({ [flag]: true })
          game.here.frame(3)
          heard.push(game.talk('p-scarecrow-2').join())
        }
        expect(new Set(heard).size).toBe(PARTS.length + 1)
        expect(heard.every((words) => words.length > 20)).toBe(true)
        game.here.dispose()
      }
    })
  })

  await describe('Runaway Harvest: coins', async () => {
    await it('has the merchant in one place at a time: at his stall once the cake is baked', async () => {
      const game = await playthrough(GAME)
      expect(game.here.isThere('merchant')).toBe(true)
      await game.go('village')
      expect(['stall-merchant', 'p-stall-note'].filter(game.here.isThere)).toStrictEqual(['p-stall-note'])
      await game.go('garden')
      await bakeTheCake(game)
      expect(game.here.isThere('merchant')).toBe(false)
      await game.go('village')
      expect(['stall-merchant', 'p-stall-note'].filter(game.here.isThere)).toStrictEqual(['stall-merchant'])
      game.here.dispose()
    })

    await it('pays enough for the candle, something for fun and a night at the inn; the merchant buys, too', async () => {
      const game = await playthrough(GAME)
      game.talk('chest')
      await bakeTheCake(game)
      await seekAndFind(game)
      game.talk('stall-merchant', ...BUY.candle)
      game.talk('stall-merchant', ...BUY.bubbles)
      expect([game.here.gold(), game.here.bag()]).toStrictEqual([
        PAY - 5 - 3,
        { cookie: 1, lantern: 1, candle: 1, 'soap-bubbles': 1 },
      ])
      // One candle is enough, and he does not take it back.
      expect(game.talk('stall-merchant', ...BUY.candle).at(-1)).toBe("You can't carry any more of those.")
      expect(() => game.talk('stall-merchant', 'shop-sell', 'shop-sell-candle')).toThrow()
      game.here.dispose()
    })

    await it('buys a cookie for a coin', async () => {
      const game = await playthrough(GAME)
      game.talk('chest')
      await bakeTheCake(game)
      await game.go('village')
      expect(game.talk('stall-merchant', ...BUY.candle).at(-1)).toBe("You don't have enough coins.")
      game.talk('stall-merchant', 'shop-sell', 'shop-sell-cookie')
      expect([game.here.gold(), game.here.bag()]).toStrictEqual([1, { lantern: 1 }])
      game.here.dispose()
    })

    await it('can always pay for the candle: who has spent every coin sweeps the inn', async () => {
      const game = await playthrough(GAME)
      await bakeTheCake(game)
      await seekAndFind(game)
      // The worst a child can do: buy the bubbles, sell them for less, and again.
      for (let i = 0; i < PAY && game.here.gold() >= 3; i++) {
        game.talk('stall-merchant', 'shop-buy-soap-bubbles')
        game.talk('stall-merchant', 'shop-sell', 'shop-sell-soap-bubbles')
      }
      await game.go('inn')
      for (let i = 0; i < PAY && game.here.gold() > 0; i++) game.talk('innkeeper', 'inn-rest')
      expect(game.talk('innkeeper', 'inn-rest').at(-1)).toBe("You don't have enough coins.")
      game.talk('broom', 'no')
      expect(game.here.gold()).toBe(0)
      for (let coins = 1; coins <= 5; coins++) {
        game.talk('broom', 'yes')
        expect(game.here.gold()).toBe(coins)
      }
      await game.go('village')
      game.talk('stall-merchant', 'shop-buy-candle')
      expect([game.here.gold(), game.here.bag()?.candle]).toStrictEqual([0, 1])
      game.here.dispose()
    })

    await it('has crumbs on the floor of the inn that go as one sweeps, and the innkeeper makes new ones', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      await game.go('inn')
      const crumbs = () => [1, 2, 3].filter((n) => game.here.isThere(`p-crumbs-${n}`))
      expect(crumbs()).toStrictEqual([1, 2, 3])
      game.talk('broom', 'no')
      expect(crumbs()).toStrictEqual([1, 2, 3])
      const [asked, done] = game.talk('broom', 'yes')
      expect([asked.startsWith('Will you'), done.startsWith('So clean!')]).toStrictEqual([true, true])
      await game.saveAndLoad()
      await game.go('village')
      await game.go('inn')
      expect(crumbs()).toStrictEqual([])
      expect(game.talk('broom', 'no')[0]).toBe('Oops! I have just had a cookie.')
      expect(crumbs()).toStrictEqual([1, 2, 3])
      // Left in the middle of it: the rest goes the next time, and one coin is one coin.
      game.here.remember({ 'crumbs-swept': 2 })
      expect(crumbs()).toStrictEqual([3])
      game.talk('broom', 'yes')
      expect([crumbs(), game.flag('crumbs-swept'), game.here.gold()]).toStrictEqual([[], 3, 2])
      game.here.dispose()
    })

    await it('fills the hearts at the inn, and leads out again in front of its door', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      await game.go('inn')
      game.talk('broom', 'yes')
      await game.saveAndLoad((record) => {
        const components = record.players.me.components as Record<string, { hp: number }>
        components.stats.hp = 1
      })
      expect(game.here.hearts()).toBe(1)
      expect(game.talk('innkeeper', 'inn-rest').at(-1)).toBe('You feel rested.')
      expect([game.here.hearts(), game.here.gold()]).toStrictEqual([3, 0])
      await game.go('village')
      expect(game.here.tileOf()).toStrictEqual({ tileX: 14, tileY: 10 })
      game.here.dispose()
    })
  })
}
