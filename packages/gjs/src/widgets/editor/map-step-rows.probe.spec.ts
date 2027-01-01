/** What the steps answered on a map write, warn of and ask: teleport, look and walk. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const LEFT = 'Tiles from the left'
const TOP = 'Tiles from the top'

const GO = { id: 'go', type: 'teleport', targetMapId: 'cave', targetTileX: 4, targetTileY: 7 }
const LOOK = { id: 'look', type: 'camera-look-at' }
const WALK = { id: 'walk', type: 'move-route', target: 'this', steps: [{ kind: 'walk', dir: 'up', tiles: 2 }] }

export default async () => {
  await describe('the steps that are answered on a map', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./map-step-rows.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the rows of the steps')
      return
    }
    type Opened = Awaited<ReturnType<typeof probe.openSteps>>
    const withSteps = async (
      steps: readonly object[],
      options: Parameters<typeof probe.openSteps>[1],
      look: (card: Opened) => Promise<void>,
    ) => {
      const card = await probe.openSteps(steps, options)
      try {
        await look(card)
      } finally {
        card.close()
      }
    }

    await it('stores each number of a teleport in its place', async () => {
      await withSteps([GO], { fullView: true }, async (card) => {
        await card.setNumber(LEFT, 5)
        expect(card.step()).toStrictEqual({ ...GO, targetTileX: 5 })
        await card.setNumber(TOP, 9)
        expect(card.step()).toStrictEqual({ ...GO, targetTileX: 5, targetTileY: 9 })
      })
    })

    await it('stores which way a teleport arrives, and nothing for none', async () => {
      await withSteps([GO], {}, async (card) => {
        await card.choose('Arrive facing', 'Left')
        expect(card.step()).toStrictEqual({ ...GO, facing: 'left' })
        await card.choose('Arrive facing', '(None)')
        expect('facing' in (card.step() ?? {})).toBe(false)
      })
    })

    await it('stores the map of a teleport picked from the list', async () => {
      await withSteps([GO], { canPick: false }, async (card) => {
        expect(card.choice('Goes to')).toBe('Cave')
        await card.choose('Goes to', 'Wood')
        expect(card.step()).toStrictEqual({ ...GO, targetMapId: 'wood' })
      })
    })

    await it('warns of a teleport to a map that is gone, and of no other', async () => {
      await withSteps([{ ...GO, targetMapId: 'burnt' }], {}, async (card) => {
        expect(card.hasWarning('Goes to')).toBe(true)
      })
      await withSteps([GO], {}, async (card) => {
        expect(card.hasWarning('Goes to')).toBe(false)
      })
    })

    await it('comes back to the row that asked', async () => {
      await withSteps([GO], {}, async (card) => {
        expect(await card.comeBack('go')).toBe('Goes to')
      })
      await withSteps([WALK], {}, async (card) => {
        expect(await card.comeBack('walk')).toBe('The way')
      })
    })

    await it('asks from a page for the step on that page, and closes it for the map', async () => {
      await withSteps([{ id: 'twice', type: 'repeat', times: 2, actions: [GO] }], {}, async (card) => {
        const path = [{ action: 'twice', body: 'actions' }]
        await card.comeBack('go', path)
        await card.tap('Goes to')
        expect(card.asks[0].place).toStrictEqual({ path, action: 'go' })
        expect(card.hasPage()).toBe(true)
        card.asks[0].leave()
        await card.pageClosed()
        expect(card.hasPage()).toBe(false)
      })
    })

    await it('stores what the camera looks at, without what only the old target had', async () => {
      await withSteps([{ ...LOOK, target: 'tile', tileX: 3, tileY: 4 }], {}, async (card) => {
        await card.choose('Target', 'A thing')
        expect(card.step()).toStrictEqual({ ...LOOK, target: 'placement', targetPlacementId: '' })
        await card.pickThing('Mia')
        expect(card.step()).toStrictEqual({ ...LOOK, target: 'placement', targetPlacementId: 'mia' })
        await card.choose('Target', 'Back to the player')
        expect(card.step()).toStrictEqual({ ...LOOK, target: 'player' })
      })
    })

    await it('stores how fast the camera moves and how long it waits', async () => {
      await withSteps([{ ...LOOK, target: 'player' }], {}, async (card) => {
        expect(card.choice('How fast it moves')).toBe('Normal')
        expect(card.choice('How long it waits there')).toBe('A moment')
        await card.choose('How fast it moves', 'Gentle')
        expect(card.step()).toStrictEqual({ ...LOOK, target: 'player', easeMs: 700 })
        await card.choose('How long it waits there', 'A while')
        expect(card.step()).toStrictEqual({ ...LOOK, target: 'player', easeMs: 700, holdMs: 2000 })
        expect(card.times()).toBe(2)
      })
      await withSteps([{ ...LOOK, target: 'player', easeMs: 333, holdMs: 1234 }], {}, async (card) => {
        expect(card.choice('How fast it moves')).toBe('Its own speed')
        expect(card.choice('How long it waits there')).toBe('Its own time')
      })
    })

    await it('warns when the thing to look at is gone or on another map', async () => {
      const gone = 'The game skips this step. Pick another thing.'
      const elsewhere = 'This thing is on another map. The game skips this step here.'
      for (const [targetPlacementId, warning] of [
        ['burnt', gone],
        ['owl', elsewhere],
        ['mia', null],
        ['', null],
      ]) {
        await withSteps([{ ...LOOK, target: 'placement', targetPlacementId }], {}, async (card) => {
          const warnings = card.titles().filter((title) => title === gone || title === elsewhere)
          expect(warnings).toStrictEqual(warning === null ? [] : [warning])
        })
      }
    })

    await it('stores both numbers of a place to look at, within the map', async () => {
      await withSteps([{ ...LOOK, target: 'tile' }], { fullView: true }, async (card) => {
        expect(card.range(LEFT)).toStrictEqual([0, 0, 9])
        expect(card.range(TOP)).toStrictEqual([0, 0, 7])
        await card.setNumber(TOP, 6)
        expect(card.step()).toStrictEqual({ ...LOOK, target: 'tile', tileX: 0, tileY: 6 })
      })
    })

    await it('shows a place outside the map as it is stored, and the numbers only where they are wanted', async () => {
      const outside = { ...LOOK, target: 'tile', tileX: -3, tileY: 20 }
      await withSteps([outside], { fullView: true }, async (card) => {
        expect(card.range(LEFT)).toStrictEqual([-3, -3, 9])
        expect(card.range(TOP)).toStrictEqual([0, 20, 20])
      })
      await withSteps([outside], { canPick: false }, async (card) => {
        expect(card.titles()).toContain(LEFT)
        expect(card.titles()).not.toContain('Where on the map')
      })
      await withSteps([outside], {}, async (card) => {
        expect(card.titles()).not.toContain(LEFT)
      })
    })

    await it('stores who walks and the two switches', async () => {
      await withSteps([WALK], {}, async (card) => {
        expect(card.isOn('Wait until the walk is over')).toBe(true)
        expect(card.isOn('Walk through walls')).toBe(false)
        await card.flip('Walk through walls')
        expect(card.step()).toStrictEqual({ ...WALK, throughWalls: true })
        await card.flip('Wait until the walk is over')
        expect(card.step()).toStrictEqual({ ...WALK, throughWalls: true, wait: false })
        await card.choose('Who walks', 'The player')
        expect(card.step()).toStrictEqual({ ...WALK, throughWalls: true, wait: false, target: 'player' })
      })
    })

    await it('warns of whoever cannot walk and of a way without a step', async () => {
      const removed = 'Pick another thing, or the game skips this walk.'
      const elsewhere = 'Pick a thing on this map, or the game skips this walk here.'
      const stiff = 'Give this thing “Movement” or pick another one: it cannot walk.'
      const stiffSelf = 'Give this thing “Movement” or choose another walker: it cannot walk.'
      const empty = 'Open “The way” and add a step, or nobody moves.'
      const all = [removed, elsewhere, stiff, stiffSelf, empty]
      const other = (targetPlacementId: string) => ({ ...WALK, target: 'placement', targetPlacementId })
      const cases: [object, boolean, string[]][] = [
        [WALK, true, []],
        [WALK, false, [stiffSelf]],
        [other('mia'), true, []],
        [other('burnt'), true, [removed]],
        [other('owl'), true, [elsewhere]],
        [{ ...other('stone'), steps: [] }, true, [stiff, empty]],
      ]
      for (const [step, ownerWalks, wanted] of cases) {
        await withSteps([step], { ownerWalks }, async (card) => {
          const titles = card.titles()
          expect(titles.filter((title) => all.includes(title))).toStrictEqual(wanted)
          // The one about the steps stands below the way.
          if (wanted.includes(empty)) expect(titles.indexOf(empty)).toBeGreaterThan(titles.indexOf('Step by step'))
        })
      }
    })

    await it('says who walks when it asks for the way', async () => {
      for (const [target, who] of [
        [{ target: 'this' }, 'Tom'],
        [{ target: 'player' }, 'the player'],
        [{ target: 'placement', targetPlacementId: 'mia' }, 'Mia'],
      ] as const) {
        await withSteps([{ ...WALK, ...target }], {}, async (card) => {
          await card.tap('The way')
          const { question } = card.asks[0]
          expect(question.kind === 'way' && question.who).toBe(who)
        })
      }
    })

    await it('opens the steps of a way as a page', async () => {
      await withSteps([WALK], {}, async (card) => {
        expect(card.hasPage()).toBe(false)
        await card.tap('Step by step')
        expect(card.hasPage()).toBe(true)
        expect(card.shown()).toContain('Walk 2 tiles up')
      })
    })

    await it('shows the walk on the map that was changed last', async () => {
      const second = { ...WALK, id: 'second' }
      await withSteps([WALK, second], {}, async (card) => {
        await card.open(1)
        expect(card.walks.at(-1)).toBe('walk,second')
        await card.flip('Walk through walls')
        expect(card.walks.at(-1)).toBe('walk')
      })
    })
  })
}
