/** Somebody says what the tiles of a sheet are. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** The starter's sheet, see `piece-marking.probe.spec.ts`: the lower half of a tree. */
const TRUNK = { col: 13, row: 11, columns: 1, rows: 1 }

async function chosenSpecs(probe: typeof import('./tile-words.probe.ts')) {
  await describe('the tile that is chosen on the sheet', async () => {
    await it('is one tile also of a tree, has the ring, and its properties are shown', async () => {
      const sheet = await probe.openSheet()
      expect([sheet.ringed(), sheet.title()]).toStrictEqual([null, 'No tile selected'])
      sheet.press(TRUNK.col, TRUNK.row)
      expect(sheet.ringed()).toStrictEqual(TRUNK)
      expect(sheet.title() === 'No tile selected').toBe(false)
      sheet.closeSheet()
      expect([sheet.ringed(), sheet.title()]).toStrictEqual([null, 'No tile selected'])
      sheet.close()
    })

    await it('has a card below the sheet on a phone, with the place for the questions about it', async () => {
      const sheet = await probe.openSheet()
      sheet.onPhone()
      expect(sheet.card().isOpen).toBe(false)
      sheet.press(TRUNK.col, TRUNK.row)
      const title = sheet.title()
      expect(sheet.card()).toStrictEqual({ isOpen: true, title, saysTwice: false, hasBrushes: false })
      sheet.collect()
      expect(sheet.card().title).toBe('Tap all the tiles that belong to it')
      sheet.stop()
      expect(sheet.card()).toStrictEqual({
        isOpen: false,
        title: 'No tile selected',
        saysTwice: false,
        hasBrushes: true,
      })
      sheet.close()
    })

    await it('keeps its ring when the sheet is loaded again, and after a brush was in hand', async () => {
      const sheet = await probe.openSheet()
      sheet.press(TRUNK.col, TRUNK.row)
      await sheet.loadAgain()
      expect(sheet.ringed()).toStrictEqual(TRUNK)
      sheet.paintWalls()
      expect(sheet.ringed()).toBe(null)
      sheet.stop()
      expect(sheet.ringed()).toStrictEqual(TRUNK)
      sheet.close()
    })
  })
}

async function hintSpecs(probe: typeof import('./tile-words.probe.ts')) {
  await it('says what to do with a brush in hand, also to a finger', async () => {
    const sheet = await probe.openSheet()
    expect(sheet.hint()).toBe(null)
    sheet.paintWalls()
    expect(sheet.hint()).toBe(
      'Tap the tiles the hero cannot walk through. Drag for many. With a finger, hold first and then drag.',
    )
    sheet.collect()
    expect(sheet.hint()).toBe(null)
    sheet.close()
  })
}

async function bridgeSpecs(probe: typeof import('./tile-words.probe.ts')) {
  await describe('the bridge brush', async () => {
    await it('shows the bridges, makes some of a stroke, and takes away where it starts on one', async () => {
      const sheet = await probe.openSheet()
      const had = sheet.bridges()
      const [first, second] = sheet.tagged('tree')
      expect(sheet.lit()).toStrictEqual([])
      sheet.build()
      expect(had.length).toBeGreaterThan(0)
      expect(sheet.lit()).toStrictEqual(had)
      sheet.stroke([first, second])
      expect(sheet.lit()).toStrictEqual(sheet.bridges())
      expect(sheet.lit().length).toBe(had.length + 2)
      sheet.stroke([second, had[0]])
      expect(sheet.bridged).toStrictEqual([
        [[first, second], true],
        [[second, had[0]], false],
      ])
      sheet.stop()
      expect(sheet.lit()).toStrictEqual([])
      sheet.tap(first)
      sheet.pressBridge(false)
      expect(sheet.bridged[2]).toStrictEqual([[first], false])
      sheet.close()
    })
  })
}

export default async () => {
  await describe('the words of a tile', async () => {
    const probe = isGjs ? await import('./tile-words.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: somebody says what a tile is')
      return
    }
    await chosenSpecs(probe)
    await bridgeSpecs(probe)
    await hintSpecs(probe)

    await it('are shown in the language of the app and written on Enter', async () => {
      const sheet = await probe.openSheet()
      const [tree] = sheet.tagged('tree')
      sheet.tap(tree)
      expect(sheet.words()).toBe('Tree')
      sheet.type('Tree, Hideout')
      sheet.enter()
      // “nature” only sorts: it is not shown, and not lost.
      expect(sheet.saved).toStrictEqual([{ [tree]: ['nature', 'tree', 'Hideout'] }])
      sheet.close()
    })

    await it('go to the tile they were typed for when the next one is picked', async () => {
      const sheet = await probe.openSheet()
      const [first, second] = sheet.tagged('tree')
      sheet.tap(first)
      sheet.type('Hideout')
      sheet.tap(second)
      await sheet.leave()
      expect(sheet.saved).toStrictEqual([{ [first]: ['nature', 'Hideout'] }])
      expect(sheet.words()).toBe('Tree')
      sheet.close()
    })

    for (const way of ['closeSheet', 'leave', 'turnPage'] as const) {
      await it(`are stored for one tile without Enter: ${way}`, async () => {
        const sheet = await probe.openSheet()
        const [tree] = sheet.tagged('tree')
        sheet.tap(tree)
        sheet.type('Hideout')
        await sheet[way]()
        expect(sheet.saved).toStrictEqual([{ [tree]: ['nature', 'Hideout'] }])
        sheet.close()
      })
    }

    await it('stay in the field while a friend changes the tile, and both count', async () => {
      const sheet = await probe.openSheet()
      const [tree] = sheet.tagged('tree')
      sheet.tap(tree)
      sheet.type('Tree, Hideout')
      sheet.friendCalls(tree, ['nature', 'tree', 'Swing'])
      expect(sheet.words()).toBe('Tree, Hideout')
      await sheet.leave()
      expect(sheet.saved).toStrictEqual([{ [tree]: ['nature', 'tree', 'Swing', 'Hideout'] }])
      expect(sheet.words()).toBe('Tree, Swing, Hideout')
      sheet.close()
    })

    await it('go to all collected tiles, and the next thing starts with none', async () => {
      const sheet = await probe.openSheet()
      const [first, second, third] = sheet.tagged('tree')
      sheet.collect()
      sheet.stroke([first, second])
      sheet.stroke([third])
      expect(sheet.lit()).toStrictEqual([first, second, third])
      // The same tile again takes it out.
      sheet.stroke([second])
      expect(sheet.lit()).toStrictEqual([first, third])
      expect(sheet.title()).toBe('2 tiles')
      sheet.type('Hideout')
      sheet.enter()
      expect(sheet.saved).toStrictEqual([{ [first]: ['nature', 'Hideout'], [third]: ['nature', 'Hideout'] }])
      expect(sheet.lit()).toStrictEqual([])
      expect(sheet.words()).toBe('')
      sheet.close()
    })

    await it('wait for a tile that was forgotten', async () => {
      const sheet = await probe.openSheet()
      const [first, second] = sheet.tagged('tree')
      sheet.collect()
      sheet.stroke([first])
      sheet.type('Cave')
      await sheet.leave()
      sheet.stroke([second])
      expect(sheet.words()).toBe('Cave')
      expect(sheet.saved).toStrictEqual([])
      sheet.done()
      expect(sheet.saved).toStrictEqual([{ [first]: ['nature', 'Cave'], [second]: ['nature', 'Cave'] }])
      expect(sheet.title()).toBe('No tile selected')
      sheet.close()
    })

    for (const way of ['stop', 'paintWalls', 'closeSheet', 'turnPage', 'openOther', 'saveAll'] as const) {
      await it(`are stored for collected tiles without Enter: ${way}`, async () => {
        const sheet = await probe.openSheet()
        const [first] = sheet.tagged('tree')
        sheet.collect()
        sheet.stroke([first])
        sheet.type('Cave')
        await sheet.leave()
        expect(sheet.saved).toStrictEqual([])
        sheet[way]()
        // Saving, as a look into another window does, is no end: the tiles stay in hand.
        if (way === 'saveAll') expect([sheet.words(), ...sheet.lit()]).toStrictEqual(['Cave', first])
        expect(sheet.saved).toStrictEqual([{ [first]: ['nature', 'Cave'] }])
        sheet.close()
      })
    }
  })
}
