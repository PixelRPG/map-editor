/** Whoever paints finds the tile by a word, on a phone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the brushes on a phone', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./brush-finder.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: tiles are the first thing one sees')
      return
    }

    for (const scale of [1, 1.25]) {
      await it(`shows tiles below the ground brushes before anybody scrolls, letters x ${scale}`, async () => {
        probe.withLetters(scale, () => {
          const phone = probe.openPhone()
          // Most of a row of tiles.
          expect(phone.tilesInSight()).toBeGreaterThanOrEqual(40)
          expect(phone.chips()).toStrictEqual(['path', 'water'])
          phone.close()
        })
      })
    }

    await it('has the buildings before the ground brushes, where they cost no row of tiles and leave the button for a ground of your own in sight', async () => {
      for (const scale of [1, 1.25]) {
        probe.withLetters(scale, () => {
          const phone = probe.openPhone()
          const before = phone.tilesInSight()
          phone.page.setReadyMade(probe.houses().cards)
          phone.waitFor(() => phone.buildings().names.length > 0, 'the houses')
          // The grounds are a swipe away: with its words the button for a new one needs the room.
          expect(phone.buildings()).toStrictEqual({
            names: ['house'],
            beforeGrounds: true,
            groundsInSight: 0,
            groundsToTap: scale === 1 ? 1 : 0,
            canDrawOne: true,
          })
          expect(phone.tilesInSight()).toBe(before)
          phone.close()
        })
      }
    })

    await it('opens all buildings by one button, and has the last used one beside it', async () => {
      const phone = probe.openPhone()
      const { cards, held } = probe.houses()
      phone.page.setReadyMade(cards)
      phone.waitFor(() => phone.buildings().names.length > 0, 'the houses')
      phone.allBuildings.open()
      phone.waitFor(() => phone.allBuildings.names().length > 0, 'the list')
      expect(phone.allBuildings.names()).toStrictEqual(['House', 'Gable house', 'Castle'])
      phone.allBuildings.tap('Castle')
      phone.page.setBuilding({ ...held, id: 'castle' })
      expect([phone.heard, phone.buildings().names, phone.chosenBuilding()]).toStrictEqual([
        ['ready castle'],
        ['castle'],
        'castle',
      ])
      phone.page.setBuilding(null)
      expect([phone.buildings().names, phone.chosenBuilding()]).toStrictEqual([['castle'], null])
      phone.close()
    })

    for (const scale of [1, 1.25]) {
      await it(`leaves the tiles where they are when a house is taken, with letters ${scale} times as large`, async () => {
        probe.withLetters(scale, () => {
          const phone = probe.openPhone()
          const { cards, held } = probe.houses()
          phone.page.setReadyMade(cards)
          phone.waitFor(() => phone.buildings().names.length > 0, 'the houses')
          const room = () => phone.settled(() => [phone.planesHeight(), phone.tilesInSight()])
          const before = room()
          phone.page.setBuilding(held)
          phone.waitFor(() => phone.colours().length > 0, 'the colours')
          expect(room()).toStrictEqual(before)
          phone.close()
        })
      })
    }

    await it('shows the colours of the building in the hand where the planes are, and only then', async () => {
      const phone = probe.openPhone()
      const { cards, held } = probe.houses()
      phone.page.setReadyMade(cards)
      const now = () => [phone.colours(), phone.planesShown(), phone.chosenBuilding()]
      phone.waitFor(() => phone.buildings().names.length > 0, 'the houses')
      expect(now()).toStrictEqual([[], true, null])
      const before = phone.tilesInSight()
      phone.tapBuilding('house')
      phone.page.setBuilding(held)
      phone.waitFor(() => phone.colours().length > 0, 'the colours')
      const colours = [
        [4, 0],
        [4, 2],
      ]
      expect(now()).toStrictEqual([colours, false, 'house'])
      expect(phone.wide()).toBeLessThanOrEqual(360)
      phone.page.setBrushStops('stops')
      expect(phone.tilesInSight()).toBeGreaterThanOrEqual(before)
      phone.tapColour(1, 3)
      phone.page.setBuilding({ ...held, parts: [held.parts[0], { ...held.parts[1], chosen: 3 }] })
      expect(phone.colours()[1]).toStrictEqual([4, 3])
      expect(phone.heard).toStrictEqual(['ready house', 'roof 3'])
      phone.page.setBuilding(null)
      phone.waitFor(() => phone.planesShown(), 'the planes')
      expect(now()).toStrictEqual([[], true, null])
      phone.close()
    })

    await it('is no wider than the phone where a house has very many colours', async () => {
      const phone = probe.openPhone()
      const { cards, held } = probe.houses()
      phone.page.setReadyMade(cards)
      const [{ colours }] = held.parts
      const many = Array.from({ length: 14 }, (_, at) => ({ ...colours[at % colours.length], name: `Colour ${at}` }))
      phone.page.setBuilding({ ...held, parts: [{ id: 'colour', name: 'Colour', colours: many, chosen: 13 }] })
      phone.waitFor(() => phone.colours().length > 0, 'the colours')
      expect(phone.colours()).toStrictEqual([[14, 13]])
      expect(phone.wide()).toBeLessThanOrEqual(360)
      phone.close()
    })

    await it('says what a finger can do with the tiles once the sheet is pulled up', async () => {
      const phone = probe.openPhone()
      const low = [phone.saysHow(), phone.layerNamed()]
      phone.page.setLow(false)
      expect([low, [phone.saysHow(), phone.layerNamed()]]).toStrictEqual([
        [false, false],
        [true, false],
      ])
      phone.close()
    })
  })

  await describe('the search of the brush sheet', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./brush-finder.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: a word finds a tile')
      return
    }

    await it('leaves the hits in colour and goes to the first of them, right below the field', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      phone.type('tree')
      expect(phone.found()).toStrictEqual([probe.TREE])
      expect(phone.chips()).toStrictEqual([])
      const { below, across, tile } = phone.treeAt()
      expect(below).toBeLessThanOrEqual(2 * tile)
      expect(across).toBeGreaterThanOrEqual(0)
      expect(across).toBeLessThanOrEqual(2 * tile)
      phone.close()
    })

    await it('shows the ground brush first, and Enter takes that one', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      phone.type('water')
      expect(phone.chips()).toStrictEqual(['water'])
      expect(phone.page._terrain_row.is_ancestor(phone.page.head)).toBe(true)
      expect(phone.found()).toStrictEqual([3])
      phone.enter()
      expect(phone.heard).toStrictEqual(['ground water'])
      phone.close()
    })

    await it('says how many tiles there are, and Enter takes one after the other', async () => {
      const phone = probe.openPhone(probe.HOUSES)
      phone.page.openFind()
      phone.type('house')
      expect(phone.count()).toBe('3 pictures')
      for (let i = 0; i < 4; i++) phone.enter()
      expect(phone.heard).toStrictEqual(['tile 2', 'tile 4', 'tile 9', 'tile 2'])
      expect(phone.count()).toBe('1 of 3')
      expect(phone.isTyping()).toBe(true)
      phone.close()
    })

    await it('counts a tall picture once, and Enter takes all of it', async () => {
      const phone = probe.openPhone(probe.TALL_HOUSE)
      phone.page.openFind()
      phone.type('house')
      expect(phone.count()).toBe('2 pictures')
      for (let i = 0; i < 2; i++) phone.enter()
      expect(phone.heard).toStrictEqual(['tile 2', '2+32', 'tile 9'])
      phone.close()
    })

    await it('goes to a whole wall before the bits of one, and says how a house is built', async () => {
      const phone = probe.openPhone(probe.HOUSE_IN_PARTS)
      phone.page.openFind()
      phone.type('house')
      expect(phone.count()).toBe('4 pictures')
      expect(phone.tip()).toContain('lay a wall, then a roof')
      phone.waitFor(() => phone.place()[0] > 300, 'the whole wall to come into view')
      for (let i = 0; i < 2; i++) phone.enter()
      expect(phone.heard).toStrictEqual(['tile 600', '600+601+630+631', 'tile 2'])
      for (const word of ['wall', 'hou', '']) {
        phone.type(word)
        expect(phone.tip()).toBeNull()
      }
      phone.type('house')
      phone.page.closeFind()
      expect(phone.tip()).toBeNull()
      phone.close()
    })

    await it('finds what stops the hero before a floor, and no floor for a rock', async () => {
      const phone = probe.openPhone(probe.ROCKS)
      phone.page.setCollision(new Map([5, 9].map((id) => [id, { solid: true }])))
      phone.page.openFind()
      phone.type('rock')
      expect(phone.found()).toStrictEqual([5, 9])
      expect(phone.chips()).toStrictEqual([])
      phone.type('stone')
      expect(phone.chips()).toStrictEqual(['stone'])
      expect(phone.finder.steps.first?.cell).toBe(5)
      expect(phone.found()?.length).toBe(3)
      phone.close()
    })

    await it('leaves the rows where they are when that line comes and goes', async () => {
      const phone = probe.openPhone()
      // Half open, a sheet has no room to keep free.
      phone.page.setLow(false)
      const heights = [phone.headHeight()]
      for (const stops of ['stops', 'floor'] as const) {
        phone.page.setBrushStops(stops)
        heights.push(phone.headHeight())
      }
      phone.page.mode = 'things'
      heights.push(phone.headHeight())
      expect(new Set(heights).size).toBe(1)
      phone.close()
    })

    await it('says beside the tiles whether the hero gets past the brush, and what the stripes mean', async () => {
      const phone = probe.openPhone()
      expect(phone.reach()).toBeNull()
      phone.page.setBrushStops('stops')
      expect(phone.reach()).toStrictEqual(['Your hero cannot get through this.', true])
      phone.page.openFind()
      phone.page.setBrushStops('floor')
      expect(phone.reach()).toStrictEqual(['Your hero walks over this.', false])
      phone.page.mode = 'things'
      expect(phone.reach()).toBeNull()
      phone.page.mode = 'tiles'
      expect(phone.legend(false)).toBeNull()
      expect(phone.legend(true)).toContain('Striped')
      phone.close()
    })

    await it('keeps the word for the next time, and goes to the first tile again', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      phone.type('tree')
      phone.treeAt()
      phone.scrollAway()
      phone.page.showFirstFound()
      expect(phone.treeAt().below).toBeGreaterThanOrEqual(0)
      phone.close()
    })

    await it('has the hits in sight again when the page comes back', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      phone.type('tree')
      phone.treeAt()
      const there = phone.place().join()
      phone.leaveAndComeBack()
      phone.waitFor(() => phone.place().join() === there, 'the hits')
      phone.close()
    })

    await it('leads back to where one was, when the word or the field goes', async () => {
      for (const leave of ['close', 'type', 'take']) {
        const phone = probe.openPhone()
        phone.scrollTo(40, 20)
        const before = phone.place()
        const isBack = () => phone.place().join() === before.join()
        phone.page.openFind()
        phone.type('tree')
        phone.treeAt()
        expect(isBack()).toBe(false)
        if (leave === 'type') {
          phone.type('')
          phone.waitFor(isBack, 'the place before the search')
        }
        if (leave === 'take') phone.tap(12)
        phone.page.closeFind()
        phone.waitFor(isBack, 'the place before the search')
        phone.close()
      }
    })

    await it('goes on after a tile was taken, and gives the keys back', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      expect(phone.isTyping()).toBe(true)
      phone.type('tree')
      phone.tap(probe.TREE)
      expect(phone.heard).toStrictEqual([`tile ${probe.TREE}`])
      expect(phone.isTyping()).toBe(false)
      expect(phone.found()).toStrictEqual([probe.TREE])
      phone.close()
    })

    await it('forgives a slip in the word, on the open tileset and on the others', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      phone.type('teree')
      expect(phone.found()).toStrictEqual([probe.TREE])
      phone.type('watre')
      expect([phone.chips(), phone.found()]).toStrictEqual([['water'], [3]])
      phone.type('chiar')
      phone.enter()
      expect([phone.heard, phone.found()]).toStrictEqual([['tileset inside'], [7]])
      phone.close()
    })

    await it('leads to the other tileset of the map, and looks there for the same word', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      phone.type('chair')
      expect(phone.page._sheet_scroller.get_visible()).toBe(false)
      expect(phone.finder.answer.get_visible()).toBe(true)
      expect(phone.heard).toStrictEqual([])
      phone.enter()
      expect(phone.heard).toStrictEqual(['tileset inside'])
      expect(phone.found()).toStrictEqual([7])
      expect(phone.page._sheet_scroller.get_visible()).toBe(true)
      phone.type('dragon')
      expect(phone.finder.answer.get_first_child()?.get_css_classes().includes('compact')).toBe(true)
      phone.close()
    })

    await it('offers words to tap while the field is empty, those of the open tileset first', async () => {
      const phone = probe.openPhone()
      expect(phone.examples()).toStrictEqual([])
      phone.page.openFind()
      expect(phone.examples()).toStrictEqual(['Tree', 'Water', 'Chair'])
      phone.tapExample(0)
      expect(phone.word()).toBe('Tree')
      phone.type('Tree')
      expect(phone.found()).toStrictEqual([probe.TREE])
      expect(phone.examples()).toStrictEqual([])
      phone.type('')
      expect(phone.examples()).toStrictEqual(['Tree', 'Water', 'Chair'])
      phone.page.closeFind()
      expect(phone.examples()).toStrictEqual([])
      phone.close()
    })

    await it('shows whole houses before what they are made of, and Enter takes them first', async () => {
      const phone = probe.openPhone()
      const card = (id: string, name: string, words: string) => ({ id, name, words, paintable: null })
      phone.page.setReadyMade([
        card('small', 'Small house', 'House village'),
        card('wide', 'Wide house', 'House village'),
        card('cave', 'Cave', 'Cave tree'),
      ])
      phone.page.openFind()
      expect(phone.examples().slice(0, 3)).toStrictEqual(['House', 'Cave', 'Tree'])
      expect(phone.ready()).toStrictEqual([])
      phone.type('hou')
      expect(phone.ready()).toStrictEqual(['Small house', 'Wide house'])
      expect(phone.finder.answer.get_visible()).toBe(false)
      phone.tapReady(1)
      expect(phone.heard).toStrictEqual(['ready wide'])
      phone.type('tree')
      expect(phone.ready()).toStrictEqual(['Cave'])
      phone.enter()
      phone.enter()
      expect(phone.heard.slice(1, 3)).toStrictEqual(['ready cave', `tile ${probe.TREE}`])
      phone.type('water')
      expect(phone.ready()).toStrictEqual([])
      phone.close()
    })

    await it('takes a building for the picture that is its smallest size, and does not find it twice', async () => {
      const phone = probe.openPhone()
      const block = { col: 2, row: 0, columns: 2, rows: 1 }
      const sprites = [2, 9].map((id) => ({ id, col: id, row: 0, tags: ['house'] }))
      phone.page.setPictures('outside', { columns: 30, sprites, pieces: [block] })
      const onSheet = { spriteSetId: 'outside', block }
      phone.page.setReadyMade([{ id: 'red', name: 'Red house', words: 'House', paintable: null, onSheet }])
      phone.page.openFind()
      phone.type('house')
      expect(phone.ready()).toStrictEqual(['Red house'])
      expect(phone.found()).toStrictEqual([2, 9, 3])
      expect(phone.count()).toBe('1 picture')
      for (let i = 0; i < 2; i++) phone.enter()
      expect(phone.heard).toStrictEqual(['ready red', 'tile 9'])
      phone.heard.length = 0
      expect(phone.tapSheet(3)).toStrictEqual(block)
      expect(phone.heard).toStrictEqual(['ready red'])
      phone.close()
    })

    await it('offers no words where nothing has one, until somebody gives a tile one', async () => {
      const phone = probe.openPhone(probe.NAMELESS)
      phone.page.openFind()
      expect(phone.examples()).toStrictEqual([])
      phone.page.setPictures('outside', { columns: 30, sprites: [{ id: 4, col: 4, row: 0, tags: ['Castle'] }] })
      expect(phone.examples()).toStrictEqual(['Castle'])
      phone.type('cas')
      expect(phone.found()).toStrictEqual([4])
      phone.close()
    })

    await it('shows whole words only: one without the room for it is left out', async () => {
      const phone = probe.openPhone(probe.LONG_WORDS)
      phone.page.openFind()
      const shown = phone.examples()
      expect(shown[0]).toBe('The first secret hideout')
      expect(shown).toContain('Den')
      expect(shown.length).toBeLessThan(4)
      expect(phone.isCutOff()).toBe(false)
      phone.close()
    })

    await it('Escape clears the word first, then everything is as before', async () => {
      const phone = probe.openPhone()
      const before = phone.rows()
      phone.page.openFind()
      expect(phone.rows()).toStrictEqual([false, false, false, false])
      phone.type('water')
      phone.escape()
      expect(phone.page.isFinding).toBe(true)
      expect(phone.found()).toBeNull()
      expect(phone.chips()).toStrictEqual(['path', 'water'])
      phone.escape()
      expect(phone.page.isFinding).toBe(false)
      expect(phone.rows()).toStrictEqual(before)
      expect(phone.page._terrain_row.get_prev_sibling()).toBe(phone.page._tileset_row)
      expect(phone.isTyping()).toBe(false)
      phone.close()
    })

    await it('ends with the things and the zones, which have no tiles', async () => {
      const phone = probe.openPhone()
      phone.page.openFind()
      phone.type('tree')
      phone.page.mode = 'things'
      expect(phone.page.isFinding).toBe(false)
      expect(phone.finder.openButton.get_visible()).toBe(false)
      phone.page.openFind()
      expect(phone.page.mode).toBe('tiles')
      expect(phone.page.isFinding).toBe(true)
      phone.close()
    })

    await it('leaves more room for the tiles than there is without it', async () => {
      const phone = probe.openPhone()
      const before = phone.aboveTiles()
      phone.page.openFind()
      expect(before - phone.aboveTiles()).toBeGreaterThan(0)
      phone.raise()
      expect(phone.height()).toBe('full')
      phone.close()
    })

    await it('names the ground brushes where no tile has a name, whatever they are called', async () => {
      const phone = probe.openPhone()
      const grounds = [{ id: 'gravel', name: 'Gravel & <Sand>' }]
      phone.page.setTilesets([{ id: 'outside', name: 'Outside', grounds }], 'outside')
      phone.page.openFind()
      phone.type('dragon')
      expect(phone.hint()).toContain('Gravel &amp; &lt;Sand&gt;')
      phone.close()
    })

    await it('names what somebody drew where no tile has a tag', async () => {
      const phone = probe.openPhone()
      const sprites = ['Teapot', 'Teapot', 'Boat'].map((name, id) => ({ id, col: id, row: 0, name }))
      phone.page.setTilesets([{ id: 'own', name: 'Own', pictures: { columns: 8, sprites, pieces: [] } }], 'own')
      phone.page.openFind()
      phone.type('dragon')
      expect(phone.hint()).toContain('Teapot, Boat')
      phone.close()
    })

    await it('is not offered where no tile has a name', async () => {
      const phone = probe.openPhone()
      phone.page.setTilesets([{ id: 'outside', name: 'Outside' }], 'outside')
      expect(phone.finder.openButton.get_visible()).toBe(false)
      phone.page.openFind()
      expect(phone.page.isFinding).toBe(false)
      phone.close()
    })
  })
}
