import { describe, expect, it } from '@gjsify/unit'
import { mapAskOf } from './map-ask.model.ts'

export default () => {
  describe('what the map waits for', () => {
    it('is a place, while a thing is ready and its tool is in the hand', () => {
      expect(mapAskOf({ tool: 'object', armedThing: 'Enemy', question: null })).toStrictEqual({
        kind: 'place',
        name: 'Enemy',
      })
      expect(mapAskOf({ tool: 'select', armedThing: 'Enemy', question: null })).toBe(null)
      expect(mapAskOf({ tool: 'object', armedThing: null, question: null })).toBe(null)
    })

    it('is where the hero arrives, whatever tool is in the hand', () => {
      expect(mapAskOf({ tool: 'object', armedThing: 'Enemy', question: 'arrival' })).toStrictEqual({ kind: 'arrival' })
    })
  })
}
