/**
 * An edit that arrives while somebody types in an action list (a peer
 * renaming a routine, say) redraws the rows. The focus and the cursor must
 * stay where they were. Needs GTK and a display, like the other probes.
 */

import type { ActionData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('EventActionListEditor — focus across an outside edit', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the typed-in row keeps focus and cursor')
      return
    }

    await it('keeps the focus and the cursor when the routine names change', async () => {
      const result = probe.focusAcrossRename()
      expect(result.redrawn).toBe(true)
      expect(result.focusedText).toBe('Hello there')
      expect(result.cursor).toBe(3)
    })

    await it('renames a looked-at thing on its row and keeps the cursor', async () => {
      const result = probe.focusAcrossThingRename()
      expect(result.title).toBe('Look at Chest')
      expect(result.focusedText).toBe('Hello there')
      expect(result.cursor).toBe(3)
    })

    await it('closes the step rows when a step is inserted elsewhere and keeps the focus on the page', async () => {
      const result = probe.focusAcrossStepInsert()
      expect(result.wasOpen).toBe(1)
      expect(result.open).toBe(0)
      expect(result.focusInList).toBe(true)
    })

    await it('says what other music and another mood do, and why nothing happens', async () => {
      const steps: ActionData[] = [
        { id: 'a', type: 'change-music', to: 'sound', soundId: 'sad' },
        { id: 'b', type: 'change-music', to: 'sound', soundId: '' },
        { id: 'c', type: 'change-music', to: 'map' },
        { id: 'd', type: 'change-mood', mood: 'night' },
      ]
      const stays = 'Stays on this map until a step changes it again'
      expect(probe.cardsOf(steps)).toStrictEqual([
        { title: 'The music changes: Sad song', skipped: false, rows: ['What plays', 'Music', stays] },
        { title: 'The music changes: …', skipped: true, rows: ['What plays', 'Music', stays] },
        { title: 'The music of the map plays again', skipped: false, rows: ['What plays'] },
        { title: 'The mood changes: Night', skipped: false, rows: ['Mood', stays] },
      ])
      const off = probe.cardsOf([steps[2], steps[3]], { moodsOff: true })
      expect(off.map(({ skipped, rows }) => [skipped, rows.at(-1)])).toStrictEqual([
        [false, 'What plays'],
        [true, 'Switched off in Game › Rules'],
      ])
    })

    await it('says below a step whom it means, only where several can play', async () => {
      const steps: ActionData[] = [
        { id: 'a', type: 'change-gold', amount: 5 },
        { id: 'b', type: 'set-flag', flag: 'x', value: true },
      ]
      const line = 'Only for whoever set this off.'
      const saidIn = (players: number) => probe.cardsOf(steps, { players }).map(({ rows }) => rows.includes(line))
      expect([saidIn(1), saidIn(2)]).toStrictEqual([
        [false, false],
        [true, false],
      ])
    })

    await it('says whom a step means once, below who it is where the step has that', async () => {
      const steps: ActionData[] = [
        { id: 'a', type: 'leave-trace', tiles: 4 },
        { id: 'b', type: 'show-sign', target: 'player', sign: 'heart' },
        { id: 'c', type: 'move-route', target: 'player', steps: [] },
      ]
      const said = probe
        .cardsOf(steps, { players: 2 })
        .map(({ rows }) => rows.flatMap((title, at) => (/whoever set this off/i.test(title) ? [rows[at - 1]] : [])))
      expect(said).toStrictEqual([
        ['It lies there until the game ends. A game that is loaded begins with a clean floor.'],
        ['Over whom'],
        ['Who walks'],
      ])
    })

    await it('shows an action of a newer version and leaves it as it was', async () => {
      const { title, skipped, info, stored } = probe.openNewerAction()
      expect([title, skipped, info]).toStrictEqual(['From a newer version', true, 'This app does not know this action'])
      expect(stored).toStrictEqual([
        { id: 'f', type: 'fly', height: 3 },
        { id: 'w', type: 'wait', ms: 700 },
      ])
    })

    await it('keeps the open card when the project changes but its components do not', async () => {
      expect(probe.cardAcrossProjectChange('flag')).toStrictEqual({ kept: true, open: true })
    })

    await it('stays as it is when somebody is put on a map, and offers them', async () => {
      expect(probe.cardAcrossNewThing()).toStrictEqual({ kept: true, offered: 2 })
    })

    await it('shows the words of a sign first and keeps the order they are stored in', async () => {
      const { first, stored } = probe.editFirstCardOfSign()
      expect(first).toBe('Dialogue')
      expect(stored).toStrictEqual([
        { type: 'collision' },
        { type: 'trigger', on: 'action-button' },
        { type: 'dialogue', lines: ['New'] },
      ])
    })

    await it('offers a question beside the words, and puts it behind the steps there are', async () => {
      const types = (stored: ReturnType<typeof probe.askBesideWords>['stored']) =>
        stored.map((components) =>
          components.flatMap(({ type, actions }) =>
            type === 'actions' ? (actions as ActionData[]).map((action) => action.type) : [],
          ),
        )
      expect(types(probe.askBesideWords().stored)).toStrictEqual([['ask']])
      const wait = { id: 'w', type: 'wait', ms: 500 }
      const list = { type: 'actions', actions: [wait] }
      expect(types(probe.askBesideWords(list).stored)).toStrictEqual([['wait', 'ask']])
    })

    await it('offers no question to an enemy, whose steps run when it is beaten', async () => {
      expect(probe.askBesideWords({ type: 'hostile' }, { type: 'trigger', on: 'defeated' }).offered).toBe(false)
    })

    await it('keeps the open card when a component the thing does not use is switched off', async () => {
      expect(probe.cardAcrossProjectChange('other-off')).toStrictEqual({ kept: true, open: true })
    })

    await it('takes the card away when its own component is switched off', async () => {
      expect(probe.cardAcrossProjectChange('own-off').kept).toBe(false)
    })
  })

  await describe('EventActionListEditor — the end of the game', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the card of the end')
      return
    }
    const LATE = 'Nothing after this happens. Move this step to the bottom.'

    await it('leads to the credits', async () => {
      const { rows, went } = probe.endingCard({ stepBehind: false })
      expect(rows.includes('Text at the end')).toBe(true)
      expect(rows.includes(LATE)).toBe(false)
      expect(went).toStrictEqual(['mode game', 'game-section about'])
    })

    await it('says that a step behind it never runs, and marks that step', async () => {
      const { rows, skippedSteps } = probe.endingCard({ stepBehind: true })
      expect(rows.includes(LATE)).toBe(true)
      expect(skippedSteps).toBe(1)
    })

    await it('says it of a door, and of an "if" that is a door both ways', async () => {
      const door = { id: 'd', type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 } as const
      const condition = { type: 'flag-is', flag: 'f', equals: true } as const
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block, never a function.
      const both = { id: 'i', type: 'if', condition, then: [door], otherwise: [{ ...door, id: 'o' }] } as const
      for (const end of [door, both] as unknown as ActionData[]) {
        const { rows, skippedSteps, behind } = probe.endingCard({ stepBehind: true, end })
        expect(rows.includes(LATE)).toBe(true)
        expect(skippedSteps).toBe(1)
        expect(behind).toBe('This never happens: the list ends before it.')
      }
      // biome-ignore lint/suspicious/noThenProperty: see above.
      const maybe = { id: 'i', type: 'if', condition, then: [door] } as unknown as ActionData
      const card = probe.endingCard({ stepBehind: true, end: maybe })
      expect(card.rows.includes(LATE)).toBe(false)
      expect(card.behind).toBe('')
    })

    await it('offers no way out of a dialog with an unsaved draft', async () => {
      const { rows, went } = probe.endingCard({ stepBehind: false, mayLeave: false })
      expect(rows.includes('Edit credits')).toBe(false)
      expect(went).toStrictEqual([])
    })
  })

  await describe('ComponentInspector — what one edit writes', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the untouched fields stay unset')
      return
    }

    await it('writes the edited field and leaves the untouched ones unset', async () => {
      expect(probe.dataAfterEditingOneField()).toStrictEqual({ type: 'demo', speed: 7 })
    })

    await it('goes to a new action, which may be below the edge', async () => {
      expect(probe.focusAfterAdding()).toBe('give-item')
    })

    await it('goes to the words of a new answer, not to the head of the card', async () => {
      expect(probe.focusAfterAddingAnswer()).toBe('Answer 3')
    })

    await it('gives a gift once or every time, by the switch on its card', async () => {
      const [first, always] = ['Your hero gets 1× Sword, only the first time', 'Your hero gets 1× Sword']
      expect(probe.giftOnlyTheFirstTime()).toStrictEqual([
        { title: first, once: true },
        { title: always, once: undefined },
        { title: first, once: true },
      ])
    })
  })

  await describe('EventActionListEditor — what is only made once somebody looks', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('fills a card when it opens and a menu when it is pressed, and the host hears nothing of it', async () => {
      const { closed, opened, stored } = probe.cardsBeforeAndAfterOpening()
      expect(closed).toStrictEqual({ fields: [[], [], []], menus: [false, false, false] })
      expect(opened.fields[0]).toStrictEqual(['Text', 'Who speaks', 'Only the first time'])
      expect([opened.fields[1].at(-1), opened.fields[2][0]]).toStrictEqual(['Only the first time', 'Target'])
      expect(opened.menus).toStrictEqual([true, false, false])
      expect(stored).toBe(0)
    })

    await it('draws a thing for Full view once its page is shown', async () => {
      expect(probe.fullViewOnHiddenPage()).toStrictEqual({ hidden: 1, shown: 2 })
    })
  })

  await describe('EventActionListEditor — a friend edits while a list to choose from is open', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('closes it with a word when the action is gone, and gives nothing to the next one', async () => {
      const { isOpen, said, stored } = probe.pickWhileFriendEdits(probe.FRIENDS_EDITS.removed)
      expect(isOpen).toBe(false)
      expect(said).toStrictEqual(['["","",true]'])
      expect(stored).toBeNull()
    })

    await it('leaves it open when the action is still there, and the choice goes into it', async () => {
      const { isOpen, said, stored } = probe.pickWhileFriendEdits(probe.FRIENDS_EDITS.bigger)
      expect(isOpen).toBe(true)
      expect(said).toStrictEqual([])
      expect(stored).toStrictEqual([
        ['one', 'apple'],
        ['two', ''],
      ])
    })
  })
}
