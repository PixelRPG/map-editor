/**
 * A game with links that lead out of its folder is shared: what lies behind
 * them stays on this computer. Real folders on both sides. GJS only: the node
 * target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { afterEach, describe, expect, it, on } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { contentsOf, gameWithLinks, removeGames } from './linked-game.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { type Side, twoGames } from './two-games.test-data.ts'

/** Each kind of file that goes to a friend. */
const FILES = ['spritesets/tiles.png', 'spritesets/tiles.txt', 'sounds/bell.ogg', 'title/title.png', 'ui/windows.png']

const PICTURE = 'spritesets/tiles.png'

/** Without these a friend would have no game, so nobody can join. */
const NEEDED = ['game-project.json', 'maps/room.json', 'maps', 'spritesets/tiles.json', 'spritesets']

function storeOf(side: Side): ProjectStore {
  const store = new ProjectStore()
  const project = { resource: side.resource, projectPath: side.resource?.path, editHistories: side.histories }
  store.setProject(project as unknown as LoadedProject)
  return store
}

/** The game with links at `linked`, shared, and Tom asks to come in. */
async function shared(linked: readonly string[]) {
  const mine = await gameWithLinks({ linked })
  const rig = await twoGames()
  rig.host.resource = mine.store.resource
  rig.host.attach = (session) => mine.store.setCollabSession(session)
  const theirs: { store?: ProjectStore } = {}
  rig.guest.attach = (session) => {
    theirs.store = storeOf(rig.guest)
    theirs.store.setCollabSession(session)
  }
  const copy = () => contentsOf(GLib.path_get_dirname(rig.guest.resource?.path ?? ''))
  return { mine, rig, copy, theirs }
}

/** Tom is in, and has every file that he may have. */
async function joined(linked: readonly string[] = []) {
  const game = await shared(linked)
  await game.rig.join()
  await until(() => FILES.every((path) => linked.includes(path) || path in game.copy()))
  return { ...game, tom: game.theirs.store as ProjectStore }
}

/** What Tom has of what lies `outside`. */
function leaked({ mine, copy }: Awaited<ReturnType<typeof shared>>): string[] {
  const secrets = new Set(Object.values(mine.before))
  return Object.entries(copy()).flatMap(([path, contents]) => (secrets.has(contents) ? [path] : []))
}

/** The map draws with the sheet, and only here. */
function use(map: MapData): void {
  const sprites = [{ x: 0, y: 0, spriteSetId: 'tiles', spriteId: 0 }]
  map.layers = [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites }] as MapData['layers']
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a shared game with links that lead out of its folder', async () => {
      afterEach(() => {
        removeGames()
      })

      await it('gives every file away that lies in it', async () => {
        const game = await joined()
        const copy = game.copy()
        const own = contentsOf(game.mine.dir)
        for (const path of FILES) expect(copy[path]).toBe(own[path])
        await game.rig.close()
      })

      for (const path of FILES) {
        await it(`keeps what is behind ${path} when somebody joins`, async () => {
          const game = await joined([path])
          expect(leaked(game)).toStrictEqual([])
          await game.rig.close()
        })
      }

      await it('lets nobody in when a file the game needs is behind one', async () => {
        const games = await Promise.all(NEEDED.map((path) => shared([path])))
        const isIn = await Promise.all(
          games.map(({ rig }) =>
            rig.join().then(
              () => true,
              () => false,
            ),
          ),
        )
        expect(NEEDED.filter((_, i) => isIn[i])).toStrictEqual([])
        for (const { rig } of games) await rig.close()
      }, 20_000)

      await it('keeps the picture of a sheet that a friend deletes and that is used here', async () => {
        const game = await joined([PICTURE])
        const { mine, tom } = game
        use(mine.store.mapDatas()[0])
        tom.deleteSpriteSet('tiles')
        await until(() => mine.notices.includes('sheet-kept'))
        await until(() => tom.resource?.data.spriteSets.length === 1)
        expect(leaked(game)).toStrictEqual([])
        expect(tom.resource?.data.spriteSets.map(({ id }) => id)).toStrictEqual(['tiles'])
        await game.rig.close()
      })

      await it('keeps the picture of a sheet that is deleted and wanted back', async () => {
        const game = await joined([PICTURE])
        const { mine, tom } = game
        const offer = mine.store.deleteSpriteSet('tiles')
        await until(() => tom.resource?.data.spriteSets.length === 0)
        offer?.undo()
        // An edit after it: when that is there, so is what went before.
        mine.store.renameProject('Later')
        await until(() => tom.data?.name === 'Later')
        expect(leaked(game)).toStrictEqual([])
        await game.rig.close()
      })
    })
  })
}
