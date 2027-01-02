/**
 * The window's calls to its own actions against a real window: it is a
 * `Gio.ActionGroup`, where `activate_action` finds no `win.` name.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('application window', async () => {
    const probe = isGjs ? await import('./application-window.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the window reaches its own actions')
      return
    }

    await it('undoes from the "Deleted" toast', async () => {
      expect(probe.undoFromToast({ later: false })).toStrictEqual(['undo'])
    })

    await it('does not undo a later step from it', async () => {
      expect(probe.undoFromToast({ later: true })).toStrictEqual([])
    })

    await it('takes a step back and forward for the buttons and keys', async () => {
      expect(probe.stepsByHand()).toStrictEqual(['undo', 'redo'])
    })

    await it('takes the word on a map’s new size away with the step', async () => {
      expect(probe.sizeToastAfterUndo()).toStrictEqual([1, 0])
    })

    await it('offers the way back from Full view only while it is on', async () => {
      expect(probe.fullViewToast()).toStrictEqual([1, 0])
    })

    await it('lands on the world page and says who it was when a peer deletes the map', async () => {
      const { page, text } = probe.deletedMap('here', true)
      expect(page).toBe('world')
      expect(text).toContain('“Cave 100 %s”')
    })

    await it('says nothing about a map deleted here, or one nobody is on', async () => {
      expect(probe.deletedMap('here', false)).toStrictEqual({ page: 'world', text: null })
      expect(probe.deletedMap('elsewhere', true)).toStrictEqual({ page: 'map', text: null })
    })

    await it('fills the welcome page when one goes back to it, not while a game opens', async () => {
      expect(await probe.recentGames()).toStrictEqual({ whileOpen: 0, afterwards: 1, listed: true })
    })

    await it('fills the Game page anew on the way back from a map', async () => {
      expect(probe.gamePageAfterMap()).toStrictEqual([1, 2])
    })

    await it('builds the Game page when somebody asks for it, whatever way, and not before', async () => {
      const seen = await probe.gamePageUnasked()
      expect(seen.whenOpened).toBe(0)
      expect(seen.before).toStrictEqual({ item: true, credit: true, task: true, routine: true })
      expect(seen.afterFriend).toBe(0)
      expect(seen.friends).toBe(true)
      expect(seen.isFilledWhenShown).toBe(true)
    })

    await it('fills the Library when it is asked for, whoever asks', async () => {
      const seen = await probe.libraryUnasked()
      expect(seen.whenOpened).toStrictEqual([])
      expect(seen.byAction).toStrictEqual({ list: true, page: true })
      expect(seen.afterFriend).toStrictEqual([])
      expect(seen.byFind).toStrictEqual({ isRevealed: true, list: true, page: true })
      // Nothing else opens in its place.
      expect(seen.taken).toStrictEqual({ open: '', page: 'empty', isListed: false })
      expect([seen.byLink, seen.hasTiles, seen.isPage]).toStrictEqual(['library', true, 'village'])
    })

    await it('fills only the page the Library opens on', async () => {
      expect(await probe.libraryFirstSeen()).toStrictEqual({ page: 'things', things: true, characters: false })
    })

    await it('goes on with a shared session when the close was refused', async () => {
      expect(await probe.refusedClose()).toStrictEqual({ refused: 0, closed: 1 })
    })

    await it('leads back to the place in a friend’s run, which waits when the window closes', async () => {
      expect(await probe.placeInARun()).toStrictEqual({
        kept: 'Back to Mia’s game',
        over: ['Mia could not wait any longer.', null],
        page: 'One moment, we are looking for Mia …',
        asked: ['waits'],
        left: 'ticket-1',
      })
    })

    await it('takes the World page’s timer along when it closes', async () => {
      expect(probe.atlasTimerAfterClosing()).toStrictEqual({ waiting: true, left: 0 })
    })

    for (const way of ['close', 'destroy'] as const)
      await it(`disposes what had the focus at a breakpoint (${way})`, async () => {
        expect(await probe.focusDisposedOnClosing(way)).toBe(1)
      })

    for (const way of ['close', 'destroy'] as const)
      await it(`hears of no link and no new name any more once it is closed (${way})`, async () => {
        expect(probe.heardAfterClosing(way)).toStrictEqual(['before', 'name'])
      })

    await it('has a header on the phone’s World page that leaves room for the faces of friends', async () => {
      expect(probe.phoneWorldHeader()).toBeLessThan(321)
    })

    await it('has one window button on a phone, and the desktop’s own when it is wide or closed', async () => {
      const three = ':minimize,maximize,close'
      expect(await probe.windowButtons()).toStrictEqual({ phone: ':close', wide: three, closed: three })
    })

    await it('names who is on a map before it is deleted', async () => {
      const map = { name: 'Cave', doorsOn: [] }
      expect(probe.mapDeleteBody({ ...map, visitors: ['Tom'] })).toContain('Tom')
      expect(probe.mapDeleteBody({ ...map, visitors: [] })).toBe(
        '“Cave” and everything on it will be deleted. You can bring the map back for 30 days.',
      )
      expect(probe.mapDeleteBody({ ...map, doorsOn: ['Beach', 'Town'], visitors: [] })).toContain('“Beach”, “Town”')
    })

    await it('shows a deleted zone’s name as typed, not as markup', async () => {
      const shown = probe.zoneDeletedToast('<Pond> & $& co')
      expect(shown.useMarkup).toBe(false)
      expect(shown.title.includes('<Pond> & $& co')).toBe(true)
    })

    await it('arms the object brush from "Place on map"', async () => {
      expect(probe.armFromPlace()).toStrictEqual(['set-object-brush hero', 'set-object-brush chest'])
    })

    await it('takes the sheet down for a thing about to be placed, and says to tap the map', async () => {
      const shown = probe.placeFromAFullSheet()
      expect(shown.sheet).toBe('peek')
      // In the language of the machine.
      expect(shown.said).toHaveLength(1)
    })

    await it('asks for the key once its gate is placed, and arms it from there', async () => {
      expect(probe.hideTheKey()).toStrictEqual(['Now hide “Ticket <1>”', 'place-thing key'])
    })

    await it('names the map’s music on a second opening', async () => {
      // The sound's own name, in the language of the machine.
      expect(['Forest ambience', 'Waldgeräusche']).toContain(await probe.musicOnSecondOpening())
    })

    await it('keeps the lowest map card free of the bar on a phone, however high that is', async () => {
      expect(probe.freeAboveMapBar()).toStrictEqual([44, 0])
    })

    await it('still has its words when a message comes back from behind another', async () => {
      expect(probe.wordsOfReturnedMessage()).toBe('Deleted “Key”')
    })

    await it('takes a question to the top with its words', async () => {
      expect(probe.wordsOfRaisedQuestion()).toBe('Where does this door lead?')
    })

    await it('says what a step turned on while the dialog of the step is still open', async () => {
      expect(probe.saidInDialog()).toStrictEqual(['New in your game: Mood'])
    })

    await it('takes what it said about a map away when that is left', async () => {
      expect(probe.messagesOfLeftMap()).toStrictEqual([2, 0])
    })

    await it('takes the message that something did not open away with its game', async () => {
      expect(await probe.noticesOfGames()).toStrictEqual([1, 0, 1, 0])
    })

    await it('hides or shows the side panel of the page one is on with F9', async () => {
      const [map, mapAfter, world, worldAfter] = probe.sidePanelKey()
      expect([mapAfter[0] !== map[0], mapAfter[1] === map[1]]).toStrictEqual([true, true])
      expect([worldAfter[0] === world[0], worldAfter[1] !== world[1]]).toStrictEqual([true, true])
    })

    await it('forgets the gate when another project opens', async () => {
      expect(probe.gateOfAnotherProject()).toBe(0)
    })

    await it('asks before it closes with something unsaved, and names it', async () => {
      expect(await probe.closeWithUnsaved('keep')).toStrictEqual({
        stayed: true,
        names: true,
        open: true,
        ran: ['open-object shop'],
      })
      expect(await probe.closeWithUnsaved('leave')).toStrictEqual({ stayed: true, names: true, open: false, ran: [] })
      expect(probe.closeWithNothingUnsaved()).toBe(false)
    })

    await it('asks before another game opens, and leaves the open one as it is for who stays', async () => {
      expect(await probe.openAnotherGame('back')).toStrictEqual({ outcome: 'stayed', asked: true, kept: true })
      expect(await probe.openAnotherGame('leave')).toStrictEqual({ outcome: 'opened', asked: true, kept: false })
    })

    await it('takes a question that another one replaces for staying', async () => {
      expect(await probe.askedTwice()).toBe('stayed')
    })

    await it('connects to nobody while the person would lose something and stays', async () => {
      expect(await probe.joinAndStay()).toStrictEqual({ joined: false, connected: 0 })
    })

    await it('saves a stroke and what a peer just did instead of asking', async () => {
      expect(probe.closeInAStroke()).toStrictEqual({ mayClose: true, asked: false, saved: ['open', 'closed'] })
    })

    await it('keeps, once, what is in the animation editor when the app is left', async () => {
      expect(probe.closeOverAnimationEditor()).toStrictEqual({ mayClose: true, saved: ['Jump'] })
    })

    await it('shows the newest word on the session, and a failed save beside it', async () => {
      expect(probe.noticesInARow()).toStrictEqual({ saving: true, session: 1 })
    })
  })
  // A suite of its own: one has 30 seconds, and these build a window each.
  await describe('application window: small stumbles', async () => {
    const probe = isGjs ? await import('./application-window.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the window reaches its own actions')
      return
    }

    await it('answers a deleted thing with a toast that brings it back', async () => {
      const { title, ran } = probe.deletedThing()
      expect(title?.includes('Chest')).toBe(true)
      expect(ran).toStrictEqual(['undo'])
    })

    await it('shows in the panel what the app itself selected', async () => {
      expect(probe.shownWithoutTap()).toBe('Chest')
    })

    await it('shows who came back after the Undo, or says so on another page', async () => {
      expect(probe.backAgain('library')).toStrictEqual({ shown: ['person'], said: [] })
      expect(probe.backAgain('world')).toStrictEqual({ shown: [], said: ['“Mia” is back'] })
      // Of two none is the one somebody was at.
      expect(probe.backAgain('library', 2)).toStrictEqual({ shown: [], said: [] })
      expect(probe.backAgain('world', 2)).toStrictEqual({ shown: [], said: ['2 are back'] })
    })

    await it('goes to Paint when a tile is picked, from any tool that does not paint one', async () => {
      for (const from of ['sheet', 'strip'] as const) {
        for (const tool of ['select', 'eraser', 'object']) expect(probe.toolAfterTilePick(tool, from)).toBe('pencil')
        expect(probe.toolAfterTilePick('fill', from)).toBe('fill')
      }
    })

    await it('lets one type the name of a new map at once', async () => {
      expect(probe.newMapDialogFocus()).toStrictEqual({ inName: true, selected: 'Map 2'.length })
    })

    await it('takes Enter in the name of a new map for Create, and not without a name', async () => {
      expect(probe.newMapByEnter('Cave')).toBe('create')
      expect(probe.newMapByEnter('  ')).toBeNull()
    })

    await it('begins a new game from the list of all games', async () => {
      const { ran, isOpen } = probe.newGameFromTheList()
      expect(ran).toStrictEqual(['create-project'])
      expect(isOpen).toBe(false)
    })

    await it('keeps a toast above the bottom tabs of a phone, and only there', async () => {
      const { toast, tabs, onDetail, onGame, onTheMap } = probe.toastOverTabs()
      expect(tabs).toBeGreaterThan(40)
      // Its height takes the margin under it along: with Adwaita's own it is below the bar's.
      expect(toast).toBeGreaterThan(tabs + 20)
      // The page of one thing or sheet has no row of buttons there; the list has.
      expect(onDetail).toStrictEqual([true, false])
      // Nor has any page of the game: there it would lie on "Add an item".
      expect(onGame).toBe(true)
      expect(onTheMap).toBe(false)
    })

    await it('has the menu of the game on the World page of a phone', async () => {
      expect(probe.worldMenuInSight()).toBe(true)
    })

    await it('lays a message on no button of the World page, on a computer and on a phone', async () => {
      expect(probe.coveredInWorld(1280, 720)).toStrictEqual([])
      expect(probe.coveredInWorld(360, 640)).toStrictEqual([])
    })

    await it('holds the tips back while the sheet lies over the map', async () => {
      expect(probe.tipsUnderSheet()).toStrictEqual([true, false])
    })

    await it('holds the tips back while a dialog is open', async () => {
      expect(probe.tipsUnderDialog()).toStrictEqual([true, false])
    })

    await it('holds the tips back while the game is played', async () => {
      expect(probe.tipsInRun()).toStrictEqual([true, false])
    })

    await it('has the tools while one builds in a run, and what says that it is on for friends, or holds it for one alone', async () => {
      // Every tool, the one for things too: what is placed is on the screens of the friends at once.
      const editing = { tools: true, thingTool: true, restart: false, stop: false, fabPlays: false }
      const alone = { stopForAll: false, menuStopsForAll: false, hold: false }
      for (const layout of ['wide', 'phone'] as const) {
        const isWide = layout === 'wide'
        const playing = { tools: false, thingTool: true, frame: isWide, stop: !isWide, ...alone }
        const { played, built, playedAgain, builtAlone, ended } = probe.chromeWhileBuildingInARun(layout)
        expect(played).toStrictEqual({ ...playing, restart: true, fabPlays: true })
        // The pill of a phone had Stop in this place a moment ago: there the menu alone ends it for all.
        const forAll = { frame: true, stopForAll: isWide, menuStopsForAll: true, hold: false }
        expect(built).toStrictEqual({ ...editing, ...forAll })
        expect(playedAgain).toStrictEqual(played)
        expect(builtAlone).toStrictEqual({ ...editing, frame: false, ...alone, hold: true })
        expect(ended).toStrictEqual({ ...editing, frame: false, ...alone })
      }
    })

    await it('puts the first tips above the bar on a phone, off the tools and Undo', async () => {
      const [LEFT, , TOP, BOTTOM] = [0, 1, 2, 3]
      expect(probe.tipSides()).toStrictEqual({ phone: [TOP, TOP, TOP], wide: [TOP, BOTTOM, LEFT] })
    })

    await it('has the last brush in hand when the map is opened again', async () => {
      const water = { hand: 'tile:0', strip: ['tile:0', 'tile:1', 'tile:2'] }
      const { tiles, block, ring, again } = await probe.brushAfterReopening()
      expect(tiles).toStrictEqual([
        water,
        { hand: 'terrain:path', strip: ['terrain:path', 'tile:541', 'tile:0'] },
        { hand: 'tile:526', strip: ['tile:526', 'terrain:path', 'tile:541'] },
      ])
      // All of the tree and not its top, which stands in the strip no second time.
      expect(block).toStrictEqual({
        hand: 'block:12,9,1x2',
        strip: ['block:12,9,1x2', 'tile:526', 'terrain:path'],
      })
      expect(ring).toStrictEqual({ col: 12, row: 9, columns: 1, rows: 2 })
      // The sheet starts at 1 on this map.
      expect(again).toStrictEqual({ hand: 'block:12,9,1x2', lays: [1, 58] })
    })

    await it('paints with the sheet taken while the map opens, until it is off the map', async () => {
      expect(await probe.sheetTakenWhileTheMapOpens()).toStrictEqual(['plum', 'plum', 'roguelike'])
    })

    await it('says who deleted the sheet in hand, and paints with no other one', async () => {
      const said = ['Somebody deleted the tiles “Berries”.']
      expect(await probe.sheetDeletedByFriend('fill', 'plum')).toStrictEqual({ tool: 'select', said })
      expect(await probe.sheetDeletedByFriend('eraser', 'plum')).toStrictEqual({ tool: 'eraser', said })
      expect(await probe.sheetDeletedByFriend('pencil', 'corn')).toStrictEqual({ tool: 'pencil', said: [] })
    })

    await it('shows on the map too that the friend whose game it is is not there', async () => {
      const words = 'Not connected to Mia'
      expect(probe.friendMissing()).toStrictEqual({
        out: { line: words, chipOnMap: words, discs: 1 },
        back: { line: null, chipOnMap: 'Invite someone to this project', discs: 0 },
      })
    })

    await it('empties the hand when its sheet leaves the map or its ground the sheet, and says which friend did it', async () => {
      const both = { before: 'pencil', after: 'select' }
      expect(await probe.takenFromHand('sheet', 'Mia')).toStrictEqual({
        ...both,
        said: ['Mia took the tiles “Landscape” off this map.'],
      })
      expect(await probe.takenFromHand('terrain', 'Mia')).toStrictEqual({ ...both, said: ['Mia removed “Path”.'] })
      expect(await probe.takenFromHand('sheet', null)).toStrictEqual({ ...both, said: [] })
    })

    await it('takes a tool by its letter on the map, and not from the Library', async () => {
      expect([probe.toolAfterLetter('map'), probe.toolAfterLetter('library')]).toStrictEqual(['eraser', 'select'])
    })

    await it('keeps a piece of the map in hand on another map, and in the strip after that', async () => {
      expect(await probe.pieceInHand()).toStrictEqual({
        taken: {
          hand: 'piece:1',
          strip: ['piece:1', 'tile:0'],
          label: 'Paint · Piece 1 × 1',
          // No bigger than a swatch: the strip grows with the picture in it.
          picture: 40,
        },
        otherMap: { hand: 'piece:1', strip: ['piece:1', 'tile:0'] },
        tileset: { hand: 'tile:0', strip: ['tile:0', 'piece:1'] },
        again: { hand: 'piece:1', strip: ['piece:1', 'tile:0'] },
        saved: false,
      })
    })

    await it('opens another map with its lists at the top, and leaves the same map’s where they are', async () => {
      expect(probe.pageScrollAcrossMaps()).toStrictEqual([
        [80, 80, 80],
        [0, 0, 0],
      ])
    })

    await it('gives a sentence a second line on a phone, one line where there is room', async () => {
      expect(probe.toastsWrap(360)).toStrictEqual([true, true])
      expect(probe.toastsWrap(1280)).toStrictEqual([false, false])
    })

    await it('leaves room above and below the words of a message, however many lines they need', async () => {
      const seen = probe.roomInToasts()
      expect(new Set(seen.map(({ lines }) => lines)).size >= 3).toBe(true)
      expect(seen.filter(({ room }) => room < 10)).toStrictEqual([])
    })

    await it('takes the whole suggested name on the first tap only', async () => {
      expect(probe.nameTaps()).toStrictEqual([5, 0])
    })

    await it('counts the doors of a map as they are now', async () => {
      const [before, after] = await probe.doorCounts()
      expect(before).toContain('1 goes nowhere')
      expect(after).toContain('1 door')
      expect(after).not.toContain('nowhere')
    })

    await it('makes the map a door leads to on the way', async () => {
      const { rows, answer } = probe.doorToNewMap()
      expect(rows).toStrictEqual(['New map'])
      expect(answer).toStrictEqual({ targetMapId: 'house', addDoorBack: true })
    })

    await it('makes no map and leaves the door alone when the tiles cannot be copied, and says so', async () => {
      expect(await probe.newMapWithoutItsPack()).toStrictEqual({ maps: 0, answered: 0, said: 1 })
    })

    await it('puts no second way back on a map that has one, and names the one there', async () => {
      expect(probe.doorToMapsWithAWayBack()).toStrictEqual({
        says: ['There is a way back already: Gate', '8 × 8'],
        doorsBack: [false, true],
      })
    })

    await it('has the current one of thirty maps at the top, and finds the others by name', async () => {
      const list = { first: 'Map 17', hits: 11 }
      expect(probe.longListsOfMaps()).toStrictEqual([list, list])
    })

    await it('offers a room to go inside, first for the door of a house', async () => {
      const house = probe.doorToNewRoom(true)
      expect(house).toStrictEqual({
        rows: ['Make a room inside', 'Add a door back', 'Forest', 'New map'],
        made: 1,
        chosen: 0,
      })
      expect(probe.doorToNewRoom(false).rows).toStrictEqual([
        'Add a door back',
        'Forest',
        'Make a room inside',
        'New map',
      ])
    })
  })
}
