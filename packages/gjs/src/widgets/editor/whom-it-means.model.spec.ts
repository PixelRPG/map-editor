import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { ACTION_TYPES, type ActionData } from '@pixelrpg/engine'

import { type Meant, QUESTION_MEANS, STEP_MEANS, whomQuestionMeans, whomStepMeans } from './whom-it-means.model.ts'

const DOCUMENT = '../../docs/concepts/game-systems.md'
const HEADING = '### Whom a step or a condition means'

/** What the table in the document says, and what the editor makes of it. Words that are in neither list are red. */
const SAID: Readonly<Record<string, Meant>> = {
  'the starter': 'starter',
  'the starter first, then the others of the group': 'bags',
  'the starter; everybody who plays where nobody set the list off': 'starter-or-all',
  'the starter’s hero, where it says the player': 'walker',
  'everybody at this screen; over the starter’s hero, where it says the player': 'head',
  'the group, all bags together': 'bags',
  'the starter; outside a list whoever has the most': 'purse',
}
const AS_ONE_EXPECTS: ReadonlySet<string> = new Set([
  'everybody sees it, the turn reads on',
  'everybody sees it, the turn answers',
  'the starter; three at most for the group',
  'whoever it names, whoever they walk with; all = all of the group',
  'everybody',
  'the world, once for all',
  'everybody at this screen',
  'as the table below; what is in it keeps the starter',
  'keeps the starter',
  'the world',
  'the group: with anybody',
  'the group: anybody has',
  'the group',
  'the group: the last answer anybody gave',
  'everybody with a hero in the game now, also who sits out',
])

/** Every kind in the two tables with what stands beside it. */
function tables(): Map<string, string> {
  const [, after] = new TextDecoder().decode(readFileSync(DOCUMENT)).split(HEADING)
  const lines = after.split('\n### ')[0].split('\n')
  return new Map(
    lines.flatMap((line) => {
      const [, kinds, means] = /^\| (`.+`) \| (.+) \|$/.exec(line) ?? []
      return kinds ? kinds.split(', ').map((kind) => [kind.replaceAll('`', ''), means] as const) : []
    }),
  )
}

const step = (type: string, more: object = {}) => ({ id: 'a', type, ...more }) as unknown as ActionData

export default async () => {
  await describe('whom a step means', async () => {
    await it('is what the document says, for every step and every question', async () => {
      const said = tables()
      const means: Record<string, Meant | null> = { ...STEP_MEANS, ...QUESTION_MEANS }
      expect([...said.keys()].toSorted()).toStrictEqual(Object.keys(means).toSorted())
      for (const [kind, words] of said) {
        if (!(words in SAID) && !AS_ONE_EXPECTS.has(words)) throw new Error(`${kind}: nobody knows "${words}"`)
        expect(`${kind}: ${means[kind]}`).toBe(`${kind}: ${SAID[words] ?? null}`)
      }
    })

    await it('is not said in a game for one', async () => {
      for (const type of ACTION_TYPES) {
        const action = step(type, { target: 'player' })
        for (const startsByItself of [true, false]) {
          expect(whomStepMeans(action, { startsByItself })).toBe(null)
          expect(whomStepMeans(action, { players: 1, startsByItself })).toBe(null)
        }
      }
      expect(whomQuestionMeans('has-item')).toBe(null)
    })

    await it('is said of what one of them gets', async () => {
      expect(whomStepMeans(step('give-item'), { players: 2 })).toBe('starter')
      expect(whomStepMeans(step('heal'), { players: 2 })).toBe('starter')
      expect(whomStepMeans(step('take-item'), { players: 2 })).toBe('bags')
      expect(whomQuestionMeans('has-item', 2)).toBe('bags')
      expect([whomQuestionMeans('has-gold', 2), whomQuestionMeans('has-gold')]).toStrictEqual(['purse', null])
      expect(whomStepMeans(step('show-text'), { players: 2 })).toBe(null)
    })

    await it('is another one where a list begins by itself', async () => {
      const alone = { players: 2, startsByItself: true }
      expect(whomStepMeans(step('give-item'), alone)).toBe('first')
      expect(whomStepMeans(step('heal'), alone)).toBe('everybody')
      expect(whomStepMeans(step('move-route', { target: 'player' }), alone)).toBe('first-walks')
    })

    await it('is said of a walk only when a hero walks', async () => {
      const walk = (target: string) => whomStepMeans(step('move-route', { target }), { players: 2 })
      expect(walk('player')).toBe('starter-walks')
      expect([walk('this'), walk('placement')]).toStrictEqual([null, null])
    })

    await it('is said of a sign only when it is over a hero', async () => {
      const sign = (target: string, facts = {}) =>
        whomStepMeans(step('show-sign', { target }), { players: 2, ...facts })
      expect([sign('player'), sign('player', { startsByItself: true })]).toStrictEqual(['starter-head', 'first-head'])
      expect([sign('this'), sign('placement')]).toStrictEqual([null, null])
    })

    await it('is not said of a step of a newer version', async () => {
      expect(whomStepMeans(step('dance'), { players: 2 })).toBe(null)
    })
  })
}
