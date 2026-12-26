import { describe, expect, it } from '@gjsify/unit'

import { removedParts } from './removed-parts.ts'

const say = (id: string, text: string) => ({ id, type: 'show-text', text })
const thing = (...components: object[]) => ({ id: 'mia', name: 'Mia', components })
const talks = (...lines: string[]) => ({ type: 'dialogue', lines })
const does = (...actions: object[]) => ({ type: 'actions', actions })
const gone = (before: object, after: object) =>
  removedParts(before, after).map((part) => [part.path.join('/'), part.gone.length])

export default async () => {
  await describe('what was removed from a thing', async () => {
    await it('is a line, an action, an answer, a condition, a step or an ability', async () => {
      const [a, b] = [say('a', 'Hi'), say('b', 'Bye')]
      expect(gone(thing(talks('Hi', 'Bye')), thing(talks('Hi')))).toStrictEqual([['components/dialogue/lines', 1]])
      expect(gone(thing(talks('Hi')), thing(talks()))).toStrictEqual([['components/dialogue/lines', 1]])
      expect(gone(thing(does(a, b)), thing(does(b)))).toStrictEqual([['components/actions/actions', 1]])
      expect(gone(thing(talks('Hi'), does(a)), thing(does(a)))).toStrictEqual([['components', 1]])

      const ask = (...options: object[]) => thing(does({ id: 'q', type: 'ask', prompt: '?', options }))
      const [yes, no] = ['yes', 'no'].map((id) => ({ id, label: id, actions: [] }))
      expect(gone(ask(yes, no), ask(yes))).toStrictEqual([['components/actions/actions/q/options', 1]])

      const when = (...of: object[]) => thing({ type: 'presence', when: { type: 'all', of } })
      const [bell, coin] = ['bell', 'coin'].map((itemId) => ({ type: 'has-item', itemId }))
      expect(gone(when(bell, coin), when(bell))).toStrictEqual([['components/presence/when/of', 1]])

      const walk = (...steps: object[]) => thing(does({ id: 'w', type: 'move-route', steps }))
      const [up, wait] = [{ type: 'up' }, { type: 'wait', ms: 5 }]
      expect(gone(walk(up, wait, up), walk(up, wait))).toStrictEqual([['components/actions/actions/w/steps', 1]])
    })

    await it('is found in a branch that goes with its last action', async () => {
      const fork = (rest: object) => thing(does({ id: 'f', type: 'if', ...rest }))
      expect(gone(fork({ otherwise: [say('a', 'Hi')] }), fork({}))).toStrictEqual([
        ['components/actions/actions/f/otherwise', 1],
      ])
    })

    await it('is nothing where somebody wrote, added, moved or put it in another way', async () => {
      const [a, b] = [say('a', 'Hi'), say('b', 'Bye')]
      expect(gone(thing(talks('Hi')), thing(talks('Ho')))).toStrictEqual([])
      expect(gone(thing(talks('Hi')), thing(talks('Hi', 'Ho')))).toStrictEqual([])
      expect(gone(thing(does(a, b)), thing(does(b, a)))).toStrictEqual([])
      const fork = (...then: object[]) => ({ id: 'f', type: 'if', then })
      expect(gone(thing(does(a, fork())), thing(does(fork(a))))).toStrictEqual([])
      expect(gone(thing(talks('Hi')), thing(does(a)))).toStrictEqual([])
      const when = (condition: object) => thing({ type: 'presence', when: condition })
      const flag = { type: 'flag-is', flag: 'x' }
      expect(gone(when({ type: 'all', of: [flag, flag] }), when(flag))).toStrictEqual([])
    })

    await it('is nothing for a talk that was taken out, which says so itself', async () => {
      const block = (id: string, otherwise: object[]) => {
        const then = [say(`${id}-says`, id)]
        return { id, type: 'if', then, otherwise }
      }
      const first = say('a', 'Hi')
      expect(gone(thing(does(block('bell', [first]))), thing(does(first)))).toStrictEqual([])
      expect(gone(thing(does(block('bell', [first]))), thing(talks('Hi')))).toStrictEqual([])
      const two = thing(does(block('coin', [block('bell', [first])])))
      expect(gone(two, thing(does(block('coin', [first]))))).toStrictEqual([])
    })

    await it('is nothing for a line or an answer without a word in it', async () => {
      expect(gone(thing(talks('Hi', '')), thing(talks('Hi')))).toStrictEqual([])
      const ask = (...options: object[]) => thing(does({ id: 'q', type: 'ask', options }))
      const yes = { id: 'yes', label: 'Yes', actions: [] }
      expect(gone(ask(yes, { id: 'n', label: '', actions: [] }), ask(yes))).toStrictEqual([])
      expect(gone(ask(yes, { id: 'n', label: '', actions: [say('a', 'Hi')] }), ask(yes)).length).toBe(1)
    })

    await it('is the one thing that was picked for a field, when nothing else changed', async () => {
      const key = (rest: object) => thing({ type: 'item', qty: 1, ...rest })
      expect(gone(key({ itemId: 'key' }), key({}))).toStrictEqual([['components/item/itemId', 1]])
      const rings = (...sounds: string[]) =>
        thing(does(...sounds.map((sound, i) => ({ id: `s${i}`, type: 'play-sfx', sound }))))
      expect(gone(rings('bell', 'dog'), rings('bell', ''))).toStrictEqual([['components/actions/actions/s1/sound', 1]])
      const when = (itemId: string) => thing({ type: 'presence', when: { type: 'has-item', itemId } })
      expect(gone(when('key'), when(''))).toStrictEqual([['components/presence/when/itemId', 1]])
    })

    await it('is nothing where another one was picked, a text was emptied or a choice took its field along', async () => {
      const act = (rest: object) => thing(does({ id: 'a', ...rest }))
      expect(gone(act({ itemId: 'key' }), act({ itemId: 'coin' }))).toStrictEqual([])
      expect(gone(act({ text: 'Hi' }), act({ text: '' }))).toStrictEqual([])
      expect(gone(act({ target: 'person', entityId: 'mia' }), act({ target: 'all' }))).toStrictEqual([])
    })
  })
}
