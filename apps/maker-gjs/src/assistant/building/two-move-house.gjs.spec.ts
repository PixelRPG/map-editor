/** Two people on one map while one of them has a house moved, with real stores, files and a session. */

import { describe, expect, it, on } from '@gjsify/unit'
import { GameProjectResource, type MapData, PaintCellsCommand } from '@pixelrpg/engine'

import type { Person } from '../../services/random-game.test-data.ts'
import { compare } from '../../services/same-game.test-data.ts'
import { Two } from '../../services/two-people.test-data.ts'
import { templateCopy } from '../bench.fixture.ts'
import type { GameOnDisk } from '../game-on-disk.ts'
import { KeptPictures } from '../keep-for-figure.ts'
import { Moments } from '../moments.ts'
import { Papers } from '../papers.ts'
import { KeptProposals } from '../propose.ts'
import { Workbench } from '../workbench.ts'
import { buildTool } from './build.tool.ts'
import { Pieces } from './pieces.ts'

const MAP = 'blank-scene'
const PATIENT = { timeout: 60_000 }
type Name = 'host' | 'guest'

/** Somebody's assistant, at work in the game they have open. */
function helperOf({ side, store }: Person): { build(...changes: object[]): Promise<string>; undo(): Promise<string> } {
  const game = { store, atOnce: <T>(work: () => Promise<T>) => work() } as unknown as GameOnDisk
  const own = (name: string) => () => `${side.copiesFolder}/${name}`
  const pieces = new Pieces(own('pieces'))
  const [papers, moments, kept] = [
    new Papers(own('papers')),
    new Moments(own('moments')),
    new KeptPictures(own('kept')),
  ]
  const bench = new Workbench(game, papers, moments, pieces, kept, new KeptProposals(own('proposals')), 'none')
  let last = ''
  return {
    async build(...changes) {
      const { text } = await buildTool.run({ why: 'a village', changes }, bench)
      last = /Done as (b[0-9]+)/.exec(text)?.[1] ?? ''
      return text
    },
    undo: async () => buildTool.run({ undo: last }, bench).then(({ text }) => text, String),
  }
}

const mapOf = ({ store }: Person): MapData => store.mapDatas().find(({ id }) => id === MAP) as MapData

/** A game of two with a house from 2,2 to 7,7 that has its door at 4,7 and a room behind it. */
async function village() {
  const folder = templateCopy('blank-starter')
  const game = new GameProjectResource(`${folder}/game-project.json`, { preloadAllMaps: true })
  await game.load()
  const two = await Two.meet(1, game)
  const helpers = { host: helperOf(two.host), guest: helperOf(two.guest) }
  await helpers.host.build(
    { paint: MAP, shapes: { House: 'box row 2-7 column 2-7' } },
    { door: [MAP, 4, 7], room: true },
  )
  await two.quiet()
  return {
    two,
    helpers,
    /** Each does theirs before they hear of the other, and `first` is heard first. */
    async atOnce(first: Name, deeds: Record<Name, () => unknown>) {
      two.hold('host')
      two.hold('guest')
      await deeds.host()
      await deeds.guest()
      await two.hear(first)
      await two.hear(first === 'host' ? 'guest' : 'host')
      await two.quiet()
    },
    /** The sounds that come with the app have no file in the game. */
    isSame: () =>
      expect(compare(two.host, two.guest).filter((one) => !one.includes('no file builtin:'))).toStrictEqual([]),
  }
}

/** Where a thing stands. */
const at = (person: Person, isIt: (id: string) => boolean): string | undefined => {
  const one = mapOf(person).objectPlacements?.find(({ id }) => isIt(id))
  return one && `${one.tileX},${one.tileY}`
}
const isDoor = (id: string) => id.startsWith('p-door')
const pictureAt = (person: Person, [column, row]: readonly number[]) =>
  (mapOf(person).layers[0].sprites ?? []).findLast(({ x, y }) => x === column && y === row)?.spriteId

/** A tile of the wall, and what the friend paints there. */
const [WALL, PAINTED] = [[5, 6], 7] as const

const paintWall = (person: Person) => {
  const [tileX, tileY] = WALL
  const [{ id: layerId, sprites = [] }] = mapOf(person).layers
  const previousSprites = sprites
    .filter(({ x, y }) => x === tileX && y === tileY)
    .map(({ spriteSetId, spriteId }) => ({ spriteSetId, spriteId }))
  const cell = { tileX, tileY, sprites: [{ ...previousSprites[0], spriteId: PAINTED }], previousSprites }
  person.store.editMap(MAP, () => new PaintCellsCommand({ layerId, cells: [cell] }))
}
const putSign = (person: Person) => {
  const placement = { id: 'sign-1', layerId: mapOf(person).layers[0].id, tileX: 12, tileY: 11, defId: 'sign' }
  person.store.putOnMaps([{ mapId: MAP, placement }])
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a house that is moved while a friend is on the map', async () => {
      for (const first of ['host', 'guest'] as const) {
        const heard = `the ${first} heard first`
        const move = (x: number, y: number) => ({ move: [MAP, 4, 7], to: [MAP, x, y] })

        await it(
          `both move it to two places, ${heard}: both see the same, and after each Undo`,
          async () => {
            const t = await village()
            const { host } = t.two
            await t.atOnce(first, {
              host: () => t.helpers.host.build(move(11, 12)),
              guest: () => t.helpers.guest.build(move(12, 7)),
            })
            t.isSame()
            // There are two houses now, and the door is in the later one.
            expect(at(host, isDoor)).toBe('12,7')
            expect(await t.helpers.host.undo()).toContain('The same was changed again since')
            await t.helpers.guest.undo()
            await t.two.quiet()
            t.isSame()
            expect(at(host, isDoor)).toBe('4,7')
          },
          PATIENT,
        )

        await it(
          `both move it to the same place, ${heard}: it is there once, and back after one Undo`,
          async () => {
            const t = await village()
            const { host } = t.two
            const wall = pictureAt(host, WALL)
            await t.atOnce(first, {
              host: () => t.helpers.host.build(move(11, 12)),
              guest: () => t.helpers.guest.build(move(11, 12)),
            })
            t.isSame()
            expect([at(host, isDoor), pictureAt(host, [12, 11])]).toStrictEqual(['11,12', wall])
            await t.helpers.host.undo()
            await t.two.quiet()
            t.isSame()
            expect([at(host, isDoor), pictureAt(host, WALL)]).toStrictEqual(['4,7', wall])
          },
          PATIENT,
        )

        for (const mover of ['host', 'guest'] as const) {
          const other = mover === 'host' ? 'guest' : 'host'
          const deeds = (t: Awaited<ReturnType<typeof village>>, ofOther: (person: Person) => void) => {
            const own = { [mover]: () => t.helpers[mover].build(move(11, 12)), [other]: () => ofOther(t.two[other]) }
            return own as Record<Name, () => unknown>
          }

          await it(
            `the ${mover} moves it while the other paints its wall, ${heard}: an Undo never takes what the other painted`,
            async () => {
              const t = await village()
              const { host } = t.two
              const wall = pictureAt(host, WALL)
              await t.atOnce(first, deeds(t, paintWall))
              t.isSame()
              const isPainted = pictureAt(host, WALL) === PAINTED
              // Of two on one tile the same one counts for both, whoever is heard first.
              expect(isPainted).toBe(other === 'guest')
              const told = await t.helpers[mover].undo()
              await t.two.quiet()
              t.isSame()
              expect(told.includes('1 tile of')).toBe(isPainted)
              expect([at(host, isDoor), pictureAt(host, WALL)]).toStrictEqual(
                isPainted ? ['11,12', PAINTED] : ['4,7', wall],
              )
            },
            PATIENT,
          )

          await it(
            `the ${mover} moves it while the other puts a sign there, ${heard}: the sign stays, also after the Undo`,
            async () => {
              const t = await village()
              const { host } = t.two
              const isSign = (id: string) => id === 'sign-1'
              await t.atOnce(first, deeds(t, putSign))
              t.isSame()
              expect([at(host, isDoor), at(host, isSign)]).toStrictEqual(['11,12', '12,11'])
              await t.helpers[mover].undo()
              await t.two.quiet()
              t.isSame()
              expect([at(host, isDoor), at(host, isSign)]).toStrictEqual(['4,7', '12,11'])
            },
            PATIENT,
          )
        }
      }
    })
  })
}
