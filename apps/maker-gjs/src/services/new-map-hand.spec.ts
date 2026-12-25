import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'
import { isBlankMap, toolForNewMap } from './new-map-hand.ts'

const layer = (sprites: unknown[] = []) => ({ id: 'l', name: 'L', visible: true, sprites })
const map = (parts: object) => ({ layers: [layer(), layer()], ...parts }) as unknown as MapData

export default async () => {
  await describe('the hand on a new map', async () => {
    await it('begins an empty map with the ground', async () => {
      expect(isBlankMap(map({}))).toBe(true)
      expect(toolForNewMap(true, 'object')).toBe('fill')
      expect(toolForNewMap(true, 'select')).toBe('fill')
    })

    await it('puts down the thing of the last map, and nothing else', async () => {
      expect(isBlankMap(map({ layers: [layer(), layer([{}])] }))).toBe(false)
      expect(isBlankMap(map({ objectPlacements: [{}] }))).toBe(false)
      expect(toolForNewMap(false, 'object')).toBe('pencil')
      expect(toolForNewMap(false, 'eraser')).toBe('eraser')
    })
  })
}
