/** Whoever reads the lists of a game reads what is asked in the answer of an answer, too. */

import { describe, expect, it } from '@gjsify/unit'
import {
  type ActionData,
  type EntityDefinition,
  type GameProjectData,
  type MapData,
  type MapResource,
  textPlaces,
} from '@pixelrpg/engine'

import { ofItself } from './entity-copy.ts'
import { stepOf } from './link-row.ts'
import { neverHappens } from './never-happens.ts'
import { questionChoices } from './question-choices.ts'
import { atOnce, whyNoEnd } from './reach/can-be-finished.ts'
import { selfTeleports } from './self-teleports.ts'
import { tooFewKeys } from './too-few-keys.ts'

const DEPTH = 3
const names = Array.from({ length: DEPTH }, (_unused, i) => `q${i + 1}`)
/** A question, in its "Yes" the next one, and in the last "Yes" `steps`. */
const talk = (...steps: object[]): ActionData[] =>
  names.reduceRight<object[]>(
    (inner, id) => [
      {
        id,
        type: 'ask',
        prompt: `${id}?`,
        options: [
          { id: 'yes', label: `Yes to ${id}`, actions: inner },
          { id: 'no', label: 'No', actions: [] },
        ],
      },
    ],
    steps,
  ) as ActionData[]
const DEEPEST = names.map((action) => ({ action, body: 'yes' }))

const person = (id: string, actions: ActionData[], on = 'action-button', more: object[] = []): EntityDefinition =>
  ({ id, name: id, components: [{ type: 'trigger', on }, { type: 'actions', actions }, ...more] }) as EntityDefinition
const boat = { id: 'boat', type: 'show-text', text: 'Take the boat' }
const onMap = (...ids: string[]) =>
  [
    {
      id: 'm',
      name: 'Lake',
      objectPlacements: ids.map((defId, tileX) => ({ id: `${defId}${tileX}`, defId, layerId: 'l', tileX, tileY: 0 })),
    },
  ] as unknown as MapData[]
const game = (entityLibrary: EntityDefinition[], more: object = {}) =>
  ({ entityLibrary, maps: [{ id: 'm' }], ...more }) as unknown as GameProjectData

export default async () => {
  await describe('a question in the answer of an answer', async () => {
    await it('is a question one can ask about, by its words and its answers', async () => {
      const found = questionChoices(game([person('ann', talk(boat))]), [])
      expect(found.map(({ label, answers }) => [label, answers[0].label])).toStrictEqual(
        names.map((id) => [`${id}?`, `Yes to ${id}`]),
      )
    })

    await it('is found by its words, and so is what is said after it', async () => {
      const ann = person('ann', talk(boat))
      const placeOf = (words: string) => {
        const { path } = textPlaces(game([ann])).find(({ text }) => text === words) ?? {}
        return path && stepOf(ann, { kind: 'text', path, words: [words] })
      }
      expect(placeOf('q3?')).toStrictEqual({ path: DEEPEST.slice(0, 2), action: 'q3' })
      expect(placeOf('Yes to q3')).toStrictEqual({ path: DEEPEST.slice(0, 2), action: 'q3' })
      expect(placeOf('Take the boat')).toStrictEqual({ path: DEEPEST, action: 'boat' })
    })

    await it('is asked by the copy of whoever asks', async () => {
      const condition = { type: 'answered', askedBy: { kind: 'thing', id: 'ann' }, askId: 'q3', optionId: 'yes' }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      const again = { id: 'if', type: 'if', condition, then: [boat] }
      const copy = JSON.stringify(ofItself(person('ann', talk(again)), 'ann', 'ben'))
      expect([copy.includes('"id":"ben"'), copy.includes('"kind":"thing","id":"ann"')]).toStrictEqual([true, false])
    })

    await it('gives what somebody waits for, and may lead to the end', async () => {
      const why = (gift: object) => {
        const library = [
          { id: 'S', name: 'S', components: [{ type: 'spawn-point' }] },
          person('ann', talk(gift)),
          {
            ...person('gate', [], 'action-button', [{ type: 'collision' }]),
            states: [
              {
                id: 'open',
                when: { type: 'has-item', itemId: 'key' },
                components: [{ type: 'collision', blocking: false }],
              },
            ],
          },
          person('ben', talk({ id: 'end', type: 'end-game' })),
        ] as EntityDefinition[]
        const [map] = onMap('ann', 'S', 'gate', 'free', 'ben')
        const mapData = { ...map, columns: 5, rows: 1, layers: [{ id: 'l', visible: true, sprites: [] }] }
        const maps = [
          {
            mapData,
            tileMaps: () => [],
            getTileMapForLayer: () => undefined,
            getSpriteSetResource: () => undefined,
          } as unknown as MapResource,
        ]
        const project = game(library, { startup: { initialMapId: 'm' }, items: [{ id: 'key', name: 'Key' }] })
        return atOnce(whyNoEnd({ project, maps }))?.why ?? null
      }
      expect(why({ id: 'g', type: 'give-item', itemId: 'key' })).toBe(null)
      expect(why(boat)).not.toBe(null)
    })

    await it('is looked at for steps that never happen, and for the way to its own map', async () => {
      const door = { id: 'door', type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 }
      const [found] = neverHappens({
        project: game([person('ann', talk(door, boat))]),
        maps: onMap('ann'),
        characterIds: [],
      })
      expect(found.link?.row).toStrictEqual({ kind: 'step', place: { path: DEEPEST, action: 'boat' } })
      expect(selfTeleports(game([person('ann', talk(door), 'auto')]), onMap('ann'))[0]?.certain).toBe(false)
    })

    await it('uses up a key, with the way to where it is asked for', async () => {
      const condition = { type: 'has-item', itemId: 'key' }
      const opens = [
        { id: 'take', type: 'take-item', itemId: 'key' },
        { id: 'set', type: 'set-flag', flag: 'open', value: true },
      ]
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      const ask = { id: 'if', type: 'if', condition, then: opens }
      const gate = {
        ...person('gate', talk(ask), 'action-button', [{ type: 'collision' }]),
        states: [{ id: 's', when: { flag: 'open' }, components: [{ type: 'collision', blocking: false }] }],
      } as EntityDefinition
      const key = { id: 'key', name: 'key', components: [{ type: 'item', itemId: 'key' }] } as EntityDefinition
      const project = game([gate, key], {
        items: [{ id: 'key', name: 'Key' }],
        flags: [{ id: 'open', name: 'Open', kind: 'yes-no', scope: 'thing', initial: false }],
      })
      const [found] = tooFewKeys({ project, maps: onMap('key', 'gate', 'gate'), characterIds: [] })
      expect([found?.count, found?.gates.length]).toStrictEqual([1, 2])
      expect(found?.gates[0].link?.row).toStrictEqual({ kind: 'step', place: { path: DEEPEST, action: 'if' } })
    })
  })
}
