import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_COMPONENT_SPECS, NPC_BEHAVIORS } from '@pixelrpg/engine'

import { figureFor, spriteSetLabel, translateFigureNames } from './figures.ts'

export default async () => {
  await describe('the figure of a new person or enemy', async () => {
    await it('is another one for everything an enemy can do', async () => {
      const field = BUILT_IN_COMPONENT_SPECS.hostile.fields.find((f) => f.key === 'behaviour')
      const known = field && 'options' in field ? (field.options ?? []).map((option) => String(option.value)) : []
      expect(known.map((behaviour) => figureFor(behaviour))).toStrictEqual(['corn', 'beetle', 'plum'])
      expect(figureFor('dance')).toBe(undefined)
    })

    await it('is there for everything a person can do', async () => {
      const suggested = Object.fromEntries(NPC_BEHAVIORS.map((behaviour) => [behaviour, figureFor(behaviour)]))
      expect(suggested).toStrictEqual({
        still: 'people-merchant',
        wander: 'people-child',
        route: 'people-granny',
        follow: 'people-child',
      })
    })

    await it('is never the one the hero wears', async () => {
      const suggested = NPC_BEHAVIORS.map((behaviour) => figureFor(behaviour, 'people-child'))
      expect(suggested).toStrictEqual(['people-merchant', 'people-flute-boy', 'people-granny', 'people-flute-boy'])
      expect(figureFor('still', 'people-merchant')).toBe(undefined)
    })

    await it('has a translated name, and nobody else has', async () => {
      const properties = { author: 'PixelRPG' }
      translateFigureNames((msgid) => `<${msgid}>`)
      try {
        expect(spriteSetLabel('corn', { name: 'Corn', properties })).toBe('<Corn>')
        // Drawn and named by a person, who cannot know our id.
        expect(spriteSetLabel('corn', { name: 'Corn' })).toBe('Corn')
        expect(spriteSetLabel('corn', { name: 'Beetle', properties })).toBe('Beetle')
        expect(spriteSetLabel('people-granny', { name: 'Granny', properties })).toBe('<Granny>')
        expect(spriteSetLabel('hero', { name: 'Corn', properties })).toBe('Corn')
        expect(spriteSetLabel('hero')).toBe('hero')
        const kenney = { author: 'Kenney Vleugels for Kenney (www.kenney.nl)' }
        expect(spriteSetLabel('roguelike', { name: 'Roguelike', properties: kenney })).toBe('<Landscape>')
        expect(spriteSetLabel('roguelike', { name: 'My land', properties: kenney })).toBe('My land')
        expect(spriteSetLabel('roguelike', { name: 'Roguelike' })).toBe('Roguelike')
      } finally {
        translateFigureNames((msgid) => msgid)
      }
    })
  })
}
