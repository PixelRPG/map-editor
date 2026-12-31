/** Where the keyboard is after an action or a flag was made, and the way from words to actions. Needs GTK and a display. */

import { type ActionData, BLOCK_MAX_DEPTH, type ComponentData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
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

    await it('keeps "Add action" below the last step', async () => {
      const actions = [setFlag, { ...setFlag, id: 'b' }] as ActionData[]
      const thing = probe.openThing([{ type: 'actions', actions }])
      expect(thing.lastRowOfActions()).toBe('Add action')
      await thing.press('Add action')
      await thing.choose('Show text')
      expect(thing.actions().map(({ type }) => type)).toStrictEqual(['set-flag', 'set-flag', 'show-text'])
      expect(thing.lastRowOfActions()).toBe('Add action')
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
      await thing.type('Who speaks', '')
      expect(thing.has('Show text: Moin')).toBe(true)
      expect(thing.actions()[0]).toStrictEqual({ id: 'a', type: 'show-text', text: { en: 'Hello', de: 'Moin' } })
      thing.close()
    })

    const PELL = { name: 'Mrs Pell', names: { de: 'Frau Pell' }, editorData: { template: 'npc' } } as const
    const SPEAKER = 'Who speaks'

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
      expect(await thing.focused('What')).toBe('What')
      thing.close()
    })

    await it('is there too for the flag of a condition', async () => {
      const condition = { type: 'flag-is', flag: '', equals: true }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the format of an `if`
      const block = { id: 'i', type: 'if', condition, otherwise: [], then: [] } as unknown as ActionData
      const thing = probe.openThing([{ type: 'actions', actions: [block] }])
      await thing.makeFlag('Lamp')
      expect(await thing.focused('What')).toBe('What')
      thing.close()
    })

    await it('is in an ability that was just added, wherever its place is', async () => {
      const thing = probe.openThing([{ type: 'collision' }, { type: 'trigger', on: 'action-button' }])
      await thing.press('Add an ability')
      await thing.choose('Dialogue')
      expect(thing.types()).toContain('dialogue')
      expect(await thing.focused('Add a line')).toBe('Add a line')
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
      await door.press('Needs a key or a switch')
      const [block, ...rest] = door.actions() as unknown as { then: object[]; otherwise: { type: string }[] }[]
      expect(rest.length).toBe(0)
      expect(block.then).toStrictEqual(parts[0].actions)
      expect(block.otherwise.map(({ type }) => type)).toStrictEqual(['show-text', 'stop'])
      expect(door.offers('Needs a key or a switch')).toBe(false)
      door.close()
      const plain = probe.openThing(parts)
      expect(plain.offers('Needs a key or a switch')).toBe(false)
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
      await door.press('Needs a key or a switch')
      expect(door.offers('Needs: Bell')).toBe(true)
      const adds = 'In the game it also says what is missing, like the key.'
      // The card opens with an animation, and what is in it is on screen only from its second frame on.
      await until(() => door.offers(adds))
      expect(door.offers(adds)).toBe(true)
      await door.press('Open for everybody')
      expect(door.actions() as unknown).toStrictEqual(inside)
      expect([door.offers('Needs: Bell'), door.offers('Needs a key or a switch')]).toStrictEqual([false, true])
      door.close()

      const words = JSON.parse(JSON.stringify(asking('bell')).replace('It is locked.', 'Ring the bell!'))
      const written = probe.openThing(parts(inside), false, [], undefined, { states, gate: words })
      await written.press('Needs a key or a switch')
      await until(() => written.offers('Otherwise it says'))
      expect([written.offers('Otherwise it says'), written.offers(adds)]).toStrictEqual([true, false])
      written.close()

      const own = probe.openThing(parts([...asking('bell'), ...inside]), false, [], undefined, { states, gate: [] })
      expect(own.offers('Needs something from the bag')).toBe(true)
      expect(own.offers('Open for everybody')).toBe(false)
      own.close()
    })

    await it('says which switch a door waits for', async () => {
      const condition = { type: 'flag-is', flag: 'lever', equals: true } as const
      const shut = { id: 'x', type: 'show-text', text: 'It is locked.' } as const
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      const gate = [{ id: 'g', type: 'if' as const, condition, then: [], otherwise: [shut] }]
      const way = [{ type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 }]
      const flags = [{ value: 'lever', label: 'Lever is on', kind: 'yes-no' as const }]
      const door = probe.openThing(way, false, [], undefined, { gate, flags })
      await door.press('Needs a key or a switch')
      expect([door.offers('Needs: Lever is on'), door.offers('Needs a key or a switch')]).toStrictEqual([true, false])
      await door.press('Open for everybody')
      expect(door.offers('Needs a key or a switch')).toBe(true)
      door.close()
    })

    await it('lets something else open a gate that is there', async () => {
      const when = (flag: string) => ({
        id: 'open',
        when: { flag },
        components: [{ type: 'collision', blocking: false }],
      })
      const wants = (condition: object, then: object[] = []) =>
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        [{ id: 'g', type: 'if', condition, then, otherwise: [shut] }] as never[]
      const shut = { id: 'x', type: 'show-text', text: 'It is locked.' }
      const byKey = wants({ type: 'has-item', itemId: 'bell' }, [
        { id: 't', type: 'take-item', itemId: 'bell' },
        { id: 'f', type: 'set-flag', flag: 'opened', value: true },
      ])
      const byLever = wants({ type: 'flag-is', flag: 'lever', equals: true })
      const flags = [{ value: 'lever', label: 'Lever is on', kind: 'yes-no' as const }]
      const parts = (actions: object[]) => [{ type: 'collision' }, { type: 'actions', actions }]

      const gate = probe.openThing(parts(byKey), false, [], undefined, {
        states: [when('opened')],
        gate: byLever,
        flags,
      })
      expect([gate.offers('Needs: Bell'), gate.offers('Open for everybody')]).toStrictEqual([true, false])
      await gate.pressIn('Needs: Bell', 'Change')
      expect(gate.offers('Needs: Lever is on')).toBe(true)
      expect(gate.states()).toStrictEqual([when('lever')])
      gate.close()

      const back = probe.openThing(parts([shut]), false, [], undefined, { states: [when('lever')], gate: byKey, flags })
      await back.pressIn('Needs: Lever is on', 'Change')
      expect([back.offers('Needs: Bell'), back.states()]).toStrictEqual([true, [when('opened')]])
      back.close()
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
      await door.press('Needs a key or a switch')
      expect(door.types()).toStrictEqual(['teleport', 'actions'])
      expect(door.offers('Needs: Bell')).toBe(true)
      await door.press('Open for everybody')
      expect(door.types()).toStrictEqual(['teleport'])
      expect(door.offers('Needs a key or a switch')).toBe(true)
      door.close()
    })

    const OTHER = 'Say something else when…'
    const granny = (...lines: string[]) => [
      { type: 'dialogue', lines, speaker: 'Granny' },
      { type: 'trigger', on: 'action-button' },
    ]
    type Said = { text: string; speaker?: string }
    type Block = { condition: object; then: Said[]; otherwise: Said[] }
    const blocks = (thing: { actions(): ActionData[] }) => thing.actions() as unknown as Block[]

    await it('says something else by a condition, and keeps the words just typed at the top', async () => {
      const thing = probe.openThing(granny(''), true)
      await thing.type('Line 1', 'Where is my bell?')
      await thing.click(OTHER)
      expect(thing.types()).toStrictEqual(['trigger', 'actions'])
      await thing.answerWhen('Bell')
      expect(await thing.focused('Line 1')).toBe('Line 1')
      expect(thing.talk()).toStrictEqual([
        [null, 'Where is my bell?'],
        ['When “Bell” is in the bag', ''],
      ])
      await thing.inTalk(1, { line: 0, words: 'Oh, my bell!' })
      await thing.inTalk(0, { line: 0, words: 'Have you seen my bell?' })
      // Leaving a line stores it.
      await thing.inTalk(1, { line: 0, words: 'Oh, my bell!' })
      const [block] = blocks(thing)
      expect(block.condition).toStrictEqual({ type: 'has-item', itemId: 'bell' })
      expect(block.otherwise.map(({ text }) => text)).toStrictEqual(['Have you seen my bell?'])
      expect(block.then.map(({ text, speaker }) => [text, speaker])).toStrictEqual([['Oh, my bell!', 'Granny']])
      expect(thing.shown('Otherwise it says')).toBe('Have you seen my bell?')
      thing.close()
    })

    await it('adds and removes a line of each talk, and one more talk before the others', async () => {
      const thing = probe.openThing(granny('Hello', 'Well'))
      await thing.click(OTHER)
      await thing.answerWhen('Bell')
      await thing.inTalk(1, { press: 'Add a line' })
      expect(await thing.focused('Line 2')).toBe('Line 2')
      await thing.inTalk(1, { line: 1, words: 'Thank you!' })
      await thing.click(OTHER)
      await thing.answerWhen('')
      expect(thing.talk()).toStrictEqual([
        [null, 'Hello', 'Well'],
        ['When “…” is in the bag', ''],
        ['When “Bell” is in the bag', '', 'Thank you!'],
      ])
      expect(thing.actions().length).toBe(1)
      thing.close()
    })

    await it('follows the list below, and goes when that is no such talk any more', async () => {
      const block = {
        id: 'if',
        type: 'if',
        condition: { type: 'has-item', itemId: 'bell' },
        // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
        then: [{ id: 'a', type: 'show-text', text: 'Yes' }],
        otherwise: [{ id: 'b', type: 'show-text', text: 'No' }],
      } as ActionData
      const thing = probe.openThing([{ type: 'actions', actions: [block] }])
      await thing.type('Otherwise it says', 'Not yet')
      await thing.type('Then it says', 'Yes!')
      expect(thing.talk()[0]).toStrictEqual([null, 'Not yet'])
      thing.close()

      const gate = probe.openThing([{ type: 'actions', actions: [setFlag, block] }])
      expect(gate.talk()).toStrictEqual([])
      gate.close()
      const door = probe.openThing([{ type: 'teleport' }, { type: 'actions', actions: [block] }])
      expect(door.talk()).toStrictEqual([])
      door.close()
      const greeting = probe.openThing([
        { type: 'dialogue', lines: ['Hi'] },
        { type: 'actions', actions: [block] },
      ])
      expect([greeting.talk(), greeting.hasDialogue()]).toStrictEqual([[], true])
      greeting.close()
    })

    await it('puts it before what happened after the words, and hides the emptied words of a thing on a map', async () => {
      const lines = [{ type: 'dialogue', lines: ['Hello'] }]
      const thing = probe.openThing([...lines, { type: 'actions', actions: [setFlag] }], false, ['dialogue'])
      await thing.click(OTHER)
      await thing.answerWhen('Bell')
      expect(thing.types()).toStrictEqual(['dialogue', 'actions'])
      expect(thing.lines()).toStrictEqual([])
      expect(thing.actions().map(({ type }) => type)).toStrictEqual(['if', 'set-flag'])
      expect([thing.talk()[0], thing.hasDialogue()]).toStrictEqual([[null, 'Hello'], false])
      thing.close()
    })

    await it('takes the only other talk out again, and has the plain words of before', async () => {
      for (const fixed of [[], ['dialogue', 'actions']]) {
        const thing = probe.openThing(granny('Hello', 'Well'), false, fixed)
        await thing.click(OTHER)
        await thing.answerWhen('Bell')
        await thing.inTalk(1, { line: 0, words: 'Oh, my bell!' })
        // A press on the bin leaves the line, which stores it.
        await thing.inTalk(0, { line: 0, words: 'Hello' })
        const both = JSON.stringify([thing.lines() ?? [], thing.actions()])
        expect(await thing.takeOut(1)).toBe(null)
        expect([thing.talk(), thing.hasDialogue(), thing.actions()]).toStrictEqual([[], true, []])
        expect([thing.lines(), thing.speaker()]).toStrictEqual([['Hello', 'Well'], 'Granny'])
        expect(thing.types().includes('actions')).toBe(fixed.length > 0)
        expect(thing.undos()).toStrictEqual([['Removed “Oh, my bell!”', true]])
        await thing.undo()
        expect(JSON.stringify([thing.lines() ?? [], thing.actions()])).toBe(both)
        thing.close()
      }
    })

    const gifted = () => {
      const say = (id: string, text: string) => ({ id, type: 'show-text', text })
      const gift = { id: 'gift', type: 'give-item', itemId: 'bell', qty: 1 }
      const condition = { type: 'has-item', itemId: 'bell' }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      const inner = { id: 'in', type: 'if', condition, then: [say('b', 'Again')], otherwise: [say('c', 'First')] }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      const outer = { id: 'out', type: 'if', condition, then: [say('a', 'Thanks'), gift], otherwise: [inner] }
      return [{ type: 'actions', actions: [outer as unknown as ActionData, setFlag] }]
    }

    await it('says that a line of a talk is empty, and leads to it', async () => {
      const [list] = JSON.parse(JSON.stringify(gifted()).replace('Again', '')) as ComponentData[]
      const thing = probe.openThing([list])
      const hint = 'One line is still empty. Write some words there.'
      expect(thing.hints(hint)).toBe(true)
      await thing.goTo('b')
      expect(thing.talk().find((talk) => talk.at(-1) === '')?.length).toBe(2)
      expect(thing.focusedWords()).toBe('')
      await thing.inTalk(2, { line: 0, words: 'Again' })
      // Words count once one leaves the line.
      await thing.goTo('a')
      await until(() => !thing.hints(hint))
      expect(thing.hints(hint)).toBe(false)
      thing.close()
    })

    const talk = (id: string, text: string) => {
      const say = (said: string) => ({ id: `${id}-${said}`, type: 'show-text', text: said })
      const condition = { type: 'has-item', itemId: 'bell' }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      return { id, type: 'if', condition, then: [say(text)], otherwise: [say('Hello')] } as unknown as ActionData
    }

    await it('puts the keyboard into no field after a talk went or came back, whoever did it', async () => {
      // Two talks and one: the group stays, or plain words take its place.
      for (const [talks, at] of [
        [gifted(), 1],
        [gifted(), 2],
        [[{ type: 'actions', actions: [talk('one', 'Oh')] }], 1],
      ] as const) {
        const thing = probe.openThing([...talks])
        await thing.rest(at)
        await thing.takeOut(at, 'confirm')
        expect(await thing.typesInto()).toBe(null)
        await thing.undo()
        expect(await thing.typesInto()).toBe(null)
        // A friend takes it out while the keyboard is on its bin.
        await thing.rest(at)
        await thing.friendTakesOut(at)
        expect(await thing.typesInto()).toBe(null)
        await thing.rest(null)
        await thing.undo()
        expect(await thing.typesInto()).toBe(null)
        thing.close()
      }
    })

    await it('says before it goes what else happens with a talk', async () => {
      const thing = probe.openThing(gifted())
      expect(await thing.takeOut(1, 'cancel')).toContain('Your hero gets 1× Bell')
      expect([thing.talk().length, thing.undos()]).toStrictEqual([3, []])
      await thing.takeOut(1, 'confirm')
      expect(thing.talk().map((talk) => talk.at(-1))).toStrictEqual(['First', 'Again'])
      expect(thing.actions().map(({ id }) => id)).toStrictEqual(['in', 'a'])
      expect(await thing.takeOut(1)).toBe(null)
      // What happened after the talk still happens after the words.
      expect([thing.lines(), thing.actions()]).toStrictEqual([['First'], [setFlag]])
      thing.close()
    })

    await it('keeps the first words when the "If" is removed in the list, and its Undo while another thing is shown', async () => {
      const thing = probe.openThing(gifted())
      await thing.remove('If “Bell” is in the bag')
      expect(await thing.answerWarning('confirm')).toContain('Your hero gets 1× Bell')
      expect(thing.talk().map((talk) => talk.at(-1))).toStrictEqual(['First', 'Again'])
      expect(thing.undos()).toStrictEqual([['Removed “Thanks”', true]])
      thing.show({ id: 'other', name: 'Other', components: gifted() })
      expect(thing.undos()).toStrictEqual([['Removed “Thanks”', true]])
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
      const question = 'Ask: Will you help me?'
      expect(thing.places(question)).toStrictEqual(['Then', 'Otherwise'])
      expect(thing.places('If “Bell” is in the bag')).toStrictEqual(['Yes', 'No'])
      await thing.put(question, 'Otherwise')
      expect(thing.actions().map(({ id }) => id)).toStrictEqual(['if'])
      expect(thing.has(question)).toBe(false)

      await thing.open('Otherwise')
      expect(thing.places(question)).toStrictEqual(['Put below “If “Bell” is in the…”'])
      await thing.put(question, 'Put below “If “Bell” is in the…”')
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
          { type: 'take-item', itemId: 'bell', once: true },
          { type: 'show-text', text: 'Thank you!' },
        ])
        // A shopkeeper wants it again; so did everybody in a game from before.
        await thing.turn('Wants it every time', true)
        expect(then()[0].once).toBe(undefined)
        await thing.turn('Wants it every time', false)
        expect(then()[0].once).toBe(true)
        await thing.turn('Hand it over', false)
        expect(then()).toStrictEqual([thanks as ActionData])
        thing.close()
      }
    })

    // "Do you want to help?" - "Yes" - "Can you swim?" - "No" - "Then take the boat."
    const boat = { id: 'boat', type: 'show-text', text: 'Then take the boat.' }
    const swim = {
      id: 'swim',
      type: 'ask',
      prompt: 'Can you swim?',
      options: [
        { id: 'can', label: 'Yes', actions: [] },
        { id: 'cannot', label: 'No', actions: [boat] },
      ],
    }
    const help = {
      id: 'help',
      type: 'ask',
      prompt: 'Do you want to help?',
      options: [
        { id: 'yes', label: 'Yes', actions: [swim] },
        { id: 'no', label: 'No', actions: [] },
      ],
    }

    await it('says at the top what a person asks and asks on, and leads there', async () => {
      const condition = { type: 'has-item', itemId: 'bell' }
      const hello = { id: 'hello', type: 'show-text', text: 'Hello' }
      const thanks = { id: 'thanks', type: 'show-text', text: 'Thank you!' }
      // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
      const block = { id: 'if', type: 'if', condition, then: [thanks], otherwise: [hello, help] } as object
      const thing = probe.openThing([
        { type: 'trigger', on: 'action-button' },
        { type: 'actions', actions: [block as ActionData] },
      ])
      expect(thing.asks(0)).toStrictEqual([
        'Then it asks: Do you want to help?',
        'Yes · No\nAfter “Yes”: Can you swim?',
      ])
      expect(thing.asks(1)).toBe(null)
      await thing.followAsks(0)
      expect(thing.pageTitle()).toBe('Otherwise')
      thing.close()
    })

    await it('asks on in an answer, says so on the rows, and lists every level to go back to', async () => {
      const thing = probe.openThing([{ type: 'actions', actions: [help as unknown as ActionData] }])
      expect(thing.subtitleOf('Ask: Do you want to help?')).toBe('After “Yes”: Can you swim?')
      await thing.open('Then')
      expect(thing.pageTitle()).toBe('Yes')
      // One page deep Back is the whole way.
      expect(await thing.wayBack()).toBe(null)
      await thing.openOnPage('Then', 1)
      expect(thing.pageTitle()).toBe('No')
      expect(await thing.wayBack()).toStrictEqual([
        'Sign',
        'Ask: Do you want to help? › Yes',
        'Ask: Can you swim? › No',
      ])
      await thing.choose('Ask: Do you want to help? › Yes')
      expect([thing.pageTitle(), thing.isOnPage()]).toStrictEqual(['Yes', true])
      await thing.openOnPage('Then', 1)
      await thing.wayBack()
      await thing.choose('Sign')
      expect(thing.isPageOpen()).toBe(false)
      thing.close()
    })

    await it('says on the deepest page that lists go no deeper, and only there', async () => {
      let list: ActionData[] = []
      for (let depth = BLOCK_MAX_DEPTH; depth > 0; depth--)
        list = [
          { ...help, id: `q${depth}`, options: [{ id: `a${depth}`, label: `To ${depth}`, actions: list }] },
        ] as never
      const thing = probe.openThing([{ type: 'actions', actions: list }])
      await thing.open('Then')
      for (let depth = 1; depth < BLOCK_MAX_DEPTH; depth++) {
        expect([thing.pageTitle(), thing.note()]).toStrictEqual([`To ${depth}`, ''])
        await thing.openOnPage('Then', 0)
      }
      expect(thing.pageTitle()).toBe(`To ${BLOCK_MAX_DEPTH}`)
      expect(thing.note()).toBe('Lists go no deeper than this (8). For more, add “Play a scene”.')
      thing.close()
    })

    await it('offers that only below words', async () => {
      const thing = probe.openThing([{ type: 'trigger', on: 'action-button' }])
      expect(thing.has('Let something happen after that')).toBe(false)
      thing.close()
    })
  })
}
