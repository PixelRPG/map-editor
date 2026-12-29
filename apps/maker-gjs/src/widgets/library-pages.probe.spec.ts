/** What the page of a person or a thing shows after the library changed. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a page of the Library', async () => {
    const probe = isGjs ? await import('./library-pages.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: taken by a friend and back, made into an enemy')
      return
    }

    await it('says below a name what tells it apart, and follows what changes on the maps', async () => {
      expect(probe.linesOfTwoMums()).toStrictEqual([
        ['', 'Goes to Cave · On no map'],
        ['', 'Goes to Cave · Village and 2 more'],
      ])
    })

    await it('opens again when the friend who took it away brings it back', async () => {
      for (const page of probe.openLibrary()) {
        page.library('fairy', 'miller')
        expect([page.name, page.open()]).toStrictEqual([page.name, 'fairy'])
        page.library('miller')
        // Not the miller: whoever was writing would go on in the wrong place.
        expect([page.name, page.open(), page.isEmpty()]).toStrictEqual([page.name, '', true])
        page.library('fairy', 'miller')
        expect([page.name, page.open(), page.isEmpty()]).toStrictEqual([page.name, 'fairy', false])
        page.close()
      }
    })

    await it('opens nobody else after somebody was deleted, and the same one again when they are back', async () => {
      for (const page of probe.openLibrary()) {
        page.library('fairy', 'miller')
        page.delete('miller')
        // The menu of the page has "Delete" in the same place for the next one.
        expect([page.name, page.open(), page.isEmpty()]).toStrictEqual([page.name, '', true])
        page.delete('fairy', 'miller')
        expect([page.name, page.open()]).toStrictEqual([page.name, 'fairy'])
        page.close()
      }
    })

    await it('goes back to the list on a phone when the open one was deleted', async () => {
      expect(probe.deleteTheOpenOne(true)).toStrictEqual({ before: true, isPage: false, open: '' })
      expect(probe.deleteTheOpenOne(false).open).toBe('')
    })

    for (const kind of ['tileset', 'character'] as const) {
      await it(`opens no other picture after a ${kind} was deleted, and that one when it is back`, async () => {
        const { id, before, after, back } = await probe.deleteOpenSheet(kind, 'us')
        expect([before.open, before.isPage]).toStrictEqual([id, true])
        // On a phone the list again; beside it a page that says to pick one.
        expect(after).toStrictEqual({ open: '', page: 'empty', isPage: false })
        expect(back).toBe(id)
      })
    }

    await it('leaves whoever looked at a picture on its page when a friend deletes it', async () => {
      const { after } = await probe.deleteOpenSheet('tileset', 'friend')
      expect(after).toStrictEqual({ open: '', page: 'empty', isPage: true })
    })

    await it('shows the first of another project, not an empty page', async () => {
      for (const page of probe.openLibrary()) {
        page.library('fairy', 'miller')
        page.openProject('owl')
        expect([page.name, page.open()]).toStrictEqual([page.name, 'owl'])
        page.delete()
        page.openProject('owl')
        expect([page.name, page.open()]).toStrictEqual([page.name, 'owl'])
        page.close()
      }
      const [things, characters] = probe.openLibrary()
      for (const page of [things, characters]) {
        page.library('fairy', 'miller')
        page.library('miller')
        page.library()
        page.library('owl')
        expect([page.name, page.open()]).toStrictEqual([page.name, 'owl'])
        page.close()
      }
    })

    await it('has one row of tools, a wide button and the name once above the fields on a phone', async () => {
      expect(await probe.layOutPages(360)).toStrictEqual({ isOneRow: true, isPlaceWide: true, isNameAgain: false })
      expect(await probe.layOutPages(900)).toStrictEqual({ isOneRow: true, isPlaceWide: false, isNameAgain: true })
    })

    await it('fits beside the list on a tablet, with the settings of a tile below the sheet', async () => {
      // A window of 768 less the list of 300.
      const tablet = await probe.sheetPageAt(468)
      expect(tablet.least).toBeLessThan(469)
      expect([tablet.isBelow, tablet.isBeside]).toStrictEqual([true, false])
      const desk = await probe.sheetPageAt(980)
      expect([desk.isBelow, desk.isBeside]).toStrictEqual([false, true])
    })

    await it('has a search in a long list, with people first', async () => {
      const few = probe.openManyThings(5)
      expect([few.hasSearch(), few.listed()[0], few.open()]).toStrictEqual([false, 'Pia', 'Pia'])
      few.close()

      const many = probe.openManyThings(20)
      expect([many.hasSearch(), many.listed().length]).toStrictEqual([true, 21])
      many.look('chest 7')
      expect(many.listed()).toStrictEqual(['Chest 7'])
      // The word stays when a friend works meanwhile.
      many.again()
      expect(many.listed()).toStrictEqual(['Chest 7'])
      many.enter()
      expect(many.open()).toBe('Chest 7')
      many.look('dragon')
      expect([many.listed(), many.saysNothing()]).toStrictEqual([[], true])
      // What is asked for from elsewhere is in the list again.
      many.show('Chest 3')
      expect([many.open(), many.listed().length, many.saysNothing()]).toStrictEqual(['Chest 3', 21, false])
      many.close()
    })

    await it('has a whole word before a longer one, and Enter opens that', async () => {
      const page = probe.openManyThings(12, 'Türkis stone', 'Old Tür')
      page.look('tür')
      expect(page.listed()).toStrictEqual(['Old Tür', 'Türkis stone'])
      page.enter()
      expect(page.open()).toBe('Old Tür')
      page.look('')
      expect(page.listed().slice(-2)).toStrictEqual(['Türkis stone', 'Old Tür'])
      page.close()
    })

    await it('finds a door by where it leads now, below what is called so', async () => {
      const page = probe.openManyThings(12, 'Cave lamp')
      page.lead('Chest 4', 'Village', 'Cave')
      page.look('cave')
      expect(page.listed()).toStrictEqual(['Cave lamp', 'Chest 4'])
      page.lead('Chest 9', 'Cave')
      page.look('cav')
      expect(page.listed()).toStrictEqual(['Cave lamp', 'Chest 9'])
      page.close()
    })

    await it('says where the items are, for who looks for one among the things', async () => {
      const page = probe.openManyThings(12, 'Old key')
      expect(page.itemsLine()).toBe(null)
      page.items('Golden key', 'Lamp', 'Bread')
      expect(page.itemsLine()).toBe('3 items, under Game › Items')
      page.look('key')
      expect([page.listed(), page.itemsLine()]).toStrictEqual([['Old key'], '1 item, under Game › Items'])
      page.look('lamp')
      expect([page.listed(), page.saysNothing(), page.itemsLine()]).toStrictEqual([
        [],
        false,
        '1 item, under Game › Items',
      ])
      page.look('dragon')
      expect([page.saysNothing(), page.itemsLine()]).toStrictEqual([true, null])
      page.close()
    })

    await it('has the same search over the people, whatever kind of them is listed', async () => {
      const few = probe.openManyPeople(6)
      expect([few.hasSearch(), few.hasFilter()]).toStrictEqual([false, false])
      few.close()

      const page = probe.openManyPeople(14, 'Owl keeper', 'The owl')
      expect([page.hasSearch(), page.listed().length]).toStrictEqual([true, 17])
      page.pick('heroes')
      expect(page.listed()).toStrictEqual(['Hero'])
      // Who looks for the owl does not think of what kind it is.
      page.look('owl')
      expect([page.listed(), page.hasFilter()]).toStrictEqual([['Owl keeper', 'The owl'], false])
      page.enter()
      expect(page.open()).toBe('Owl keeper')
      // One slip of the finger.
      page.look('kepeer')
      expect(page.listed()).toStrictEqual(['Owl keeper'])
      page.look('dragon')
      expect([page.listed(), page.saysNothing()]).toStrictEqual([[], true])
      page.look('')
      expect([page.listed(), page.hasFilter()]).toStrictEqual([['Hero'], true])
      // Asked for from elsewhere, and not of the kind that is listed.
      page.show('Guard 3')
      expect([page.open(), page.listed().length]).toStrictEqual(['Guard 3', 17])
      page.close()
    })

    await it('has rows of people of which seven fit on a phone, and none is wider than it', async () => {
      const page = probe.openManyPeople(14)
      const { width, row } = page.size()
      expect(width <= 360).toBe(true)
      expect(row >= 48 && row <= 64).toBe(true)
      page.close()
    })

    await it('has the same search over the pictures', async () => {
      const few = probe.openManyPictures('Hero', 'Owl')
      expect([few.hasSearch(), few.listed()]).toStrictEqual([false, ['Hero', 'Owl']])
      few.close()

      const page = probe.openManyPictures(
        ...Array.from({ length: 12 }, (_none, i) => `Guard ${i + 1}`),
        'Owls',
        'Old owl',
      )
      expect(page.hasSearch()).toBe(true)
      page.look('owl')
      expect(page.listed()).toStrictEqual(['Old owl', 'Owls'])
      page.enter()
      expect(page.open()).toBe('Old owl')
      page.look('gaurd 7')
      expect(page.listed()).toStrictEqual(['Guard 7'])
      page.look('dragon')
      expect([page.listed(), page.saysNothing()]).toStrictEqual([[], true])
      page.show('Guard 3')
      expect([page.open(), page.listed().length]).toStrictEqual(['Guard 3', 14])
      page.close()
    })

    await it('says what belongs there while there is nothing: beside the list, and on a phone in its place', async () => {
      for (const isPhone of [false, true]) {
        const library = probe.openEmptyLibrary(isPhone)
        for (const chip of ['characters', 'things', 'graphics'] as const) {
          expect([chip, library.look(chip)]).toStrictEqual([chip, { isSeen: true, isInList: isPhone }])
        }
        if (isPhone) {
          expect(library.width() <= 360).toBe(true)
          expect(library.newButtons()).toBe(1)
        }
        library.look('things')
        expect(library.offered()).toStrictEqual(['Door', 'Chest', 'Sign', 'Item'])
        expect(library.tap(0)).toStrictEqual(['door'])
        library.fill()
        for (const chip of ['characters', 'things', 'graphics'] as const) {
          expect([chip, library.look(chip).isSeen]).toStrictEqual([chip, false])
        }
        library.close()
      }
    })

    await it('has the row of somebody new chosen and in sight, far down a long list', async () => {
      const many = Array.from({ length: 40 }, (_unused, i) => `person ${i + 10}`)
      for (const page of probe.openLibrary()) {
        page.library(...many)
        const { isChosen, place } = page.show('person 40')
        expect([page.name, isChosen, place > 0, place < 1]).toStrictEqual([page.name, true, true, true])
        page.close()
      }
    })

    await it('has the row in sight that was asked for from another page', async () => {
      const many = Array.from({ length: 40 }, (_unused, i) => `person ${i + 10}`)
      for (const page of probe.openLibrary()) {
        page.leave()
        page.library(...many)
        const { isChosen, place } = page.show('person 40')
        expect([page.name, isChosen, place > 0, place < 1]).toStrictEqual([page.name, true, true, true])
        page.close()
      }
    })

    await it('shows on a list that was filled later what a friend has open', async () => {
      expect(probe.marksOnHiddenList()).toStrictEqual([0, 1])
    })

    await it('says at once what somebody does who was made into an enemy, and keeps it with the next pick', async () => {
      const page = probe.openPerson()
      expect(page.does()).toBe('still')
      page.makeEnemy()
      expect(page.does()).toBe('chase')
      page.pick('patrol')
      expect(page.does()).toBe('patrol')
      expect(page.stored.at(-1)?.components.find(({ type }) => type === 'hostile')?.behaviour).toBe('patrol')
      page.close()
    })

    await it('says in one word how strong an enemy is, and nothing on anybody else', async () => {
      const page = probe.openEnemy()
      page.show('slime')
      expect([page.level(), page.note()]).toStrictEqual(['normal', ''])
      page.pick('easy')
      expect(page.level()).toBe('easy')
      expect(page.written()).toStrictEqual([
        { type: 'movement', tilesPerSec: 1.5 },
        { type: 'hostile', attackEveryMs: 5000 },
        { type: 'stats', maxHp: 2, hp: 2 },
      ])
      page.edit('stats', { maxHp: 9 })
      expect([page.level(), page.note() !== '']).toStrictEqual(['', true])
      page.show('Pia')
      expect(page.level()).toBe(null)
      page.close()
    })
  })
}
