import { describe, expect, it } from '@gjsify/unit'
import { Color } from 'excalibur'
import { NameTagGraphic } from './name-tag-graphic.ts'
import { firstThatFits, inkOn, NAME_TAG_HEIGHT, placeNameTag, rasterNameTag, shortenName } from './name-tag.ts'
import { loadPixelFont } from './pixel-font.ts'

const width = (text: string) => [...text].length * 6

export default async () => {
  await describe('name tag', async () => {
    await it('keeps a short name and cuts a long one to the room', async () => {
      expect(shortenName('Ana', width, 60)).toBe('Ana')
      expect(shortenName('Maximilian the Great', width, 60)).toBe('Maximilia…')
      expect(shortenName('Anna Lena', width, 36)).toBe('Anna…')
    })

    await it('never measures more of a name than a tag could hold', async () => {
      let longest = 0
      const measured = (text: string) => {
        longest = Math.max(longest, text.length)
        return width(text)
      }
      expect(shortenName('x'.repeat(100_000), measured, 60)).toBe('xxxxxxxxx…')
      expect(firstThatFits(['x'.repeat(100_000), 'y'.repeat(90_000)], measured, 60)).toBe('yyyyyyyyy…')
      expect(longest <= 65).toBe(true)
    })

    await it('takes the first of several that fits', async () => {
      expect(firstThatFits(['Makes room: Tree, Well', 'Makes room: Tree', 'Tree'], width, 100)).toBe('Makes room: Tree')
    })

    await it('takes the ink that reads on the colour', async () => {
      expect(inkOn(Color.fromHex('#9141ac'))).toBe('#ffffff')
      expect(inkOn(Color.fromHex('#f6d32d'))).toBe('#000000')
    })

    const area = { left: 0, top: 0, right: 200, bottom: 100 }
    const size = { width: 50, height: 20 }

    await it('stands up and to the right, and turns at an edge', async () => {
      expect(placeNameTag({ x: 100, y: 50 }, size, area, 1)).toStrictEqual({ x: 105, y: 25 })
      expect(placeNameTag({ x: 190, y: 4 }, size, area, 1)).toStrictEqual({ x: 135, y: 9 })
    })

    await it('leaves the tag of a cursor out of view where it is', async () => {
      expect(placeNameTag({ x: 300, y: 50 }, size, area, 1)).toStrictEqual({ x: 305, y: 25 })
    })

    await it('draws the whole letters in screen pixels', async () => {
      if (typeof document === 'undefined') return
      await loadPixelFont()
      const colour = Color.fromHex('#9141ac')
      const k = 2
      const tag = rasterNameTag('HÄg', colour, k) as HTMLCanvasElement
      expect(tag.height).toBe(NAME_TAG_HEIGHT * k)
      const { data } = (tag.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, tag.width, tag.height)
      // Rows of the plate, inside its rim, that hold letter ink.
      let inked = 0
      for (let y = k; y < tag.height - k; y++) {
        for (let x = k; x < tag.width - k; x++) {
          if (data[(y * tag.width + x) * 4 + 1] > 200) {
            inked++
            break
          }
        }
      }
      // From the dots on the Ä to the tail of the g.
      expect(inked >= 10 * k).toBe(true)
    })

    await it('keeps its pictures until the name or colour changes', async () => {
      if (typeof document === 'undefined') return
      await loadPixelFont()
      const engine = {} as unknown as ConstructorParameters<typeof NameTagGraphic>[0]
      const graphic = new NameTagGraphic(engine, 'Ana', Color.fromHex('#9141ac'))
      const first = graphic.pictures(1)
      graphic.setPeer('Ana', Color.fromHex('#9141ac'))
      expect(graphic.pictures(1).tag === first.tag).toBe(true)
      expect(graphic.pictures(1).dot === first.dot).toBe(true)
      graphic.setPeer('Bo', Color.fromHex('#9141ac'))
      expect(graphic.pictures(1).tag === first.tag).toBe(false)
    })
  })
}
