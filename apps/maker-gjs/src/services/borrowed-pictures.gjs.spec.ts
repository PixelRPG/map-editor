/**
 * A game made before the starter's sheet had words and pictures of several
 * tiles, and what becomes of them when somebody draws: real files, and a friend
 * over a line. GJS only: the node target stubs `gi`.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it, on } from '@gjsify/unit'
import type { SpriteSetData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { copyPicture } from './copy-picture.ts'
import { gameOnDisk, LAND, type Person, personOf } from './random-game.test-data.ts'
import { compare } from './same-game.test-data.ts'
import { searchedPictures } from './starter-names.ts'
import { twoGames } from './two-games.test-data.ts'

const STARTER = '../../games/blank-starter/spritesets/roguelike'
const starter = JSON.parse(new TextDecoder().decode(readFileSync(`${STARTER}.json`))) as SpriteSetData
const png = new Uint8Array(readFileSync(`${STARTER}.png`))

const [TREE] = starter.pieces ?? []
const CROWN = TREE.row * starter.columns + TREE.col
const TRUNK = CROWN + starter.columns
const PLACE = { spriteSetId: LAND, spriteId: CROWN }
const MINE = ['my tree']

/** As it was before: no words but one of the person's own, on the trunk. */
const older = (more: Partial<SpriteSetData> = {}): SpriteSetData => ({
  ...starter,
  pieces: undefined,
  sprites: starter.sprites.map(({ tags: _tags, name: _name, ...sprite }) =>
    sprite.id === TRUNK ? { ...sprite, tags: MINE } : sprite,
  ),
  ...more,
})

/** What the file of the sheet says now, and what a search finds in it. */
function onDisk({ store }: Person) {
  const path = store.resource?.spriteSets.get(LAND)?.path ?? ''
  const data = JSON.parse(new TextDecoder().decode(readFileSync(path))) as SpriteSetData
  const found = searchedPictures({ data, path })
  const words = ({ sprites }: SpriteSetData, id: number) => sprites.find((sprite) => sprite.id === id)?.tags
  return {
    pieces: data.pieces?.length,
    // Older maps stay as they are: a crown there is a wall, and the hero does not walk behind it.
    above: data.pieces?.some(({ above }) => above) ?? false,
    found: found.pieces?.length,
    crown: words(found, CROWN),
    trunk: words(found, TRUNK),
  }
}

const ALL = {
  pieces: starter.pieces?.length,
  above: false,
  found: starter.pieces?.length,
  crown: starter.sprites.find(({ id }) => id === CROWN)?.tags,
  trunk: MINE,
}

const draw = ({ store }: Person, colour = '#e0484f') => store.pictures.change(PLACE, { cells: [[3, 3, colour]] })

async function together(sheet = older()) {
  const rig = await twoGames({ friends: 1 })
  rig.host.resource = await gameOnDisk(sheet, png)
  const host = personOf(rig.host)
  rig.host.attach = (session) => host.store.setCollabSession(session)
  let guest = host
  rig.guest.attach = (session) => {
    guest = personOf(rig.guest)
    guest.store.setCollabSession(session)
  }
  await rig.join(rig.guest)
  let made = 0
  const quiet = async () => {
    for (const { store } of [host, guest]) {
      const word = `quiet ${made++}`
      store.renameProject(word)
      await until(() => [host, guest].every(({ store }) => store.data?.name === word))
    }
  }
  return { rig, host, guest, quiet, both: () => [onDisk(host), onDisk(guest)] }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('trees and words borrowed from the starter', async () => {
      await it('are not in the file at first, and the game’s own after a stroke of either, also after Undo', async () => {
        for (const who of ['host', 'guest'] as const) {
          const table = await together()
          const person = table[who]
          const before = { ...ALL, pieces: undefined }
          expect(table.both()).toStrictEqual([before, before])
          draw(person)
          await table.quiet()
          expect(table.both()).toStrictEqual([ALL, ALL])
          expect(person.store.pictures.undo(PLACE)).toBe(true)
          expect(person.store.pictures.canUndo(PLACE)).toBe(false)
          await table.quiet()
          expect(table.both()).toStrictEqual([ALL, ALL])
          expect(compare(table.host, table.guest)).toStrictEqual([])
          await table.rig.close()
        }
      })

      await it('stay when both draw in the same moment', async () => {
        const table = await together()
        const release = [table.rig.hold('host'), table.rig.hold('guest')]
        draw(table.host)
        draw(table.guest, '#3050c0')
        for (const carry of release) carry()
        await table.quiet()
        expect(table.both()).toStrictEqual([ALL, ALL])
        expect(compare(table.host, table.guest)).toStrictEqual([])
        await table.rig.close()
      })

      await it('stay when a picture comes behind the others', async () => {
        const table = await together()
        // At once, and not because the host sends them back.
        const carry = table.rig.hold('guest')
        expect((await copyPicture(table.guest.store, PLACE)) !== null).toBe(true)
        expect(onDisk(table.guest)).toStrictEqual(ALL)
        carry()
        await table.quiet()
        expect(table.both()).toStrictEqual([ALL, ALL])
        expect(compare(table.host, table.guest)).toStrictEqual([])
        await table.rig.close()
      })

      await it('stay when a picture is taken away', async () => {
        const table = await together()
        const last = starter.sprites.length - 1
        expect(table.guest.store.sheets.takeOutPictures(LAND, [last], () => {})).toBe(true)
        expect(onDisk(table.guest)).toStrictEqual(ALL)
        await table.quiet()
        expect(table.both()).toStrictEqual([ALL, ALL])
        await table.rig.close()
      })

      await it('stay when a friend with an app that does not take care of them draws, or adds a picture', async () => {
        const deeds = [draw, ({ store }: Person) => copyPicture(store, PLACE)]
        for (const deed of deeds) {
          const table = await together()
          const { io } = table.guest.store as unknown as { io: { searchedPictures: typeof searchedPictures } }
          io.searchedPictures = ({ data }) => data
          await deed(table.guest)
          await table.quiet()
          await table.quiet()
          expect(table.both()).toStrictEqual([ALL, ALL])
          expect(compare(table.host, table.guest)).toStrictEqual([])
          await table.rig.close()
        }
      })

      await it('never come over what somebody said: no tile of this sheet belongs to another one', async () => {
        const table = await together(older({ pieces: [] }))
        draw(table.host)
        await table.quiet()
        const own = { ...ALL, pieces: 0, found: 0 }
        expect(table.both()).toStrictEqual([own, own])
        await table.rig.close()
      })

      await it('are still there when somebody draws and then takes back a word or a picture they marked', async () => {
        const table = await together()
        const { sheets } = table.host.store
        const word = sheets.setTileTags(LAND, new Map([[CROWN, ['mine']]]))
        const marked = sheets.changePieces(LAND, () => [TREE])
        draw(table.host)
        expect(onDisk(table.host)).toStrictEqual({ ...ALL, pieces: 1, found: 1, above: true, crown: ['mine'] })
        marked?.undo()
        word?.undo()
        await table.quiet()
        expect(table.both()).toStrictEqual([ALL, ALL])
        await table.rig.close()
      })
    })
  })
}
