/** Where the keyboard is after an action or a flag was made, and the way from words to actions. Needs GTK and a display. */

import type { ActionData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

const WORDS_SPEAKER = 'Who speaks'
const LANGUAGES = { default: 'en', others: ['de'], plain: 'en' }

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('A thing gets something to do', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./new-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the keyboard stays with what was made')
      return
    }
    const setFlag = { id: 'a', type: 'set-flag', flag: '', value: true } as ActionData

    await it('is in the text of a new "Show text"', async () => {
      const thing = probe.openThing([{ type: 'actions', actions: [] }])
      await thing.press('Add action')
      await thing.choose('Show text')
      expect(thing.actions().map(({ type }) => type)).toStrictEqual(['show-text'])
      expect(await thing.focused('Text')).toBe('Text')
      thing.close()
    })

    await it('lets a new text be said by whoever says the words', async () => {
      const thing = probe.openThing([
        { type: 'dialogue', lines: ['Hello'], speaker: 'Granny' },
        { type: 'actions', actions: [] },
      ])
      await thing.press('Add action')
      await thing.choose('Show text')
      expect((thing.actions()[0] as { speaker?: string }).speaker).toBe('Granny')
      thing.close()
    })

    await it('says the words of the language being written in the title', async () => {
      const text = { en: 'Hello', de: 'Hallo' }
      const list = [{ id: 'a', type: 'show-text', text }]
      const thing = probe.openThing([{ type: 'actions', actions: list }], false, [], LANGUAGES)
      expect(thing.has('Show text: Hello')).toBe(true)
      await thing.switchLanguage('Text')
      expect(thing.has('Show text: Hallo')).toBe(true)
      await thing.type('Text', 'Moin')
      await thing.type('Speaker (optional)', '')
      expect(thing.has('Show text: Moin')).toBe(true)
      expect(thing.actions()[0]).toStrictEqual({ id: 'a', type: 'show-text', text: { en: 'Hello', de: 'Moin' } })
      thing.close()
    })

    const PELL = { name: 'Mrs Pell', names: { de: 'Frau Pell' }, editorData: { template: 'npc' } } as const
    const SPEAKER = 'Speaker (optional)'

    await it('shows under which name a person says a text, and keeps it out where it is taken out', async () => {
      const list = [{ id: 'a', type: 'show-text', text: 'Hello' }]
      const thing = probe.openThing([{ type: 'actions', actions: list }], false, [], LANGUAGES, undefined, PELL)
      const speaker = () => (thing.actions()[0] as { speaker?: unknown }).speaker
      expect(thing.shown(SPEAKER)).toBe('Mrs Pell')
      expect(speaker()).toBeUndefined()
      await thing.switchLanguage(SPEAKER)
      expect(thing.shown(SPEAKER)).toBe('Frau Pell')
      thing.close()

      const plain = probe.openThing([{ type: 'actions', actions: list }], false, [], undefined, undefined, PELL)
      await plain.type(SPEAKER, '')
      await plain.type('Text', 'Well')
      expect((plain.actions()[0] as { speaker?: unknown }).speaker).toBe('')
      expect(plain.shown(SPEAKER)).toBe('')
      await plain.type(SPEAKER, 'Granny')
      await plain.type('Text', 'Well')
      expect((plain.actions()[0] as { speaker?: unknown }).speaker).toBe('Granny')
      plain.close()
    })

    await it('does the same for the words a person has, and names nobody for a thing', async () => {
      const words = [{ type: 'dialogue', lines: ['Hello'] }]
      const person = probe.openThing(words, false, [], undefined, undefined, PELL)
      expect(person.shown(WORDS_SPEAKER)).toBe('Mrs Pell')
      await person.type(WORDS_SPEAKER, '')
      await person.type('Line 1', 'Well')
      expect([person.speaker(), person.shown(WORDS_SPEAKER)]).toStrictEqual(['', ''])
      person.close()

      const sign = probe.openThing([
        ...words,
        { type: 'actions', actions: [{ id: 'a', type: 'show-text', text: 'Hi' }] },
      ])
      expect([sign.shown(WORDS_SPEAKER), sign.shown(SPEAKER)]).toStrictEqual(['', ''])
      await sign.type(SPEAKER, 'Bird')
      await sign.type('Text', 'Well')
      await sign.type(SPEAKER, '')
      await sign.type('Text', 'Well')
      expect((sign.actions()[0] as { speaker?: unknown }).speaker).toBeUndefined()
      sign.close()
    })

    await it('is back on the flag after "New…" made one', async () => {
      const thing = probe.openThing([{ type: 'actions', actions: [setFlag] }])
      await thing.makeFlag('Lamp')
      expect((thing.actions()[0] as { flag: string }).flag).toBe('lamp')
      expect(await thing.focused('Flag')).toBe('Flag')
      thing.close()
    })

    await it('is there too for the flag of a condition', async () => {
      const condition = { type: 'flag-is', flag: '', equals: true }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the format of an `if`
      const block = { id: 'i', type: 'if', condition, otherwise: [], then: [] } as unknown as ActionData
      const thing = probe.openThing([{ type: 'actions', actions: [block] }])
      await thing.makeFlag('Lamp')
      expect(await thing.focused('Flag')).toBe('Flag')
      thing.close()
    })

    await it('is in an ability that was just added, wherever its place is', async () => {
      const thing = probe.openThing([{ type: 'collision' }, { type: 'trigger', on: 'action-button' }])
      await thing.press('Add an ability')
      await thing.choose('Dialogue')
      expect(thing.types()).toContain('dialogue')
      expect(await thing.focused('Who speaks')).toBe('Who speaks')
      thing.close()
    })

    await it('finds "Comes along" and a sound among the abilities, and brings what they need', async () => {
      const dog = probe.openThing([{ type: 'movement', tilesPerSec: 3 }])
      await dog.press('Add an ability')
      await dog.choose('Comes along')
      expect(dog.types()).toStrictEqual(['movement', 'actions', 'trigger'])
      expect(dog.actions().map(({ type }) => type)).toStrictEqual(['friend-join'])
      await dog.press('Add an ability')
      await dog.choose('Play sound')
      expect(dog.actions().map(({ type }) => type)).toStrictEqual(['friend-join', 'play-sfx'])
      dog.close()

      const chest = probe.openThing([{ type: 'collision' }])
      await chest.press('Add an ability')
      expect([chest.isOffered('Comes along'), chest.isOffered('Play sound')]).toStrictEqual([false, true])
      chest.close()
    })

    await it('leads from the words of a sign to its actions, and keeps the words', async () => {
      const thing = probe.openThing([
        { type: 'dialogue', lines: ['Hello'] },
        { type: 'trigger', on: 'action-button' },
      ])
      await thing.press('Let something happen after that')
      expect(thing.types()).toStrictEqual(['dialogue', 'trigger', 'actions'])
      expect(thing.has('Let something happen after that')).toBe(false)
      expect(await thing.focused('Add action')).toBe('Add action')
      thing.close()
    })

    for (const button of ['Let something happen after that', 'Ask a question', 'Add a line']) {
      await it(`keeps the line being typed when "${button}" is clicked`, async () => {
        const sign = [
          { type: 'dialogue', lines: [''] },
          { type: 'trigger', on: 'action-button' },
        ]
        const thing = probe.openThing(sign, true)
        await thing.type('Line 1', 'The old bell')
        await thing.click(button)
        expect(thing.shown('Line 1')).toBe('The old bell')
        expect((thing.lines() as string[])[0]).toBe('The old bell')
        thing.close()
      })
    }

    await it('locks a door like a gate, once', async () => {
      const open = { id: 'open', when: { flag: 'open' }, components: [{ type: 'actions', actions: [] }] }
      const shut = { id: 'x', type: 'show-text', text: 'It is locked.' } as const
      const condition = { type: 'has-item', itemId: 'bell' } as const
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      const gate = [{ id: 'g', type: 'if' as const, condition, then: [], otherwise: [shut] }]
      const parts = [
        { type: 'actions', actions: [{ id: 'o', type: 'set-flag', flag: 'open', value: true }] },
        { type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 },
      ]
      const door = probe.openThing(parts, false, [], undefined, { states: [open], gate })
      await door.press('Needs a key or a ticket')
      const [block, ...rest] = door.actions() as unknown as { then: object[]; otherwise: { type: string }[] }[]
      expect(rest.length).toBe(0)
      expect(block.then).toStrictEqual(parts[0].actions)
      expect(block.otherwise.map(({ type }) => type)).toStrictEqual(['show-text', 'stop'])
      expect(door.offers('Needs a key or a ticket')).toBe(false)
      door.close()
      const plain = probe.openThing(parts)
      expect(plain.offers('Needs a key or a ticket')).toBe(false)
      plain.close()
    })

    await it('says what a locked door wants, and takes the lock back', async () => {
      const inside = [{ id: 'o', type: 'set-flag', flag: 'open', value: true }]
      const states = [
        { id: 'open', when: { flag: 'open' }, components: [{ type: 'actions', actions: [] as object[] }] },
      ] as never[]
      const asking = (itemId: string) =>
        [
          {
            id: 'g',
            type: 'if',
            condition: { type: 'has-item', itemId },
            // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
            then: [{ id: 't', type: 'take-item', itemId, qty: 1 }],
            otherwise: [{ id: 'x', type: 'show-text', text: 'It is locked.' }],
          },
        ] as never[]
      const parts = (actions: object[]) => [
        { type: 'actions', actions },
        { type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 },
      ]
      const door = probe.openThing(parts(inside), false, [], undefined, { states, gate: asking('bell') })
      await door.press('Needs a key or a ticket')
      expect(door.offers('Needs: Bell')).toBe(true)
      await door.press('No key needed')
      expect(door.actions() as unknown).toStrictEqual(inside)
      expect([door.offers('Needs: Bell'), door.offers('Needs a key or a ticket')]).toStrictEqual([false, true])
      door.close()

      const own = probe.openThing(parts([...asking('bell'), ...inside]), false, [], undefined, { states, gate: [] })
      expect(own.offers('Needs something from the bag')).toBe(true)
      expect(own.offers('No key needed')).toBe(false)
      own.close()
    })

    await it('locks a hidden way, which has no list yet, and leaves it as it was', async () => {
      const way = [{ type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 }]
      const gate = [
        {
          id: 'g',
          type: 'if' as const,
          condition: { type: 'has-item', itemId: 'bell' } as const,
          // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
          then: [
            { id: 't', type: 'take-item' as const, itemId: 'bell' },
            { id: 'f', type: 'set-flag' as const, flag: 'open', value: true },
          ],
          otherwise: [{ id: 'x', type: 'show-text' as const, text: 'It is locked.' }],
        },
      ]
      const door = probe.openThing(way, false, [], undefined, { gate })
      await door.press('Needs a key or a ticket')
      expect(door.types()).toStrictEqual(['teleport', 'actions'])
      expect(door.offers('Needs: Bell')).toBe(true)
      await door.press('No key needed')
      expect(door.types()).toStrictEqual(['teleport'])
      expect(door.offers('Needs a key or a ticket')).toBe(true)
      door.close()
    })

    await it('says something else by a condition, and keeps the words just typed', async () => {
      const granny = [
        { type: 'dialogue', lines: [''], speaker: 'Granny' },
        { type: 'trigger', on: 'action-button' },
      ]
      const thing = probe.openThing(granny, true)
      await thing.type('Line 1', 'Where is my bell?')
      await thing.click('Say something else when…')
      expect(thing.types()).toStrictEqual(['trigger', 'actions'])
      const [block] = thing.actions() as unknown as { condition: object; otherwise: { text: string }[] }[]
      expect(block.condition).toStrictEqual({ type: 'has-item', itemId: '' })
      expect(block.otherwise.map(({ text }) => text)).toStrictEqual(['Where is my bell?'])
      const then = await thing.page('Then', 'Oh, my bell!')
      expect(then).toStrictEqual({ words: '', row: '1 action' })
      expect(thing.shown('Then it says')).toBe('Oh, my bell!')
      const otherwise = await thing.page('Otherwise')
      expect(otherwise).toStrictEqual({ words: 'Where is my bell?', row: '1 action' })
      thing.close()
    })

    await it('shows both sentences beside the question, and lets one write them there', async () => {
      const lines = ['Where is my bell?', 'Please!']
      const thing = probe.openThing(
        [
          { type: 'dialogue', lines },
          { type: 'trigger', on: 'action-button' },
        ],
        true,
      )
      await thing.click('Say something else when…')
      expect([thing.offers('Then it says'), thing.shown('Then it says')]).toStrictEqual([true, ''])
      expect([thing.offers('Otherwise it says'), thing.shown('Otherwise it says')]).toStrictEqual([true, lines[0]])
      await thing.type('Otherwise it says', 'Have you seen my bell?')
      await thing.type('Then it says', 'Oh, my bell!')
      await thing.click('Then')
      const texts = (list: object[]) => list.map((action) => (action as { text: string }).text)
      const [block] = thing.actions() as unknown as { then: object[]; otherwise: object[] }[]
      expect(texts(block.then)).toStrictEqual(['Oh, my bell!'])
      expect(texts(block.otherwise)).toStrictEqual(['Have you seen my bell?', 'Please!'])
      thing.close()
    })

    await it('puts it before what happened after the words, and leaves the ability of a thing on a map', async () => {
      const lines = [{ type: 'dialogue', lines: ['Hello'] }]
      const thing = probe.openThing([...lines, { type: 'actions', actions: [setFlag] }], false, ['dialogue'])
      await thing.click('Say something else when…')
      expect(thing.types()).toStrictEqual(['dialogue', 'actions'])
      expect(thing.lines()).toStrictEqual([])
      expect(thing.actions().map(({ type }) => type)).toStrictEqual(['if', 'set-flag'])
      expect(thing.has('Say something else when…')).toBe(false)
      // An empty line alone would look as if the words were gone.
      expect(thing.says('What it says is below, under “Actions”: it says different things there.')).toBe(true)
      expect(thing.shown('Otherwise it says')).toBe('Hello')
      thing.close()
    })

    const ASK = {
      id: 'ask',
      type: 'ask',
      prompt: 'Will you help me?',
      options: [
        { id: 'yes', label: 'Yes', actions: [] },
        { id: 'no', label: 'No', actions: [] },
      ],
    } as ActionData

    await it('takes the question that belongs to the words along', async () => {
      const thing = probe.openThing([
        { type: 'dialogue', lines: ['Hello'] },
        { type: 'actions', actions: [ASK] },
      ])
      await thing.click('Say something else when…')
      const [block, ...rest] = thing.actions() as unknown as { otherwise: ActionData[] }[]
      expect(block.otherwise.map(({ type }) => type)).toStrictEqual(['show-text', 'ask'])
      expect(rest.length).toBe(0)
      thing.close()
    })

    await it('puts a card into a branch beside it by its menu, and out again', async () => {
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      const block = { id: 'if', type: 'if', condition: { type: 'has-item', itemId: 'bell' }, then: [] } as object
      const thing = probe.openThing([{ type: 'actions', actions: [block as ActionData, ASK] }])
      const question = 'Ask: Will you help me? (2)'
      expect(thing.places(question)).toStrictEqual(['Then', 'Otherwise'])
      expect(thing.places('If “Bell” is in the bag')).toStrictEqual(['Yes', 'No'])
      await thing.put(question, 'Otherwise')
      expect(thing.actions().map(({ id }) => id)).toStrictEqual(['if'])
      expect(thing.has(question)).toBe(false)

      await thing.open('Otherwise')
      expect(thing.places(question)).toStrictEqual(['Take out of here'])
      await thing.put(question, 'Take out of here')
      expect(thing.actions().map(({ id }) => id)).toStrictEqual(['if', 'ask'])
      expect(thing.isPageOpen()).toBe(false)
      expect(await thing.focused(question)).toBe(question)
      thing.close()
    })

    await it('hands over what a question asks for by one switch, and the branch says so at once', async () => {
      const condition = { type: 'has-item', itemId: 'bell' }
      const thanks = { id: 'thanks', type: 'show-text', text: 'Thank you!' }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      const block = { id: 'if', type: 'if', condition, then: [thanks], otherwise: [] } as object
      for (const isQuiet of [false, true]) {
        const thing = probe.openThing([{ type: 'actions', actions: [block as ActionData] }], isQuiet)
        const then = () => (thing.actions()[0] as unknown as { then: ActionData[] }).then
        expect(await thing.turn('Hand it over', true)).toStrictEqual(['2 actions', 'No actions yet'])
        expect(then().map(({ id: _, ...step }) => step as object)).toStrictEqual([
          { type: 'take-item', itemId: 'bell' },
          { type: 'show-text', text: 'Thank you!' },
        ])
        await thing.turn('Hand it over', false)
        expect(then()).toStrictEqual([thanks as ActionData])
        thing.close()
      }
    })

    await it('offers that only below words', async () => {
      const thing = probe.openThing([{ type: 'trigger', on: 'action-button' }])
      expect(thing.has('Let something happen after that')).toBe(false)
      thing.close()
    })
  })
}
