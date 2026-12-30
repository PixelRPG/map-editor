import { describe, expect, it } from '@gjsify/unit'

import { BACK_STEPS, type BackState, pushedPageFor, resolveBackStep } from './back-order.ts'

/** Nothing to undo: every gesture should fall through. */
const idle: BackState = {
  guest: false,
  running: false,
  paused: false,
  skipOffered: false,
  questionLeavable: false,
  sidebarOpen: false,
  inMap: false,
  picking: false,
  sheetOpen: false,
  movingThing: false,
  hasSelection: false,
  toolTaken: false,
  foundHere: false,
  foundSelected: false,
  pushedPage: false,
}

const state = (overrides: Partial<BackState>): BackState => ({ ...idle, ...overrides })

export default async () => {
  await describe('back order', async () => {
    await it('undoes nothing on an idle top-level page', async () => {
      expect(resolveBackStep(idle)).toBe('none')
    })

    await it('follows the order REDESIGN.md § 3.4 fixes', async () => {
      expect([...BACK_STEPS]).toStrictEqual([
        'leave-guest',
        'leave-menu',
        'skip-scene',
        'leave-question',
        'stop-run',
        'close-sidebar',
        'put-thing-back',
        'end-pick',
        'collapse-sheet',
        'clear-selection',
        'put-tool-away',
        'leave-found',
        'pop-page',
        'leave-map',
        'none',
      ])
    })

    await it('belongs to the run of another device while somebody plays along there', async () => {
      expect(resolveBackStep(state({ guest: true, sidebarOpen: true, pushedPage: true }))).toBe('leave-guest')
    })

    await it('puts back the thing under the mouse first, and only on the map', async () => {
      const moving = state({ inMap: true, movingThing: true, sheetOpen: true, hasSelection: true })
      expect(resolveBackStep(moving, true)).toBe('put-thing-back')
      expect(resolveBackStep(state({ movingThing: true }))).toBe('none')
    })

    await it('leads from what was found to where one searched', async () => {
      const found = { foundHere: true, foundSelected: true }
      expect(resolveBackStep(state({ ...found, inMap: true, hasSelection: true }))).toBe('leave-found')
      expect(resolveBackStep(state({ ...found, pushedPage: true }))).toBe('leave-found')
      // Something else was chosen meanwhile, and Esc never leaves a map.
      expect(resolveBackStep(state({ foundHere: true, inMap: true, hasSelection: true }))).toBe('clear-selection')
      expect(resolveBackStep(state({ ...found, inMap: true, hasSelection: true }), true)).toBe('clear-selection')
      expect(resolveBackStep(state({ ...found, inMap: true }), true)).toBe('none')
    })

    await it('stops a Live Run before anything else', async () => {
      // Everything else is true as well: the run still wins.
      const busy = state({ running: true, inMap: true, sheetOpen: true, hasSelection: true, pushedPage: true })
      expect(resolveBackStep(busy)).toBe('stop-run')
    })

    await it('presses Skip while the scene shows it, and stops the run with the next back', async () => {
      expect(resolveBackStep(state({ running: true, skipOffered: true, inMap: true }))).toBe('skip-scene')
      expect(resolveBackStep(state({ running: true, inMap: true }))).toBe('stop-run')
    })

    await it('goes back in the menu of a paused run before anything else, and stops the run with a back after that', async () => {
      const paused = state({ running: true, paused: true, skipOffered: true, questionLeavable: true, inMap: true })
      expect(resolveBackStep(paused)).toBe('leave-menu')
      expect(resolveBackStep(state({ running: true, inMap: true }))).toBe('stop-run')
    })

    await it('leaves an open question before it stops the run', async () => {
      expect(resolveBackStep(state({ running: true, questionLeavable: true }))).toBe('leave-question')
      expect(resolveBackStep(state({ running: false, questionLeavable: true }))).toBe('none')
    })

    await it('closes the map sidebar overlay before anything underneath', async () => {
      const open = state({ sidebarOpen: true, inMap: true, sheetOpen: true, hasSelection: true, pushedPage: true })
      expect(resolveBackStep(open)).toBe('close-sidebar')
      expect(resolveBackStep(state({ sidebarOpen: true }))).toBe('close-sidebar')
    })

    await it('ends a pick on the map before the sheet and the selection it is about', async () => {
      const drawing = state({ inMap: true, picking: true, sheetOpen: true, hasSelection: true })
      expect(resolveBackStep(drawing)).toBe('end-pick')
      expect(resolveBackStep(state({ inMap: true, hasSelection: true }))).toBe('clear-selection')
      expect(resolveBackStep(state({ running: true, inMap: true, picking: true }))).toBe('stop-run')
      expect(resolveBackStep(state({ picking: true }))).toBe('none')
    })

    await it('lets a Live Run beat the sidebar overlay', async () => {
      expect(resolveBackStep(state({ running: true, sidebarOpen: true }))).toBe('stop-run')
    })

    await it('stops a Live Run from any destination', async () => {
      expect(resolveBackStep(state({ running: true }))).toBe('stop-run')
    })

    await it('collapses the sheet before clearing a selection', async () => {
      const open = state({ inMap: true, sheetOpen: true, hasSelection: true })
      expect(resolveBackStep(open)).toBe('collapse-sheet')
    })

    await it('clears a selection before popping a page', async () => {
      const selected = state({ inMap: true, hasSelection: true, pushedPage: true })
      expect(resolveBackStep(selected)).toBe('clear-selection')
    })

    await it('pops a pushed page before leaving the map', async () => {
      expect(resolveBackStep(state({ inMap: true, pushedPage: true }))).toBe('pop-page')
    })

    await it('leaves the map last', async () => {
      expect(resolveBackStep(state({ inMap: true }))).toBe('leave-map')
    })

    await it('puts selection and tool away with Esc, and never leaves the map', async () => {
      const taken = state({ inMap: true, hasSelection: true, toolTaken: true })
      expect(resolveBackStep(taken, true)).toBe('clear-selection')
      expect(resolveBackStep({ ...taken, hasSelection: false }, true)).toBe('put-tool-away')
      expect(resolveBackStep(state({ inMap: true }), true)).toBe('none')
      expect(resolveBackStep({ ...taken, hasSelection: false })).toBe('leave-map')
      expect(resolveBackStep(state({ pushedPage: true }), true)).toBe('pop-page')
    })

    await it('pops a pushed Library or Game detail page', async () => {
      expect(resolveBackStep(state({ pushedPage: true }))).toBe('pop-page')
    })

    await it('pops a drilled-in Game section', async () => {
      const game = { library: false, game: true }
      expect(resolveBackStep(state({ pushedPage: pushedPageFor('game', game) }))).toBe('pop-page')
      // Back on the Game list itself belongs to the shell.
      expect(resolveBackStep(state({ pushedPage: pushedPageFor('game', { library: false, game: false }) }))).toBe(
        'none',
      )
    })

    await it('counts only the visible destination\u2019s drill-in', async () => {
      const both = { library: true, game: true }
      expect(pushedPageFor('library', { library: false, game: true })).toBe(false)
      expect(pushedPageFor('game', { library: true, game: false })).toBe(false)
      expect(pushedPageFor('library', both)).toBe(true)
      expect(pushedPageFor('world', both)).toBe(false)
      expect(pushedPageFor('map', both)).toBe(false)
    })

    await it('stops a Live Run before popping a Game section', async () => {
      expect(resolveBackStep(state({ running: true, pushedPage: true }))).toBe('stop-run')
    })

    await it('ignores the editor sheet and selection while the editor is hidden', async () => {
      // `Adw.ViewStack` keeps the map editor page alive across switches
      // (§ 3.4, "tabs keep their place"), so its sheet may still be open
      // and its placement still selected while World is showing. Neither
      // may eat World's back.
      expect(resolveBackStep(state({ sheetOpen: true, hasSelection: true }))).toBe('none')
      expect(resolveBackStep(state({ sheetOpen: true, hasSelection: true, pushedPage: true }))).toBe('pop-page')
    })
  })
}
