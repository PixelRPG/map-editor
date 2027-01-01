import type { MapResource } from '../resource/MapResource.ts'
import { LAYER_PLANES } from '../types/data/LayerData.ts'
import type { TileCoord } from './actor-tile.ts'
import { isRoomFor } from './foot-room.ts'
import { COUNTER_TILES } from './counter.ts'
import type { FootBox } from './round-corner.ts'
import { isOnMap, isWaterToSwim } from './tile-entry.ts'

/**
 * So far from where the hero stands a way may lead, in tiles to each side.
 * More than any screen shows, and few enough that a tap costs no frame: it is
 * the same work on the largest map.
 */
const WAY_REACH = 30
const SIDE = 2 * WAY_REACH + 1

const STRAIGHT = 10
const SLANTED = 14
/** A step into water counts for so many: it takes twice the time, and one rather stays dry. */
const IN_WATER = 3
/** The four straight ones first. */
const DX = [0, 1, 0, -1, 1, 1, -1, -1]
const DY = [-1, 0, 1, 0, -1, 1, 1, -1]
/** One step makes the guess of a whole way longer by at most this, so so many buckets hold all there are. */
const BUCKETS = (IN_WATER + 1) * SLANTED + 1

const UNSEEN = 0
const FREE = 1
const SHUT = 2
/** Something with a shape of its own stands there, which leaves room or not. */
const SHAPED = 3
/** Free, and the hero swims there. */
const WET = 4

/** Kept, so that a tap makes no garbage. One search runs at a time. */
const ground = new Uint8Array(SIDE * SIDE)
const cost = new Int32Array(SIDE * SIDE)
const cameBy = new Int8Array(SIDE * SIDE)
const settled = new Uint8Array(SIDE * SIDE)
/** Where the hero stands: in the middle. */
const FIRST = WAY_REACH * SIDE + WAY_REACH

/** As far as one talks over a counter. */
const AS_WELL_TILES = COUNTER_TILES + 1

export interface WayRequest {
  readonly map: MapResource
  /** What the hero stands on now, not always the middle of a tile. */
  readonly feet: FootBox
  readonly goal: Readonly<TileCoord>
  /** The goal is a thing: beside it is there. */
  readonly beside?: boolean
  /** Here is there, too, no more than {@link AS_WELL_TILES} from the goal. */
  readonly asWell?: readonly TileCoord[]
  /** The hero stands in something solid and may leave it (`PlayerActorComponent.isInWall`). */
  readonly isInWall?: boolean
  /** Nobody is led over these on the way elsewhere, a door for one. */
  readonly isAvoided?: (tileX: number, tileY: number) => boolean
}

export interface Way {
  /** Points in world pixels to go to one after another, each on a straight line. Empty: the hero is there. */
  readonly corners: readonly { readonly x: number; readonly y: number }[]
  /** The last tile of it. */
  readonly end: TileCoord
  /** Whether it leads to the goal; else it ends where one comes nearest to it. */
  readonly arrives: boolean
}

/**
 * The shortest way of a hero to `goal`, in the eight directions they have on
 * a stick, or to the place nearest to it that they get to. They have their
 * width all along it, so it touches nothing that blocks. A bridge
 * that is about as near is taken; where the way round is long they swim.
 */
export function findWay({
  map,
  feet,
  goal,
  beside = false,
  asWell = [],
  isInWall = false,
  isAvoided,
}: WayRequest): Way {
  const { tileWidth, tileHeight } = map.mapData
  const start = { tileX: Math.floor(feet.x / tileWidth), tileY: Math.floor(feet.y / tileHeight) }
  const [left, top] = [start.tileX - WAY_REACH, start.tileY - WAY_REACH]
  const [goalX, goalY] = [goal.tileX - left, goal.tileY - top]
  ground.fill(UNSEEN)

  const middle = (x: number, y: number): FootBox => ({
    ...feet,
    x: (left + x + 0.5) * tileWidth,
    y: (top + y + 0.5) * tileHeight,
  })
  const groundAt = (x: number, y: number): number => {
    const at = y * SIDE + x
    if (ground[at] === UNSEEN) ground[at] = look(map, left + x, top + y)
    return ground[at]
  }
  const isDoor = (x: number, y: number) => !(x === goalX && y === goalY) && (isAvoided?.(left + x, top + y) ?? false)
  /** Whether nothing is in the way from the middle of one tile to that of the next. */
  const isFree = (x: number, y: number, dir: number): boolean => {
    const [toX, toY] = [x + DX[dir], y + DY[dir]]
    const slanted = dir > 3
    const there = groundAt(toX, toY)
    if (isDoor(toX, toY)) return false
    // Nothing holds them until they are out; no way leads into a wall again.
    if (isInWall && ((x === WAY_REACH && y === WAY_REACH) || groundAt(x, y) === SHUT))
      return isOnMap(map, left + toX, top + toY)
    if (there === SHUT) return false
    const [aside, below] = slanted ? [groundAt(toX, y), groundAt(x, toY)] : [FREE, FREE]
    if (aside === SHUT || below === SHUT) return false
    // Over the corner of a door is through it.
    if (slanted && (isDoor(toX, y) || isDoor(x, toY))) return false
    const isShaped = there === SHAPED || aside === SHAPED || below === SHAPED || groundAt(x, y) === SHAPED
    if (!isShaped) return true
    return isRoomFor(map, around(middle(x, y), middle(toX, toY)))
  }

  const stepTo = (x: number, y: number, dir: number): number =>
    (dir > 3 ? SLANTED : STRAIGHT) * (groundAt(x, y) === WET ? IN_WATER : 1)

  // The first step is from where the hero really is, or from the middle of the tile, if they get there.
  const here = middle(WAY_REACH, WAY_REACH)
  const isCentred = Math.abs(here.x - feet.x) < 0.01 && Math.abs(here.y - feet.y) < 0.01
  const centres = isInWall || isCentred || isRoomFor(map, around(feet, here))
  const goesDirect = (dir: number): boolean => {
    const [toX, toY] = [WAY_REACH + DX[dir], WAY_REACH + DY[dir]]
    if (isDoor(toX, toY) || (dir > 3 && (isDoor(toX, WAY_REACH) || isDoor(WAY_REACH, toY)))) return false
    return isRoomFor(map, around(feet, middle(toX, toY)))
  }

  const guess = (x: number, y: number): number => {
    const [dx, dy] = [Math.abs(x - goalX), Math.abs(y - goalY)]
    const whole = STRAIGHT * Math.max(dx, dy) + (SLANTED - STRAIGHT) * Math.min(dx, dy)
    return Math.max(0, whole - STRAIGHT * (asWell.length > 0 ? AS_WELL_TILES : Number(beside)))
  }
  const isGoal = (x: number, y: number): boolean =>
    Math.abs(x - goalX) + Math.abs(y - goalY) <= Number(beside) ||
    asWell.some(({ tileX, tileY }) => tileX - left === x && tileY - top === y)

  // Beside something nobody can stand on is as near as one gets.
  const isShut =
    !beside &&
    Math.max(Math.abs(goalX - WAY_REACH), Math.abs(goalY - WAY_REACH)) < WAY_REACH &&
    groundAt(goalX, goalY) === SHUT
  const canGo = (x: number, y: number, dir: number): boolean =>
    x === WAY_REACH && y === WAY_REACH ? (centres && isFree(x, y, dir)) || goesDirect(dir) : isFree(x, y, dir)

  const { end, arrives } = search({ goalX, goalY, isShut, isGoal, guess, stepTo, canGo })
  const steps = stepsTo(end, { stepTo, isFree })

  const corners: { x: number; y: number }[] = []
  const add = ({ x, y }: FootBox) => corners.push({ x, y })
  if (!isCentred && centres && (steps.length === 0 ? !beside : !goesDirect(steps[0]))) add(here)
  let [x, y] = [WAY_REACH, WAY_REACH]
  steps.forEach((dir, i) => {
    x += DX[dir]
    y += DY[dir]
    if (steps[i + 1] !== dir || (i === 0 && !isCentred)) add(middle(x, y))
  })
  return { corners, end: { tileX: left + x, tileY: top + y }, arrives }
}

/** What the search asks about the ground. `dir` is the way a step goes, see {@link DX}. */
interface Ground {
  /** What the step into `(x, y)` costs. */
  stepTo(x: number, y: number, dir: number): number
  canGo(x: number, y: number, dir: number): boolean
  /** At least so much is left from `(x, y)` to the goal. */
  guess(x: number, y: number): number
  isGoal(x: number, y: number): boolean
  readonly goalX: number
  readonly goalY: number
  /** Nobody can stand on the goal, so beside it is as near as one gets. */
  readonly isShut: boolean
}

/**
 * Goes out from {@link FIRST}, the cheapest way first, until it is at the goal or has seen all there is.
 * `end` is the goal or the place nearest to it; {@link cost} and {@link cameBy} tell how one gets there.
 */
function search({ goalX, goalY, isShut, isGoal, guess, stepTo, canGo }: Ground): { end: number; arrives: boolean } {
  cost.fill(-1)
  settled.fill(0)
  const buckets: number[][] = Array.from({ length: BUCKETS }, () => [])
  cost[FIRST] = 0
  let guessed = guess(WAY_REACH, WAY_REACH)
  buckets[guessed % BUCKETS].push(FIRST)
  let waiting = 1
  let end = FIRST
  let nearest = Number.POSITIVE_INFINITY
  while (waiting > 0) {
    const at = buckets[guessed % BUCKETS].pop()
    if (at === undefined) {
      guessed++
      continue
    }
    waiting--
    if (settled[at]) continue
    settled[at] = 1
    const [x, y] = [at % SIDE, Math.floor(at / SIDE)]
    if (isGoal(x, y)) return { end: at, arrives: true }
    const farness = (x - goalX) ** 2 + (y - goalY) ** 2
    if (farness < nearest || (farness === nearest && cost[at] < cost[end])) {
      nearest = farness
      end = at
    }
    if (isShut && nearest === 1) break
    for (let dir = 0; dir < 8; dir++) {
      const [toX, toY] = [x + DX[dir], y + DY[dir]]
      if (toX < 0 || toY < 0 || toX >= SIDE || toY >= SIDE) continue
      const to = toY * SIDE + toX
      if (settled[to]) continue
      const walked = cost[at] + stepTo(toX, toY, dir)
      if (cost[to] >= 0 && cost[to] <= walked) continue
      if (!canGo(x, y, dir)) continue
      cost[to] = walked
      cameBy[to] = dir
      buckets[(walked + guess(toX, toY)) % BUCKETS].push(to)
      waiting++
    }
  }
  return { end, arrives: false }
}

/** The steps from {@link FIRST} to `end` after a {@link search}. Straight on where that is as short, so the hero does not zigzag. */
function stepsTo(
  end: number,
  { stepTo, isFree }: Pick<Ground, 'stepTo'> & { isFree(x: number, y: number, dir: number): boolean },
): number[] {
  const isAsShort = (at: number, dir: number): boolean => {
    const [x, y] = [at % SIDE, Math.floor(at / SIDE)]
    const [fromX, fromY] = [x - DX[dir], y - DY[dir]]
    const from = fromY * SIDE + fromX
    if (fromX < 0 || fromX >= SIDE || from === FIRST || !settled[from]) return false
    return cost[from] + stepTo(x, y, dir) === cost[at] && isFree(fromX, fromY, dir)
  }
  const steps: number[] = []
  for (let at = end; at !== FIRST; ) {
    const last = steps.at(-1)
    const dir = last !== undefined && last !== cameBy[at] && isAsShort(at, last) ? last : cameBy[at]
    steps.push(dir)
    at -= DY[dir] * SIDE + DX[dir]
  }
  return steps.reverse()
}

function look(map: MapResource, tileX: number, tileY: number): number {
  if (!isOnMap(map, tileX, tileY)) return SHUT
  let found = FREE
  for (const plane of LAYER_PLANES) {
    const tile = map.getTileMapForPlane(plane)?.getTile(tileX, tileY)
    if (!tile?.isSolid) continue
    if (tile.getColliders().length === 0) return SHUT
    found = SHAPED
  }
  return found === FREE && isWaterToSwim(map, tileX, tileY) ? WET : found
}

/** The box around two of the same size: all that feet touch on the straight line between them, and some more. */
export function around(a: FootBox, b: FootBox): FootBox {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    halfX: a.halfX + Math.abs(a.x - b.x) / 2,
    halfY: a.halfY + Math.abs(a.y - b.y) / 2,
  }
}
