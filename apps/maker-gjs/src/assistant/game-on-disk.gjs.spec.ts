/** The app and an assistant at one game: nothing of either is lost. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { OLD_GAMES } from '@pixelrpg/engine/old-games'

import { FolderDigest } from '../services/folder-digest.ts'
import { GameHolds } from '../services/game-holds.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { ProjectStore } from '../services/project-store.ts'
import { benchAt, fakeBus, harvestCopy } from './bench.fixture.ts'
import { writeAll } from './game-on-disk.ts'
import { callTool } from './tool-list.ts'

const PATIENT = { timeout: 30_000 }
const BOX = { colours: { o: '#2b2438' }, rows: Array<string>(16).fill('oooooooo oooooooo') }

/** The app with the game open, as the window does it. */
async function openInApp(folder: string, names: ReturnType<ReturnType<typeof fakeBus>>) {
  const path = `${folder}/game-project.json`
  const close = await new GameHolds(() => names).open(path)
  const store = new ProjectStore()
  store.setProject(await loadProjectAsAtlas(path))
  return { store, close: () => close?.() }
}

/** One whose figures still had their movements in the project: opening it brings them into the sheets. */
function oldestGame(): string {
  const dir = GLib.dir_make_tmp('pixelrpg-old-game-XXXXXX')
  for (const sub of ['maps', 'spritesets']) GLib.mkdir_with_parents(`${dir}/${sub}`, 0o755)
  const [{ files }] = OLD_GAMES.toSorted((a, b) => a.day.localeCompare(b.day))
  for (const [path, file] of Object.entries(files)) GLib.file_set_contents(`${dir}/${path}`, JSON.stringify(file))
  return dir
}

const drawingsIn = async (folder: string) => {
  const { store } = await benchAt(folder)
  return store.resource?.spriteSets.get('own-drawings')?.data?.sprites.map(({ name }) => name) ?? []
}

export default async () => {
  await on('Gjs', async () => {
    await describe('several files that belong together', async () => {
      await it('are all as before when one of them cannot be written, and none that was to go is gone', async () => {
        const disk = new Map([
          ['gone', 'old'],
          ['project', 'old'],
          ['map', 'old'],
        ])
        const bytes = (text = '') => new TextEncoder().encode(text)
        const io = {
          exists: (path: string) => disk.has(path),
          readBinary: (path: string) => bytes(disk.get(path)),
          writeText: (path: string, text: string) => path !== 'map' && disk.set(path, text) !== undefined,
          writeBinary: (path: string, text: Uint8Array) => disk.set(path, new TextDecoder().decode(text)) !== undefined,
          remove: (path: string) => disk.delete(path),
        }
        const files = new Map<string, string | null>([
          ['gone', null],
          ['new', 'new'],
          ['project', 'new'],
          ['map', 'new'],
        ])
        expect(writeAll(files, io)).toBe(false)
        expect([...disk]).toStrictEqual([
          ['gone', 'old'],
          ['project', 'old'],
          ['map', 'old'],
        ])
        files.delete('map')
        expect(writeAll(files, io)).toBe(true)
        expect([...disk.keys()]).toStrictEqual(['project', 'map', 'new'])
      })
    })

    await describe('an assistant at a game that is open in the maker', async () => {
      await it(
        'keeps nothing while it is open, and loses neither its paper nor what the app saved',
        async () => {
          const [folder, bus] = [harvestCopy(), fakeBus()]
          const bench = await benchAt(folder, 'none', bus())
          await callTool(bench, 'draw', { paper: 'box', ...BOX })
          const app = await openInApp(folder, bus())
          const before = new FolderDigest().of(folder)

          const refused = await callTool(bench, 'keep_picture', { paper: 'box', name: 'Box' })
          expect(refused.isRefused).toBe(true)
          expect(refused.text).toContain('The game is open in the maker on this computer.')
          expect(new FolderDigest().of(folder)).toBe(before)

          // Reading goes on, and drawing as well.
          expect((await callTool(bench, 'draw', { paper: 'box', dots: { o: 'row 0 column 0' } })).isRefused).toBe(false)

          app.store.renameProject('Harvest of two')
          app.close()
          expect((await callTool(bench, 'keep_picture', { paper: 'box', name: 'Box' })).isRefused).toBe(false)
          expect(await drawingsIn(folder)).toStrictEqual(['Box'])
          expect((await benchAt(folder)).store.data?.name).toBe('Harvest of two')
        },
        PATIENT,
      )

      await it(
        'puts its picture behind the one the app put on the same sheet meanwhile',
        async () => {
          const folder = harvestCopy()
          const [first, second] = [await benchAt(folder), await benchAt(folder)]
          for (const [bench, name] of [
            [first, 'One'],
            [second, 'Two'],
            [first, 'Three'],
          ] as const) {
            await callTool(bench, 'draw', { paper: name.toLowerCase(), ...BOX })
            expect((await callTool(bench, 'keep_picture', { paper: name.toLowerCase(), name })).isRefused).toBe(false)
          }
          expect(await drawingsIn(folder)).toStrictEqual(['One', 'Two', 'Three'])
          expect((await callTool(second, 'look_at_pictures', { pictures: ['own-drawings#2'] })).isRefused).toBe(false)
        },
        PATIENT,
      )

      await it(
        'writes nothing by opening an old game, not before it changes something',
        async () => {
          const folder = oldestGame()
          const before = new FolderDigest().of(folder)
          const bench = await benchAt(folder)
          await callTool(bench, 'look_at_pictures', {})
          expect(new FolderDigest().of(folder)).toBe(before)
          await callTool(bench, 'draw', { paper: 'box', ...BOX })
          expect((await callTool(bench, 'keep_picture', { paper: 'box', name: 'Box' })).isRefused).toBe(false)
          expect(new FolderDigest().of(folder) === before).toBe(false)
        },
        PATIENT,
      )
    })
  })
}
