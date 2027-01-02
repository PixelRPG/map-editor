import { describe, expect, it } from '@gjsify/unit'
import { mapAskOf } from './map-ask.model.ts'

export default async () => {
  await describe('what the map waits for', async () => {
    await it('is a place, while a thing is ready and its tool is in the hand', async () => {
      expect(mapAskOf({ tool: 'object', armedThing: 'Enemy', question: null, isMarked: false })).toStrictEqual({
        kind: 'place',
        name: 'Enemy',
      })
      expect(mapAskOf({ tool: 'select', armedThing: 'Enemy', question: null, isMarked: false })).toBe(null)
      expect(mapAskOf({ tool: 'object', armedThing: null, question: null, isMarked: false })).toBe(null)
    })

    await it('is where the hero arrives, whatever tool is in the hand', async () => {
      expect(mapAskOf({ tool: 'object', armedThing: 'Enemy', question: 'arrival', isMarked: true })).toStrictEqual({
        kind: 'arrival',
      })
    })

    await it('is nothing for a house with a frame, which is what is selected then', async () => {
      const marked = mapAskOf({ tool: 'select', armedThing: null, question: null, isMarked: true })
      expect(marked).toStrictEqual({ kind: 'marked' })
    })
  })
}
