/**
 * The pictures the shipped catalogue gives a new thing, read off the real
 * sheets: a number that names an empty cell would be an invisible chest.
 * GJS only, so it runs where there is a screen: GdkPixbuf has no node target.
 */

import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { offeredTemplates, templatesForView } from './entity-templates.ts'
import { SHIPPED_SHEET_IDS, spriteSetLabel, translateFigureNames } from './figures.ts'
import { coverOf, parseStarterPacks } from './starter-packs.ts'

const GAMES = '../../games'

function readJson(path: string) {
  return JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
}

function isEmptyCell(sheet: GdkPixbuf.Pixbuf, x: number, y: number, width: number, height: number): boolean {
  if (!sheet.get_has_alpha()) return false
  const pixels = sheet.get_pixels()
  for (let row = y; row < y + height; row++) {
    for (let col = x; col < x + width; col++) {
      if (pixels[row * sheet.get_rowstride() + col * 4 + 3] !== 0) return false
    }
  }
  return true
}

export default async () => {
  await on('Gjs', async () => {
    await describe('starter pack pictures', async () => {
      const packs = parseStarterPacks(readJson(`${GAMES}/starter-packs.json`))

      await it('cover every template with a picture that a new game is offered', async () => {
        const project = readJson(`${GAMES}/blank-starter/game-project.json`)
        const present = project.spriteSets.map((s: { id: string }) => s.id)
        const pictured = new Set(packs.filter((p) => present.includes(p.id)).flatMap((p) => Object.keys(p.pictures)))
        const bare = templatesForView(offeredTemplates(project), false)
          .filter((t) => t.components.some((c) => c.type === 'visual') && !pictured.has(t.id))
          .map((t) => t.id)
        expect(bare).toStrictEqual([])
        expect(pictured.has('enemy')).toBe(true)
      })

      await it('come from a sheet with ground, ready pieces and a name that is translated', async () => {
        translateFigureNames((msgid) => `<${msgid}>`)
        try {
          const shelf = packs.filter((pack) => !pack.figure && !pack.companion)
          expect(shelf.length).toBe(8)
          for (const pack of shelf) {
            const set = readJson(`${GAMES}/${pack.spriteSet}`)
            expect([pack.id, spriteSetLabel(pack.id, set)]).toStrictEqual([set.id, `<${pack.name}>`])
            // Things alone, to put on any ground.
            if (pack.id !== 'extras')
              expect([set.terrains.length > 0, typeof set.floorSpriteId]).toStrictEqual([true, 'number'])
            if (pack.id !== 'roguelike') expect(set.pieces.length).toBeGreaterThan(0)
            expect(coverOf(pack, set) !== undefined).toBe(true)
          }
        } finally {
          translateFigureNames((msgid) => msgid)
        }
      })

      await it('have an id that no picture of somebody is given', async () => {
        expect(packs.map(({ id }) => id).filter((id) => !SHIPPED_SHEET_IDS.includes(id))).toStrictEqual([])
      })

      await it('are all there are in the games that come along', async () => {
        const project = readJson(`${GAMES}/harvest/game-project.json`)
        const offered = new Set(packs.map(({ id }) => id))
        const sheets: string[] = project.spriteSets.map(({ id }: { id: string }) => id)
        expect(sheets.filter((id) => !offered.has(id))).toStrictEqual([])
      })

      await it('name cells of the sheet that are not empty', async () => {
        for (const pack of packs) {
          const path = `${GAMES}/${pack.spriteSet}`
          const set = readJson(path)
          const sheet = GdkPixbuf.Pixbuf.new_from_file(`${GLib.path_get_dirname(path)}/${set.image.path}`)
          // Of a figure every picture is shown, sooner or later.
          const all = pack.figure ? set.sprites.map((s: { id: number }) => s.id) : Object.values(pack.pictures).flat()
          for (const id of all) {
            const sprite = set.sprites.find((s: { id: number }) => s.id === id)
            expect(sprite !== undefined).toBe(true)
            const x = set.margin + sprite.col * (set.spriteWidth + set.spacing)
            const y = set.margin + sprite.row * (set.spriteHeight + set.spacing)
            expect(isEmptyCell(sheet, x, y, set.spriteWidth, set.spriteHeight)).toBe(false)
          }
        }
      })
    })
  })
}
