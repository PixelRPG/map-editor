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
    houses: {
      marked: (isMarked) => toasts.push(`house:${isMarked}`),
      held: () => toasts.push('house held'),
      stays: () => toasts.push('house stays'),
      copied: (things) => toasts.push(`house copied:${things.length}`),
      deleted: ({ doors }) => toasts.push(`house deleted:${doors.length}`),
      moved: ({ way }) => toasts.push(`house to:${way.to.x}`),
      roomWanted: ({ use }) => use(['room']),
      neededWanted: ({ use }) => use(new Set(['light'])),
      buildingsWanted: ({ use }) => use([]),
    },
    setZoom: noop,
    setCursorTile: noop,
    setHistoryEnabled: noop,
    adoptPickedTile: noop,
    adoptPiece: ({ things }) => toasts.push(`piece:${things}`),
    bringSheets: (mapId, ids) => toasts.push(`sheets:${mapId}:${ids}`),
    layerFor: ({ mapId, plane }) => ({ id: `${mapId}-${plane}`, name: 'Oben', visible: true, plane }),
    pieceLaid: ({ closed }) => toasts.push(`laid:${closed}`),
    thingNotErased: (id) => toasts.push(`stays:${id}`),
    friendsHeroTapped: ({ playerId }) => toasts.push(`friend:${playerId}`),
    heroFollowed: (hero) => toasts.push(`followed:${hero?.playerId}`),
    mapEdgeDragged: (change) => toasts.push(`edge:${JSON.stringify(change)}`),
    selectPlacement: (id, quiet) => toasts.push(`selected:${id}:${quiet}`),
    selectionEmptied: () => toasts.push('emptied'),
    selectionMade: () => toasts.push('made'),
    requestPlacementContext: (x, y) => toasts.push(`menu:${x},${y}`),
    requestGroundContext: ({ spriteId }) => toasts.push(`ground:${spriteId}`),
    placementMoved: (id) => toasts.push(`moved:${id}`),
    roundStopTapped: (id, done) => toasts.push(`stop:${id}:${done}`),
    wayTapped: (askId, did) => toasts.push(`way:${askId}:${did}`),
    arrivalPicked: ({ askId }) => toasts.push(`arrival:${askId}`),
    setLayerFlag: noop,
    refreshLayers: noop,
    endingReached: () => {},
    friendsWorkKept: noop,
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
    itemMissing: () => toasts.push('missing'),
    editWaits: () => toasts.push('waits'),
    waitsForNextRun: (what) => toasts.push(`next run: ${what}`),
    targetMissing: () => toasts.push('nowhere'),
    wordsMissing: () => toasts.push('no words'),
    wayBlocked: ({ mapId }) => toasts.push(`blocked:${mapId}`),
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

export default async () => {
  await describe('engine event bridge', async () => {
    await it('leaves it to the game to say what the player got', async () => {
      const b = wire()
      b.fire('inventory-changed', { playerId: 'p', itemId: 'gem', qty: 1, total: 1 })
      b.fire('gold-changed', { playerId: 'p', amount: 10, total: 10 })
      b.fire('equipment-changed', { playerId: 'p', slot: 'hand', itemId: 'sword', auto: true })
      expect(b.toasts).toStrictEqual([])
      expect(b.held()).toBe(3)
    })

    await it('has the sheets of a piece there before it is laid, and answers the rest after the frame', async () => {
      const b = wire()
      b.fire('piece-taken', { stamp: null, things: 2, atLimit: false })
      b.fire('piece-sheets-wanted', { mapId: 'm', spriteSetIds: ['town'] })
      b.fire('piece-laid', { mapId: 'm', closed: true, sheetGone: false })
      expect(b.toasts).toStrictEqual(['sheets:m:town'])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['sheets:m:town', 'piece:2', 'laid:true'])
    })

    await it('answers the engine at once what a held house asks, and does the rest after the frame', async () => {
      const b = wire()
      const answers: unknown[] = []
      const use = (answer: unknown) => answers.push(answer)
      b.fire('house-marked', { isMarked: true })
      b.fire('house-moved', { way: { to: { x: 4 } } })
      b.fire('house-copied', { things: [{}] })
      b.fire('house-deleted', { doors: [{}, {}] })
      b.fire('house-room-wanted', { gone: [], use })
      b.fire('sheet-buildings-wanted', { spriteSetId: 's', use })
      b.fire('needed-things-wanted', { use: (ids: ReadonlySet<string>) => answers.push([...ids]) })
      expect([answers, b.toasts]).toStrictEqual([[['room'], [], ['light']], []])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['house:true', 'house to:4', 'house copied:1', 'house deleted:2', 'house held'])
    })

    await it('names the layer a tree needs before it is laid', async () => {
      const b = wire()
      const layers: string[] = []
      b.fire('layer-wanted', { mapId: 'm', plane: 'overlay', use: ({ id, name }) => layers.push(id, name) })
      expect(layers).toStrictEqual(['m-overlay', 'Oben'])
    })

    await it('says after the frame that the eraser left a thing', async () => {
      const b = wire()
      b.fire('thing-not-erased', { placementId: 'chest' })
      b.endFrame()
      expect(b.toasts).toStrictEqual(['stays:chest'])
    })

    await it('changes the size after the frame in which an edge was let go', async () => {
      const b = wire()
      const change = { top: 0, bottom: 0, left: 0, right: 3 }
      b.fire('map-edge-dragged', { change })
      expect(b.toasts).toStrictEqual([])
      b.endFrame()
      expect(b.toasts).toStrictEqual([`edge:${JSON.stringify(change)}`])
    })

    await it('says after the frame that something is selected, or nothing any more', async () => {
      const b = wire()
      b.fire('selection-changed', ['sign'])
      b.fire('selection-changed', [])
      expect(b.toasts).toStrictEqual([])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['made', 'emptied'])
    })

    await it('says whether a selected thing may open the panel', async () => {
      const b = wire()
      b.fire('placement-selected', { placementId: 'sign', quiet: false })
      b.fire('placement-selected', { placementId: 'sign', quiet: true })
      expect(b.toasts).toStrictEqual(['selected:sign:false', 'selected:sign:true'])
    })

    await it('refreshes live state on a flag change without a toast', async () => {
      const b = wire()
      b.fire('flag-set', { flag: 'coins', value: 3 })
      expect(b.flagSets()).toBe(1)
      expect(b.toasts.length).toBe(0)
    })
    await it('re-reads live state on a bag, purse, gear or people change, never otherwise', async () => {
      const b = wire()
      b.fire('inventory-changed', { playerId: 'p', itemId: 'gem', qty: 1, total: 1 })
      b.fire('gold-changed', { playerId: 'p', amount: 5, total: 5 })
      b.fire('equipment-changed', { playerId: 'p', slot: 'hand', itemId: null })
      b.fire('people-changed', undefined)
      expect(b.held()).toBe(4)
      b.fire('flag-set', { flag: 'coins', value: 3 })
      expect(b.held()).toBe(4)
    })
    await it('hands on a tap that opens a menu, moves a thing, sets a stop or points a door, once the frame is drawn', async () => {
      const b = wire()
      b.fire('placement-context', { placementId: 'sign', screenPos: { x: 3, y: 4 }, held: false })
      b.fire('ground-context', {
        layerId: 'grass',
        coords: { x: 1, y: 1 },
        spriteSetId: 'tiles',
        spriteId: 7,
        screenPos: { x: 3, y: 4 },
      })
      b.fire('placement-moved', { placementId: 'sign', moved: true })
      b.fire('round-stop-tapped', { placementId: 'guard', done: true })
      b.fire('arrival-picked', { askId: 'door' })
      expect(b.toasts).toStrictEqual([])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['menu:3,4', 'ground:7', 'moved:sign', 'stop:guard:true', 'arrival:door'])
    })
    await it('opens the menu under a held finger at once', async () => {
      const b = wire()
      b.fire('placement-context', { placementId: 'sign', screenPos: { x: 3, y: 4 }, held: true })
      expect(b.toasts).toStrictEqual(['menu:3,4'])
    })
    await it('tells the window when the things on the map change, once the frame is drawn', async () => {
      const b = wire()
      b.fire('placements-changed', { placementId: 'sign', byPeer: true })
      expect(b.placements()).toBe(0)
      // Which thing, and whether a friend did it: at once, before the redraw.
      expect(b.touched).toStrictEqual(['sign:true'])
      b.endFrame()
      expect(b.placements()).toBe(1)
    })
    await it('names no thing when a friend’s copy took the place of the map', async () => {
      const b = wire()
      b.fire('placements-changed', { placementId: 'sign', byPeer: true, isWhole: true })
      expect(b.touched).toStrictEqual(['null:true'])
    })
    await it('tells the window which map was edited', async () => {
      const b = wire()
      b.fire('map-edited', { mapId: 'forest' })
      expect(b.edited).toStrictEqual(['forest'])
    })
    await it('tells who did a command, and what a run set off', async () => {
      const b = wire()
      b.fire('command-executed', { mapId: 'forest', command: { kind: 'tile.fill' } })
      b.fire('command-executed', { mapId: 'forest', command: { kind: 'tile.fill' }, origin: 'ai' })
      b.fire('thing-triggered', { placementId: 'sign' })
      expect(b.done).toStrictEqual(['forest:tile.fill:me', 'forest:tile.fill:ai', 'sign'])
    })
    await it('tells the window when the text box closes', async () => {
      const b = wire()
      b.fire('dialogue-closed', undefined)
      expect(b.toasts[0]).toBe('closed')
    })
    await it('tells the window when the player quits, once the frame is drawn', async () => {
      const b = wire()
      b.fire('quit-requested', undefined)
      expect(b.toasts).toStrictEqual([])
      b.endFrame()
      expect(b.toasts).toStrictEqual(['quit'])
    })
    await it('tells the window when the slots were read', async () => {
      const b = wire()
      b.fire('save-slots-read', undefined)
      expect(b.toasts).toStrictEqual(['saves'])
    })
    await it('tells the window when there was no item to give', async () => {
      const b = wire()
      b.fire('item-missing', { itemId: '' })
      expect(b.toasts).toStrictEqual(['missing'])
    })
    await it('tells the window when an edit has to wait for the end of a run', async () => {
      const b = wire()
      b.fire('edit-waits', { kind: 'object.place' })
      expect(b.toasts).toStrictEqual(['waits'])
    })
    await it('tells the window when friends who play get something in the next run', async () => {
      const b = wire()
      for (const what of ['picture', 'sound', 'map'] as const) b.fire('waits-for-next-run', { what })
      expect(b.toasts).toStrictEqual(['next run: picture', 'next run: sound', 'next run: map'])
    })
    await it('tells the window when a door leads nowhere', async () => {
      const b = wire()
      b.fire('target-missing', {})
      expect(b.toasts).toStrictEqual(['nowhere'])
    })
    await it('tells the window when somebody has no words yet', async () => {
      const b = wire()
      b.fire('words-missing', {})
      expect(b.toasts).toStrictEqual(['no words'])
    })
    await it('tells the window where the hero cannot go', async () => {
      const b = wire()
      b.fire('way-blocked', { mapId: 'room', tiles: [] })
      expect(b.toasts).toStrictEqual(['blocked:room'])
    })
  })
}
