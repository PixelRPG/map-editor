import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_COMPONENT_SPECS } from '@pixelrpg/engine'

import { ENEMY_FIGURES, figureFor, spriteSetLabel, translateFigureNames } from './enemy-figures.ts'

export default async () => {
  await describe('the figure of a new enemy', async () => {
    await it('is another one for everything the engine knows an enemy to do', async () => {
      const field = BUILT_IN_COMPONENT_SPECS.hostile.fields.find((f) => f.key === 'behaviour')
      const known = field && 'options' in field ? (field.options ?? []).map((option) => String(option.value)) : []
      expect(new Set(known.map(figureFor)).size).toBe(ENEMY_FIGURES.length)
      expect(known.map(figureFor)).toStrictEqual(['corn', 'beetle', 'plum'])
      expect(figureFor('dance')).toBe(undefined)
    })

    await it('has a translated name, and nobody else has', async () => {
      const properties = { author: 'PixelRPG' }
      translateFigureNames((msgid) => `<${msgid}>`)
      try {
        expect(spriteSetLabel('corn', { name: 'Corn', properties })).toBe('<Corn>')
        // Drawn and named by a person, who cannot know our id.
        expect(spriteSetLabel('corn', { name: 'Corn' })).toBe('Corn')
        expect(spriteSetLabel('corn', { name: 'Beetle', properties })).toBe('Beetle')
        expect(spriteSetLabel('hero', { name: 'Corn', properties })).toBe('Corn')
        expect(spriteSetLabel('hero')).toBe('hero')
      } finally {
        translateFigureNames((msgid) => msgid)
      }
    })
  })
}
