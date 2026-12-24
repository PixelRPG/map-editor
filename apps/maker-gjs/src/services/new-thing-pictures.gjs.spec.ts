/**
 * The pictures the shipped catalogue gives a new thing, read off the real
 * sheets: a number that names an empty cell would be an invisible chest.
 * GJS only, so it runs from `test.display.mts`: GdkPixbuf has no node target.
 */

import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { offeredTemplates, templatesForView } from './entity-templates.ts'
import { parseStarterPacks } from './starter-packs.ts'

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
