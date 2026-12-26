/** The generated rows of a component on real widgets: nothing cut, no bare heading. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('component rows — measured by GTK', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./component-rows.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the choices of an enemy, the note of "Can be hit"')
      return
    }

    await it('cuts no choice, in the sidebar or on a phone', async () => {
      // The 300 px sidebar and the 360 px sheet, less the page margins.
      for (const width of [276, 336]) {
        expect(probe.readRows('hostile', width).cut).toStrictEqual([])
        expect(probe.readRows('npc-route', width).cut).toStrictEqual([])
      }
    })

    await it('says something under "Can be hit"', async () => {
      expect(probe.readRows('hurtbox', 336).words).toContain('Hits take hearts away.')
    })

    await it('shows the rows in the order of the fields, also after a list of lines', async () => {
      const { words } = probe.readRows('dialogue', 336)
      const order = ['What it says', 'Add a line', 'Who speaks']
      expect([...new Set(words)].filter((word) => order.includes(word))).toStrictEqual(order)
    })

    await it('says who comes along by name, where the thing is known', async () => {
      expect(probe.friendTitles('Anna')).toStrictEqual(['Anna comes along'])
    })

    await it('gives an enemy all it needs in one step, and takes it back in one', async () => {
      const { steps, note, after } = probe.enemyAndBack()
      expect(steps.map((types) => [...types].sort())).toStrictEqual([
        ['dialogue', 'hostile', 'hurtbox', 'stats'],
        ['dialogue'],
      ])
      expect(note).toBe('It chases your hero and does not talk.')
      expect(after || null).toBe(null)
    })

    await it('says of a thing in the Library what is different on a map, and nothing untrue', async () => {
      const words = 'On “Meadow, Cats &amp; &lt;Dogs&gt;” it says something else. The map at the top leads there.'
      const other = 'On “Meadow, Cats &amp; &lt;Dogs&gt;” this is different. The map at the top leads there.'
      const none = 'It has nothing to say yet. Write some words here.'
      expect(probe.noteOfOwnOnMaps()).toStrictEqual([words, null, other, none, null, null])
    })

    await it('says of somebody without words that they are missing, until there are some', async () => {
      expect(probe.noteOfWords()).toStrictEqual(['It has nothing to say yet. Write some words here.', null, null])
    })

    await it('says what an enemy leaves behind, and a tap makes the action that gives it', async () => {
      const said = ['Nothing yet. Choose what your hero gets for beating it.', 'Not chosen yet', 'Gem']
      const given = { said, on: 'defeated', steps: 1 }
      expect(probe.lootOfAnEnemy([{ type: 'hostile' }])).toStrictEqual(given)
      // A person who became an enemy.
      const words = { type: 'dialogue', lines: ['Hi'] }
      expect(probe.lootOfAnEnemy([words, { type: 'trigger', on: 'action-button' }, { type: 'hostile' }])).toStrictEqual(
        given,
      )
      expect(probe.lootOfAnEnemy([words]).said).toStrictEqual([null, null, null])
    })

    await it('says one number for what an enemy does to the hero', async () => {
      const { before, after } = probe.rowsOfAnEnemy()
      expect([before.includes('Attack'), before.includes('Touch damage')]).toStrictEqual([true, false])
      expect([after.includes('Attack'), after.includes('Touch damage')]).toStrictEqual([false, true])
    })

    await it('gives words what sets them off, says so, and not to the hero', async () => {
      const { steps, note } = probe.giveWords(false)
      expect(steps).toStrictEqual([['visual', 'dialogue', 'trigger']])
      expect(note).toBe('This came along: When it happens')
      expect(probe.giveWords(true)).toStrictEqual({ steps: [['visual', 'dialogue']], note: null })
    })

    await it('offers to mend words that nothing sets off', async () => {
      expect(probe.mendWords(false)).toStrictEqual([['dialogue', 'trigger']])
      expect(probe.mendWords(true)).toBe(null)
    })

    await it('says when a thing is there, and nothing of it for the hero and the spot one starts at', async () => {
      const when = { type: 'flag-is', flag: 'open' }
      expect(probe.presenceWords([])).toBe('Always there')
      expect(probe.presenceWords([{ type: 'presence', when }])).toBe('When “Gate open” is true')
      // Still to be picked: in the game it is there as well.
      expect(probe.presenceWords([{ type: 'presence', when: { ...when, flag: '' } }])).toBe('Always there')
      expect(probe.presenceWords([], true)).toBe(null)
      expect(probe.presenceWords([{ type: 'spawn-point' }])).toBe(null)
      expect(probe.offeredAbilities()).not.toContain('presence')
    })

    await it('stores when a thing is there, and "always" only where the Library says something else', async () => {
      const presence = { type: 'presence', when: { type: 'flag-is', flag: 'open' } }
      expect(probe.changePresence(false)).toStrictEqual({ stored: [presence, null], staysTheSame: true })
      expect(probe.changePresence(true)).toStrictEqual({ stored: [presence, { type: 'presence' }], staysTheSame: true })
    })

    await it('asks for a time in seconds, and leaves an old one alone that is only looked at', async () => {
      expect(probe.attackTime(2500, '1.2')).toStrictEqual({
        shown: ['2.50', 'Seconds'],
        afterLook: [],
        changes: [1200],
      })
      expect(probe.attackTime(1333, '1.333')).toStrictEqual({ shown: ['1.333', 'Seconds'], afterLook: [], changes: [] })
    })
  })
}
