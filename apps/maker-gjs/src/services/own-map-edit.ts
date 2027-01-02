import {
  type Command,
  boundsOf,
  type EditHistories,
  type Engine,
  type JoinedCommand,
  type MapBounds,
  type MapData,
  type ObjectPlacement,
  PlaceObjectCommand,
  ResizeMapCommand,
  sameBounds,
} from '@pixelrpg/engine'

import { type ClosedMaps, editClosedMap } from './collab-map-ops.ts'
import type { StepOnMaps } from './one-step.ts'
import type { ProjectSyncSession } from './project-store-broadcast.ts'

/** Where an edit of one's own can go. */
export interface MapEditPorts {
  readonly maps: ClosedMaps
  /** The engine there is now, whichever map it shows. */
  readonly engine: Pick<Engine, 'currentMapId' | 'editOtherMap' | 'executeCommand' | 'mayEdit' | 'whenSettled'> | null
  readonly session: Pick<ProjectSyncSession, 'sendMapEdit'> | null
  /** The step that is being made right now, and the edit is a part of. */
  readonly step?: StepOnMaps | null
}

/** {@link MapEditPorts}, and where the steps of each map are kept. */
export interface MapStepPorts extends MapEditPorts {
  readonly engine: Pick<
    Engine,
    | 'areToolsHere'
    | 'currentMapId'
    | 'editOtherMap'
    | 'executeCommand'
    | 'isEditable'
    | 'mayEdit'
    | 'releaseMap'
    | 'undo'
    | 'whenMapIsFree'
    | 'whenSettled'
  > | null
  readonly histories: EditHistories
}

/** Answers the thing as it should be, or `null` to leave it. */
export type PlacementChange = (placement: ObjectPlacement) => ObjectPlacement | null

/** Change one thing on a map, see {@link editMap}. `change` gets the thing as it is right now, never as a page once read it. */
export function changePlacement(
  ports: () => MapEditPorts | null,
  mapId: string,
  placementId: string,
  change: PlacementChange,
): boolean {
  return editMap(ports, mapId, (map) => {
    const thing = map.objectPlacements?.find(({ id }) => id === placementId)
    const placement = thing ? change(thing) : null
    // Named here: an edit that changes nothing would else be a new thing, and stand there again after a friend deleted it.
    return thing && placement ? new PlaceObjectCommand({ placement, replaced: thing }) : null
  })
}

/**
 * Edit a map from outside the map editor, whether it is open or not. On the
 * map on screen it is a step like any other. On a closed one it goes into the
 * data the way a friend's edit does, and to the friend. `make` gets the map as
 * it is right now and answers `null` to leave it. `ports` is read again after
 * a wait: an engine may have come or gone. `step`: what it stays a part of, also after the wait.
 */
export function editMap(
  ports: () => MapEditPorts | null,
  mapId: string,
  make: (map: MapData) => Command | null,
  step = ports()?.step,
): boolean {
  const now = ports()
  const map = now?.maps.find(mapId)
  if (!now || !map || map instanceof Promise) return false
  const settling = now.engine?.whenSettled()
  if (settling) {
    // A scene that is being built may or may not see an edit made now.
    const again = () => void editMap(ports, mapId, make, step)
    settling.then(again, again)
    return true
  }
  const command = map.mapData ? make(map.mapData) : null
  // Refused and said, as on the map that is open.
  if (!command || now.engine?.mayEdit(command) === false) return false
  if (now.engine?.currentMapId === mapId) {
    if (now.engine.executeCommand(command, undefined, step?.first)) step?.begin(mapId, command)
    return true
  }
  editClosedMap(map, mapId, { command, direction: 'apply' }, now)
  now.session?.sendMapEdit(mapId, command)
  step?.doneOnClosed({ mapId, command })
  return true
}

/** {@link editMap}, and the command it did; `null` when it did none, or has to wait with it. */
export function commandOnMap(
  ports: () => MapEditPorts | null,
  mapId: string,
  make: (map: MapData) => Command | null,
): Command | null {
  let done: Command | null = null
  editMap(ports, mapId, (map) => {
    done = make(map)
    return done
  })
  return done
}

/**
 * The map to do a whole step on now; `null` while it is loaded, opened or played. Where somebody builds while
 * friends play on, it is there for `commands` that may be done then, and for nothing else.
 */
function mapForStep(ports: MapStepPorts | null, mapId: string, commands: readonly Command[] = []) {
  const map = ports?.maps.find(mapId)
  if (!ports || !map || map instanceof Promise) return null
  const { engine } = ports
  if (engine?.whenSettled()) return null
  const mayChange =
    commands.length > 0 && engine?.areToolsHere() && commands.every((command) => engine.isEditable(command))
  return engine?.whenMapIsFree() && !mayChange ? null : { ports, map, isOpen: engine?.currentMapId === mapId }
}

/**
 * Give a map other edges, whether it is open or not. One step of that map
 * either way: it can be undone in the map once it is open, and by
 * {@link undoStep} before that. `null` when nothing was changed.
 */
export function resizeMap(ports: MapStepPorts | null, mapId: string, bounds: MapBounds): ResizeMapCommand | null {
  const found = mapForStep(ports, mapId)
  if (!found) return null
  const { map, isOpen } = found
  const { engine, session, histories } = found.ports
  if (!isOpen) engine?.releaseMap(mapId)
  const command = ResizeMapCommand.of(map, bounds)
  if (!command.target(map.mapData, 'apply')) return null
  if (isOpen) engine?.executeCommand(command)
  else {
    editClosedMap(map, mapId, { command, direction: 'apply' }, found.ports)
    histories.record(mapId, command)
    session?.sendMapEdit(mapId, command)
  }
  return sameBounds(boundsOf(map.mapData), command.payload.after) ? command : null
}

/**
 * Do several commands on the open map as one step, the first of them being what one sees: an undo takes all of them
 * back. `prepare` is done right before, and only when they may be done. `null` when nothing was changed.
 */
export function stepOnOpenMap(
  ports: MapStepPorts | null,
  mapId: string,
  make: (map: MapData) => readonly Command[],
  prepare: () => void,
): Command | null {
  const found = mapForStep(ports, mapId)
  const engine = found?.isOpen ? found.ports.engine : null
  if (!found || !engine) return null
  found.map.syncShadowToMapData()
  const commands = make(found.map.mapData)
  const [step, ...parts] = commands
  if (!step || !commands.every((command) => engine.mayEdit(command))) return null
  prepare()
  if (!engine.executeCommand(step)) return null
  for (const part of parts) engine.executeCommand(part, undefined, step)
  return step
}

/** Why a step on several maps was not done: some map is loaded, opened or drawn on, or friends play and it has to wait for the end of the run. */
export type StepWaits = 'busy' | 'run'

/**
 * Do `edits` as one step, on whichever maps, for somebody who has `origin`: an
 * undo takes all of them back. They are all done or none is. It is a step of the
 * map that is open if something of it is there, else of the first one; a part of
 * the step that is being made, if there is one. `prepare` is done right before,
 * and only when they are done.
 */
export function stepOnMaps(
  ports: MapStepPorts | null,
  edits: readonly JoinedCommand[],
  origin: string,
  prepare: () => void,
): Command | StepWaits {
  const { engine, session, step: made } = ports ?? {}
  const commands = edits.map(({ command }) => command)
  if (engine && !commands.every((command) => engine.isEditable(command))) return 'run'
  const found = new Map(edits.map(({ mapId }) => [mapId, mapForStep(ports, mapId, commands)]))
  if (!ports || [...found.values()].some((one) => one === null)) return 'busy'
  prepare()
  let step = made?.first ?? null
  for (const edit of edits.toSorted(
    (a, b) => Number(!!found.get(b.mapId)?.isOpen) - Number(!!found.get(a.mapId)?.isOpen),
  )) {
    const { mapId, command } = edit
    const there = found.get(mapId)
    if (!there) continue
    if (there.isOpen) {
      engine?.executeCommand(command, origin, step ?? undefined)
      made?.begin(mapId, command)
    } else {
      engine?.releaseMap(mapId)
      editClosedMap(there.map, mapId, { command, direction: 'apply', origin }, ports)
      session?.sendMapEdit(mapId, command, 'apply', origin)
      if (!step) ports.histories.record(mapId, command)
      else if (!made) ports.histories.join(step, edit)
      if (step) made?.doneOnClosed(edit)
      else made?.begin(mapId, command)
    }
    step ??= command
  }
  return step ?? 'busy'
}

/** Take back what {@link stepOnMaps} did, whatever was done after it. Answers whether that was possible now. */
export function takeStepBack(ports: MapStepPorts | null, step: Command): boolean {
  if (!ports) return false
  const { engine, histories } = ports
  const maps = [step, ...histories.joinedTo(step).map(({ command }) => command)]
  if (engine && !maps.every((command) => engine.isEditable(command))) return false
  const top = histories.bringUp(step, engine?.currentMapId ?? null)
  return top !== null && undoStep(ports, top.mapId, top.command)
}

/** Take `command` back if it still is the newest step of its map. Answers whether the map changed. */
export function undoStep(ports: MapStepPorts | null, mapId: string, command: Command): boolean {
  const found = mapForStep(ports, mapId, [command])
  if (!found || found.ports.histories.newest(mapId) !== command) return false
  const { map, isOpen } = found
  const { engine, session, histories } = found.ports
  if (isOpen) return engine?.undo() ?? false
  engine?.releaseMap(mapId)
  if (command instanceof ResizeMapCommand) {
    if (command.wouldTakeOthers(map.mapData, 'revert')) return false
    command.refresh(map, 'revert')
  }
  const parts = [{ mapId, command }, ...histories.joinedTo(command)].map((part) => ({
    ...part,
    there: mapForStep(ports, part.mapId, [part.command]),
  }))
  // A part on the open map is undone there.
  if (parts.some(({ there }) => !there || there.isOpen)) return false
  for (const part of parts.toReversed()) {
    if (!part.there) continue
    engine?.releaseMap(part.mapId)
    editClosedMap(part.there.map, part.mapId, { command: part.command, direction: 'revert' }, found.ports)
    session?.sendMapEdit(part.mapId, part.command, 'revert')
  }
  histories.stepBack(mapId)
  return true
}
