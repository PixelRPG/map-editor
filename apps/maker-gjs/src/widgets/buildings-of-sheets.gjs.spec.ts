/**
 * Which buildings the sheets of a game have: a game's own, those an older copy of
 * the starter's sheet borrows, and what becomes of them when somebody draws and
 * opens the game again. Real files; GJS only: the node target stubs `gi`.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it, on } from '@gjsify/unit'
import { GameProjectResource, type SheetBuilding, type SpriteSetData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { loadPictureSheet } from '@pixelrpg/gjs'
import { pixelsOf } from '@pixelrpg/gjs/drawing-picture'

import { gameOnDisk, LAND, type Person, personOf } from '../services/random-game.test-data.ts'
import { STARTER_BUILDINGS } from '../services/starter-buildings.ts'
import { twoGames } from '../services/two-games.test-data.ts'
import { type ListedSheet, ReadyMadeShelf } from './scene-editor/ready-made-shelf.ts'

const readSheet = (path: string) => ({
  data: JSON.parse(new TextDecoder().decode(readFileSync(`../../games/${path}.json`))) as SpriteSetData,
  png: new Uint8Array(readFileSync(`../../games/${path}.png`)),
})
const STARTER = readSheet('blank-starter/spritesets/roguelike')
const GARDEN = readSheet('harvest/spritesets/garden')

const SIX = STARTER_BUILDINGS.map(({ id }) => id)
/** From one tile to the next on the starter's picture. */
const CELL = STARTER.data.spriteWidth + (STARTER.data.spacing ?? 0)
/** A tile of the roof, in column 24 and row 23. */
const ROOF = { spriteSetId: LAND, spriteId: 23 * STARTER.data.columns + 24 }

const { buildings: _buildings, ...TODAY } = STARTER.data
const { pieces: _pieces, ...FLAT } = TODAY
/** The starter's sheet as older apps laid it into a game. */
const OLDER: Record<string, SpriteSetData> = {
  'with names and pieces': TODAY,
  'with pieces and no names': { ...TODAY, sprites: TODAY.sprites.map(({ name: _name, ...sprite }) => sprite) },
  'with neither names nor words nor pieces': {
    ...FLAT,
    sprites: FLAT.sprites.map(({ name: _name, tags: _tags, ...sprite }) => sprite),
  },
}

async function listed(resource: GameProjectResource | null): Promise<ListedSheet[]> {
  const set = await loadPictureSheet(resource?.spriteSets.get(LAND))
  return set ? [{ id: LAND, set }] : []
}

async function buildingsOf(resource: GameProjectResource | null): Promise<string[]> {
  const sheets = await listed(resource)
  const cards = resource ? new ReadyMadeShelf().fill(sheets, resource) : []
  return cards.flatMap(({ id, isBuilding }) => (isBuilding ? [id] : []))
}

async function openAgain({ store }: Person): Promise<GameProjectResource> {
  const again = new GameProjectResource(store.resource?.path ?? '', { preloadAllMaps: true })
  await again.load()
  return again
}

const onDisk = ({ store }: Person) =>
  JSON.parse(new TextDecoder().decode(readFileSync(store.resource?.spriteSets.get(LAND)?.path ?? ''))) as SpriteSetData

/** Two who have the game with `sheet` open, and a red dot on the roof from the friend. */
async function drawnOnByAFriend(sheet: SpriteSetData) {
  const rig = await twoGames({ friends: 1 })
  rig.host.resource = await gameOnDisk(sheet, STARTER.png)
  const host = personOf(rig.host)
  rig.host.attach = (session) => host.store.setCollabSession(session)
  let guest = host
  rig.guest.attach = (session) => {
    guest = personOf(rig.guest)
    guest.store.setCollabSession(session)
  }
  await rig.join(rig.guest)
  let seen = 0
  const off = [host, guest].map(({ store }) => store.on('picture-changed', () => seen++))
  guest.store.pictures.change(ROOF, { cells: [[3, 3, '#e0484f']] })
  await until(() => seen >= 2)
  for (const stop of off) stop()
  return { host, people: [host, guest], close: () => rig.close() }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('the buildings of a game from before its sheet had any', async () => {
      for (const [kind, sheet] of Object.entries(OLDER)) {
        await it(`are the starter's six, also after a stroke and opened again: ${kind}`, async () => {
          expect(await buildingsOf(await gameOnDisk(sheet, STARTER.png))).toStrictEqual(SIX)
          const { people, close } = await drawnOnByAFriend(sheet)
          for (const person of people) {
            expect(await buildingsOf(await openAgain(person))).toStrictEqual(SIX)
            // Borrowed and not written: another stroke needs nothing of it.
            expect(onDisk(person).buildings).toBe(undefined)
          }
          await close()
        })
      }

      await it('are there, too, with what somebody drew on a tile of them', async () => {
        const { host, close } = await drawnOnByAFriend(TODAY)
        const resource = await openAgain(host)
        const [sheet] = await listed(resource)
        const shelf = new ReadyMadeShelf()
        shelf.fill([sheet], resource)
        const tiles = shelf.take('house', () => null)?.stamp.piece.layers.flatMap(({ cells }) => cells.flat())
        expect(tiles?.some(({ spriteId }) => spriteId === ROOF.spriteId)).toBe(true)
        const texture = sheet.set.imageTexture?.texture
        const picture = texture && pixelsOf(texture)
        const at = picture ? (23 * CELL + 3) * (picture.stride ?? picture.width * 4) + (24 * CELL + 3) * 4 : 0
        expect([...(picture?.data.slice(at, at + 4) ?? [])]).toStrictEqual([0xe0, 0x48, 0x4f, 255])
        await close()
      })
    })

    await describe('the buildings a sheet says itself', async () => {
      await it('stay in its file when a friend draws', async () => {
        const { people, close } = await drawnOnByAFriend(STARTER.data)
        for (const person of people) {
          expect(onDisk(person).buildings).toStrictEqual(STARTER.data.buildings)
          expect(await buildingsOf(await openAgain(person))).toStrictEqual(SIX)
        }
        await close()
      })

      await it('are all there are: a list of its own borrows nothing, also an empty one', async () => {
        const [house] = STARTER.data.buildings ?? []
        for (const own of [[], [house]]) {
          const resource = await gameOnDisk({ ...STARTER.data, buildings: own }, STARTER.png)
          expect(await buildingsOf(resource)).toStrictEqual(own.map(({ id }: SheetBuilding) => id))
        }
        const { buildings: _own, ...before } = GARDEN.data
        expect(await buildingsOf(await gameOnDisk(before, GARDEN.png))).toStrictEqual([])
      })

      await it('are offered from every sheet of the map, those of the starter once', async () => {
        const [starter] = await listed(await gameOnDisk(STARTER.data, STARTER.png))
        const resource = await gameOnDisk(GARDEN.data, GARDEN.png)
        const [garden] = await listed(resource)
        const shelf = new ReadyMadeShelf()
        const ids = (sheets: readonly ListedSheet[]) =>
          shelf.fill(sheets, resource).flatMap(({ id, isBuilding }) => (isBuilding ? [id] : []))
        const named = (id: string, { set }: ListedSheet) => ({ id, set })
        expect(ids([garden])).toStrictEqual(['red-house'])
        expect(ids([named('a', garden), named('b', starter), named('c', starter)])).toStrictEqual(['red-house', ...SIX])
        // The same building of two sheets is two: each is made of its own tiles.
        expect(ids([named('a', garden), named('b', garden)])).toStrictEqual(['red-house', 'b/red-house'])
        const taken = shelf.take('b/red-house', () => null)
        expect(taken?.stamp.building?.spriteSetId).toBe('b')
        expect(shelf.held(taken?.stamp)?.id).toBe('b/red-house')
      })

      await it('come in the colour somebody chose last by its name, not by its number', async () => {
        const [house] = STARTER.data.buildings ?? []
        const [roof] = house.colours ?? []
        const upsideDown = { ...roof, names: roof.names.toReversed(), tiles: roof.tiles.toReversed() }
        const plain = { ...roof, names: [roof.names[0]], tiles: [roof.tiles[0]] }
        const like = (id: string, one: typeof roof) => ({ ...house, id, colours: [one] })
        const buildings = [like('first', roof), like('second', upsideDown), like('plain', plain)]
        const resource = await gameOnDisk({ ...STARTER.data, buildings }, STARTER.png)
        const shelf = new ReadyMadeShelf()
        shelf.fill(await listed(resource), resource)
        const take = (id: string) => shelf.take(id, () => null)?.stamp
        const chosen = (id: string) => shelf.held(take(id))?.parts[0].chosen
        const first = take('first')
        if (!first) throw new Error('The house is not offered')
        shelf.recoloured(first, roof.id, 1)
        expect(['first', 'second', 'plain'].map(chosen)).toStrictEqual([1, roof.names.length - 2, 0])
      })

      await it('say which picture of the sheet is the same thing', async () => {
        const resource = await gameOnDisk(GARDEN.data, GARDEN.png)
        const [card] = new ReadyMadeShelf().fill(await listed(resource), resource)
        expect([card.name, card.onSheet]).toStrictEqual([
          'Red house',
          { spriteSetId: LAND, block: { col: 0, row: 10, columns: 6, rows: 6, above: 1 } },
        ])
      })
    })
  })
}
