/**
 * In which order a sheet comes in, and what happens while it is being read. The files are real, the rest are
 * stand-ins. What becomes of it between two people is in `deleted-sheets.gjs.spec.ts` and `project-crossing.spec.ts`.
 * GJS only: the node target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { afterEach, describe, expect, it, on } from '@gjsify/unit'
import type { SpriteSetData, SpriteSetReference } from '@pixelrpg/engine'

import { ComingSheets, type ComingSheetsHost } from './coming-sheets.ts'
import { asPng } from './png-file.ts'
import { removeTree } from './project-scaffold.ts'
import { DEFAULT_PROJECT_STORE_IO, type ProjectStoreIo, spriteSetPaths } from './project-store-persistence.ts'

const PNG = () => asPng(GLib.base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'))

const sheet = (id: string): SpriteSetData =>
  ({
    version: '1.0.0',
    id,
    name: 'Trees',
    image: { id: 'main', path: `${id}.png`, type: 'image' },
    properties: { licenseFile: 'LICENCE.txt' },
    ...{ spriteWidth: 1, spriteHeight: 1, columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] },
  }) as unknown as SpriteSetData

const roots: string[] = []

/** A game without a sheet, and a line to a friend. */
function newGame() {
  const dir = GLib.Dir.make_tmp('coming-sheets-XXXXXX')
  roots.push(dir)
  GLib.mkdir_with_parents(GLib.build_filenamev([dir, 'spritesets']), 0o700)
  const log: string[] = []
  const say =
    <T>(words: string, answer: T) =>
    () => {
      log.push(words)
      return answer
    }
  const spriteSets = new Map<string, unknown>()
  const data = { spriteSets: [] as SpriteSetReference[] }
  const maps = new Map([['room', { takeSpriteSets: () => log.push(`the map looks for ${[...spriteSets.keys()]}`) }]])
  const path = GLib.build_filenamev([dir, 'game-project.json'])
  // One object: another one would be another game.
  const resource = { path, data, spriteSets, maps }
  const io: ProjectStoreIo = {
    ...DEFAULT_PROJECT_STORE_IO,
    writeBinary: (...args) => say('picture written', DEFAULT_PROJECT_STORE_IO.writeBinary(...args))(),
    writeText: (...args) => say('descriptor written', DEFAULT_PROJECT_STORE_IO.writeText(...args))(),
  }
  const isThere = (id: string) => data.spriteSets.some((ref) => ref.id === id)
  const host = {
    io: () => io,
    resource: () => resource,
    maps: () => [],
    session: () => ({ sendSpriteSetAdd: say('told a friend', undefined) }),
    idMark: () => undefined,
    isThere,
    paths: (id: string) => spriteSetPaths(path, id),
    read: (id: string) => ({ data: sheet(id), image: PNG() }),
    saveProject: say('project saved', undefined),
    addCredit: () => {},
    files: {
      own: (file: string) => log.push(`may give ${file}`),
      marksOfSheet: () => ({}),
      theirSheet: (theirs: SpriteSetData) => theirs,
      want: () => {},
    },
    pictures: { copy: () => null, forget: say('old drawing forgotten', undefined), takeOver: () => {} },
    mapSheets: { name: () => {}, putBack: () => {} },
    deletedSheets: { of: () => undefined, take: say('old one forgotten', undefined) },
    deleted: { drop: () => {}, list: () => [] },
  }
  const events = {
    emit: (event: string, { kind }: { kind?: string } = {}) => void log.push(kind ? `says ${kind}` : event),
  }
  const coming = new ComingSheets(host as unknown as ComingSheetsHost, events as never)
  /** As the store does it: the project does not name the sheet any more. */
  const remove = (id: string) => {
    data.spriteSets = data.spriteSets.filter((ref) => ref.id !== id)
    spriteSets.delete(id)
  }
  const bringIn = () => coming.import({ data: sheet('trees'), sourcePath: '', image: PNG() } as never)
  return { coming, bringIn, remove, isRead: (id: string) => spriteSets.has(id), heard: () => log.splice(0) }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('ComingSheets', async () => {
      afterEach(() => {
        for (const root of roots.splice(0)) removeTree(root)
      })

      await it('writes, names, tells and then reads, so no edit can overtake the sheet', async () => {
        const { coming, bringIn, heard } = newGame()
        const isRead = bringIn()
        expect(heard()).toStrictEqual([
          'may give spritesets/LICENCE.txt',
          'picture written',
          'descriptor written',
          // What was kept of a sheet with the same id belongs to that one.
          'old one forgotten',
          'old drawing forgotten',
          'project saved',
          'told a friend',
        ])
        expect([coming.isLoading, coming.loading('trees') !== undefined]).toStrictEqual([true, true])
        expect(await isRead).toStrictEqual({ id: 'trees', name: 'Trees' })
        expect([coming.isLoading, coming.loading('trees')]).toStrictEqual([false, undefined])
        // A map can name it since before it was here.
        expect(heard()).toStrictEqual(['the map looks for trees', 'sprite-sets-changed', 'says sprite-set-imported'])
      })

      await it('has nothing to show when the sheet is deleted while it is being read', async () => {
        const { bringIn, remove, isRead, heard } = newGame()
        const added = bringIn()
        remove('trees')
        heard()
        expect(await added).toBe(null)
        expect([isRead('trees'), heard()]).toStrictEqual([false, []])
      })

      await it('is done only when the last of two readings is, after a delete and back', async () => {
        const { coming, remove, isRead } = newGame()
        let isFirstDone = false
        const first = coming.comeBack(sheet('trees'), PNG()).then(() => {
          isFirstDone = true
        })
        const reading = coming.loading('trees')
        remove('trees')
        // The second one takes longer than the first.
        const inner = coming as unknown as { _loadLive(...args: unknown[]): Promise<void> }
        const read = inner._loadLive.bind(coming)
        const { promise: isSlow, resolve: goOn } = Promise.withResolvers<void>()
        inner._loadLive = async (...args) => {
          await isSlow
          return read(...args)
        }
        const second = coming.comeBack(sheet('trees'), PNG())
        await reading
        // The first has nothing else to wait for, so one turn is enough to see it done too early.
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect([isFirstDone, isRead('trees'), coming.isLoading]).toStrictEqual([false, false, true])
        goOn()
        await first
        expect([isRead('trees'), coming.isLoading]).toStrictEqual([true, false])
        await second
      })

      await it('keeps the sheet that is here when a friend brings the same one back, and answers with it', async () => {
        const { coming, bringIn, heard } = newGame()
        await bringIn()
        heard()
        const theirs = { data: { ...sheet('trees'), name: 'Older trees' }, imageBase64: '', isBack: true }
        const answer = coming.receive(theirs) as { data?: SpriteSetData }
        expect([answer.data?.name, heard()]).toStrictEqual(['Trees', []])
      })
    })
  })
}
