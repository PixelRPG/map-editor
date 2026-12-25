import { describe, expect, it } from '@gjsify/unit'
import type { EngineController } from './engine-controller.ts'
import { wireEngineEvents } from './engine-event-bridge.ts'

type Handler = (payload: unknown) => void

function wire() {
  const handlers = new Map<string, Handler>()
  const engine = { on: (event: string, h: Handler) => handlers.set(event, h) } as unknown as EngineController
  const toasts: string[] = []
  const waiting: (() => void)[] = []
  let flagSets = 0
  let held = 0
  let placements = 0
  const edited: string[] = []
  const done: string[] = []
  const touched: string[] = []
  const noop = () => {}
  wireEngineEvents(engine, {
    showToast: noop,
    tileTapped: () => toasts.push('tapped'),
    setZoom: noop,
    setCursorTile: noop,
    setHistoryEnabled: noop,
    adoptPickedTile: noop,
    adoptPiece: ({ things }) => toasts.push(`piece:${things}`),
    bringSheets: (mapId, ids) => toasts.push(`sheets:${mapId}:${ids}`),
    pieceLaid: ({ moved }) => toasts.push(`laid:${moved}`),
    selectPlacement: (id, quiet) => toasts.push(`selected:${id}:${quiet}`),
    selectionEmptied: () => toasts.push('emptied'),
    requestPlacementContext: (x, y) => toasts.push(`menu:${x},${y}`),
    placementMoved: (id) => toasts.push(`moved:${id}`),
    roundStopTapped: (id, done) => toasts.push(`stop:${id}:${done}`),
    arrivalPicked: ({ askId }) => toasts.push(`arrival:${askId}`),
    setLayerFlag: noop,
    refreshLayers: noop,
    mapEdited: (mapId) => edited.push(mapId),
    activeZoneChanged: () => {},
    commandDone: (mapId, command, origin) => done.push(`${mapId}:${command.kind}:${origin ?? 'me'}`),
    thingSetOff: (id) => done.push(id),
    thingTouched: (id, byPeer) => touched.push(`${id}:${byPeer}`),
    placementsChanged: () => placements++,
    mapLoaded: noop,
    pointerInput: noop,
    dialogueClosed: () => toasts.push('closed'),
    afterFrame: (then) => void waiting.push(then),
    quitRequested: () => toasts.push('quit'),
    itemPickedUp: (id, qty) => toasts.push(`${id}×${qty}`),
    goldGained: (playerId, amount) => toasts.push(`${playerId}:gold×${amount}`),
    itemMissing: () => toasts.push('missing'),
    equipmentChanged: (id, auto) => toasts.push(`held:${id}:${auto}`),
    flagSet: () => flagSets++,
    heldChanged: () => held++,
    savesChanged: () => toasts.push('saves'),
  })
  return {
    fire: (e: string, p: unknown) => handlers.get(e)?.(p),
    toasts,
    /** GTK has drawn the frame. */
    endFrame: () => {
      for (const then of waiting.splice(0)) then()
    },
    flagSets: () => flagSets,
    held: () => held,
    placements: () => placements,
    touched,
    edited,
    done,
  }
}

export default () => {
  describe('engine event bridge', () => {
    it('passes a pickup that equipped itself on, and an unequip as null', () => {
      const b = wire()
      b.fire('equipment-changed', { playerId: 'p', slot: 'hand', itemId: 'sword', auto: true })
      b.fire('equipment-changed', { playerId: 'p', slot: 'hand', itemId: null })
      expect(b.toasts).toStrictEqual(['held:sword:true', 'held:null:false'])
    })

    it('tells of gold that is got, not of gold that is spent', () => {
      const b = wire()
      b.fire('gold-changed', { playerId: 'p', amount: 10, total: 10 })
      b.fire('gold-changed', { playerId: 'p', amount: -4, total: 6 })
      expect(b.toasts).toStrictEqual(['p:gold×10'])
      expect(b.held()).toBe(2)
    })

    it('has the sheets of a piece there before it is laid, and answers the rest after the frame', () => {
      const b = wire()
      b.fire('piece-taken', { stamp: null, things: 2, atLimit: false })
      b.fire('piece-sheets-wanted', { mapId: 'm', spriteSetIds: ['town'] })
      b.fire('piece-laid', { mapId: 'm', moved: ['overlay'], closed: false, sheetGone: false })
      expect(b.toasts).toStrictEqual(['sheets:m:town'])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['sheets:m:town', 'piece:2', 'laid:overlay'])
    })

    it('says after the frame that nothing is selected any more, and not while something is', () => {
      const b = wire()
      b.fire('selection-changed', ['sign'])
      b.fire('selection-changed', [])
      expect(b.toasts).toStrictEqual([])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['emptied'])
    })

    it('says whether a selected thing may open the panel', () => {
      const b = wire()
      b.fire('placement-selected', { placementId: 'sign', quiet: false })
      b.fire('placement-selected', { placementId: 'sign', quiet: true })
      expect(b.toasts).toStrictEqual(['selected:sign:false', 'selected:sign:true'])
    })

    it('refreshes live state on a flag change without a toast', () => {
      const b = wire()
      b.fire('flag-set', { flag: 'coins', value: 3 })
      expect(b.flagSets()).toBe(1)
      expect(b.toasts.length).toBe(0)
    })
    it('re-reads live state on a bag, purse or gear change, never otherwise', () => {
      const b = wire()
      b.fire('inventory-changed', { playerId: 'p', itemId: 'gem', qty: 1, total: 1 })
      b.fire('gold-changed', { playerId: 'p', amount: 5, total: 5 })
      b.fire('equipment-changed', { playerId: 'p', slot: 'hand', itemId: null })
      expect(b.held()).toBe(3)
      b.fire('flag-set', { flag: 'coins', value: 3 })
      expect(b.held()).toBe(3)
    })
    it('hands on a tap that opens a menu, moves a thing, sets a stop or points a door, once the frame is drawn', () => {
      const b = wire()
      b.fire('placement-context', { placementId: 'sign', screenPos: { x: 3, y: 4 }, held: false })
      b.fire('placement-moved', { placementId: 'sign', moved: true })
      b.fire('round-stop-tapped', { placementId: 'guard', done: true })
      b.fire('arrival-picked', { askId: 'door' })
      expect(b.toasts).toStrictEqual([])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['menu:3,4', 'moved:sign', 'stop:guard:true', 'arrival:door'])
    })
    it('opens the menu under a held finger at once', () => {
      const b = wire()
      b.fire('placement-context', { placementId: 'sign', screenPos: { x: 3, y: 4 }, held: true })
      expect(b.toasts).toStrictEqual(['menu:3,4'])
    })
    it('tells the window when the things on the map change, once the frame is drawn', () => {
      const b = wire()
      b.fire('placements-changed', { placementId: 'sign', byPeer: true })
      expect(b.placements()).toBe(0)
      // Which thing, and whether a friend did it: at once, before the redraw.
      expect(b.touched).toStrictEqual(['sign:true'])
      b.endFrame()
      expect(b.placements()).toBe(1)
    })
    it('tells the window which map was edited', () => {
      const b = wire()
      b.fire('map-edited', { mapId: 'forest' })
      expect(b.edited).toStrictEqual(['forest'])
    })
    it('tells who did a command, and what a run set off', () => {
      const b = wire()
      b.fire('command-executed', { mapId: 'forest', command: { kind: 'tile.fill' } })
      b.fire('command-executed', { mapId: 'forest', command: { kind: 'tile.fill' }, origin: 'ai' })
      b.fire('thing-triggered', { placementId: 'sign' })
      expect(b.done).toStrictEqual(['forest:tile.fill:me', 'forest:tile.fill:ai', 'sign'])
    })
    it('tells the window when the text box closes', () => {
      const b = wire()
      b.fire('dialogue-closed', undefined)
      expect(b.toasts[0]).toBe('closed')
    })
    it('tells the window when the player quits, once the frame is drawn', () => {
      const b = wire()
      b.fire('quit-requested', undefined)
      expect(b.toasts).toStrictEqual([])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['quit'])
    })
    it('tells the window when the slots were read', () => {
      const b = wire()
      b.fire('save-slots-read', undefined)
      expect(b.toasts).toStrictEqual(['saves'])
    })
    it('hands an item pick-up to the window', () => {
      const b = wire()
      b.fire('item-picked-up', { itemId: 'gem', qty: 3 })
      expect(b.toasts[0]).toBe('gem×3')
    })
    it('tells the window when there was no item to give', () => {
      const b = wire()
      b.fire('item-missing', { itemId: '' })
      expect(b.toasts).toStrictEqual(['missing'])
    })
  })
}
