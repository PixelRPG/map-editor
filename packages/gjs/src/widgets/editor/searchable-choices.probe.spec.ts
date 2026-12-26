/** The search field of a long chooser, on the "Add action" one. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import { ACTION_TYPES, BLOCK_MAX_DEPTH } from '@pixelrpg/engine'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Searching a chooser', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./searchable-choices.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: typing finds an action')
      return
    }

    await it('starts with what is used most and finds the rest by any word for it', async () => {
      const chooser = probe.openActionChooser(false)
      expect(chooser.headings()[0]).toBe('Often used')
      expect(chooser.rows().length).toBe(ACTION_TYPES.length)
      chooser.type('DOOR')
      expect(chooser.rows()).toStrictEqual(['Go to another place'])
      expect(chooser.headings()).toStrictEqual(['Often used'])
      chooser.type('loot')
      expect(chooser.rows()).toStrictEqual(['Your hero gets an item'])
      chooser.type('xyz')
      expect(chooser.rows()).toStrictEqual([])
      expect(chooser.headings()).toStrictEqual(['Nothing found'])
      chooser.type('')
      expect(chooser.rows().length).toBe(ACTION_TYPES.length)
      chooser.close()
    })

    await it('says where a page of the game is to whoever looks for it among the actions', async () => {
      const chooser = probe.openActionChooser(false)
      const said = ['Task', 'rules', 'xyz'].map((word) => {
        chooser.type(word)
        return [...chooser.rows(), ...chooser.headings()]
      })
      expect(said).toStrictEqual([
        ['This is not an action. You find “Tasks” under Game › Tasks.'],
        ['This is not an action. You find “Rules” under Game › Rules.'],
        ['Nothing found'],
      ])
      chooser.close()
    })

    await it('says why there is no question so deep only to whoever looks for one', async () => {
      const chooser = probe.openActionChooser(false, BLOCK_MAX_DEPTH)
      const note = 'Lists go no deeper than this (8). For more, add “Play a scene”.'
      expect(chooser.rows().at(-1)).toBe(note)
      chooser.type('xyz')
      expect(chooser.rows()).toStrictEqual([])
      expect(chooser.headings()).toStrictEqual(['Nothing found'])
      chooser.type('question')
      expect(chooser.rows()).toStrictEqual([note])
      chooser.enter()
      expect(chooser.chosen).toStrictEqual([])
      chooser.close()
    })

    await it('takes the first hit on Enter, and nothing before a word is typed', async () => {
      const chooser = probe.openActionChooser(false)
      chooser.enter()
      expect(chooser.chosen).toStrictEqual([])
      chooser.type('walk')
      chooser.enter()
      expect(chooser.chosen).toStrictEqual(['move-route'])
      chooser.close()
    })

    await it('finds words from their start only: "end" is not in "friend"', async () => {
      const chooser = probe.openActionChooser(false)
      chooser.type('end')
      expect(chooser.rows()).toStrictEqual(['The game ends'])
      chooser.close()
    })

    await it('forgives a slip of the finger where nothing else fits', async () => {
      const chooser = probe.openActionChooser(false)
      chooser.type('dorr')
      expect(chooser.rows()).toStrictEqual(['Go to another place'])
      chooser.close()
    })

    await it('keeps the keyboard where the word is', async () => {
      const chooser = probe.openActionChooser(true)
      chooser.typeFromList('w')
      expect(chooser.startsInField()).toBe(true)
      expect(chooser.isMarked()).toBe(false)
      chooser.clear()
      expect(chooser.startsInField()).toBe(true)
      chooser.close()
    })

    await it('begins in the field for a mouse and on the list for a finger', async () => {
      const mouse = probe.openActionChooser(false)
      expect(mouse.startsInField()).toBe(true)
      mouse.close()
      const finger = probe.openActionChooser(true)
      expect(finger.startsInField()).toBe(false)
      finger.close()
    })

    const choice = (label: string, heading?: string) => ({ value: label.toLowerCase(), label, heading })
    const animals = ['Ape', 'Bear', 'Cat', 'Dog', 'Elk', 'Fox', 'Goat', 'Hen'].map((name) => choice(name, 'Animals'))

    await it('puts the word itself before what only begins like it, and takes it on Enter', async () => {
      const ground = [choice('Doorstep', 'Ground'), choice('Doormat', 'Ground'), choice('Red door', 'Ground')]
      const list = probe.openList({
        title: 'Pick',
        emptyText: '',
        choices: () => [...ground, ...animals, choice('Door', 'Houses'), choice('Doors and windows', 'Houses')],
      })
      list.type('door')
      expect(list.rows()).toStrictEqual(['Red door', 'Doorstep', 'Doormat', 'Door', 'Doors and windows'])
      list.type('doors')
      expect(list.headings()).toStrictEqual(['Houses', 'Ground'])
      expect(list.rows()).toStrictEqual(['Doors and windows', 'Doorstep'])
      list.type('')
      expect(list.headings()).toStrictEqual(['Ground', 'Animals', 'Houses'])
      expect(list.rows().slice(0, 4)).toStrictEqual(['Doorstep', 'Doormat', 'Red door', 'Ape'])
      list.type('door')
      list.enter()
      expect(list.chosen).toStrictEqual(['red door'])
      list.close()
    })

    await it('finds one of 120 things the game remembers, with the way to a new one above them', async () => {
      const flags = Array.from({ length: 120 }, (_, i) => ({
        value: `f${i}`,
        label: `Lamp ${i}`,
        kind: 'yes-no' as const,
      }))
      const list = probe.openFlags({ flags, createFlag: () => 'new' } as never, 'f3')
      expect(list.rows()[0]).toBe('New…')
      list.type('lamp 117')
      list.enter()
      expect(list.chosen).toStrictEqual(['f117'])
      list.close()
    })

    await it("has the way to a sound of one's own above a long list, whatever is typed", async () => {
      const refOptions = {
        sounds: [...animals, choice('Door opens'), choice('Door closes'), choice('Step'), choice('Splash')].map(
          (one) => ({ ...one, heading: undefined, kind: 'sfx' as const }),
        ),
        recordSound: async () => null,
        importSound: async () => null,
      }
      const list = probe.openSounds(refOptions)
      expect(list.rows().slice(0, 3)).toStrictEqual(['Record a sound…', 'Add a sound…', 'Ape'])
      list.type('door')
      expect(list.rows()).toStrictEqual(['Record a sound…', 'Add a sound…', 'Door opens', 'Door closes'])
      list.close()
    })
  })
}
