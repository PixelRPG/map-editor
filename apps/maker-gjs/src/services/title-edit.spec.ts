import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, SpriteSetData, TitleConfig } from '@pixelrpg/engine'

import { editTitle, titleDrawings } from './title-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

function titleStore(title: TitleConfig | null) {
  const store = {
    data: {} as GameProjectData | null,
    title: () => title,
    setTitle(next: TitleConfig | null) {
      const kept = JSON.parse(JSON.stringify(next)) as TitleConfig | null
      if (JSON.stringify(kept) === JSON.stringify(title)) return false
      title = kept
      return true
    },
  }
  return store
}

const castle = { id: 'Castle', type: 'image', path: 'title/a.png' } as const

export default async () => {
  await describe('the title page', async () => {
    await it('goes back to what it was, and leaves what somebody else changed since', async () => {
      const store = titleStore({ image: castle })
      const offers: UndoOffer[] = []
      const report = (offer: UndoOffer) => offers.push(offer)
      editTitle(store, { image: null }, report)
      expect(store.title()).toStrictEqual({})
      const left = offers[0].left()
      store.setTitle({ skip: true })
      // The switch is not what this step changed, so its Undo still holds.
      expect(offers[0].left()).toBe(left)
      offers[0].undo()
      expect(store.title()).toStrictEqual({ skip: true, image: castle })
      editTitle(store, { skip: true }, report)
      expect(offers.length).toBe(1)
      store.data = null
      offers[0].undo()
      expect(store.title()).toStrictEqual({ skip: true, image: castle })
    })

    await it('offers the pictures somebody brought, not sheets and not tiny ones', async () => {
      const set = (id: string, sprites: number, side: number, path = `${id}.png`) =>
        ({
          id,
          name: id.toUpperCase(),
          sprites: Array(sprites).fill({}),
          spriteWidth: side,
          spriteHeight: side,
          image: { id, type: 'image', path },
        }) as unknown as SpriteSetData
      const sets = [
        set('dragon', 1, 200),
        set('tiles', 900, 200),
        set('key', 1, 16),
        set('web', 1, 200, 'https://a.b/c'),
      ]
      expect(titleDrawings([...sets, undefined])).toStrictEqual([
        { value: 'dragon', label: 'DRAGON', path: 'spritesets/dragon.png' },
      ])
    })
  })
}
