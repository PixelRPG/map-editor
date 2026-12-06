import { describe, expect, it } from '@gjsify/unit'
import type { ItemDefinition } from '@pixelrpg/engine'
import { declaredItemName } from './run-toast-texts.ts'

const ITEMS: ItemDefinition[] = [{ id: 'potion', name: { en: 'Red potion', de: 'Roter Trank' }, kind: 'thing' }]

export default () => {
  describe('declaredItemName', () => {
    it('names a declared item in the run language', () => {
      expect(declaredItemName(ITEMS, 'potion', 'de', 'en')).toBe('Roter Trank')
      expect(declaredItemName(ITEMS, 'potion', 'fr', 'en')).toBe('Red potion')
    })
    it('is null for an undeclared id, so the toast falls back to the id', () => {
      expect(declaredItemName(ITEMS, 'ghost', 'en', 'en')).toBeNull()
      expect(declaredItemName(undefined, 'potion', 'en', 'en')).toBeNull()
    })
  })
}
