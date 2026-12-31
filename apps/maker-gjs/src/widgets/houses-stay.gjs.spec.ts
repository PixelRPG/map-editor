/**
 * The ready-made houses of a game whose sheet somebody draws on: real files, and
 * a friend over a line. GJS only: the node target stubs `gi`.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it, on } from '@gjsify/unit'
import type { SpriteSetData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { loadPictureSheet } from '@pixelrpg/gjs'

import { copyPicture } from '../services/copy-picture.ts'
import { gameOnDisk, LAND, type Person, personOf } from '../services/random-game.test-data.ts'
import { SHELF } from '../services/ready-made.ts'
import { twoGames } from '../services/two-games.test-data.ts'
import { ReadyMadeShelf } from './scene-editor/ready-made-shelf.ts'

const STARTER = '../../games/blank-starter/spritesets/roguelike'
const starter = JSON.parse(new TextDecoder().decode(readFileSync(`${STARTER}.json`))) as SpriteSetData
const png = new Uint8Array(readFileSync(`${STARTER}.png`))

const ALL = SHELF.map(({ id }) => id)
/** A tile of the small house. */
const [COL, ROW] = [24, 23]
const WALL = { spriteSetId: LAND, spriteId: ROW * starter.columns + COL }
const OF_IT = SHELF.filter(({ tiles }) => tiles.some((rows) => rows.split(/\s+/).includes(`${COL},${ROW}`)))

async function offered({ store }: Person): Promise<string[]> {
  const set = await loadPictureSheet(store.resource?.spriteSets.get(LAND))
  if (!store.resource || !set) return []
  return new ReadyMadeShelf().fill([{ id: LAND, set }], store.resource).map(({ id }) => id)
}

async function together() {
  const rig = await twoGames({ friends: 1 })
  rig.host.resource = await gameOnDisk(starter, png)
  const host = personOf(rig.host)
  rig.host.attach = (session) => host.store.setCollabSession(session)
  let guest = host
  rig.guest.attach = (session) => {
    guest = personOf(rig.guest)
    guest.store.setCollabSession(session)
  }
  await rig.join(rig.guest)
  return { rig, people: [host, guest] }
}

const fill = (colour: string | null) => ({
  cells: Array.from({ length: 256 }, (_, i) => [i % 16, Math.floor(i / 16), colour] as const),
})

export default async () => {
  await on('Gjs', async () => {
    await describe('the ready-made houses', async () => {
      await it('stay with somebody who draws, and with their friend; a tile that is wiped takes its house', async () => {
        const { rig, people } = await together()
        const [host, guest] = people
        const both = () => Promise.all(people.map(offered))
        /** Until the pictures in memory have followed on both sides. */
        const drawn = async (act: () => unknown) => {
          let seen = 0
          const off = people.map(({ store }) => store.on('picture-changed', () => seen++))
          act()
          await until(() => seen >= 2)
          for (const stop of off) stop()
        }
        expect(await both()).toStrictEqual([ALL, ALL])
        await drawn(() => guest.store.pictures.change(WALL, { cells: [[3, 3, '#e0484f']] }))
        expect(await both()).toStrictEqual([ALL, ALL])
        await drawn(() => host.store.pictures.change(WALL, fill(null)))
        const rest = ALL.filter((id) => !OF_IT.some((made) => made.id === id))
        expect(rest.length < ALL.length && rest.length > 0).toBe(true)
        expect(await both()).toStrictEqual([rest, rest])
        await drawn(() => host.store.pictures.undo(WALL))
        expect(await both()).toStrictEqual([ALL, ALL])
        await rig.close()
      })

      await it('stay when a picture comes behind the others', async () => {
        const { rig, people } = await together()
        expect((await copyPicture(people[0].store, WALL)) !== null).toBe(true)
        expect(await offered(people[0])).toStrictEqual(ALL)
        await rig.close()
      })
    })
  })
}
