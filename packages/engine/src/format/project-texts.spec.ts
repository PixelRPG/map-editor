import { describe, expect, it } from '@gjsify/unit'

import type { ComponentSpecRegistry } from '../entity/component-spec'
import type { GameProjectData, MapData } from '../types'
import { GameProjectFormat } from './GameProjectFormat'
import { applyLanguagesSet } from '../sync/project-operations'
import { localeLabel, localesToAdd, newText, textLanguages, withLocaleText } from '../types/data/index'
import { withPlaceText } from './write-text'
import { wholeGame } from '../utils/shipped-game.fixture.ts'
import { hasTextIn, isTextMissing, missingTextCount, projectTexts, textPlaces } from './project-texts'

/** What a path of a place leads to. */
const follow = (holder: unknown, path: readonly (string | number)[]): unknown =>
  path.reduce<unknown>((value, key) => (value as Record<string, unknown>)?.[key], holder)

const sign = (text: unknown) => ({ type: 'actions', actions: [{ id: 'a', type: 'show-text', text }] })

function project(entityLibrary: unknown[] = [], others: string[] = ['de']): GameProjectData {
  return {
    version: '1.0.0',
    id: 'p',
    name: '',
    startup: { initialMapId: 'm', initialX: 0, initialY: 0, initialDirection: 'down' },
    maps: [],
    spriteSets: [],
    languages: { default: 'en', others },
    entityLibrary,
  } as unknown as GameProjectData
}

function map(objectPlacements: unknown[]): MapData {
  return { id: 'm', objectPlacements } as unknown as MapData
}

const place = (extra: Record<string, unknown>) => ({ id: 'p1', layerId: 'l', tileX: 0, tileY: 0, ...extra })

export default async () => {
  await describe('project texts — one collector', async () => {
    await it('collects library entries, inline definitions and override components', async () => {
      const data = project([{ id: 'lib', name: 'L', components: [sign('lib')] }])
      const maps = [
        map([
          place({ inline: { id: 'i', name: 'I', components: [sign('inline')] } }),
          place({ id: 'p2', defId: 'lib', overrides: { components: [sign('override')] } }),
        ]),
      ]
      expect(projectTexts(data, maps)).toStrictEqual(['lib', 'inline', 'override'])
    })

    await it('reaches states and the nested actions of ask options', async () => {
      const ask = {
        type: 'actions',
        actions: [
          {
            id: 'q',
            type: 'ask',
            prompt: 'Q?',
            options: [{ id: 'o', label: 'Yes', actions: [{ id: 'n', type: 'show-text', text: 'Nested' }] }],
          },
        ],
      }
      const data = project([{ id: 'a', name: 'A', components: [], states: [{ id: 's', components: [ask] }] }])
      expect(projectTexts(data)).toStrictEqual(['Q?', 'Yes', 'Nested'])
    })

    await it('counts missing texts per language, placements included', async () => {
      const data = project([
        { id: 'lib', name: 'L', components: [sign({ en: 'Hi', de: 'Hallo' }), sign('plain'), sign({ en: 'Only' })] },
      ])
      const maps = [
        map([
          place({ inline: { id: 'i', name: 'I', components: [sign({ en: 'Inline', de: '' })] } }),
          place({ id: 'p2', defId: 'lib', overrides: { components: [sign({ en: 'Over', de: 'Ueber' })] } }),
        ]),
      ]
      expect(missingTextCount(data, [], 'de')).toBe(2)
      expect(missingTextCount(data, maps, 'de')).toBe(3)
      expect(missingTextCount(data, maps, 'en')).toBe(0)
      expect(missingTextCount(data, maps, 'fr')).toBe(5)
    })

    await it('does not count a text that is empty in the default language', async () => {
      expect(missingTextCount(project([{ id: 'a', name: 'A', components: [sign('')] }]), [], 'de')).toBe(0)
    })

    await it('answers whether a language has any text', async () => {
      const data = project([{ id: 'a', name: 'A', components: [sign({ en: 'Hi', de: 'Hallo' })] }])
      expect(hasTextIn(data, [], 'de')).toBe(true)
      expect(hasTextIn(data, [], 'fr')).toBe(false)
    })

    await it('shares one collector with the unlisted-locale warning', async () => {
      const data = project([], [])
      const maps = [map([place({ inline: { id: 'i', name: 'I', components: [sign({ en: 'Hi', fr: 'Salut' })] } })])]
      expect(GameProjectFormat.unlistedLocales(data)).toStrictEqual([])
      expect(GameProjectFormat.unlistedLocales(data, maps)).toStrictEqual(['fr'])
    })
  })

  await describe('project texts — the names a player reads', async () => {
    const figure = (id: string, name: string, ...types: string[]) => ({
      id,
      name,
      components: types.map((type) => ({ type })),
    })
    const named = () => {
      const data = project([
        figure('hero', 'Ada'),
        { ...figure('baker', 'Baker', 'movement'), names: { de: 'Bäcker' } },
        figure('slime', 'Slime', 'movement', 'hostile'),
        figure('post', 'Post'),
      ])
      data.name = 'Treasure'
      data.playerActorId = 'hero'
      data.maps = [{ id: 'm', name: 'Mill', path: 'm.json', type: 'map' }]
      return data
    }
    const names = (data: GameProjectData, maps: MapData[] = []) => textPlaces(data, maps).filter(({ isName }) => isName)

    await it('are those of the game, its maps, the hero and whoever may come along', async () => {
      const found = names(named())
      expect(found.map(({ text }) => text)).toStrictEqual(['Treasure', 'Mill', 'Ada', { en: 'Baker', de: 'Bäcker' }])
      expect(found.map(({ owner }) => owner)).toStrictEqual([
        { kind: 'game', id: 'p' },
        { kind: 'map', id: 'm' },
        { kind: 'thing', id: 'hero' },
        { kind: 'thing', id: 'baker' },
      ])
      expect(missingTextCount(named(), [], 'de')).toBe(3)
    })

    await it('are found on a map that names a figure itself', async () => {
      const maps = [
        map([
          place({ defId: 'baker', overrides: { name: 'Old baker' } }),
          place({ id: 'p2', inline: figure('i', 'Miller', 'movement') }),
          place({ id: 'p3', defId: 'post', overrides: { name: 'Big post' } }),
        ]),
      ]
      expect(
        names(named(), maps)
          .slice(4)
          .map(({ path, text }) => [path[0], text]),
      ).toStrictEqual([
        ['overrides', 'Old baker'],
        ['inline', 'Miller'],
      ])
    })

    await it('are written beside the name, on a map too', async () => {
      const languages = textLanguages(named())
      const text = { en: 'Baker', de: 'Bäckerin' }
      const both = { name: 'Baker', names: { de: 'Bäckerin' } }
      const write = (holder: object, path: string[]) => withPlaceText(holder, { path, isName: true }, text, languages)
      expect(write({ id: 'b', name: 'Baker' }, ['name'])).toStrictEqual({ id: 'b', ...both } as never)
      expect(write({ overrides: { name: 'Baker', x: 1 } }, ['overrides', 'name'])).toStrictEqual({
        overrides: { x: 1, ...both },
      } as never)
      expect(write({ overrides: {} }, ['overrides', 'name'])).toBeNull()
    })
  })

  await describe('project texts — after another language became the default', async () => {
    const swapTo = (data: GameProjectData, first: string, others: string[]) =>
      applyLanguagesSet(data, { default: first, others })
    const lines = (...texts: unknown[]) => project([{ id: 'a', name: 'A', components: texts.map(sign) }])

    await it('changes no word: there and back every count is what it was', async () => {
      const data = lines('Plain', { en: 'Both', de: 'Beides' }, '')
      const before = JSON.stringify(data.entityLibrary)
      const counts = () => ['en', 'de'].map((code) => missingTextCount(data, [], code))
      expect(counts()).toStrictEqual([0, 1])
      swapTo(data, 'de', ['en'])
      expect(counts()).toStrictEqual([0, 1])
      swapTo(data, 'en', ['de'])
      expect(counts()).toStrictEqual([0, 1])
      expect(JSON.stringify(data.entityLibrary)).toBe(before)
    })

    await it('counts an edited and a new text right', async () => {
      const data = lines('One', 'Two')
      swapTo(data, 'de', ['en'])
      const languages = textLanguages(data)
      const [one, two] = projectTexts(data)
      data.entityLibrary = lines(
        withLocaleText(one, 'de', 'Eins', languages),
        two,
        newText('Drei', languages),
      ).entityLibrary
      expect(projectTexts(data)).toStrictEqual([{ en: 'One', de: 'Eins' }, 'Two', { de: 'Drei' }])
      expect(missingTextCount(data, [], 'de')).toBe(1)
      expect(missingTextCount(data, [], 'en')).toBe(1)
    })

    await it('misses a text only while somebody has written it', async () => {
      const languages = textLanguages({ languages: { default: 'de', others: ['en', 'fr'] }, plainTextLanguage: 'en' })
      expect(isTextMissing('', 'de', languages)).toBe(false)
      expect(isTextMissing({ en: '', fr: 'Salut' }, 'de', languages)).toBe(true)
      expect(isTextMissing({ en: 'Hi', de: '' }, 'fr', languages)).toBe(false)
    })

    await it('still knows the old words when their language leaves the list', async () => {
      const data = lines('Plain')
      swapTo(data, 'de', ['en'])
      expect(hasTextIn(data, [], 'en')).toBe(true)
      expect(hasTextIn(data, [], 'de')).toBe(false)
      swapTo(data, 'de', [])
      expect(GameProjectFormat.unlistedLocales(data)).toStrictEqual(['en'])
      expect(missingTextCount(data, [], 'de')).toBe(1)
      swapTo(data, 'de', ['en'])
      expect(missingTextCount(data, [], 'en')).toBe(0)
    })

    await it('is still true in a saved game that is read again', async () => {
      const data = lines('Plain')
      data.maps = [{ id: 'm', name: 'M', path: 'maps/m.json', type: 'map' }]
      data.name = 'P'
      swapTo(data, 'de', ['en'])
      const read = GameProjectFormat.deserialize(GameProjectFormat.serialize(data))
      expect(read).toStrictEqual(data)
      expect(textLanguages(read).plain).toBe('en')
      expect(missingTextCount(read, [], 'de')).toBe(3)
      expect(() => GameProjectFormat.validate({ ...data, plainTextLanguage: 'x y' })).toThrow()
    })
  })

  await describe('project texts — every place', async () => {
    await it('finds whatever the files of the example say in two languages', async () => {
      const { project: data, maps } = wholeGame('harvest')
      const found = new Set<unknown>(projectTexts(data, maps))
      let count = 0
      const missed: string[] = []
      // Without asking what a text is for: this way a new place for words is noticed.
      const look = (value: unknown, path: string): void => {
        if (value === null || typeof value !== 'object') return
        const { en, de } = value as Record<string, unknown>
        if (typeof en === 'string' && typeof de === 'string') {
          count++
          if (!found.has(value)) missed.push(path)
          return
        }
        for (const [key, inner] of Object.entries(value)) look(inner, Array.isArray(value) ? path : `${path}.${key}`)
      }
      for (const file of [data, ...maps]) look(file, '')
      expect(count).toBeGreaterThan(600)
      // What a sound is called is for whoever makes the game: nobody who plays reads it.
      expect([...new Set(missed)]).toStrictEqual(['.sounds.name'])
    })

    await it('finds item names, what using an item says and the greeting of an inn', async () => {
      const data = project([{ id: 'inn', name: 'I', components: [{ type: 'inn', price: 5, line: 'Rest?' }] }])
      data.items = [
        {
          id: 'map',
          name: 'Map',
          kind: 'thing',
          use: { actions: [{ id: 'a', type: 'show-text', text: 'An old map' }] },
        },
      ]
      expect(projectTexts(data)).toStrictEqual(['Rest?', 'Map', 'An old map'])
    })

    await it('asks the component specs, and passes over a component it does not know', async () => {
      const registry = {
        plaque: {
          fields: [
            { key: 'title', input: 'localized-text' },
            { key: 'rows', input: 'localized-text-list' },
            { key: 'note', input: 'text' },
          ],
        },
      } as unknown as ComponentSpecRegistry
      const data = project([
        {
          id: 'a',
          name: 'A',
          components: [
            { type: 'from-a-newer-build', title: 'unseen' },
            { type: 'constructor' },
            { type: 'plaque', title: 'Town hall', rows: ['Open'], note: 'not for players' },
          ],
        },
      ])
      expect(textPlaces(data, [], registry).map(({ text }) => text)).toStrictEqual(['Town hall', 'Open'])
    })

    await it('says whose each text is and leads to it from the object that holds it', async () => {
      const branch = {
        id: 'i',
        type: 'if',
        condition: {},
        otherwise: [{ id: 's', type: 'show-text', text: 'Else' }],
      }
      const data = project([{ id: 'lib', name: 'L', components: [{ type: 'actions', actions: [branch] }] }])
      data.items = [{ id: 'key', name: 'Key', kind: 'thing' }]
      const talk = { type: 'dialogue', speaker: 'Keeper', lines: ['One', 'Two'] }
      const placement = place({ defId: 'lib', overrides: { states: [{ id: 'st', components: [talk] }] } })
      const places = textPlaces(data, [map([placement])])
      const holders: Record<string, unknown> = { lib: data.entityLibrary?.[0], key: data.items[0] }
      for (const found of places) {
        expect(follow(found.placement ? placement : holders[found.owner.id], found.path)).toBe(found.text)
      }
      expect(places.map((p) => [p.owner.kind, p.owner.id, p.placement?.placementId, p.text])).toStrictEqual([
        ['thing', 'lib', undefined, 'Else'],
        ['item', 'key', undefined, 'Key'],
        ['thing', 'lib', 'p1', 'One'],
        ['thing', 'lib', 'p1', 'Two'],
        ['thing', 'lib', 'p1', 'Keeper'],
      ])
    })
  })

  await describe('locale names', async () => {
    await it('names a language in itself and falls back to the code', async () => {
      expect(localeLabel('de')).toBe('Deutsch')
      expect(localeLabel('xx')).toBe('xx')
    })

    await it('offers only languages the project does not have', async () => {
      const codes = localesToAdd(['en', 'de']).map((l) => l.code)
      expect(codes.includes('de')).toBe(false)
      expect(codes.includes('fr')).toBe(true)
    })
  })
}
