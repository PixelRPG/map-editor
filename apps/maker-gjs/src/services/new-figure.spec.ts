import { describe, expect, it } from '@gjsify/unit'
import { isCharacterEntity, isPerson } from '@pixelrpg/engine'

import { figureKinds, heroLookLast, looksFor, newFigure } from './new-figure.ts'

const PICTURE = { spriteSetId: 'beetle', ids: [3] as const }
const ids = (looks: readonly { id: string }[]) => looks.map(({ id }) => id)
const named = (...names: string[]) => names.map((id) => ({ id }))

export default async () => {
  await describe('A new character', async () => {
    await it('is no hero first where the game has one', async () => {
      expect(figureKinds(false).map(({ kind }) => kind)).toStrictEqual(['hero', 'person', 'pet'])
      expect(figureKinds(true).map(({ kind }) => kind)).toStrictEqual(['person', 'pet', 'hero'])
      expect(figureKinds(true)[2].label).toBe('Another hero')
    })

    await it('does not look like the hero first, whoever it is', async () => {
      const sheets = heroLookLast(named('scientist', 'fox'), 'scientist')
      expect(ids(sheets)).toStrictEqual(['fox', 'scientist'])
      expect(heroLookLast(named('scientist'), null).length).toBe(1)
      const figures = named('plum', 'beetle')
      expect(ids(looksFor('pet', sheets, figures))).toStrictEqual(['beetle', 'plum', 'fox', 'scientist'])
      expect(ids(looksFor('pet', [], named('plum', 'beetle', 'people-child', 'owl')))).toStrictEqual([
        'beetle',
        'owl',
        'plum',
        'people-child',
      ])
      expect(ids(looksFor('hero', sheets, named('people-child')))).toStrictEqual(['fox', 'scientist', 'people-child'])
    })

    await it('is offered a look once when the game has it already', async () => {
      const looks = looksFor('person', named('people-granny', 'fox'), named('people-merchant', 'people-granny'))
      expect(ids(looks)).toStrictEqual(['people-merchant', 'people-granny', 'fox'])
    })

    await it('is a person who talks, or a pet whose one step is to come along', async () => {
      const [person, pet] = (['person', 'pet'] as const).map((kind) => newFigure(kind, kind, 'Rex', PICTURE))
      for (const figure of [person, pet]) {
        expect(isCharacterEntity(figure) && isPerson(figure)).toBe(true)
        expect(figure.components[0]).toStrictEqual({
          type: 'visual',
          spriteSetId: 'beetle',
          spriteId: 3,
          animationId: 'idle-down',
        })
      }
      const types = (figure: typeof person) => figure.components.map(({ type }) => type)
      expect(types(person).includes('dialogue')).toBe(true)
      expect(types(pet)).toStrictEqual(['visual', 'movement', 'npc-route', 'actions', 'trigger'])
      const actions = pet.components.find(({ type }) => type === 'actions')?.actions as { type: string }[]
      expect(actions.map(({ type }) => type)).toStrictEqual(['friend-join'])
    })
  })
}
