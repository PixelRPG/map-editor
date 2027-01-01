/** Rows and cards that were thrown away must be free to go. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('discard', async () => {
    const probe = isGjs ? await import('./discard.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('frees the cards of a gallery that is filled anew', async () => {
      expect(await probe.cardsAlive()).toBe(0)
    })

    await it('frees the pictures of the ground brushes', async () => {
      expect(await probe.brushPicturesAlive()).toBe(0)
    })

    await it('frees the rows of the animation table', async () => {
      expect(await probe.animationRowsAlive()).toBe(0)
    })

    await it('frees the rows of the layer list', async () => {
      expect(await probe.layerRowsAlive()).toBe(0)
    })

    await it('frees the cards of the world', async () => {
      expect(await probe.mapCardsAlive()).toBe(0)
    })

    await it('frees a text row', async () => {
      expect(await probe.textRowsAlive()).toBe(0)
    })

    await it('frees a number row', async () => {
      expect(await probe.numberRowsAlive()).toBe(0)
    })

    await it('frees a closed import dialog with its picture', async () => {
      expect(await probe.importDialogsAlive()).toBe(0)
    })

    await it('frees a closed picture sheet', async () => {
      expect(await probe.pictureSheetsAlive()).toBe(0)
    })

    await it('frees a picture sheet that is closed before it was drawn', async () => {
      expect(await probe.pictureSheetsAlive({ atOnce: true })).toBe(0)
    })

    await it('frees a closed drawing page, however it is laid out', async () => {
      expect(await probe.drawingPagesAlive()).toBe(0)
      expect(await probe.drawingPagesAlive([1280, 900])).toBe(0)
    })

    await it('frees the rows of a bag once the run is over', async () => {
      expect(await probe.memoryRowsAlive()).toBe(0)
    })

    await it('stores the words of a text row whose dialog closes', async () => {
      expect(await probe.wordsStoredOnClose()).toStrictEqual(['Grace'])
    })

    await it('stores the words a text row still holds', async () => {
      expect(probe.wordsStoredOnDiscard()).toStrictEqual(['Grace'])
    })
  })
}
