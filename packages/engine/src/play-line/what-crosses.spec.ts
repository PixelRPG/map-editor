import { describe, expect, it } from '@gjsify/unit'
import { Component } from 'excalibur'
import * as components from '../components/index.ts'
import { EngineEvent } from '../types/index.ts'
import { WATER_ENDS } from '../services/into-water.ts'
import { STATE } from './how-state-crosses.ts'
import { crosses, EVENTS, type Said, saidIn } from './what-crosses.ts'

/** One of every event that crosses, with everything in it that may be. */
const SAID: readonly Said[] = [
  [EngineEvent.SHOW_TEXT_REQUESTED, { text: { en: 'Hello', de: 'Hallo' }, speaker: 'Ann' }],
  [EngineEvent.DIALOGUE_CLOSED, {}],
  [
    EngineEvent.ASK_REQUESTED,
    { prompt: 'Sure?', speaker: { en: 'Ann' }, options: [{ id: 'yes', label: 'Yes' }], cancelId: 'yes' },
  ],
  [EngineEvent.ASK_ANSWERED, { optionId: 'yes' }],
  [EngineEvent.GAME_OVER, {}],
  [EngineEvent.ENDING_REACHED, { text: 'The end' }],
  [EngineEvent.ITEM_PICKED_UP, { itemId: 'gem', qty: 2, pickupSound: 'ding', playerId: 'player-2' }],
  [EngineEvent.PLAY_SFX_REQUESTED, { sound: 'ding' }],
  [
    EngineEvent.SIGN_REQUESTED,
    { who: { playerId: 'player-2' }, sign: 'own', picture: { spriteSetId: 'signs', spriteId: 2 } },
  ],
  [EngineEvent.ATTACK_SWUNG, { playerId: 'player-2', sound: 'swish' }],
  [EngineEvent.THING_THROWN, { playerId: 'player-2', placementId: 'stone', steps: 3 }],
  [EngineEvent.THING_THROWN, { playerId: 'player-2', placementId: 'stone', steps: 2, aim: { tileX: 4, tileY: 5 } }],
  ...WATER_ENDS.map(
    (into) =>
      [
        EngineEvent.THING_THROWN,
        { playerId: 'player-2', placementId: 'stone', steps: 2, aim: { tileX: 4, tileY: 5 }, into },
      ] as const,
  ),
  [
    EngineEvent.THING_HIT,
    { playerId: 'player-2', placementId: 'stone', target: { placementId: 'wolf' }, hit: 'stars' },
  ],
  [EngineEvent.THING_BROKE, { placementId: 'pot' }],
  [EngineEvent.DAMAGE_DEALT, { target: { placementId: 'wolf' }, amount: 1, source: { playerId: 'player-2' } }],
  [EngineEvent.INVENTORY_CHANGED, { playerId: 'player-2', itemId: 'gem', qty: 2, total: 5, handed: 'back' }],
  [
    EngineEvent.THINGS_CHANGED_HANDS,
    { way: 'back', number: 2, gold: 3, items: [{ itemId: 'gem', qty: 2 }], isLess: true },
  ],
  [EngineEvent.THINGS_CHANGED_HANDS, { way: 'over', number: 3, name: 'Ida', to: 1, gold: 0, items: [] }],
  [EngineEvent.GOLD_CHANGED, { playerId: 'player-2', amount: -3, total: 0 }],
  [EngineEvent.EQUIPMENT_CHANGED, { playerId: 'player-2', slot: 'hand', itemId: null, auto: true }],
  [EngineEvent.MUSIC_CHANGE_REQUESTED, { music: 'map' }],
  [EngineEvent.MOOD_CHANGE_REQUESTED, { mood: 'map' }],
]

/** Whatever is in one of the two and not in the other. */
function apart(there: readonly string[], listed: readonly string[], list: string): string[] {
  return [
    ...there.filter((name) => !listed.includes(name)).map((name) => `${name} has no answer in ${list}`),
    ...listed.filter((name) => !there.includes(name)).map((name) => `${name} is in ${list} and nowhere else`),
  ]
}

export default async () => {
  await describe('what crosses the line', async () => {
    await it('is decided for every event', async () => {
      expect(apart(Object.values(EngineEvent), Object.keys(EVENTS), 'EVENTS')).toStrictEqual([])
    })

    await it('is decided for every component', async () => {
      const there = Object.entries(components)
        .filter(([, value]) => typeof value === 'function' && value.prototype instanceof Component)
        .map(([name]) => name)
      expect(there.length).toBeGreaterThan(50)
      expect(apart(there, Object.keys(STATE), 'STATE')).toStrictEqual([])
    })

    await it('always has a reason', async () => {
      const silent = [
        ...Object.entries(EVENTS).map(([name, answer]) => [name, answer.crosses ? answer.there : answer.because]),
        ...Object.entries(STATE).map(([name, { because }]) => [name, because]),
      ].filter(([, why]) => why.trim() === '')
      expect(silent).toStrictEqual([])
    })

    await it('is a text, but not the box of a question, which the question opens itself', async () => {
      expect(crosses(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' })).toBe(true)
      expect(crosses(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Sure?', hold: true })).toBe(false)
      expect(crosses(EngineEvent.ASK_REQUESTED, { prompt: 'Sure?', options: [] })).toBe(true)
      expect(crosses(EngineEvent.POINTER_TAP, { screenPos: { x: 0, y: 0 } })).toBe(false)
    })

    await it('comes out as it went in, without what does not belong there', async () => {
      const crossing = Object.entries(EVENTS).filter(([, answer]) => answer.crosses)
      expect(
        apart(
          SAID.map(([type]) => type),
          crossing.map(([type]) => type),
          'SAID',
        ),
      ).toStrictEqual([])
      const over = (said: unknown) => saidIn(JSON.parse(JSON.stringify(said)))
      expect(SAID.map(over)).toStrictEqual(SAID)
      // The id of a running engine is one of those: it would name somebody else here.
      expect(SAID.map(([type, event]) => over([type, { ...event, entityId: 7, more: {} }]))).toStrictEqual(SAID)
    })

    await it('has the number of a text and a question, for the reply to it', async () => {
      const over = (type: string, event: object) =>
        (saidIn([type, event])?.[1] as { number?: number } | undefined)?.number
      for (const [type, event] of [
        [EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' }],
        [EngineEvent.ASK_REQUESTED, { prompt: 'Sure?', options: [{ id: 'yes', label: 'Yes' }] }],
      ] as const) {
        expect(over(type, { ...event, number: 7 })).toBe(7)
        expect([-1, 1.5, '7'].map((number) => over(type, { ...event, number }))).toStrictEqual(Array(3).fill(undefined))
      }
    })

    await it('is refused where it makes no sense, and an event that stays is none', async () => {
      const junk = [null, 1, {}, [], ['x'], ['toString', {}], [EngineEvent.TRIGGER_FIRED, { entityId: 1, by: 'touch' }]]
      expect(junk.map(saidIn).filter(Boolean)).toStrictEqual([])
      const wrong: string[] = []
      for (const [type, event] of SAID) {
        for (const key of Object.keys(event)) {
          for (const value of [7e300, [], { a: 1 }, '']) {
            const read = saidIn([type, { ...event, [key]: value }])
            // An empty text is one, and an amount is any number; anything else has to be as it was, or gone.
            const now = (read?.[1] as Record<string, unknown> | undefined)?.[key]
            if (read && now === value && value !== '') wrong.push(`${type}.${key} = ${JSON.stringify(value)}`)
          }
        }
      }
      expect(wrong).toStrictEqual([])
    })
  })
}
