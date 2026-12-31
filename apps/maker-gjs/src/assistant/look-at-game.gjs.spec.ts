/** A whole game told in words, as an assistant reads it first. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData, MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { FolderDigest } from '../services/folder-digest.ts'
import { benchAt, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'

const PATIENT = { timeout: 30_000 }

const readJson = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
const addPebble = (game: GameProjectData) =>
  game.items?.push({ ...game.items[0], id: 'pebble', name: { en: 'Pebble' } })

/** The harvest with a pot in the kitchen that has a pebble in it. */
function copyWithPot(): string {
  const folder = harvestCopy()
  const game: GameProjectData = readJson(`${folder}/game-project.json`)
  addPebble(game)
  const components = [{ type: 'carriable', breaks: true, dropItemId: 'pebble', leaves: 'hole' }]
  game.entityLibrary?.push({ id: 'clay-pot', name: 'Clay pot', components })
  GLib.file_set_contents(`${folder}/game-project.json`, JSON.stringify(game))
  const kitchen: MapData = readJson(`${folder}/maps/kitchen.json`)
  const [{ layerId }] = kitchen.objectPlacements ?? []
  kitchen.objectPlacements?.push({ id: 'p-pot', defId: 'clay-pot', tileX: 6, tileY: 6, layerId })
  GLib.file_set_contents(`${folder}/maps/kitchen.json`, JSON.stringify(kitchen))
  return folder
}

/** The harvest with what somebody forgot in it. */
function unfinishedCopy(): string {
  const folder = harvestCopy()
  const path = `${folder}/game-project.json`
  const game: GameProjectData = readJson(path)
  const [flag] = game.flags ?? []
  game.flags?.push({ ...flag, id: 'nobody-cares', name: 'Nobody cares' })
  addPebble(game)
  game.maps.push({ ...game.maps[0], id: 'attic', name: 'Attic', path: './maps/attic.json' })
  GLib.file_set_contents(path, JSON.stringify(game))
  const attic = { ...readJson(`${folder}/maps/kitchen.json`), id: 'attic', objectPlacements: [] }
  GLib.file_set_contents(`${folder}/maps/attic.json`, JSON.stringify(attic))
  return folder
}

export default async () => {
  await on('Gjs', async () => {
    await describe('look_at_game', async () => {
      const folder = harvestCopy()
      const before = new FolderDigest().of(folder)
      const bench = await benchAt(folder)
      const look = async (input: unknown) => (await callTool(bench, 'look_at_game', input)).text
      const lineOf = (text: string, start: string) => text.split('\n').find((line) => line.startsWith(start)) ?? ''

      await it('puts the game on one page: where each map leads, and who is there', async () => {
        const text = await look({})
        const { maps }: GameProjectData = readJson(`${folder}/game-project.json`)
        expect(text.startsWith(`harvest (Runaway Harvest): ${maps.length} maps, `)).toBe(true)
        expect(text).toContain('The game begins on garden at 11,11. It ends with Granny at the feast at village 12,16.')
        const kitchen = lineOf(text, '- kitchen')
        expect(kitchen).toContain(`(Granny's kitchen), 12x9, leads to garden; music "Forest ambience" at 0.15; there: `)
        expect(kitchen).toContain('there: Mixing bowl, Oven, Shelf; ')
        expect(kitchen).toContain('at times: Granny; ')
        expect(text.match(/^- /gm)).toHaveLength(maps.length)
        expect(text).not.toContain('NOTHING LEADS THERE')
      })

      await it('tells of a map all that was put there, with where and when', async () => {
        const text = await look({ part: 'things', of: "granny's kitchen" })
        expect(text).toContain('\nFire in the oven, scenery: kitchen 1,2 2,2 1,3 2,3. Only while cake-begun')
        expect(text).toContain(
          '\ngranny, talks, seen with apron (body): kitchen 3,5. Only while cake-begun and not feast-on',
        )
        const whole = await look({ part: 'things' })
        expect(whole).toContain('\ngranny, talks, seen with apron (body): kitchen 3,5. ')
        expect(whole).not.toContain('Fire in the oven')
      })

      await it('tells who says something, and of one of them each row and when it is said', async () => {
        const all = await look({ part: 'talks' })
        expect(lineOf(all, 'Everywhere the same: ')).toContain('Granny (2) · ')
        // Three of them are called the same.
        expect(lineOf(all, 'Everywhere the same: ')).toContain('guard-pea-1 · guard-pea-2 · guard-pea-3')
        expect(lineOf(all, '- garden: ')).toContain(' · Carrot 13,8 (2) 14,8 (2) 16,8 (2) 17,8 (2) · ')
        expect(lineOf(all, 'Scenes: ')).toContain('A carrot is found')

        const owl = await look({ part: 'talks', of: 'Owl' })
        expect(owl.split('\n')[0]).toBe('What owl says and does, row by row:')
        expect(owl).toContain('\n0 {"when":')
        expect(await look({ part: 'talks', of: 'Carrot at garden 13,8' })).not.toBe(
          await look({ part: 'talks', of: 'Carrot' }),
        )
        expect(await look({ part: 'talks', of: 'A carrot is found' })).toContain(
          'The scene carrot-found (A carrot is found)',
        )
        expect(await look({ part: 'talks', of: 'Grany' })).toContain('called "Grany". There are: Granny, ')
        expect(await look({ part: 'talks', of: 'Grumpy pea' })).toContain(
          'Say which by its id, guard-pea-1, guard-pea-2, ',
        )
        // Two on one tile: the clock, and what one does behind it.
        const clocks = await look({ part: 'talks', of: 'Big clock at town-hall 5,3' })
        const [clock] = clocks.split('Say which by its id: ')[1].split(', ')
        expect(await look({ part: 'talks', of: clock })).toContain('says and does, row by row:')
      })

      await it('tells who makes something come true and who asks for it', async () => {
        const flag = await look({ part: 'flags', of: 'forest-gate-open' })
        expect(flag).toContain(': set by Forest gate in village. Asked by Beetle in the forest in forest; ')
        const candle = await look({ part: 'items', of: 'candle' })
        expect(candle).toContain('sold by Merchant at the stall in village. asked for by Forest gate in village.')
        const task = await look({ part: 'tasks', of: 'Find the big spoon' })
        expect(task).toContain(': shown while cake-begun. Done when has big-spoon.')
      })

      await it(
        'tells what is in a thing that breaks, by the item and by the thing',
        async () => {
          const pots = await benchAt(copyWithPot())
          const ask = async (input: unknown) => (await callTool(pots, 'look_at_game', input)).text
          expect(await ask({ part: 'items', of: 'pebble' })).toContain(': is in Clay pot in kitchen.')
          const there = await ask({ part: 'things', of: 'kitchen' })
          expect(there).toContain('\nclay-pot (Clay pot), ')
          expect(there).toContain(', breaks when thrown with pebble in it, leaves a hole where it stood: kitchen 6,6')
        },
        PATIENT,
      )

      await it('tells all somebody says, in every language, and who speaks before it', async () => {
        const lines = (await look({ part: 'words', of: 'Baker' })).split('\n')
        expect(lines.slice(1, 3)).toStrictEqual([
          'speaker: en "Baker" | de "Bäcker"',
          'text: en "My bread is ready! Look, there on the table. Careful, it is hot!" | de "Mein Brot ist fertig! Schau, da auf dem Tisch. Vorsicht, es ist heiß!"',
        ])
        expect(lines.filter((line) => line.startsWith('speaker'))).toHaveLength(1)
        expect(await look({ part: 'words' })).toContain('None is missing in any language.')
      })

      await it(
        'names what somebody forgot',
        async () => {
          const unfinished = await benchAt(unfinishedCopy())
          const ask = async (input: unknown) => (await callTool(unfinished, 'look_at_game', input)).text
          expect(lineOf(await ask({}), '- attic')).toContain(
            'leads to no other map; music "Forest ambience" at 0.15; NOTHING LEADS THERE; 0 others',
          )
          expect(await ask({ part: 'flags', of: 'nobody-cares' })).toContain('set by NOBODY. Asked by NOBODY.')
          expect(await ask({ part: 'items', of: 'pebble' })).toContain(': used NOWHERE.')
          expect(await ask({ part: 'words' })).toContain('\npebble, name: en "Pebble" | de IS MISSING\n')
        },
        PATIENT,
      )

      await it('refuses what the game does not have', async () => {
        expect(await look({ part: 'flags', of: 'cake' })).toContain('The game has no flag "cake". It has: cake-begun (')
        expect(await look({ part: 'people' })).toContain(
          'part has to be one of things, talks, flags, items, tasks, words',
        )
        expect(await look({ of: 'Baker' })).toContain('of needs a "part": one of ')
      })

      await it(
        'says the same whoever asks, and leaves the game as it is',
        async () => {
          const seeing = await callTool(await benchAt(folder, 'full'), 'look_at_game', {})
          expect(seeing).toStrictEqual({ text: await look({}), isRefused: false })
          expect(new FolderDigest().of(folder)).toBe(before)
        },
        PATIENT,
      )
    })
  })
}
