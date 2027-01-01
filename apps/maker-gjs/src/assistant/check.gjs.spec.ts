/** The Checkup of the maker, as an assistant reads it. GJS only: the words come from gettext. */
import GLib from '@girs/glib-2.0'
import type { ComponentData, GameProjectData, MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import type { CheckupLink, CheckupRow } from '../services/game-checkup.model.ts'
import { FolderDigest } from '../services/folder-digest.ts'
import { checkupRowText } from '../widgets/game/checkup-words.ts'
import { benchAt, harvestCopy } from './bench.fixture.ts'
import { checkWords, goneRows, newRows } from './check-words.ts'
import { callTool } from './tool-list.ts'

const PATIENT = { timeout: 30_000 }

const readJson = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))

/** A copy of the harvest after `spoil`, and what `check` says of it. */
async function checked(spoil: (game: GameProjectData, village: MapData) => void) {
  const folder = harvestCopy()
  const [gamePath, villagePath] = [`${folder}/game-project.json`, `${folder}/maps/village.json`]
  const [game, village]: [GameProjectData, MapData] = [readJson(gamePath), readJson(villagePath)]
  spoil(game, village)
  GLib.file_set_contents(gamePath, JSON.stringify(game))
  GLib.file_set_contents(villagePath, JSON.stringify(village))
  const before = new FolderDigest().of(folder)
  const { text, pictures } = await callTool(await benchAt(folder, 'full'), 'check', {})
  return { text, pictures, isUntouched: new FolderDigest().of(folder) === before }
}

const partOfThing = (components: readonly ComponentData[] | undefined, type: string) =>
  components?.find((one) => one.type === type) ?? {}

export default async () => {
  await on('Gjs', async () => {
    await describe('check', async () => {
      await it(
        'finds nothing in a game that is done',
        async () => {
          const { text, pictures, isUntouched } = await checked(() => {})
          expect(text).toBe(
            'The Checkup of harvest (Runaway Harvest): 0 wrong, 0 maybe wrong. Places are map column,row.\n' +
              '- Ready to play. Everything a game needs is here.',
          )
          expect(pictures).toBe(undefined)
          expect(isUntouched).toBe(true)
        },
        PATIENT,
      )

      await it(
        'says that nobody gets to the end, what is in the way and where',
        async () => {
          const { text } = await checked((_game, village) => {
            village.objectPlacements = village.objectPlacements?.filter(({ id }) => id !== 'p-to-forest')
          })
          expect(text).toContain(': 1 wrong, ')
          expect(text).toContain(
            '\nWRONG, the game does not work there:\n' +
              '- Nobody can finish the game. “The feast begins” waits until the game remembers “The small King comes to the feast”. ' +
              'But the hero cannot get to where that happens. Look at: The feast begins, village 27,15; The small King, hall 9,4.\n',
          )
          expect(text).toContain('; Glasshouse, map glasshouse; ')
        },
        PATIENT,
      )

      await it(
        'names the end when nobody has what a gate asks for that is there only at times',
        async () => {
          const { text } = await checked((game) => {
            const shops = game.entityLibrary?.flatMap(({ components }) =>
              components.filter(({ type }) => type === 'shop'),
            )
            for (const shop of shops ?? []) {
              shop.stock = (shop.stock as { itemId: string }[]).filter(({ itemId }) => itemId !== 'candle')
            }
          })
          expect(text).toContain(
            '- Nobody can finish the game. “Forest gate” asks for “Candle”. Nobody in the game gives it. Look at: village 29,13.',
          )
          // The end says it, so no second row does.
          expect(text).toContain(': 1 wrong, 0 maybe wrong.')
        },
        PATIENT,
      )

      await it(
        'tells what is wrong before what is only maybe so, and what nobody uses by its name',
        async () => {
          const { text } = await checked((game, village) => {
            game.items?.push({ ...game.items[0], id: 'pebble', name: { en: 'Little stone' } })
            const door = village.objectPlacements?.find(({ id }) => id === 'p-inn-door')
            Object.assign(partOfThing(door?.inline?.components, 'teleport'), { targetMapId: 'cloud-castle' })
          })
          const order = [
            '“Inn door” goes nowhere. On Village square. Give it a map to lead to. Look at: village 14,9.',
            '\nMAYBE wrong, unless it is meant so:\n',
            '- Nothing leads to The inn. No door goes there, so the hero cannot reach it. Look at: map inn.',
            '\nNOT DONE YET or not used, and no fault:\n',
            '- 1 item is not used: Little stone (pebble).',
          ].map((words) => text.indexOf(words))
          expect(order.includes(-1)).toBe(false)
          expect(order).toStrictEqual([...order].sort((a, b) => a - b))
          expect(text).toContain(
            '- Deutsch: 1 text is missing. The game shows another language there. pebble (Little stone), name: en "Little stone".',
          )
        },
        PATIENT,
      )

      await it('names everybody a row is about, with the place of each', async () => {
        const at = (ownerName: string, link: CheckupLink | null) =>
          ({ ownerKind: 'thing', ownerName, mapName: null, link }) as const
        const places = [
          at('Pea', { action: 'win.open-character', target: 'pea' }),
          at('', { action: 'win.focus-placement', target: ['attic', 'gone'] }),
          at('Somebody', null),
        ]
        const fact = { kind: 'more-doors', count: 3 } as const
        const facts = { data: { id: 'g', name: 'G', maps: [] } as unknown as GameProjectData, maps: [] }
        expect(checkWords(facts, [{ id: 'more-doors', fact, severity: 'problem', link: null, places }])).toContain(
          ' Look at: Pea, pea in the library; a door, attic; Somebody.',
        )
      })

      await it('names the first texts that are missing and counts the rest, and after a change only the new ones', async () => {
        const game = (...names: (string | Record<string, string>)[]) => {
          const items = names.map((name, i) => ({ id: `i${i}`, name }))
          const data = { id: 'g', name: 'G', maps: [], languages: { default: 'en', others: ['de'] }, items }
          return { data: data as unknown as GameProjectData, maps: [] }
        }
        const rows = (count: number) => {
          const fact = { kind: 'texts-missing', code: 'de', label: 'Deutsch', count } as const
          return [{ id: 'texts-missing:de', fact, severity: 'hint', link: null }] as const
        }
        const many = Array.from({ length: 14 }, (_, i) => `${i === 0 ? 'A very long text. '.repeat(9) : 'Pea'} ${i}`)
        const told = checkWords(game(...many), rows(15))
        expect(told).toContain('g, name: en "G"; ')
        expect(told).toContain(' text. A ver…"; i1 (Pea 1), name: en "Pea 1"; ')
        expect(told).toContain('; and 3 more, look_at_game with "part": "words" has them all.')
        expect(told.split('; ')).toHaveLength(13)

        const twice = game()
        const say = { type: 'show-text', text: { en: 'Hi', de: 'Hallo' }, speaker: 'Tom' }
        Object.assign(twice.data, { routines: [{ id: 'r', name: 'R', actions: [say, say] }] })
        expect(checkWords(twice, rows(3))).toContain('; r, speaker: en "Tom" (2 times).')

        const news = (before: string[], after: (string | Record<string, string>)[]) =>
          newRows([game(...before), rows(before.length + 1)], [game(...after), rows(after.length + 1)])
        expect(news(['Pea'], ['Pea', 'Bean'])).toStrictEqual([
          '- Deutsch: 3 texts are missing. New: i1 (Bean), name: en "Bean". A name that is the same in all: {"en":"Pip","de":"Pip"}.',
        ])
        expect(news(['Pea', 'Bean'], ['Pea'])).toStrictEqual([])
        expect(news(['Pea', 'Bean'], ['Pea', { en: 'Bean', de: 'Bohne' }])).toStrictEqual([])
      })

      await it('says in one line what a change put right', async () => {
        const noHero = { id: 'a', fact: { kind: 'hero-cannot-fight' }, severity: 'hint', link: null } as const
        const ready = { id: 'ready', fact: { kind: 'ready' }, severity: 'ready', link: null } as const
        const old: CheckupRow = { id: 'b', fact: { kind: 'old-bridges' }, severity: 'hint', link: null }
        const title = checkupRowText(noHero.fact).title
        expect(goneRows([old, noHero], [old])).toBe(`No longer: ${title}.`)
        expect(goneRows([noHero], [noHero])).toBe(null)
        expect(goneRows([ready], [noHero])).toBe(null)
        const many = Array.from({ length: 8 }, (_, i) => ({ ...noHero, id: `${i}` }))
        expect(goneRows(many, [ready])).toBe(`No longer: ${Array(6).fill(title).join('; ')}; and 2 more.`)
      })

      await it(
        'refuses a field it does not have',
        async () => {
          const { text, isRefused } = await callTool(await benchAt(harvestCopy()), 'check', { map: 'village' })
          expect(isRefused).toBe(true)
          expect(text).toContain('There is no "map". It takes no fields.')
        },
        PATIENT,
      )
    })
  })
}
