/** What people at random do while they build a game. */

import {
  type ActionData,
  mapBottom,
  mapLeft,
  mapRight,
  mapTop,
  PaintCellsCommand,
  tileHistoryOf,
} from '@pixelrpg/engine'

import { movesInGame } from './moves-in-game.ts'
import { LAND, type Person, picture } from './random-game.test-data.ts'
import { stepsInGame } from './steps-in-game.ts'

/** What the deed being done now is about, for the log. */
export const touched: string[] = []
const noted = (id: string) => {
  touched.push(id)
  return id
}

const WORDS = ['Forest', 'Lamp', 'Bell', 'Boat', 'Key', 'Rope']

/** All that somebody can do, by its name. */
export function deeds({ side, store }: Person, random: () => number, undoAfter: number) {
  const below = (count: number) => Math.floor(random() * count)
  const one = <T>(list: readonly T[]): T | undefined => list[below(list.length)]
  const word = () => `${one(WORDS)} ${below(100)}`
  const tile = () => [below(6), below(6)] as const
  const openMap = () => side.map(side.engine?.currentMapId ?? 'room')
  const anyCell = () => {
    const map = openMap()
    return { x: mapLeft(map) + below(map.columns), y: mapTop(map) + below(map.rows) }
  }
  // As the brushes do it: a stroke says what was there.
  const paintAt = ({ x, y }: { x: number; y: number }, spriteId: number) => {
    if (!side.engine) return
    side.collect()
    const ground = openMap().layers.find(({ id }) => id === 'ground')
    const previousSprites = (ground?.sprites ?? [])
      .filter((cell) => cell.x === x && cell.y === y)
      .map(({ x: _x, y: _y, ...sprite }) => sprite)
    const sprites = spriteId ? [{ spriteSetId: LAND, spriteId }] : []
    side.engine.executeCommand(
      new PaintCellsCommand({ layerId: 'ground', cells: [{ tileX: x, tileY: y, sprites, previousSprites }] }),
    )
  }
  // Every side moves by itself, out or in.
  const resize = (id: string) => {
    const map = side.resource?.maps.get(id)?.mapData
    // A new one of the friend is still being read.
    if (!map) return
    const [left, top] = [mapLeft(map) + below(5) - 2, mapTop(map) + below(5) - 2]
    const [right, bottom] = [mapRight(map) + below(5) - 2, mapBottom(map) + below(5) - 2]
    const size = { columns: Math.max(3, right - left), rows: Math.max(3, bottom - top) }
    const step = store.resizeMap(id, { ...size, origin: { x: left, y: top } })
    if (step?.payload.ground) noted('with ground')
  }
  const layer = () => noted(one(side.map(side.engine?.currentMapId ?? 'room').layers)?.id ?? 'ground')
  const placement = () => one(side.map(side.engine?.currentMapId ?? 'room').objectPlacements ?? [])
  const say = (): ActionData => ({ id: `say-${below(1e6)}`, type: 'show-text', text: word() }) as ActionData
  const mapId = () => noted(one(store.data?.maps ?? [])?.id ?? 'room')
  const longer = <T>(list: readonly T[], entry: T) => list.toSpliced(below(list.length + 1), 0, entry)
  const shorter = <T>(list: readonly T[]) => list.toSpliced(below(list.length), 1)
  const drawing = () => {
    const place = { spriteSetId: sheet(), spriteId: below(2) }
    return [place, store.pictures.read(place)] as const
  }
  const sheet = () => noted(one(store.data?.spriteSets ?? [])?.id ?? '')
  // Nobody edits a map they do not see yet.
  const loaded = (id: string | null) => id && side.resource?.loadMap(id)
  return {
    openMap: () => side.openMap(one(['room', 'cave']) ?? 'room'),
    closeMap: () => side.closeMap(),
    switchMap: () => side.engine && side.switchMap(one(['room', 'cave']) ?? 'room'),
    paint: () => paintAt(anyCell(), below(4)),
    paintMore: () => {
      const { x, y } = anyCell()
      for (let dx = 0; dx < 4; dx++) paintAt({ x: x + dx, y }, below(4))
    },
    // Where the other one may be moving the edge right now.
    paintEdge: () => {
      const map = openMap()
      const { x, y } = anyCell()
      const [left, top] = [mapLeft(map), mapTop(map)]
      paintAt(
        one([
          { x: left, y },
          { x: left + map.columns - 1, y },
          { x, y: top },
          { x, y: top + map.rows - 1 },
        ]) ?? { x, y },
        below(4),
      )
    },
    place: () => noted(side.engine?.placeObjectAt('counter', layer(), ...tile()) ?? ''),
    movePlacement: () => side.engine?.movePlacement(noted(placement()?.id ?? ''), ...tile()),
    removePlacement: () => side.engine?.removeObject(noted(placement()?.id ?? '')),
    changeFar: () => {
      const map = one(store.mapDatas())
      const thing = one(map?.objectPlacements ?? [])
      if (map && thing) store.changePlacement(map.id, thing.id, (was) => ({ ...was, tileX: below(6) }))
    },
    addLayer: () =>
      side.engine?.addLayer({
        id: noted(`layer-${below(1e6)}`),
        name: word(),
        visible: true,
        plane: 'ground',
        sprites: [],
      }),
    renameLayer: () => side.engine?.renameLayer(layer(), word()),
    moveLayer: () => side.engine?.reorderLayer(layer(), below(3)),
    removeLayer: () => side.engine?.removeLayer(layer()),
    addZone: () => side.engine?.addZone(word()),
    undo: () => side.engine?.undo(),
    redo: () => side.engine?.redo(),
    addItem: () => store.createItem(word()),
    editItem: () => {
      const item = one(store.items())
      if (item) store.upsertItem({ ...item, ...one([{ name: word() }, { price: below(99) }]) }, item)
    },
    removeItem: () => store.removeItem(one(store.items())?.id ?? ''),
    addRoutine: () => store.createRoutine(word()),
    longerRoutine: () => {
      const routine = one(store.routines())
      if (routine) store.upsertRoutine({ ...routine, actions: longer(routine.actions, say()) }, routine)
    },
    shorterRoutine: () => {
      const routine = one(store.routines())
      if (routine) store.upsertRoutine({ ...routine, actions: shorter(routine.actions) }, routine)
    },
    addTask: () => {
      const id = `task-${below(1e6)}`
      store.upsertTask({ id, title: word(), doneWhen: { type: 'flag-is', flag: 'count', atLeast: 1 } as never })
    },
    editTask: () => {
      const task = one(store.tasks())
      if (task) store.upsertTask({ ...task, ...one([{ title: word() }, { note: word() }]) }, task)
    },
    orderTasks: () => {
      const ids = store.tasks().map(({ id }) => id)
      if (ids.length > 1) store.orderTasks([...ids.slice(1), ids[0]])
    },
    removeTask: () => store.removeTask(one(store.tasks())?.id ?? ''),
    addFlag: () => store.createFlag(word()),
    editThing: () => {
      const thing = one(store.entities())
      if (thing) store.upsertEntity({ ...thing, name: word() }, 'objects', thing)
    },
    addMap: () => loaded(store.maps.createMap(word(), { columns: 4, rows: 4, tileWidth: 16, tileHeight: 16 } as never)),
    copyMap: () => loaded(store.maps.duplicateMap(mapId(), word())),
    renameMap: () => store.maps.renameMap(mapId(), word()),
    mood: () => store.maps.setMapMood(mapId(), one(['night', 'evening', null]) as never),
    // The two that an engine shows stay: whoever is on one that goes is sent away by the window.
    removeMap: () => {
      const id = mapId()
      if (id !== 'room' && id !== 'cave') store.maps.removeMap(id)
    },
    startMap: () => store.maps.setStartMap(mapId()),
    renameGame: () => store.renameProject(word()),
    author: () => store.editProjectProperties({ author: word() }),
    switchRules: () => store.setGameSystemEnabled(one(['tasks', 'swimming', 'shops']) ?? 'tasks', random() < 0.5),
    addSheet: async () => {
      // The big one does not fit into one message.
      const isBig = random() < 0.3
      const name = word()
      const cells = isBig ? 16 : 2
      const sprites = Array.from({ length: cells * cells }, (_, id) => ({
        id,
        col: id % cells,
        row: Math.floor(id / cells),
      }))
      const size = { spriteWidth: 16, spriteHeight: 16, columns: cells, rows: cells }
      const data = { version: '1.0.0', id: name.toLowerCase().replace(' ', '-'), name, ...size, sprites }
      // Not waited for: the other one goes on while it is read.
      void store.comingSheets.import({ data, sourcePath: '', image: picture(random, isBig ? 256 : 32) } as never)
    },
    // Few different files, so that both bring in the same one now and then.
    addSound: () => {
      const file = `random-${below(4)}.ogg`
      store.addSound('sfx', file, new TextEncoder().encode(`OggS${file} `.repeat(400)))
    },
    removeSound: () => store.setSounds(shorter(store.sounds())),
    renameSheet: () => store.sheets.renameSpriteSet(sheet(), word()),
    removeSheet: () => {
      const offer = store.deleteSpriteSet(sheet())
      // A person needs longer for the button than a message does.
      if (offer && random() < 0.5) setTimeout(() => offer.left() && offer.undo(), undoAfter)
    },
    sheetOnMap: () => {
      const id = sheet()
      if (id) store.mapSheets.put(mapId(), id)
    },
    sheetOffMap: () => {
      const map = mapId()
      store.mapSheets.takeOff(map, one(store.mapSheets.of(map))?.id ?? '')
    },
    // Few places on few pictures, so that two draw on the same pixel now and then.
    draw: () => {
      const [place, picture] = drawing()
      const colour = one(['#d2504f', '#3a6fb0', '#4fa35a', null]) ?? null
      const [x, y] = [below(4), below(4)]
      if (picture) store.pictures.change(place, { cells: [0, 1, 2].map((dx) => [x + dx, y, colour]) })
    },
    drawStep: () => {
      const steps = stepsInGame(store, drawing()[0])
      const step = one(steps?.list().slice(1) ?? [])
      const [x, y] = [below(4), below(2)]
      if (step)
        steps?.change(step.id, { cells: [0, 1].map((dx) => [x + dx, y, one(['#d2504f', '#3a6fb0', null]) ?? null]) })
    },
    changeSteps: () => {
      const [place] = drawing()
      const steps = stepsInGame(store, place)
      const list = steps?.list() ?? []
      const id = one(list)?.id ?? ''
      if (!steps) return
      if (list.length === 0) steps.begin()
      else
        one([
          () => steps.add(id),
          () => steps.add(id),
          () => steps.remove(id),
          () => steps.move(id, one([-1, 1] as const) ?? 1),
          () => steps.stay(id, 100 * (1 + below(5))),
          () => movesInGame(store, place)?.choose({ way: 'bobs', speed: 'usual' }),
        ])?.()
    },
    moveGround: () => {
      const moves = movesInGame(store, drawing()[0])
      moves?.ground?.setWhole(below(3) > 0)
      moves?.choose({ way: one(['glitters', 'bobs', 'flows', 'still'] as const) ?? 'still', speed: 'usual' })
    },
    undoDrawing: () => void store.pictures.undo(drawing()[0]),
    redoDrawing: () => void store.pictures.redo(drawing()[0]),
    tagTiles: () => store.sheets.setTileTags(sheet(), new Map([[below(4), [word()]]])),
    copyLayer: () => side.engine?.duplicateLayer(layer(), { id: noted(`copy-${below(1e6)}`), name: word() }),
    resize: () => resize(mapId()),
    // The one that both may have open.
    resizeOpen: () => side.engine && resize(noted(side.engine.currentMapId ?? 'room')),
    credit: () => store.setCredits([...store.credits(), { id: `credit-${below(1e6)}`, name: word() } as never]),
    skin: () => store.setUi({ section: 'skin', value: { base: one(['night', 'plain']) ?? 'plain' } }),
  }
}

/**
 * Change a map of a guest in a way no edit does, and let the app do what it does
 * when it finds that: get the map from the host again, in the middle of everything.
 */
export function spoil({ side }: Person, random: () => number): string {
  const id = random() < 0.5 ? 'room' : 'cave'
  const map = side.map(id)
  const [x, y] = [mapLeft(map) + Math.floor(random() * map.columns), mapTop(map) + Math.floor(random() * map.rows)]
  const layer = map.layers[Math.floor(random() * map.layers.length)]
  const what = random()
  if (layer && what < 0.2) layer.name = 'Spoilt'
  else if (layer && what < 0.3) map.layers = map.layers.filter((other) => other !== layer)
  else if (what < 0.6) map.objectPlacements = map.objectPlacements?.slice(1)
  else if (layer && !tileHistoryOf(map).shown({ layerId: layer.id, tileX: x, tileY: y })) {
    side.collect()
    layer.sprites = [...(layer.sprites ?? []), { x, y, spriteSetId: LAND, spriteId: 5 }]
  }
  side.mendNow(id)
  return `${side.name} spoilt ${id}`
}
