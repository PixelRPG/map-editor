/** A whole game told in words, as an assistant reads it first. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { FolderDigest } from '../services/folder-digest.ts'
import { benchAt, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'

const PATIENT = { timeout: 30_000 }

/** The harvest with what somebody forgot in it. */
function unfinishedCopy(): string {
  const folder = harvestCopy()
  const path = `${folder}/game-project.json`
  const game = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1])) as GameProjectData
  const [flag] = game.flags ?? []
  const [item] = game.items ?? []
  game.flags?.push({ ...flag, id: 'nobody-cares', name: 'Nobody cares' })
  game.items?.push({ ...item, id: 'pebble', name: { en: 'Pebble' } })
  game.maps.push({ ...game.maps[0], id: 'attic', name: 'Attic', path: './maps/attic.json' })
  GLib.file_set_contents(path, JSON.stringify(game))
  const kitchen = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/kitchen.json`)[1]))
  GLib.file_set_contents(`${folder}/maps/attic.json`, JSON.stringify({ ...kitchen, id: 'attic', objectPlacements: [] }))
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
        expect(text.startsWith('harvest (Runaway Harvest): 9 maps, ')).toBe(true)
        expect(text).toContain('The game begins on garden.')
        const kitchen = lineOf(text, '- kitchen')
        expect(kitchen).toContain("(Granny's kitchen), 12x9, leads to garden; there: Mixing bowl, Oven, Shelf; ")
        expect(kitchen).toContain('at times: Granny; ')
        expect(text.match(/^- /gm)).toHaveLength(9)
        expect(text).not.toContain('NOTHING LEADS THERE')
      })

      await it('tells of a map all that was put there, with where and when', async () => {
        const text = await look({ part: 'things', of: "granny's kitchen" })
        expect(text).toContain('\nFire in the oven, scenery: kitchen 1,2 2,2 1,3 2,3. Only while cake-begun')
        expect(text).toContain('\ngranny, talks: kitchen 3,5. Only while cake-begun and not feast-on')
        const whole = await look({ part: 'things' })
        expect(whole).toContain('\ngranny, talks: kitchen 3,5. ')
        expect(whole).not.toContain('Fire in the oven')
      })

      await it('tells who makes something come true and who asks for it', async () => {
        const flag = await look({ part: 'flags', of: 'forest-gate-open' })
        expect(flag).toContain(': set by Forest gate in village. Asked by Beetle in the forest in forest; ')
        const candle = await look({ part: 'items', of: 'candle' })
        expect(candle).toContain('sold by Merchant at the stall in village. asked for by Forest gate in village.')
        const task = await look({ part: 'tasks', of: 'Find the big spoon' })
        expect(task).toContain(': shown while cake-begun. Done when has big-spoon.')
      })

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
          expect(lineOf(await ask({}), '- attic')).toContain('leads to no other map; NOTHING LEADS THERE; 0 others')
          expect(await ask({ part: 'flags', of: 'nobody-cares' })).toContain('set by NOBODY. Asked by NOBODY.')
          expect(await ask({ part: 'items', of: 'pebble' })).toContain(': used NOWHERE.')
          expect(await ask({ part: 'words' })).toContain('\npebble, name: en "Pebble" | de IS MISSING\n')
        },
        PATIENT,
      )

      await it('refuses what the game does not have', async () => {
        expect(await look({ part: 'flags', of: 'cake' })).toContain('The game has no flag "cake". It has: cake-begun (')
        expect(await look({ part: 'people' })).toContain('part has to be one of things, flags, items, tasks, words')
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
