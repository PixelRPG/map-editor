import {
  type ActionData,
  BLOCK_MAX_DEPTH,
  blockBodies,
  type LocalizedText,
  nameText,
  sameJsonValue,
} from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { ownLists } from '../../services/own-lists.ts'
import { Refusal } from '../tool.ts'
import { Draft } from './draft.ts'
import { harvestFacts } from './harvest.fixture.ts'
import { Names } from './names.ts'
import { withStepIds } from './step-ids.ts'
import { stepsFrom } from './talk.ts'
import { readPlacedRows, readRows, withRowsChanged, writeRows } from './talk-rows.ts'

const facts = harvestFacts()
const namesNow = () => new Names(new Draft(facts))

interface OwnedList {
  readonly owner: string
  readonly speaker?: LocalizedText
  readonly list: readonly ActionData[]
}

/** Every list of steps in the harvest: of the library, of its states, of the maps, of items and scenes. */
function everyList(names: Names): OwnedList[] {
  return [...ownLists({ project: facts.data, maps: facts.maps, characterIds: [] })].flatMap(({ place, lists }) => {
    const person = facts.data.entityLibrary?.find(({ id }) => id === place.owner.id)
    const speaker = person && nameText(person, names.draft.languages)
    return lists.map((list) => ({ owner: `${place.mapId ?? 'library'} ${place.owner.id}`, speaker, list }))
  })
}

const read = (rows: unknown, before: readonly ActionData[] = [], names = namesNow()) =>
  withStepIds(readRows(rows, 'talk', { names, speaker: 'Baker' }), before)

/** What a refused talk is told, line by line. */
function refused(rows: unknown): string[] {
  try {
    read(rows)
    return []
  } catch (error) {
    if (error instanceof Refusal) return error.message.split('\n')
    throw error
  }
}

const say = (text: string) => ({ say: text })
/** How many questions stand in each other. */
const depthOf = (list: readonly ActionData[]): number =>
  Math.max(0, ...list.flatMap((step) => blockBodies(step).map((body) => 1 + depthOf(body))))
const typesOf = (list: readonly ActionData[]) => list.map(({ type }) => type)

export default async () => {
  await describe('Talks as rows', async () => {
    const names = namesNow()
    const lists = everyList(names)

    await it('say every list of the harvest, and are read back as the same steps with the same ids', async () => {
      expect(lists.length).toBeGreaterThan(150)
      const changed = lists.filter(({ list, speaker }) => {
        // As a model gets and sends them: text, and nothing else.
        const rows = JSON.parse(JSON.stringify(writeRows(list, { names, speaker })))
        const again = withStepIds(readRows(rows, 'talk', { names, speaker }), list)
        return !sameJsonValue(again, list)
      })
      expect(changed.map(({ owner }) => owner)).toStrictEqual([])
      expect(names.draft.notes).toStrictEqual([])
      expect(names.draft.data.flags?.length).toBe(facts.data.flags?.length)
    })

    await it("need the engine's own steps only where there is no word yet", async () => {
      const raw = JSON.stringify(lists.map(({ list, speaker }) => writeRows(list, { names, speaker })))
      const types = [...raw.matchAll(/"step":\{"type":"([^"]+)"/g)].map(([, type]) => type)
      expect([...new Set(types)].sort()).toStrictEqual([
        'camera-look-at',
        'equip',
        'friend-join',
        // A shelf whose item nobody has picked yet.
        'give-item',
        'leave-trace',
        'move-route',
        'open-bag',
        'show-sign',
        'unequip',
      ])
    })

    await it('do what one row says in the order it is written', async () => {
      const [first, second] = read([
        { when: { has: 'flour' }, say: ['Flour!', 'Here.'], take: 'flour', give: { sugar: 2 } },
        say('No'),
      ])
      expect(second).toBeUndefined()
      expect(first.type === 'if' && typesOf(first.then)).toStrictEqual([
        'show-text',
        'show-text',
        'take-item',
        'give-item',
      ])
      expect(first.type === 'if' && first.otherwise?.map((step) => 'text' in step && step.text)).toStrictEqual(['No'])
    })

    await it('change what one hears and how light it is, and send a friend home', async () => {
      const steps = read([
        {
          do: [
            { say: 'The light is on!', mood: 'clear', music: false },
            { mood: 'map', music: 'map', goes_home: true },
          ],
        },
      ])
      const changes = steps.filter(({ type }) => type !== 'show-text').map(({ id: _, ...step }) => step)
      expect(JSON.stringify(changes)).toContain('{"type":"change-music","to":"silence"}')
      expect(JSON.stringify(changes)).toContain('{"type":"friend-leave"}')
      expect(refused([{ mood: 'dark' }])[0]).toContain('expected one of clear, evening, night, cave, fog, map')
    })

    await it('take words in several languages for words, wherever a row could be', async () => {
      const [hi, yes, no] = [
        { en: 'Hi', de: 'Hallo' },
        { en: 'Yes', de: 'Ja' },
        { en: 'No', de: 'Nein' },
      ]
      const textsOf = (list: readonly ActionData[] = []) => list.map((step) => 'text' in step && step.text)
      expect(textsOf(read(hi))).toStrictEqual([hi])
      expect(textsOf(read([hi, yes]))).toStrictEqual([hi, yes])
      expect(textsOf(read([hi, 'Bye']))).toStrictEqual(textsOf(read({ say: [hi, 'Bye'] })))
      const [first] = read([{ when: { has: 'flour' }, say: 'Flour!' }, hi])
      expect(first.type === 'if' && textsOf(first.otherwise)).toStrictEqual([hi])
      const [asked] = read({ ask: hi, answers: [yes, no] })
      expect(asked.type === 'ask' && asked.options.map(({ label }) => label)).toStrictEqual([yes, no])
      const [block] = read({ repeat: 2, do: [hi, yes] })
      expect(block.type === 'repeat' && textsOf(block.actions)).toStrictEqual([hi, yes])
      expect(refused({ en: 'Hi', fr: 'Salut' })).toStrictEqual([
        'talk.say: the game is not in "fr". Its languages: en, de',
      ])
      expect(refused({ en: 'Hi', give: 'flour' })[0]).toContain('There is no "talk.en"')
    })

    await it('are not limited to as many questions as fit in each other', async () => {
      const rows = Array.from({ length: BLOCK_MAX_DEPTH + 4 }, (_, i) => ({ when: { gold: i + 1 }, say: `Row ${i}` }))
      const steps = read([...rows, say('Poor!')])
      expect(depthOf(steps)).toBe(1)
      const names = namesNow()
      const again = writeRows(steps, { names, speaker: 'Baker' })
      expect(again).toStrictEqual([...rows.map((row) => ({ ...row, stop: true })), say('Poor!')])
    })

    await it('make a memory by naming it, and say when it is nearly one there is', async () => {
      const names = namesNow()
      read(
        [
          { when: 'The apron is given', say: 'Yes' },
          { say: 'No', set: 'the apron is given', count: 'loaves' },
        ],
        [],
        names,
      )
      const made = names.draft.data.flags?.slice(facts.data.flags?.length)
      expect(made?.map(({ name, kind }) => `${name}: ${kind}`)).toStrictEqual([
        'The apron is given: yes-no',
        'loaves: number',
      ])
      read(say('Hm'), [], names)
      const near = facts.data.flags?.[0].name ?? ''
      read({ say: 'Hm', set: `${near}s` }, [], names)
      expect(names.draft.notes).toStrictEqual([
        `"${near}s" is new, and the game remembers "${near}" already. Is it the same?`,
      ])
    })

    await it('name each fault with its place and with what there is instead', async () => {
      const wrong = [
        { when: { has: 'flouer' }, say: 'Hm', take: 'cokie' },
        { when: { count: 'apples' }, say: 'Hm' },
        { say: 'Hm', tkae: 'flour' },
        { when: 'x', once: true, say: 'Hm' },
      ]
      const [has, take, count, word, below, both] = refused(wrong)
      expect(has.startsWith('talk[0].when.has: there is no item "flouer". Items: Flour, ')).toBe(true)
      expect(take.startsWith('talk[0].take: there is no item "cokie". Items: Cookie, ')).toBe(true)
      expect(count).toBe('talk[1].when: "count" needs one of is, is_not, at_least, at_most, more_than, less_than')
      expect(word.startsWith('There is no "talk[2].tkae". There are: say, ask,')).toBe(true)
      expect(below.startsWith('talk[3]: a row has "when" or "once".')).toBe(true)
      expect(both).toBeUndefined()
      expect(refused([say('Always'), say('Never')])).toStrictEqual([
        'talk[1]: nobody ever hears this: the row above has no "when", so it is always the one',
      ])
      expect(refused({ give: { flour: -2 } })).toStrictEqual(['talk.give.flour: expected how many, not -2'])
      expect(refused({ count: { apples: -2 } })).toStrictEqual([])
    })

    await it('change one by one, and the others keep their steps', async () => {
      const names = namesNow()
      const before = read(
        [
          { when: { gold: 5 }, say: 'Rich!' },
          { say: 'Poor!', give: 'flour' },
        ],
        [],
        names,
      )
      const rows = writeRows(before, { names, speaker: 'Baker' })
      const next = withRowsChanged(
        rows,
        { '0': say('Very rich!'), 'before 0': { when: { gold: 50 }, say: 'A king!' } },
        'talk',
      )
      expect(next.map(({ at }) => at)).toStrictEqual(['talk.before 0', 'talk.0', 'talk, row 1 as it is'])
      expect(next[0].row).toStrictEqual({ when: { gold: 50 }, say: 'A king!' })
      const kept = withRowsChanged(rows, { '0': null }, 'talk')
      const steps = withStepIds(readPlacedRows(kept, { names, speaker: 'Baker' }), before)
      const old = before[0].type === 'if' ? before[0].otherwise : []
      expect(steps).toStrictEqual(old)
      expect(() => withRowsChanged(rows, { '2': say('Hm') }, 'talk')).toThrow()
    })

    await it('are told by their new numbers when some of them change', async () => {
      const names = namesNow()
      const telling = { names, speaker: 'Baker' }
      const before = read([{ once: true, say: 'Welcome!' }, { when: { has: 'flour' }, say: 'Flour!' }, say('Bye')])
      stepsFrom(
        before,
        { 'before 1': { when: { gold: 50 }, say: 'A king, and with so much gold in the purse!' } },
        'talk',
        telling,
      )
      expect(names.draft.notes).toStrictEqual([
        'The rows of talk are now: 0 once "Welcome!" · 1 {"gold":50} "A king, and with so much gold in the pu… · 2 {"has":"Flour"} "Flour!" · 3 "Bye".',
      ])
    })

    await it('say which of them nobody ever hears, and only where that is certain', async () => {
      const notesOn = (...rows: object[]) => {
        const names = namesNow()
        read(rows, [], names)
        return names.draft.notes
      }
      const [rich, richer] = [5, 50].map((gold) => ({ when: { gold }, say: `Over ${gold}!` }))
      expect(notesOn(rich, richer, say('Poor!'))).toStrictEqual([
        'Nobody ever hears talk[1]: whenever it is so, talk[0] is so as well and comes first.',
      ])
      expect(notesOn(richer, rich, say('Poor!'))).toStrictEqual([])
      expect(notesOn(rich, { when: { has: 'flour' }, say: 'Flour!' })).toStrictEqual([])
    })

    await it('refuse a step the engine does not have, and say which there are', async () => {
      const [why] = refused({ step: { type: 'hurt', amount: 1 } })
      expect(why.startsWith('talk.step: there is no type "hurt". There are: show-text, ')).toBe(true)
      const inside = { type: 'repeat', times: 2, actions: [{ id: 'a', type: 'hurt' }] }
      expect(refused({ step: inside })[0]).toContain('no type "hurt"')
    })

    await it('keep the id of a question and its answers when only their words change', async () => {
      const ask = (prompt: string, yes: string) => ({
        ask: prompt,
        answers: [
          { answer: yes, give: 'flour' },
          { answer: 'No', escape: true },
        ],
      })
      const before = read(ask('Flour?', 'Yes'))
      const again = read(ask('Do you want flour?', 'Yes, please'), before)
      const idsOf = ([step]: readonly ActionData[]) =>
        step.type === 'ask' ? [step.id, ...step.options.map(({ id }) => id), step.cancelOptionId] : []
      expect(idsOf(again)).toStrictEqual(idsOf(before))
      expect(idsOf(before)[2]).toBe(idsOf(before)[3])
      expect(new Set(idsOf(before)).size).toBe(3)

      // One more answer, and none of them in the old words.
      const more = {
        ask: 'Do you want flour?',
        answers: [{ answer: 'Yes, please' }, { answer: 'Later' }, { answer: 'No!' }],
      }
      const [, yes, later, no] = idsOf(read(more, before))
      expect([yes, no]).toStrictEqual(idsOf(before).slice(1, 3))
      expect(idsOf(before)).not.toContain(later)
    })

    await it('keep the id of what comes once, and give what is new one that no save knows', async () => {
      const once = { once: true, say: 'Good morning, my dear!', give: 'flour' }
      const before = read([once, say('Bake well!')])
      const idsOf = (steps: readonly ActionData[]) => steps.map(({ id }) => id)
      const [hello, gift] = idsOf(before)
      // Other words, two of it, and in quite another order.
      const reworded = read(
        [{ once: true, give: { flour: 2 }, say: 'Good morning, dear friend!' }, say('Bye!')],
        before,
      )
      expect(idsOf(reworded).slice(0, 2)).toStrictEqual([gift, hello])
      // Not one word is left of it, and it is still what is said the first time.
      expect(idsOf(read([{ ...once, say: 'Hey you' }, say('Bake well!')], before))[0]).toBe(hello)
      // Another gift is another gift: whoever has the flour still gets the cookie.
      const other = read([{ ...once, give: 'cookie' }], before)
      expect(idsOf(before)).not.toContain(other[1].id)
      const again = read([once], read([{ once: true, say: 'Good morning, my dear!' }], before))
      expect(again[1].id).not.toBe(gift)
    })
  })
}
