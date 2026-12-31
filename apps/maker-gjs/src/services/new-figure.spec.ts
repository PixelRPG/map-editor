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
      const sheets = heroLookLast(named('knight', 'fox'), 'knight')
      expect(ids(sheets)).toStrictEqual(['fox', 'knight'])
      expect(heroLookLast(named('knight'), null).length).toBe(1)
      const figures = named('plum', 'beetle')
      expect(ids(looksFor('pet', sheets, figures, 'knight'))).toStrictEqual(['beetle', 'plum', 'fox', 'knight'])
      expect(ids(looksFor('pet', [], named('plum', 'beetle', 'people-child', 'owl'), null))).toStrictEqual([
        'beetle',
        'owl',
        'plum',
        'people-child',
      ])
      expect(ids(looksFor('hero', sheets, named('people-child'), 'knight'))).toStrictEqual([
        'fox',
        'people-child',
        'knight',
      ])
    })

    await it('offers the look of the hero last, also when it is one that comes with the app', async () => {
      const [sheets, figures] = [named('people-child', 'fox'), named('people-merchant', 'people-child', 'people-mayor')]
      const last = ['people-merchant', 'people-mayor', 'fox', 'people-child']
      expect(ids(looksFor('person', sheets, figures, 'people-child'))).toStrictEqual(last)
      expect(ids(looksFor('hero', sheets, figures, 'people-child')).at(-1)).toBe('people-child')
    })

    await it('looks like an animal first only as a pet', async () => {
      const figures = named('people-merchant', 'owl', 'people-mayor')
      expect(ids(looksFor('pet', [], figures, null))).toStrictEqual(['owl', 'people-merchant', 'people-mayor'])
      expect(ids(looksFor('person', [], figures, null))).toStrictEqual(['people-merchant', 'owl', 'people-mayor'])
    })

    await it('is offered a look once when the game has it already', async () => {
      const looks = looksFor('person', named('people-granny', 'fox'), named('people-merchant', 'people-granny'), null)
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
      // New people look at whoever comes near. A game made before says nothing, and there nobody does.
      for (const { components } of [person, pet]) {
        expect(components.find(({ type }) => type === 'npc-route')?.looksUp).toBe(true)
      }
      const actions = pet.components.find(({ type }) => type === 'actions')?.actions as { type: string }[]
      expect(actions.map(({ type }) => type)).toStrictEqual(['friend-join'])
    })
  })
}
