/**
 * The way from a template card to a person's own copy, on a real directory
 * that stands in for Documents — a new one per case, never the user's.
 * GJS only: the node target stubs `gi`.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { type CreditEntry, GameProjectFormat, missingTextCount, projectTexts, SHIPPED_CREDITS } from '@pixelrpg/engine'
import { saveFolderName } from './file-save-store.ts'
import { creditNames, nameNewGame } from './new-game-names.ts'
import { makeOwnCopy } from './own-copy.ts'
import { ProjectLifecycle, type ProjectLifecycleContext } from './project-lifecycle.ts'
import { findTemplateById, STARTER_TEMPLATES, TEMPLATES_ROOT } from './templates.ts'

const EXAMPLE = 'harvest'
/** The folder of a copy is called like the game in English, whatever the app speaks. */
const FOLDER = 'Runaway Harvest'

const tempDir = (): string => GLib.dir_make_tmp('pixelrpg-own-copy-XXXXXX')
const exists = (path: string): boolean => GLib.file_test(path, GLib.FileTest.EXISTS)
const write = (path: string, text: string): void => void GLib.file_set_contents(path, text)
const read = (path: string): string => new TextDecoder().decode(GLib.file_get_contents(path)[1])

function list(dir: string): string[] {
  if (!exists(dir)) return []
  const enumerator = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)
  const names: string[] = []
  for (let info = enumerator.next_file(null); info !== null; info = enumerator.next_file(null)) {
    names.push(info.get_name())
  }
  enumerator.close(null)
  return names.sort()
}

/** A lifecycle on a throwaway Documents folder that records instead of loading. */
function lifecycleOn(documents: string, loads = true, locale = 'en', hasDays = false) {
  const opened: string[] = []
  const ways: (() => void)[] = []
  const toasts: string[] = []
  const offers: { message: string; startFresh: () => void }[] = []
  const ctx = {
    saveOrTell: () => null,
    showToast: (message: string) => {
      toasts.push(message)
      return () => {}
    },
    showNotice: () => {},
    offerEarlier: (_message: string, _path: string, onLeft: () => void) => {
      if (hasDays) ways.push(onLeft)
      return hasDays
    },
    offerStartFresh: (message: string, startFresh: () => void) => {
      offers.push({ message, startFresh })
      return () => {}
    },
  } as unknown as ProjectLifecycleContext
  const lifecycle = new ProjectLifecycle(
    ctx,
    () => documents,
    () => locale,
  )
  lifecycle.load = async (path: string) => {
    opened.push(path)
    return loads ? 'opened' : 'failed'
  }
  return { lifecycle, opened, toasts, offers, ways }
}

const projectIn = (documents: string, folder: string): string => `${documents}/PixelRPG/${folder}/game-project.json`

export default async () => {
  await on('Gjs', async () => {
    await describe('a template card', async () => {
      await it('opens a copy, never the shipped files', async () => {
        const documents = tempDir()
        const { lifecycle, opened, offers } = lifecycleOn(documents)
        await lifecycle.openTemplate(EXAMPLE)

        expect(opened).toStrictEqual([projectIn(documents, FOLDER)])
        expect(opened[0].startsWith(TEMPLATES_ROOT)).toBe(false)
        expect(offers.length).toBe(0)
        const copy = `${documents}/PixelRPG/${FOLDER}`
        for (const file of ['CREDITS.md', 'maps/kitchen.json', 'spritesets/kitchen.png']) {
          expect(exists(`${copy}/${file}`)).toBe(true)
        }
      })

      await it('is there for a new game and for our own one, and for nothing else', async () => {
        expect(STARTER_TEMPLATES.map(({ id, kind }) => `${kind} ${id}`)).toStrictEqual([
          'starter blank-starter',
          `example ${EXAMPLE}`,
        ])
      })

      await it('speaks the language of the app first, where the game has it', async () => {
        const shipped = JSON.parse(read(findTemplateById(EXAMPLE)?.projectPath ?? ''))
        // Names change with the language, which the next test is about.
        const nameless = (game: unknown) =>
          JSON.parse(JSON.stringify(game, (key, value) => (key === 'name' || key === 'names' ? undefined : value)))
        for (const [locale, languages] of [
          ['de', { default: 'de', others: ['en'] }],
          ['fr', shipped.languages],
        ]) {
          const { lifecycle, opened } = lifecycleOn(tempDir(), true, locale)
          await lifecycle.openTemplate(EXAMPLE)
          const copy = JSON.parse(read(opened[0]))
          const same = locale === 'de' ? nameless : (game: unknown) => game
          expect(same(copy)).toStrictEqual({
            ...(same(shipped) as object),
            id: copy.id,
            languages,
            ...(locale === 'de'
              ? {
                  plainTextLanguage: 'en',
                  // The plain name was the English title.
                  properties: { ...shipped.properties, 'gameTitle.en': shipped.name },
                }
              : {}),
          })
        }
      })

      await it('calls maps and things by their names in that language, and keeps the others', async () => {
        const { lifecycle, opened } = lifecycleOn(tempDir(), true, 'de')
        await lifecycle.openTemplate('harvest')
        const { name, maps, entityLibrary } = JSON.parse(read(opened[0]))
        const shipped = JSON.parse(read(`${TEMPLATES_ROOT}/harvest/game-project.json`))
        expect([name, ...maps.map((map: { name: string }) => map.name)]).toStrictEqual([
          'Die Ernte ist los',
          // From the game itself: it gets a new map now and then.
          ...shipped.maps.map((map: { names: Record<string, string> }) => map.names.de),
        ])
        expect(maps[0].name).toBe('Garten')
        const chest = entityLibrary.find(({ id }: { id: string }) => id === 'chest')
        expect([chest.name, chest.names]).toStrictEqual(['Truhe', { en: 'Chest', de: 'Truhe' }])
      })

      await it('leaves a copy somebody already has as it is, whatever the app speaks', async () => {
        const documents = tempDir()
        await lifecycleOn(documents, true, 'en').lifecycle.openTemplate(EXAMPLE)
        const copy = projectIn(documents, FOLDER)
        const before = read(copy)
        const { lifecycle, opened } = lifecycleOn(documents, true, 'de')
        await lifecycle.openTemplate(EXAMPLE)
        expect(opened).toStrictEqual([copy])
        expect(read(copy)).toBe(before)
      })

      await it('opens the same copy the second time and offers a fresh one', async () => {
        const documents = tempDir()
        const { lifecycle, opened, offers } = lifecycleOn(documents)
        await lifecycle.openTemplate(EXAMPLE)
        write(projectIn(documents, FOLDER), 'broken by a child')
        await lifecycle.openTemplate(EXAMPLE)

        expect(opened[1]).toBe(opened[0])
        expect(read(opened[1])).toBe('broken by a child')
        expect(offers.map((offer) => offer.message)).toStrictEqual(['This is your copy'])
        expect(list(`${documents}/PixelRPG`)).toStrictEqual([FOLDER])
      })

      await it('starts fresh in the next free folder, which the card opens from then on', async () => {
        const documents = tempDir()
        const { lifecycle, opened, offers } = lifecycleOn(documents)
        await lifecycle.openTemplate(EXAMPLE)
        write(projectIn(documents, FOLDER), 'broken by a child')
        await lifecycle.openTemplate(EXAMPLE)
        offers[0].startFresh()
        await new Promise((resolve) => setTimeout(resolve, 0))
        await lifecycle.openTemplate(EXAMPLE)

        const fresh = projectIn(documents, `${FOLDER} 2`)
        expect(opened.slice(2)).toStrictEqual([fresh, fresh])
        expect(JSON.parse(read(fresh)).name).toBe(FOLDER)
        expect(read(projectIn(documents, FOLDER))).toBe('broken by a child')
      })

      await it('gives each copy an id of its own, and leaves that of an older copy', async () => {
        const shipped = JSON.parse(read(findTemplateById(EXAMPLE)?.projectPath ?? '')).id
        const documents = tempDir()
        const { lifecycle, opened, offers } = lifecycleOn(documents)
        await lifecycle.openTemplate(EXAMPLE)
        const first = read(opened[0])
        await lifecycle.openTemplate(EXAMPLE)
        offers[0].startFresh()
        await new Promise((resolve) => setTimeout(resolve, 0))

        const ids = [first, read(opened[2])].map((text) => JSON.parse(text).id as string)
        expect(new Set([shipped, ...ids]).size).toBe(3)
        expect(ids.map(saveFolderName)).toStrictEqual(ids)
        expect(read(opened[0])).toBe(first)
      })

      await it('writes nothing into a folder that only has the name', async () => {
        const documents = tempDir()
        GLib.mkdir_with_parents(`${documents}/PixelRPG/${FOLDER}`, 0o755)
        write(`${documents}/PixelRPG/${FOLDER}/notes.txt`, 'mine')
        const { lifecycle, opened } = lifecycleOn(documents)
        await lifecycle.openTemplate(EXAMPLE)

        expect(opened).toStrictEqual([projectIn(documents, `${FOLDER} 2`)])
        expect(list(`${documents}/PixelRPG/${FOLDER}`)).toStrictEqual(['notes.txt'])
      })

      await it('still offers a fresh copy when the old one is too broken to open', async () => {
        const documents = tempDir()
        await lifecycleOn(documents).lifecycle.openTemplate(EXAMPLE)
        const { lifecycle, offers } = lifecycleOn(documents, false)
        await lifecycle.openTemplate(EXAMPLE)

        expect(offers.map((offer) => offer.message)).toStrictEqual(['Your copy did not open'])
      })

      await it('offers a fresh copy only after somebody left the earlier days of a broken one', async () => {
        const documents = tempDir()
        await lifecycleOn(documents).lifecycle.openTemplate(EXAMPLE)
        const { lifecycle, offers, ways } = lifecycleOn(documents, false, 'en', true)
        await lifecycle.openTemplate(EXAMPLE)
        expect(ways.length).toBe(1)
        expect(offers.length).toBe(0)

        ways[0]()
        expect(offers.map((offer) => offer.message)).toStrictEqual(['Your copy did not open'])
      })

      await it('says so and opens nothing when it cannot copy', async () => {
        // A file where the Documents folder should be: nothing can be made in it.
        const documents = `${tempDir()}/documents`
        write(documents, '')
        const { lifecycle, opened, toasts } = lifecycleOn(documents)
        await lifecycle.openTemplate(EXAMPLE)

        expect(opened.length).toBe(0)
        expect(toasts).toStrictEqual(['Could not make your copy.'])
      })
    })

    await describe('a new game', async () => {
      await it('speaks the app language alone and carries no working names', async () => {
        const dir = `${tempDir()}/My pond`
        await lifecycleOn(tempDir(), true, 'de').lifecycle.createIn(dir)
        const project = JSON.parse(read(`${dir}/game-project.json`))
        const map = JSON.parse(read(`${dir}/maps/blank-scene.json`))
        const names = [
          project.name,
          project.properties.gameTitle,
          project.maps[0].name,
          map.name,
          project.entityLibrary[0].name,
          JSON.parse(read(`${dir}/spritesets/scientist.json`)).name,
        ]

        expect(project.languages).toStrictEqual({ default: 'de', others: [] })
        expect(project.plainTextLanguage).toBeUndefined()
        expect(names).toStrictEqual(['My pond', 'My pond', 'Meadow', 'Meadow', 'Hero', 'Hero'])
      })
    })

    await describe('the languages of a new game', async () => {
      for (const locale of ['en', 'de', 'fr']) {
        await it(`leave nothing missing and nothing over in an app in ${locale}`, async () => {
          const dir = `${tempDir()}/My pond`
          await lifecycleOn(tempDir(), true, locale).lifecycle.createIn(dir)
          const project = JSON.parse(read(`${dir}/game-project.json`))
          const maps = [JSON.parse(read(`${dir}/maps/blank-scene.json`))]
          const only = locale === 'de' ? 'de' : 'en'
          expect(project.languages).toStrictEqual({ default: only, others: [] })
          expect(missingTextCount(project, maps, only)).toBe(0)
          expect(GameProjectFormat.unlistedLocales(project, maps)).toStrictEqual([])
          expect(
            projectTexts(project)
              .join(' ')
              .includes(only === 'de' ? 'Ich bin ein Schild' : 'I am a sign'),
          ).toBe(true)
        })
      }
    })

    await describe('the id of a new game', async () => {
      await it('is its own, and names its saves folder as it is', async () => {
        const ids = [tempDir(), tempDir()].map((dir) => {
          write(`${dir}/game-project.json`, JSON.stringify({ id: 'blank-starter', maps: [] }))
          nameNewGame(dir)
          return JSON.parse(read(`${dir}/game-project.json`)).id as string
        })
        expect(new Set([...ids, 'blank-starter']).size).toBe(3)
        expect(ids.map(saveFolderName)).toStrictEqual(ids)
      })
    })

    await describe('the credits of a new game', async () => {
      await it('have a word in the language of the app for all that the starter says about its files', async () => {
        const ofGames = (file: string) => JSON.parse(read(`${TEMPLATES_ROOT}/${file}`))
        const packs = ofGames('starter-packs.json').packs.flatMap(
          ({ credit }: { credit?: CreditEntry }) => credit ?? [],
        )
        const ofGame = (game: string): CreditEntry[] => ofGames(`${game}/game-project.json`).credits
        const shipped = [...ofGame('blank-starter'), ...ofGame('harvest'), ...packs]
        const names = Object.fromEntries(shipped.map(({ id, name }) => [id, name]))
        expect(Object.fromEntries(Object.entries(SHIPPED_CREDITS).map(([id, { en }]) => [id, en]))).toStrictEqual(names)
        expect(creditNames('en')).toStrictEqual(names)
      })

      await it('are written into it, a work with a title of its own as it is', async () => {
        const dir = tempDir()
        const credits = [
          { id: 'corn-figure', name: 'Corn figure' },
          { id: 'song', name: 'Song' },
        ]
        write(`${dir}/game-project.json`, JSON.stringify({ maps: [], credits }))
        nameNewGame(dir, { 'corn-figure': 'Mais-Figur' })
        const named = JSON.parse(read(`${dir}/game-project.json`)).credits
        expect(named.map(({ name }: { name: string }) => name)).toStrictEqual(['Mais-Figur', 'Song'])
      })
    })

    await describe('makeOwnCopy', async () => {
      await it('leaves no half folder behind when a file cannot be copied', async () => {
        const source = tempDir()
        const documents = tempDir()
        write(`${source}/game-project.json`, '{}')
        // A link to nowhere: listed, but not copyable.
        Gio.File.new_for_path(`${source}/broken.png`).make_symbolic_link(`${source}/gone`, null)

        expect(makeOwnCopy(source, documents, 'Forest')).toBeNull()
        expect(list(`${documents}/PixelRPG`)).toStrictEqual([])
      })
    })
  })
}
