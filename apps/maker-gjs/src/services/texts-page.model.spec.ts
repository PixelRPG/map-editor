import { describe, expect, it } from '@gjsify/unit'
import { type GameProjectData, type MapData, projectTexts, textAt } from '@pixelrpg/engine'

import type { LoadedProject } from './project-loader.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { ProjectStore } from './project-store.ts'
import { TextsPageModel } from './texts-page.model.ts'

const say = (id: string, text: unknown) => ({ id, type: 'show-text', text })
const talk = (...lines: unknown[]) => [{ type: 'dialogue', lines }]

function project(): GameProjectData {
  return {
    version: '1',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'mill' },
    maps: [{ id: 'mill', name: 'Old mill', path: './maps/mill.json', type: 'map' }],
    spriteSets: [],
    properties: {},
    languages: { default: 'en', others: ['de', 'fr'] },
    entityLibrary: [
      { id: 'keeper', name: 'Keeper', components: talk('Hello', { en: 'Bye', de: 'Tschüss' }) },
      {
        id: 'gate',
        name: 'Gate',
        components: [
          { type: 'trigger', on: 'action-button' },
          {
            type: 'actions',
            actions: [
              {
                id: 'i',
                type: 'if',
                condition: { type: 'flag-is', flag: 'f', equals: true },
                // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block, never a function.
                then: [say('t', 'Open')],
                otherwise: [say('o', 'Locked')],
              },
            ],
          },
        ],
      },
    ],
    flags: [{ id: 'f', name: 'f', kind: 'yes-no', initial: false, scope: 'game' }],
    items: [{ id: 'key', name: 'Key', kind: 'key' }],
    routines: [{ id: 'r', name: 'Greet', actions: [say('s', 'Welcome')] }],
    tasks: [{ id: 'find', title: 'Find the key', doneWhen: { type: 'flag-is', flag: 'f', equals: true } }],
  } as unknown as GameProjectData
}

const mill = (): MapData =>
  ({
    id: 'mill',
    name: 'Old mill',
    version: '1.0.0',
    columns: 4,
    rows: 4,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    // A locked layer keeps things where they are, not what they say.
    layers: [{ id: 'l', name: 'L', visible: true, locked: true }],
    objectPlacements: [
      {
        id: 'sign',
        layerId: 'l',
        tileX: 1,
        tileY: 1,
        inline: { id: 'sign', name: 'Sign', components: talk('Beware') },
      },
      { id: 'k', layerId: 'l', tileX: 2, tileY: 1, defId: 'keeper', overrides: { components: talk('Go away') } },
    ],
  }) as unknown as MapData

async function open(locale = 'de', change: (data: GameProjectData) => void = () => {}) {
  const data = project()
  change(data)
  const { MapResource } = await import('@pixelrpg/engine')
  const map = new MapResource('maps/mill.json', { mapData: mill(), headless: true })
  await map.load()
  const files: string[] = []
  const store = new ProjectStore({
    pathInFolder: (folder: string, path: string) => folder + path,
    writeText: (_path: string, contents: string) => {
      files.push(contents)
      return true
    },
    exists: () => false,
  } as unknown as ProjectStoreIo)
  const resource = { path: '/tmp/texts/game-project.json', data, spriteSets: new Map(), maps: new Map([['mill', map]]) }
  store.setProject({ projectPath: resource.path, resource } as unknown as LoadedProject)
  const edited: string[] = []
  store.on('closed-map-edited', ({ mapId }) => edited.push(mapId))
  const page = new TextsPageModel(store, locale)
  const row = (original: string) => {
    const found = page.rows.find((one) => one.original === original)
    if (!found) throw new Error(`no row "${original}"`)
    return found
  }
  const originals = () => page.rows.map((one) => one.original)
  return { data, map, store, files, edited, page, row, originals }
}

const NAMES = ['P', 'Old mill']
const MISSING = [...NAMES, 'Hello', 'Open', 'Locked', 'Key', 'Welcome', 'Find the key', 'Beware', 'Go away']

export default async () => {
  await describe('the page of a language', async () => {
    await it('lists what is missing, with who says it and where', async () => {
      const { page, originals, row } = await open()
      expect(originals()).toStrictEqual(MISSING)
      expect(page.missing).toBe(MISSING.length)
      const { ownerName, mapName, link } = row('Go away').owner
      expect([ownerName, mapName]).toStrictEqual(['Keeper', 'Old mill'])
      expect(link).toStrictEqual({ action: 'win.focus-placement', target: ['mill', 'k'] })
      page.show('all')
      expect(originals()).toStrictEqual([...NAMES, 'Hello', 'Bye', ...MISSING.slice(3)])
      expect(row('Bye').words).toBe('Tschüss')
    })

    await it('writes every kind of text to its place, and takes it back', async () => {
      const { data, map, page, row, edited } = await open()
      const before = JSON.stringify([data, map.mapData])
      for (const original of MISSING) {
        expect(page.write(row(original), `de ${original}`)).toBe(true)
        expect(row(original).words).toBe(`de ${original}`)
      }
      const [keeper, gate] = data.entityLibrary ?? []
      const words = (en: string) => ({ en, de: `de ${en}` })
      expect(textAt(keeper, ['components', 0, 'lines', 0])).toStrictEqual(words('Hello'))
      expect(textAt(gate, ['components', 1, 'actions', 0, 'then', 0, 'text'])).toStrictEqual(words('Open'))
      expect(textAt(gate, ['components', 1, 'actions', 0, 'otherwise', 0, 'text'])).toStrictEqual(words('Locked'))
      expect(projectTexts(data).slice(0, 2)).toStrictEqual(NAMES.map(words))
      expect(data.maps[0].names).toStrictEqual({ de: 'de Old mill' })
      expect(data.items?.[0].name).toStrictEqual(words('Key'))
      expect(textAt(data.routines?.[0], ['actions', 0, 'text'])).toStrictEqual(words('Welcome'))
      expect(data.tasks?.[0].title).toStrictEqual(words('Find the key'))
      const [sign, k] = map.mapData.objectPlacements ?? []
      expect(textAt(sign, ['inline', 'components', 0, 'lines', 0])).toStrictEqual(words('Beware'))
      expect(textAt(k, ['overrides', 'components', 0, 'lines', 0])).toStrictEqual(words('Go away'))
      expect(edited).toStrictEqual(['mill', 'mill'])
      expect(page.missing).toBe(0)
      // A finished row stays where it is.
      expect(page.rows).toHaveLength(MISSING.length)

      for (const original of MISSING) expect(page.undo(row(original))).toBe(true)
      expect(JSON.stringify([data, map.mapData])).toBe(before)
      expect(page.rows.some(({ canUndo }) => canUndo)).toBe(false)
    })

    await it('writes nothing when nothing changed, or only blanks were typed', async () => {
      const { files, page, row } = await open()
      page.show('all')
      const before = files.length
      expect(page.write(row('Hello'), '')).toBe(true)
      expect(page.write(row('Hello'), '  \n')).toBe(true)
      expect(page.write(row('Bye'), 'Tschüss')).toBe(true)
      expect(files).toHaveLength(before)
      expect(row('Bye').canUndo).toBe(false)
    })

    await it('counts an emptied text as missing again', async () => {
      const { data, page, row } = await open()
      page.show('all')
      const { missing } = page
      page.write(row('Bye'), '')
      expect(page.missing).toBe(missing + 1)
      expect(textAt(data.entityLibrary?.[0], ['components', 0, 'lines', 1])).toStrictEqual({ en: 'Bye' })
      page.undo(row('Bye'))
      expect(row('Bye').words).toBe('Tschüss')
    })

    await it('keeps the name of the game, a map, an item and a task', async () => {
      const { data, page } = await open('en')
      page.show('all')
      const byWords = (words: string) => page.rows.find((one) => one.words === words) ?? page.rows[0]
      for (const name of NAMES) expect(page.write(byWords(name), '')).toBe(false)
      expect(page.write(byWords('Key'), '')).toBe(false)
      expect(page.write(byWords('Find the key'), ' ')).toBe(false)
      expect([data.items?.[0].name, data.tasks?.[0].title]).toStrictEqual(['Key', 'Find the key'])
      expect(page.write(byWords('Key'), 'Golden key')).toBe(true)
      expect(data.items?.[0].name).toBe('Golden key')
      expect(page.undo(byWords('Golden key'))).toBe(true)
      expect(data.items?.[0].name).toBe('Key')
    })

    await it('takes back its own words only, whatever a friend wrote meanwhile', async () => {
      const { data, page, row, store } = await open()
      page.write(row('Hello'), 'Hallo')
      const friend = new TextsPageModel(store, 'fr')
      const theirs = friend.rows.find(({ original }) => original === 'Hello')
      if (theirs) friend.write(theirs, 'Salut')
      page.undo(row('Hello'))
      expect(textAt(data.entityLibrary?.[0], ['components', 0, 'lines', 0])).toStrictEqual({ en: 'Hello', fr: 'Salut' })
      // Words that are not mine any more are not mine to take back.
      page.write(row('Open'), 'Offen')
      const other = new TextsPageModel(store, 'de')
      other.show('all')
      const same = other.rows.find(({ original }) => original === 'Open')
      if (same) other.write(same, 'Auf')
      page.refresh()
      expect(row('Open').words).toBe('Auf')
      expect(page.undo(row('Open'))).toBe(false)
    })

    await it('keeps its rows in place and follows a text when lines come and go around it', async () => {
      const { data, page, row, originals, store } = await open()
      const lines = (...now: unknown[]) => {
        const keeper = data.entityLibrary?.[0]
        if (keeper) store.upsertEntity({ ...keeper, components: talk(...now) } as never, 'game')
        page.refresh()
      }
      const mine = row('Hello')
      lines('New', 'Hello', { en: 'Bye', de: 'Tschüss' })
      // The new one comes at the end.
      expect(originals()).toStrictEqual([...MISSING, 'New'])
      expect(page.write(mine, 'Hallo')).toBe(true)
      expect(textAt(data.entityLibrary?.[0], ['components', 0, 'lines', 1])).toStrictEqual({ en: 'Hello', de: 'Hallo' })

      // The words were put right: still the same line.
      lines('New', { en: 'Hello!', de: 'Hallo' }, { en: 'Bye', de: 'Tschüss' })
      expect(page.rows[2]).toBe(mine)
      expect(mine.original).toBe('Hello!')

      // Deleted, and the next line moves up into its place: that one is another text.
      lines('New', { en: 'Bye', de: 'Tschüss' })
      expect(mine.isGone).toBe(true)
      expect(page.write(mine, 'Oh')).toBe(false)
      expect(textAt(data.entityLibrary?.[0], ['components', 0, 'lines', 1])).toStrictEqual({ en: 'Bye', de: 'Tschüss' })
      expect(page.rows[2]).toBe(mine)
      page.show('missing')
      expect(originals()).toStrictEqual([...NAMES, 'New', ...MISSING.slice(3)])
    })

    await it('knows older plain words after another language became the first', async () => {
      const { data, page, row } = await open('en', (one) => {
        one.languages = { default: 'de', others: ['en'] }
        one.plainTextLanguage = 'en'
      })
      page.show('all')
      const hello = page.rows[2]
      expect([hello.original, hello.words]).toStrictEqual(['', 'Hello'])
      page.write(hello, 'Hi')
      expect(textAt(data.entityLibrary?.[0], ['components', 0, 'lines', 0])).toStrictEqual('Hi')
      expect(row('Tschüss').words).toBe('Bye')
      expect(page.isListed).toBe(true)
    })
  })
}
