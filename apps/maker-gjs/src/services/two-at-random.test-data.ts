/**
 * Two people who do whatever comes to their mind in one game, over a slow
 * line. A seed says what: the same one gives the same deeds, though not to the
 * millisecond.
 */

import GLib from '@girs/glib-2.0'
import {
  type ActionData,
  GameProjectFormat,
  GameProjectResource,
  getSpritesAt,
  mapBottom,
  type MapData,
  MapEditorComponent,
  MapFormat,
  mapLeft,
  mapRight,
  mapTop,
  PaintCellsCommand,
  type SpriteSetData,
  TERRAIN_MASKS,
  tileHistoryOf,
} from '@pixelrpg/engine'
import { textureOf } from '@pixelrpg/gjs/drawing-picture'
import { open as playedProject } from '@pixelrpg/engine/played-project'

import type { DeletedParts } from './deleted-parts.ts'
import { readBinaryFile } from './file-io.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { type Side, twoGames, wait } from './two-games.test-data.ts'

/** What the deed being done now is about, for the log. */
let touched: string[] = []
/** Everything is there long before, also on a busy machine; what is missing then is a difference. */
const LIMIT_MS = 20_000

const noted = (id: string) => {
  touched.push(id)
  return id
}

/** Evenly spread numbers below 1 that a seed fixes. */
export function randomFrom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

const WORDS = ['Forest', 'Lamp', 'Bell', 'Boat', 'Key', 'Rope']

/** Grass, waves, and behind them the shore: one tile for every way a cell can have water beside it. */
const [GRASS, WAVES, SHORE] = [1, 4, 8]
const LAND = 'terrain'

function land(): SpriteSetData {
  const water = Object.fromEntries(TERRAIN_MASKS.map((mask, i) => [String(mask), SHORE + i]))
  const sprites = Array.from({ length: 64 }, (_, id) => ({ id, col: id % 8, row: Math.floor(id / 8) }))
  return {
    version: '1.0.0',
    id: LAND,
    name: 'Land',
    image: { id: 'image', path: 'terrain.png', type: 'image' },
    ...{ spriteWidth: 16, spriteHeight: 16, columns: 8, rows: 8, sprites },
    terrains: [{ id: 'water', name: 'Water', tiles: water, members: [WAVES] }],
  } as unknown as SpriteSetData
}

/** Grass to the left, water to the right, so that a new edge has something to go on with. */
function withLand(map: MapData): MapData {
  const cells = Array.from({ length: map.columns * map.rows }, (_, i) => [i % map.columns, Math.floor(i / map.columns)])
  const sprites = cells.map(([x, y]) => ({ x, y, spriteSetId: LAND, spriteId: x < 3 ? GRASS : WAVES }))
  return {
    ...map,
    floor: { layerId: 'ground', spriteSetId: LAND, spriteId: GRASS },
    spriteSets: [{ id: LAND, path: '../spritesets/terrain.json', type: 'spriteset', firstGid: 1 }],
    layers: map.layers.map((layer) => ({ ...layer, sprites })),
  }
}

export interface Person {
  readonly side: Side
  readonly store: ProjectStore
}

/** A game on disk, so that a map made meanwhile can be read. */
export async function gameOnDisk(): Promise<GameProjectResource> {
  const { data, maps } = await playedProject()
  const folder = GLib.dir_make_tmp('pixelrpg-random-XXXXXX')
  for (const name of ['maps', 'spritesets']) GLib.mkdir_with_parents(`${folder}/${name}`, 0o755)
  const write = (path: string, value: object) => GLib.file_set_contents(`${folder}/${path}`, JSON.stringify(value))
  for (const [id, map] of Object.entries(maps)) write(`maps/${id}.json`, withLand(map))
  // The file of a sheet can have another name in it than the project has for the sheet.
  write('spritesets/terrain.json', { ...land(), id: 'land' })
  GLib.file_set_contents(`${folder}/spritesets/terrain.png`, picture(randomFrom(1), 128))
  write('game-project.json', {
    ...data,
    spriteSets: [{ id: LAND, path: './spritesets/terrain.json', type: 'spriteset', firstGid: 1 }],
  })
  const resource = new GameProjectResource(`${folder}/game-project.json`, { preloadAllMaps: true })
  await resource.load()
  return resource
}

/** A picture of its own for every call. */
export function picture(random: () => number, side: number): Uint8Array {
  const data = Uint8Array.from({ length: side * side * 4 }, (_, at) => (at % 4 === 3 ? 255 : random() * 256))
  return textureOf({ data, width: side, height: side }).save_to_png_bytes().get_data() as Uint8Array
}

function deeds({ side, store }: Person, random: () => number, undoAfter: number) {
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
    addMap: () => loaded(store.createMap(word(), { columns: 4, rows: 4, tileWidth: 16, tileHeight: 16 } as never)),
    copyMap: () => loaded(store.duplicateMap(mapId(), word())),
    renameMap: () => store.renameMap(mapId(), word()),
    mood: () => store.setMapMood(mapId(), one(['night', 'evening', null]) as never),
    // The two that an engine shows stay: whoever is on one that goes is sent away by the window.
    removeMap: () => {
      const id = mapId()
      if (id !== 'room' && id !== 'cave') store.removeMap(id)
    },
    startMap: () => store.setStartMap(mapId()),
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
      void store.importSpriteSet({ data, sourcePath: '', image: picture(random, isBig ? 256 : 32) } as never)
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
      if (id) store.putSheetOnMap(mapId(), id)
    },
    sheetOffMap: () => {
      const map = mapId()
      store.takeSheetOffMap(map, one(store.sheetsOfMap(map))?.id ?? '')
    },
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
function spoil({ side }: Person, random: () => number): string {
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

/** Where two values are not the same, as `path: one | other`. */
function* differences(one: unknown, other: unknown, path = ''): Generator<string> {
  const isDeep = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
  if (isDeep(one) && isDeep(other)) {
    for (const key of new Set([...Object.keys(one), ...Object.keys(other)])) {
      yield* differences(one[key], other[key], `${path}/${key}`)
    }
  } else if (one !== other) yield `${path}: ${JSON.stringify(one)} | ${JSON.stringify(other)}`
}

/** What a sheet says, and what is in its picture on disk. */
function sheetAsSaved(store: ProjectStore, id: string): object {
  const { image, ...data } = store.resource?.spriteSets.get(id)?.data ?? {}
  return { ...structuredClone(data), mark: image && markOf(store, `spritesets/${image.path}`) }
}

/** What is in a file of the game, in short. */
function markOf(store: ProjectStore, path: string): string {
  const bytes = readBinaryFile(`${GLib.path_get_dirname(store.resource?.path ?? '')}/${path}`)
  return bytes ? GLib.compute_checksum_for_data(GLib.ChecksumType.MD5, bytes) : `no file ${path}`
}

/** What a map is, without the order of what has none. */
function mapAsSaved(map: MapData): object {
  const sorted = <T>(list: readonly T[] | undefined, key: (entry: T) => string) =>
    [...(list ?? [])].sort((a, b) => key(a).localeCompare(key(b)))
  return JSON.parse(
    JSON.stringify({
      ...map,
      objectPlacements: sorted(map.objectPlacements, ({ id }) => id),
      zones: sorted(map.zones, ({ id }) => id),
      layers: map.layers.map((layer) => ({
        ...layer,
        sprites: sorted(layer.sprites, ({ x, y }) => `${x},${y}`),
      })),
    }),
  )
}

/**
 * The tiles of a layer by cell, as they are on screen. Read and not collected:
 * in the app painted tiles reach the data only now and then, and a fault that
 * needs some which have not must still show here.
 */
function tilesOf(side: Side, mapId: string, layer: MapData['layers'][number]): (x: number, y: number) => string {
  const tileMaps = [...(side.engine?.gameProjectResource?.getMapResource(mapId)?.tileMaps() ?? [])]
  const editors = tileMaps.flatMap((tileMap) => tileMap.get(MapEditorComponent) ?? [])
  if (editors.length > 0) {
    return (x, y) => textOf(editors.flatMap((editor) => getSpritesAt(editor, x, y, layer.id)))
  }
  const tiles = Map.groupBy(layer.sprites ?? [], ({ x, y }) => `${x},${y}`)
  return (x, y) => textOf(tiles.get(`${x},${y}`) ?? [])
}

const textOf = (tiles: readonly { spriteId: number }[]) => tiles.map(({ spriteId }) => spriteId).join('+')

/**
 * The first cell on which the tiles of a map are not what its history says, or
 * `null`. The two go together with every edit, so this names the moment of a
 * fault that a difference between two people shows only much later.
 */
function tornCell({ side }: Person): string | null {
  // Halfway through a map change nobody can say.
  if (side.engine?.whenSettled()) return null
  for (const id of ['room', 'cave']) {
    const map = side.map(id)
    const history = tileHistoryOf(map)
    for (const layer of map.layers) {
      const shownAt = tilesOf(side, id, layer)
      for (const cell of history.cellsOf(layer.id)) {
        const isOutside = cell.tileX < mapLeft(map) || cell.tileX >= mapRight(map)
        if (isOutside || cell.tileY < mapTop(map) || cell.tileY >= mapBottom(map)) continue
        const [shown, known] = [shownAt(cell.tileX, cell.tileY), textOf(history.shown(cell) ?? [])]
        const at = `${id}/${layer.name}/${cell.tileX},${cell.tileY}`
        if (shown !== known) return `${side.name}: ${at} shows ${shown}, its history says ${known}`
      }
    }
  }
  return null
}

/** One of the players with a real store, for the game their side has open now. */
export function personOf(side: Side, deleted?: DeletedParts): Person {
  const store = new ProjectStore(undefined, deleted)
  const project = { resource: side.resource, projectPath: side.resource?.path, editHistories: side.histories }
  store.setProject(project as unknown as LoadedProject)
  store.liveEngine = () => side.engine
  // As the window does it.
  store.on('maps-changed', ({ added }) => void (added && side.resource?.loadMap(added)))
  return { side, store }
}

export interface RandomRun {
  /** Everything done, in order, for whoever looks for a fault. */
  readonly log: readonly string[]
  /** What was not the same afterwards. */
  readonly differences: readonly string[]
  /** How often the two were told that their games are not the same. */
  readonly saidToDiffer: number
}

/**
 * @param rounds after each one both wait until all is there, and compare.
 * @param delay how many ms a message is on its way, at most.
 * @param friends how many build along with the host. The first is there from the beginning, the others come in one round after the other.
 * @param comeBack in every round after the first a guest goes in the middle of it, and comes back while the others go on.
 * @param spoils now and then a map of a guest is changed behind the back of everybody.
 * @param only the deeds to choose from, all by default.
 */
export async function twoAtRandom({
  seed = 1,
  rounds = 4,
  deedsPerRound = 60,
  delay = 30,
  only = [] as readonly string[],
  friends = 1,
  comeBack = false,
  spoils = false,
}): Promise<RandomRun> {
  const random = randomFrom(seed)
  const rig = await twoGames({ friends })
  rig.host.resource = await gameOnDisk()
  const host = personOf(rig.host)
  rig.host.attach = (session) => host.store.setCollabSession(session)
  let guests: Person[] = []
  let everybody = [host]
  const able = (person: Person) => ({
    ...person,
    can: Object.entries(deeds(person, random, undoAfter)).filter(([name]) => only.length === 0 || only.includes(name)),
  })
  const undoAfter = 80 + 2 * delay
  let people = [able(host)]
  const letIn = async (side: Side): Promise<void> => {
    let guest: Person | null = null
    side.attach = (session) => {
      guest = personOf(side)
      guest.store.setCollabSession(session)
    }
    await rig.join(side)
    if (!guest) throw new Error(`${side.name} has no game`)
    guests.push(guest)
    everybody.push(guest)
    people.push(able(guest))
  }
  const goAndComeBack = async (person: Person): Promise<void> => {
    const { side } = person
    const isOther = (one: Person) => one.side !== side
    ;[guests, everybody, people] = [guests.filter(isOther), everybody.filter(isOther), people.filter(isOther)]
    // A file comes after the edit that names it, and who takes it along has it alone (TODO.md).
    const until = Date.now() + LIMIT_MS
    while (person.store.sounds().some(({ path }) => lacks(host.store, path)) && Date.now() < until) await wait(10)
    await side.service.leaveSession()
    side.closeMap()
    await letIn(side)
  }
  await letIn(rig.guest)
  const isUnderWay = rig.slow(() => random() * delay)
  const isLoading = () => everybody.some(({ side }) => side.session?.projectRecord?.isLoading)
  const isFetching = () => everybody.some(({ store }) => store.sounds().some(({ path }) => lacks(store, path)))
  const log: string[] = []
  const found: string[] = []
  for (let round = 0; round < rounds && found.length === 0; round++) {
    // The others go on while somebody comes in.
    const next = rig.guests[guests.length]
    let coming = next && round > 0 ? letIn(next) : null
    for (let i = 0; i < deedsPerRound; i++) {
      if (comeBack && round > 0 && i === Math.floor(deedsPerRound / 3)) {
        await coming
        coming = goAndComeBack(guests[Math.floor(random() * guests.length)])
      }
      const person = people[Math.floor(random() * people.length)]
      const [name, act] = person.can[Math.floor(random() * person.can.length)]
      log.push(`${person.side.name} ${name}`)
      touched = []
      await act()
      log[log.length - 1] += ` ${touched.join(' ')}`
      const torn = everybody.map(tornCell).find((cell) => cell !== null)
      if (torn) {
        await coming
        await rig.close()
        return { log, differences: [`after ${log.at(-1)}, ${torn}`], saidToDiffer: 0 }
      }
      if (spoils && random() < 0.1) log.push(spoil(guests[Math.floor(random() * guests.length)], random))
      if (random() < 0.5) await wait(random() * 6)
    }
    await coming
    // Undo of a deleted sheet comes last.
    await wait(undoAfter + 20)
    const until = Date.now() + LIMIT_MS
    do await wait(Math.min(delay, 100))
    while ((isUnderWay() || isLoading() || isFetching()) && Date.now() < until)
    await wait(20)
    for (const guest of guests)
      found.push(...compare(host, guest).map((one) => `round ${round}, ${guest.side.name}: ${one}`))
  }
  const saidToDiffer = everybody.reduce((sum, { side }) => sum + side.differs, 0)
  await rig.close()
  return { log, differences: found, saidToDiffer }
}

function lacks(store: ProjectStore, path: string): boolean {
  return markOf(store, path).startsWith('no file')
}

/** Where the games of two people are not the same. */
export function compare(host: Person, guest: Person): string[] {
  for (const { side } of [host, guest]) side.collect()
  const [ours, theirs] = [host, guest].map(({ store }) => ({
    ...store.data,
    // Two new ones at once stand in the order each side heard of them.
    maps: Object.fromEntries((store.data?.maps ?? []).map((map) => [map.id, map])),
  }))
  // The tile numbers of a sheet belong to each computer, and so does the order.
  const [sheets, theirSheets] = [host, guest].map(({ store }) =>
    Object.fromEntries((store.data?.spriteSets ?? []).map(({ id }) => [id, sheetAsSaved(store, id)])),
  )
  const found = [...differences({ ...ours, spriteSets: sheets }, { ...theirs, spriteSets: theirSheets }, 'project')]
  for (const { id } of host.store.data?.maps ?? []) {
    const [one, other] = [host, guest].map(({ store }) => store.mapDatas().find((map) => map.id === id))
    if (one && other) found.push(...differences(mapAsSaved(one), mapAsSaved(other), id))
    else found.push(`${id}: ${one ? 'there' : 'missing'} | ${other ? 'there' : 'missing'}`)
  }
  for (const { side, store } of [host, guest]) {
    const files = [
      ...store.sounds().map(({ path }) => path),
      ...[...(store.resource?.spriteSets.values() ?? [])].flatMap(({ data }) =>
        data?.image ? `spritesets/${data.image.path}` : [],
      ),
    ]
    for (const path of files) if (lacks(store, path)) found.push(`${side.name} has ${markOf(store, path)}`)
    const parts = [
      () => GameProjectFormat.validate(store.data),
      ...store.mapDatas().map((map) => () => MapFormat.validate(map)),
    ]
    for (const validate of parts) {
      try {
        validate()
      } catch (error) {
        found.push(`${side.name} could not open it again: ${error}`)
      }
    }
  }
  return found
}
