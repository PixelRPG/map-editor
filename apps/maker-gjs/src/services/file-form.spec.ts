import { describe, expect, it } from '@gjsify/unit'

import { inTheFormOf, inTheFormOfAnother } from './file-form.ts'

const MAP = `{
  "id": "yard",
  "layers": [
    {
      "id": "ground",
      "sprites": [
        { "x": 0, "y": 0, "spriteId": 1 },
        { "x": 1, "y": 0, "spriteId": 2 },
        { "x": 0, "y": 0, "spriteId": 3 }
      ]
    }
  ],
  "texts": [
    { "id": "hello", "text": { "en": "Hello", "de": "Hallo" } },
    {
      "id": "bye",
      "text": { "en": "Goodbye, and come back when the sun is up again", "de": "Auf Wiedersehen, und komm wieder" }
    }
  ],
  "size": [1, 2],
  "empty": []
}
`

interface Yard {
  layers: { id: string; sprites: object[] }[]
  texts: { id: string; text: Record<string, string> }[]
  [more: string]: unknown
}

/** The file after `change`, which the app would write with every value on a line of its own. */
function changed(change: (yard: Yard) => void, before = MAP): string {
  const yard = JSON.parse(before) as Yard
  change(yard)
  return inTheFormOf(before, JSON.stringify(yard, null, 2))
}

export default async () => {
  await describe('inTheFormOf: a file written as it was', async () => {
    await it('is the very same text when nothing changed', () => {
      expect(changed(() => {})).toBe(MAP)
    })

    await it('changes the line of what changed, and nothing else', () => {
      const text = changed(({ texts }) => {
        texts[0].text.en = 'Hi'
      })
      expect(text).toBe(MAP.replace('"Hello"', '"Hi"'))
    })

    await it('writes something new as its neighbours are written', () => {
      const text = changed(({ layers, texts }) => {
        layers[0].sprites.push({ x: 5, y: 5, spriteId: 4 })
        texts.push({ id: 'new', text: { en: 'New', de: 'Neu' } })
      })
      expect(text).toContain('"spriteId": 3 },\n        { "x": 5, "y": 5, "spriteId": 4 }\n      ]')
      expect(text).toContain('    },\n    { "id": "new", "text": { "en": "New", "de": "Neu" } }\n  ],')
    })

    await it('breaks a line that gets too long', () => {
      const long = 'a long way to go '.repeat(6)
      const text = changed(({ texts }) => {
        texts[0].text.en = long
      })
      expect(text).toContain(
        `{\n      "id": "hello",\n      "text": {\n        "en": "${long}",\n        "de": "Hallo"\n`,
      )
      expect(text.split('\n').filter((line) => line.length > 130)).toStrictEqual([])
    })

    await it('takes out what is gone, with its line', () => {
      const text = changed(({ layers }) => layers[0].sprites.splice(1, 1))
      expect(text).toBe(MAP.replace('        { "x": 1, "y": 0, "spriteId": 2 },\n', ''))
    })

    await it('keeps the order of the tiles, but what lies above what on one place is as it is now', () => {
      const text = changed(({ layers: [ground] }) => {
        const [below, beside, above] = ground.sprites
        ground.sprites = [below, above, { spriteId: 2, ...beside }]
      })
      expect(text).toBe(MAP)
      const turned = changed(({ layers: [ground] }) => {
        ground.sprites = [ground.sprites[2], ground.sprites[0], ground.sprites[1]]
      })
      const ids = (JSON.parse(turned) as { layers: { sprites: { spriteId: number }[] }[] }).layers[0].sprites
      expect(ids.map(({ spriteId }) => spriteId)).toStrictEqual([3, 2, 1])
    })

    await it('says what the new text says, whatever changed', () => {
      const changes: ((yard: Yard) => void)[] = [
        (yard) => Object.assign(yard, { size: { wide: 1 }, empty: [{ a: [] }, [], {}, null] }),
        (yard) => Object.assign(yard, { layers: [], more: 'a "quoted" } word\\', texts: null }),
        (yard) => yard.texts.reverse(),
        (yard) => yard.texts.push(yard.texts[0], yard.texts[0]),
        (yard) => yard.layers.unshift({ id: 'ground', sprites: [] }),
      ]
      for (const change of changes) {
        const yard = JSON.parse(MAP) as Yard
        change(yard)
        expect(JSON.stringify(JSON.parse(changed(change)))).toBe(JSON.stringify(yard))
      }
    })

    await it('writes a new file as another one is written, in its own order', () => {
      const tiles = [
        { spriteId: 1, x: 4, y: 0 },
        { spriteId: 2, x: 0, y: 0 },
      ]
      const text = inTheFormOfAnother(MAP, JSON.stringify({ id: 'shed', layers: [{ id: 'ground', sprites: tiles }] }))
      expect(text).toBe(`{
  "id": "shed",
  "layers": [
    {
      "id": "ground",
      "sprites": [
        { "spriteId": 1, "x": 4, "y": 0 },
        { "spriteId": 2, "x": 0, "y": 0 }
      ]
    }
  ]
}
`)
    })

    await it('leaves the plain form plain, and takes the new text where the old one is no JSON', () => {
      const plain = JSON.stringify(JSON.parse(MAP), null, 2)
      const wanted = JSON.parse(MAP) as Yard
      wanted.layers[0].sprites.push({ x: 7, y: 7, spriteId: 7 })
      wanted.size = [1, 2, 3]
      const after = JSON.stringify(wanted, null, 2)
      expect(inTheFormOf(plain, after)).toBe(after)
      expect(inTheFormOf('{ "half', after)).toBe(after)
    })
  })
}
