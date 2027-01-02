/**
 * {@link EngineController}'s hook wiring — the layer where "undo and
 * redo stay greyed out" became invisible.
 *
 * `ensureForMap` used to attach the eight engine → UI bridges as
 * straight-line statements AFTER `await loadMap(…)`. When that await
 * threw — and it did, deterministically, whenever the requested map was
 * the one the engine had already auto-loaded from
 * `startup.initialMapId`, because Excalibur refuses to remove the scene
 * it is showing — all eight were skipped. The engine stayed up and
 * painting, `SceneNavigator._hydrate` caught the error and deliberately
 * fell through so the user kept a usable editor, and every engine → UI
 * bridge was simply absent for the rest of the session. Undo/redo grey
 * forever was the half of that the user could see.
 *
 * So the contract here is: hook attachment is not conditional on the
 * load succeeding, a failed load is still reported to the caller, and
 * `dispose` forgets ALL of them rather than a hand-written subset.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Engine as GjsEngine } from '@pixelrpg/gjs'

import { EditHistories, EngineEvent, type GameProjectData, type ProjectLoadOptions } from '@pixelrpg/engine'
import { ENGINE_HOOKS, EngineController, type EngineSlot } from './engine-controller.ts'

const PROJECT = { name: 'P' } as GameProjectData
const HISTORIES = new EditHistories()

type UndoListener = (state: { canUndo: boolean; canRedo: boolean }) => void

/** Hooks the gjs `Engine` widget owns; the rest ride its event emitter. */
const WIDGET_OWNED_HOOKS = 'active-zone,pointer-tile,selection,undo,zoom'
/**
 * TILE_PICKED, LAYER_WANTED, the three PIECE events, MAP_EDGE_DRAGGED, THING_NOT_ERASED, the five about a HOUSE, FRIENDS_HERO_TAPPED, HERO_FOLLOWED, FRIENDS_WORK_KEPT, ENDING_REACHED, PLACEMENT_SELECTED, PLACEMENT_CONTEXT_REQUESTED, GROUND_CONTEXT_REQUESTED,
 * PLACEMENT_MOVE_REQUESTED, ROUND_STOP_REQUESTED, WAY_TILE_REQUESTED, ARRIVAL_PICK_REQUESTED, TILE_CLICKED, LAYER_FLAG,
 * LAYER_LIST, PLACEMENTS, the three map-edit events, MAP_LOADED + FLAG_SET + TRIGGER_FIRED + EQUIPMENT_CHANGED
 * + INVENTORY_CHANGED + GOLD_CHANGED + TALK_FINISHED + the two FRIEND events + DIALOGUE_CLOSED
 * + QUIT_REQUESTED + SAVE_SLOTS_READ + TARGET_MISSING + WORDS_MISSING + WAY_BLOCKED + WAITS_FOR_NEXT_RUN + the two pointer
 * events the single `pointer-input` hook subscribes to (POINTER_TAP and
 * POINTER_DRAG_START — one hook, two subscriptions).
 */
const EMITTER_HOOK_COUNT = 53

/**
 * Everything `ensureForMap` and the hook attachments touch on the gjs
 * `Engine` widget, and nothing else. Records which hooks were opened so
 * a test can assert on the set rather than on eight separate flags.
 */
function makeFakeEngine(options: { failOnMap?: boolean; startupMapId?: string; holdProjectLoad?: Promise<void> } = {}) {
  const opened: string[] = []
  const listeners = new Map<string, (payload: unknown) => void>()
  const loadedMaps: string[] = []
  const targetableWhileLoading: boolean[] = []
  const loadedProjects: string[] = []
  const handedOver: unknown[] = []
  const heldHistories: unknown[] = []
  let currentMapId: string | null = null
  let undoListener: UndoListener | null = null
  /** Mirrors the widget's `_inflightRejectors` — see `dispose` below. */
  const inflight: Array<(reason: Error) => void> = []
  let signalProjectLoadStarted!: () => void
  const projectLoadStarted = new Promise<void>((resolve) => {
    signalProjectLoadStarted = resolve
  })
  /** The widget's `_untilTeardown`: lose the race to teardown, reject. */
  const untilTeardown = async <T>(operation: Promise<T>): Promise<T> => {
    const abandoned = new Promise<never>((_resolve, reject) => inflight.push(reject))
    return Promise.race([operation, abandoned])
  }
  const projectChanges = { count: 0 }
  const airChanges: string[] = []
  const sheetChanges: string[] = []
  const engine = {
    projectChanged: () => void projectChanges.count++,
    mapAirChanged: (mapId: string) => void airChanges.push(mapId),
    mapSheetsChanged: (mapId: string) => void sheetChanges.push(mapId),
    excalibur: { placementIdOf: (entityId: number) => (entityId === 7 ? 'sign-1' : null) },
    unusable: false,
    canTarget: true,
    initialize: async () => {},
    setEditHistories: (histories: unknown) => void heldHistories.push(histories),
    // Mirrors the real engine: the project's `startup.initialMapId` is
    // activated as part of loading the project, and the load takes time
    // — `holdProjectLoad` is the window a second bring-up used to slip
    // into.
    loadProject: async (path: string, load?: ProjectLoadOptions) => {
      loadedProjects.push(path)
      handedOver.push(load?.projectData)
      signalProjectLoadStarted()
      if (options.holdProjectLoad) await untilTeardown(options.holdProjectLoad)
      currentMapId = options.startupMapId ?? null
    },
    get currentMapId() {
      return currentMapId
    },
    loadMap: async (mapId: string) => {
      loadedMaps.push(mapId)
      targetableWhileLoading.push(engine.canTarget)
      if (options.failOnMap) throw new Error('Cannot remove a currently active scene: forest')
      currentMapId = mapId
    },
    // The widget's teardown: nothing it was asked to do can finish any
    // more, so everything still in flight is rejected rather than left
    // pending, and the widget reports itself unusable from here on.
    dispose: () => {
      engine.unusable = true
      for (const reject of inflight.splice(0)) reject(new Error('engine widget was disposed'))
    },
    onCameraZoomChanged: () => {
      opened.push('zoom')
      return true
    },
    onSelectionChanged: (cb: (placementIds: string[]) => void) => {
      opened.push('selection')
      cb([])
      return true
    },
    onUndoStackChanged: (cb: UndoListener) => {
      opened.push('undo')
      undoListener = cb
      return true
    },
    onActiveZoneChanged: () => {
      opened.push('active-zone')
      return true
    },
    onPointerTileChanged: () => {
      opened.push('pointer-tile')
      return true
    },
    events: {
      on: (name: string, listener: (payload: unknown) => void) => {
        opened.push(`event:${name}`)
        listeners.set(name, listener)
        return { close: () => {} }
      },
    },
  }
  return {
    widget: engine as unknown as GjsEngine,
    /** Whether a pointer reached the canvas while each map loaded. */
    targetableWhileLoading,
    get canTarget() {
      return engine.canTarget
    },
    /** The widget-owned hooks, sorted, as a comparable string. */
    get widgetHooks() {
      return opened
        .filter((entry) => !entry.startsWith('event:'))
        .sort()
        .join(',')
    },
    get emitterHookCount() {
      return opened.filter((entry) => entry.startsWith('event:')).length
    },
    get totalHooks() {
      return opened.length
    },
    /** How often it was told that the project is another one. */
    projectChanges,
    /** The maps it was told to have other music or another mood. */
    airChanges,
    sheetChanges,
    /** Every map id handed to `loadMap`, in order. */
    loadedMaps,
    /** The hero walks through a door in a run: the engine opens a map by itself. */
    walkThroughDoor: (mapId: string) => {
      currentMapId = mapId
    },
    /** Every project path handed to `loadProject`, in order. */
    loadedProjects,
    /** The project data that went with each. */
    handedOver,
    /** Where the undo steps of each loaded project go. */
    heldHistories,
    /** Resolves once `loadProject` has actually been entered. */
    projectLoadStarted,
    /** Simulate the engine reporting an undo-stack change. */
    reportUndoState: (state: { canUndo: boolean; canRedo: boolean }) => undoListener?.(state),
    /** Simulate an event of the engine. The last listener of its name hears it. */
    fire: (name: EngineEvent, payload: unknown) => listeners.get(name)?.(payload),
    get undoHookAttached() {
      return undoListener !== null
    },
    /** Simulate the widget having been disposed or failed to start. */
    markUnusable: () => {
      engine.unusable = true
    },
  }
}

/** A controller whose factory hands out `fakes` in order, one per engine. */
function makeController(...fakes: Array<ReturnType<typeof makeFakeEngine>>) {
  return makeSlottedController(() => {}, ...fakes)
}

/** {@link makeController} with a slot the test can watch. */
function makeSlottedController(slot: EngineSlot, ...fakes: Array<ReturnType<typeof makeFakeEngine>>) {
  let next = 0
  return new EngineController(
    slot,
    () => fakes[next++]?.widget as GjsEngine,
    () => PROJECT,
    () => undefined,
    () => HISTORIES,
  )
}

export default async function () {
  await describe('EngineController.ensureForMap', async () => {
    await it('attaches every engine hook on a clean load', async () => {
      const fake = makeFakeEngine()
      const controller = makeController(fake)

      await controller.ensureForMap('/project.json', 'forest')

      expect(fake.widgetHooks).toBe(WIDGET_OWNED_HOOKS)
      expect(fake.emitterHookCount).toBe(EMITTER_HOOK_COUNT)
    })

    await it('takes no stroke while the canvas shows the map before it', async () => {
      for (const failOnMap of [false, true]) {
        const fake = makeFakeEngine({ failOnMap })
        const controller = makeController(fake)
        await controller.ensureForMap('/project.json', 'forest').catch(() => {})
        expect([fake.targetableWhileLoading, fake.canTarget]).toStrictEqual([[false], true])
      }
    })

    await it('still attaches every hook when the map load fails', async () => {
      const fake = makeFakeEngine({ failOnMap: true })
      const controller = makeController(fake)

      let rejected: unknown = null
      try {
        await controller.ensureForMap('/project.json', 'forest')
      } catch (error) {
        rejected = error
      }

      // The failure must still reach `SceneNavigator._hydrate`…
      expect(rejected instanceof Error).toBe(true)
      // …and must not have taken the UI bridges with it.
      expect(fake.undoHookAttached).toBe(true)
      expect(fake.widgetHooks).toBe(WIDGET_OWNED_HOOKS)
      expect(fake.emitterHookCount).toBe(EMITTER_HOOK_COUNT)
    })

    await it('gives each engine the undo steps of the open project', async () => {
      const [first, second] = [makeFakeEngine(), makeFakeEngine()]
      const controller = makeController(first, second)
      await controller.ensureForMap('/project.json', 'forest')
      controller.dispose()
      await controller.ensureForMap('/project.json', 'forest')
      expect([first, second].map(({ heldHistories }) => heldHistories[0] === HISTORIES)).toStrictEqual([true, true])
    })

    await it('names the thing the local player set off, and no other player’s', async () => {
      const fake = makeFakeEngine()
      const controller = makeController(fake)
      const seen: string[] = []
      controller.on('thing-triggered', ({ placementId }) => void seen.push(placementId))
      await controller.ensureForMap('/project.json', 'forest')

      fake.fire(EngineEvent.TRIGGER_FIRED, { entityId: 7, by: 'action-button', playerId: 'peer' })
      fake.fire(EngineEvent.TRIGGER_FIRED, { entityId: 8, by: 'action-button' })
      expect(seen).toStrictEqual([])
      fake.fire(EngineEvent.TRIGGER_FIRED, { entityId: 7, by: 'action-button' })
      expect(seen).toStrictEqual(['sign-1'])
    })

    await it('forwards undo-stack changes to subscribers after a failed load', async () => {
      const fake = makeFakeEngine({ failOnMap: true })
      const controller = makeController(fake)
      const seen: Array<{ canUndo: boolean; canRedo: boolean }> = []
      controller.on('undo-changed', (state) => void seen.push(state))

      await controller.ensureForMap('/project.json', 'forest').catch(() => {})
      fake.reportUndoState({ canUndo: true, canRedo: false })

      // This is exactly what `win.undo.set_enabled(true)` rides on.
      expect(seen.at(-1)).toStrictEqual({ canUndo: true, canRedo: false })
    })

    await it('hands the engine the project the store holds, not a path to read it from', async () => {
      const fake = makeFakeEngine()
      await makeController(fake).ensureForMap('/project.json', 'forest')
      expect(fake.handedOver[0]).toBe(PROJECT)
    })

    await it('does not re-load the map that loadProject already activated', async () => {
      const fake = makeFakeEngine({ startupMapId: 'forest' })
      const controller = makeController(fake)

      await controller.ensureForMap('/project.json', 'forest')

      // The engine is already showing it; a second load would rebuild
      // the scene for nothing (and used to throw outright).
      expect(fake.loadedMaps.join(',')).toBe('')
    })

    await it('still loads a map the project did not activate', async () => {
      const fake = makeFakeEngine({ startupMapId: 'forest' })
      const controller = makeController(fake)

      await controller.ensureForMap('/project.json', 'tree-house')

      expect(fake.loadedMaps.join(',')).toBe('tree-house')
    })

    await it('opens the map again after a door led out of it in a run', async () => {
      const fake = makeFakeEngine({ startupMapId: 'yard' })
      const controller = makeController(fake)
      await controller.ensureForMap('/project.json', 'yard')
      fake.walkThroughDoor('house')

      await controller.ensureForMap('/project.json', 'yard')

      expect(fake.loadedMaps.join(',')).toBe('yard')
    })

    await it('runs one project load when two opens overlap', async () => {
      // The defect: `SceneNavigator.open` starts hydration with `void
      // this._hydrate(…)`, so a second map open lands inside the first
      // one's awaits. Both then read `_projectPath === null` and both
      // call `loadProject` — and two `excalibur.start()` calls on one
      // Excalibur engine deadlock, so NEITHER finishes, no map is ever
      // loaded, and both hydration chains hang with nothing thrown.
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      const fake = makeFakeEngine({ startupMapId: 'forest', holdProjectLoad: held })
      const controller = makeController(fake)

      const first = controller.ensureForMap('/project.json', 'forest')
      const second = controller.ensureForMap('/project.json', 'tree-house')
      release()
      await Promise.all([first, second])

      expect(fake.loadedProjects.length).toBe(1)
    })

    await it('creates one engine when two opens overlap', async () => {
      // The other half: while the first bring-up waits for its canvas,
      // the widget has no Excalibur instance yet. A liveness probe of
      // `!engine.excalibur` reads that as "dead", so the second call
      // used to dispose a perfectly healthy engine mid-start — and the
      // first call's `loadProject` then waited on a `ready` signal that
      // widget would never emit.
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      const first = makeFakeEngine({ startupMapId: 'forest', holdProjectLoad: held })
      const second = makeFakeEngine({ startupMapId: 'forest' })
      const controller = makeController(first, second)

      const a = controller.ensureForMap('/project.json', 'forest')
      const b = controller.ensureForMap('/project.json', 'forest')
      release()
      await Promise.all([a, b])

      expect(second.totalHooks).toBe(0)
      expect(controller.engine).toBe(first.widget)
    })

    await it('loads the second map exactly once when two opens overlap', async () => {
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      const fake = makeFakeEngine({ startupMapId: 'forest', holdProjectLoad: held })
      const controller = makeController(fake)

      const a = controller.ensureForMap('/project.json', 'forest')
      const b = controller.ensureForMap('/project.json', 'tree-house')
      release()
      await Promise.all([a, b])

      // The queued call sees a cache that tells the truth: the project
      // load already put forest up, so only the switch remains.
      expect(fake.loadedMaps.join(',')).toBe('tree-house')
    })

    await it('replaces an engine that reports itself unusable', async () => {
      const dead = makeFakeEngine()
      const fresh = makeFakeEngine()
      const controller = makeController(dead, fresh)
      await controller.ensureForMap('/project.json', 'forest')

      dead.markUnusable()
      await controller.ensureForMap('/project.json', 'forest')

      expect(controller.engine).toBe(fresh.widget)
    })

    await it('does not re-attach a hook on a second ensureForMap', async () => {
      const fake = makeFakeEngine()
      const controller = makeController(fake)

      await controller.ensureForMap('/project.json', 'forest')
      const afterFirst = fake.totalHooks
      await controller.ensureForMap('/project.json', 'tree-house')

      expect(fake.totalHooks).toBe(afterFirst)
    })

    // Slotting a widget anew takes it out of its parent, and its GL context with it.
    await it('leaves a live engine in its slot when a map is opened again or switched', async () => {
      const fake = makeFakeEngine()
      const slotted: Array<GjsEngine | null> = []
      const controller = makeSlottedController((engine) => slotted.push(engine), fake)

      await controller.ensureForMap('/project.json', 'forest')
      await controller.ensureForMap('/project.json', 'forest')
      await controller.ensureForMap('/project.json', 'tree-house')

      expect(slotted.length).toBe(1)
      expect(slotted[0]).toBe(fake.widget)
    })
  })

  await describe('EngineController.warmUp', async () => {
    await it('brings a map up that nobody hears of', async () => {
      const fake = makeFakeEngine({ startupMapId: 'forest' })
      const controller = makeController(fake)
      const phases: string[] = []
      controller.on('phase-changed', (phase) => void phases.push(phase))
      const engine = await controller.warmUp('/project.json', 'forest')
      expect([engine !== null, engine === controller.ahead, controller.engine]).toStrictEqual([true, true, null])
      expect([phases, fake.widgetHooks, fake.emitterHookCount]).toStrictEqual([[], '', 0])
    })

    await it('hands it to whoever opens the map, with all there is to hear', async () => {
      const fake = makeFakeEngine({ startupMapId: 'forest' })
      const controller = makeController(fake)
      const phases: string[] = []
      controller.on('phase-changed', (phase) => void phases.push(phase))
      await controller.warmUp('/project.json', 'forest')
      await controller.ensureForMap('/project.json', 'forest')
      expect([controller.engine !== null, controller.ahead]).toStrictEqual([true, null])
      expect([fake.loadedProjects.length, phases]).toStrictEqual([1, ['coming', 'up']])
      expect(fake.widgetHooks).toBe(WIDGET_OWNED_HOOKS)
      // From here it is the open map's, and no other page may let it go.
      controller.letGo()
      expect(controller.engine !== null).toBe(true)
      expect(await controller.warmUp('/project.json', 'village')).toBe(null)
    })

    await it('is taken over also while it still comes up', async () => {
      let release!: () => void
      const holdProjectLoad = new Promise<void>((resolve) => {
        release = resolve
      })
      const fake = makeFakeEngine({ startupMapId: 'forest', holdProjectLoad })
      const controller = makeController(fake)
      const warm = controller.warmUp('/project.json', 'forest')
      await fake.projectLoadStarted
      const open = controller.ensureForMap('/project.json', 'village')
      release()
      await Promise.all([warm, open])
      expect([fake.loadedProjects.length, controller.engine?.currentMapId]).toStrictEqual([1, 'village'])
      expect(await warm).toBe(null)
    })

    await it('is given up in the middle, and the next one is a new one', async () => {
      const [first, second] = [
        makeFakeEngine({ holdProjectLoad: new Promise<void>(() => {}) }),
        makeFakeEngine({ startupMapId: 'forest' }),
      ]
      const controller = makeController(first, second)
      const given = controller.warmUp('/project.json', 'forest')
      await first.projectLoadStarted
      controller.letGo()
      expect([await given, controller.ahead, controller.isWarm]).toStrictEqual([null, null, false])
      await controller.ensureForMap('/project.json', 'forest')
      expect([second.loadedProjects.length, second.widgetHooks]).toStrictEqual([1, WIDGET_OWNED_HOOKS])
    })

    await it('leaves nothing behind when the map does not load', async () => {
      const controller = makeController(makeFakeEngine({ failOnMap: true }))
      expect(await controller.warmUp('/project.json', 'forest')).toBe(null)
      expect([controller.ahead, controller.engine]).toStrictEqual([null, null])
    })
  })

  await describe('EngineController.dispose', async () => {
    await it('forgets every hook, so a replacement engine is fully wired', async () => {
      const first = makeFakeEngine()
      const second = makeFakeEngine()
      const controller = makeController(first, second)
      await controller.ensureForMap('/project.json', 'forest')

      controller.dispose()
      await controller.ensureForMap('/project.json', 'forest')

      // The pre-set version reset one boolean per hook from a
      // hand-written list in `dispose`, and that list had lost
      // `layer-list` — so after one view switch the Layers page stopped
      // following add / reorder / plane changes, silently.
      expect(second.widgetHooks).toBe(WIDGET_OWNED_HOOKS)
      expect(second.emitterHookCount).toBe(EMITTER_HOOK_COUNT)
    })

    await it('lets the queue drain when it lands mid project load', async () => {
      // Leaving the map editor while the project is still loading:
      // `back-to-atlas` → `onLeaveSceneEditor` → `dispose`. The widget
      // stops Excalibur, so the loader it was waiting on never calls
      // back. Without the widget rejecting what it can no longer
      // finish, `_bringUp` never returned, the serial queue stayed
      // wedged on that one slot, and every later map open hung behind
      // it — for the rest of the session, with nothing logged.
      const forever = new Promise<void>(() => {})
      const abandoned = makeFakeEngine({ holdProjectLoad: forever })
      const controller = makeController(abandoned)

      const bringUp = controller.ensureForMap('/project.json', 'forest')
      await abandoned.projectLoadStarted
      controller.dispose()

      await bringUp
    })

    await it('does not report the abandoned load as a failure', async () => {
      // `SceneNavigator._hydrate` toasts whatever `ensureForMap`
      // rejects with. Surfacing this one would put "Failed to load
      // map" over the page the user just navigated back to — the load
      // did not fail, it was called off.
      const forever = new Promise<void>(() => {})
      const abandoned = makeFakeEngine({ holdProjectLoad: forever })
      const controller = makeController(abandoned)

      const bringUp = controller.ensureForMap('/project.json', 'forest')
      await abandoned.projectLoadStarted
      controller.dispose()

      let rejected: unknown = null
      await bringUp.catch((error) => {
        rejected = error
      })
      expect(rejected).toBe(null)
    })

    await it('builds a fresh engine for the next map open', async () => {
      const forever = new Promise<void>(() => {})
      const abandoned = makeFakeEngine({ holdProjectLoad: forever })
      const fresh = makeFakeEngine()
      const controller = makeController(abandoned, fresh)

      const bringUp = controller.ensureForMap('/project.json', 'forest')
      await abandoned.projectLoadStarted
      controller.dispose()
      await bringUp

      // Re-entering the map editor. The cached project path has to be
      // gone with the engine, or the new widget would be handed a map
      // from a project it never loaded.
      await controller.ensureForMap('/project.json', 'forest')

      expect(controller.engine).toBe(fresh.widget)
      expect(fresh.loadedProjects.join(',')).toBe('/project.json')
      expect(fresh.widgetHooks).toBe(WIDGET_OWNED_HOOKS)
    })

    await it('reports both actions disabled once the engine is gone', async () => {
      const controller = makeController(makeFakeEngine())
      const seen: Array<{ canUndo: boolean; canRedo: boolean }> = []
      await controller.ensureForMap('/project.json', 'forest')
      controller.on('undo-changed', (state) => void seen.push(state))

      controller.dispose()

      expect(seen.at(-1)).toStrictEqual({ canUndo: false, canRedo: false })
    })
  })

  await describe('EngineController.follow', async () => {
    await it('tells the open engine of whatever a run takes of the project', async () => {
      const fake = makeFakeEngine()
      const controller = makeController(fake)
      const heard = new Map<string, (what?: { mapId: string }) => void>()
      controller.follow({ on: (event: string, tell: () => void) => void heard.set(event, tell) } as never)
      // Nobody is there to hear it yet.
      heard.get('items-changed')?.()
      await controller.ensureForMap('/project.json', 'forest')
      for (const kind of ['entity-library', 'items', 'flags', 'routines']) heard.get(`${kind}-changed`)?.()
      expect(fake.projectChanges.count).toBe(4)
      for (const kind of ['music', 'mood']) heard.get(`map-${kind}-changed`)?.({ mapId: 'cave' })
      expect(fake.airChanges).toStrictEqual(['cave', 'cave'])
      heard.get('map-sheets-changed')?.({ mapId: 'cave' })
      expect(fake.sheetChanges).toStrictEqual(['cave'])
    })
  })

  await describe('ENGINE_HOOKS', async () => {
    await it('names every hook exactly once', async () => {
      expect(new Set(ENGINE_HOOKS).size).toBe(ENGINE_HOOKS.length)
    })
  })
}
