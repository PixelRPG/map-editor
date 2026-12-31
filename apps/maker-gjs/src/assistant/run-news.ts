import {
  type GameProjectData,
  effectiveLanguages,
  playedText,
  type RuntimeSnapshot,
  type TaskStatus,
  taskStatuses,
} from '@pixelrpg/engine'
import type { PlaceHero, PlaceThing, Stage } from '@pixelrpg/engine/stage'

/** What one can tell of a run at a moment. Two of them say what happened in between. */
export interface RunState {
  readonly run: RuntimeSnapshot
  readonly map: string
  readonly things: readonly PlaceThing[]
  /** What the hero has over the head. */
  readonly carries: PlaceHero['carries']
  readonly tasks: ReadonlyMap<string, TaskStatus>
}

export function runState(stage: Stage, data: GameProjectData): RunState | null {
  const run = stage.engine.getRuntimeSnapshot()
  if (!run) return null
  const { map, things, heroes } = stage.tell()
  const carries = heroes.find(({ playerId }) => playerId === run.localPlayerId)?.carries ?? null
  return { run, map, things, carries, tasks: taskStatuses(data.tasks ?? [], stage.save().record) }
}

/** What is another after something was done: what the player has, what came true, who came and went. */
export function newsBetween(before: RunState, after: RunState, data: GameProjectData): string[] {
  const [was, is] = [mine(before), mine(after)]
  const isElsewhere = before.map !== after.map
  return [
    ...(isElsewhere ? [`now on ${after.map} ${at(after)}`] : []),
    ...(after.carries && after.carries.id !== before.carries?.id ? [`carries ${after.carries.name}`] : []),
    ...(isBroken(before, after) ? [`${before.carries?.name} breaks`] : []),
    ...countNews(was.bag, is.bag, data),
    ...(was.gold === is.gold ? [] : [`gold ${was.gold} -> ${is.gold}`]),
    ...(before.run.hp && after.run.hp && before.run.hp.hp !== after.run.hp.hp
      ? [`hearts ${before.run.hp.hp} -> ${after.run.hp.hp}`]
      : []),
    ...(JSON.stringify(was.equipped) === JSON.stringify(is.equipped) ? [] : [wornNews(is.equipped, data)]),
    ...changed(before.run.flags, after.run.flags).map(
      ([flag, value]) => `"${memoryName(flag, data)}" is ${JSON.stringify(value)}`,
    ),
    ...taskNews(before, after, data),
    ...(isElsewhere ? [] : peopleNews(before, after)),
  ]
}

/** Where the run is, in two lines. */
export function stateWords(state: RunState, data: GameProjectData): string {
  const { bag, gold } = mine(state)
  const things = Object.entries(bag).map(([item, count]) =>
    count > 1 ? `${count} ${itemName(item, data)}` : itemName(item, data),
  )
  const open = [...state.tasks].filter(([, status]) => status === 'open').map(([id]) => taskName(id, data))
  const { hp } = state.run
  return [
    `Now: ${state.map} ${at(state)}, looks ${state.run.facing ?? 'nowhere'}; has ${things.join(', ') || 'nothing'}; ` +
      `${state.carries ? `carries ${state.carries.name}; ` : ''}` +
      `gold ${gold}${hp ? `; hearts ${hp.hp} of ${hp.maxHp}` : ''}.`,
    ...(state.tasks.size > 0 ? [`Open tasks: ${open.join(', ') || 'none'}.`] : []),
  ].join('\n')
}

/** Thrown, and it lies nowhere. */
const isBroken = ({ carries, map }: RunState, after: RunState) =>
  carries !== null && !after.carries && map === after.map && !after.things.some(({ id }) => id === carries.id)

const at = ({ run: { playerTile } }: RunState) => (playerTile ? `${playerTile.x},${playerTile.y}` : 'nowhere')

const mine = ({ run }: RunState) => run.players[run.localPlayerId] ?? { bag: {}, gold: 0, equipped: {} }

function changed<T>(was: Readonly<Record<string, T>>, is: Readonly<Record<string, T>>): [string, T][] {
  return Object.entries(is).filter(([key, value]) => was[key] !== value)
}

function countNews(
  was: Readonly<Record<string, number>>,
  is: Readonly<Record<string, number>>,
  data: GameProjectData,
): string[] {
  return [...new Set([...Object.keys(was), ...Object.keys(is)])].flatMap((item) => {
    const more = (is[item] ?? 0) - (was[item] ?? 0)
    if (more === 0) return []
    return [`${more > 0 ? '+' : '-'} ${Math.abs(more) > 1 ? `${Math.abs(more)} ` : ''}${itemName(item, data)}`]
  })
}

function taskNews(before: RunState, after: RunState, data: GameProjectData): string[] {
  return [...after.tasks].flatMap(([id, status]) => {
    if (status === 'hidden' || before.tasks.get(id) === status) return []
    return [`${status === 'done' ? 'task done' : 'new task'}: ${taskName(id, data)}`]
  })
}

function taskName(id: string, { tasks, languages }: GameProjectData): string {
  const task = tasks?.find((one) => one.id === id)
  return playedText(task?.title, languages, effectiveLanguages(languages).default) || id
}

function itemName(id: string, { items, languages }: GameProjectData): string {
  const item = items?.find((one) => one.id === id)
  return playedText(item?.name, languages, effectiveLanguages(languages).default) || id
}

function wornNews(worn: Readonly<Record<string, string | null | undefined>>, data: GameProjectData): string {
  const things = Object.entries(worn).flatMap(([slot, id]) => (id ? [`${itemName(id, data)} (${slot})`] : []))
  return `wears ${things.join(', ') || 'nothing'}`
}

const memoryName = (id: string, { flags }: GameProjectData): string => flags?.find((one) => one.id === id)?.name || id

/** Who came onto the map or left it, and what is in another state than before. */
function peopleNews(before: RunState, after: RunState): string[] {
  const [was, is] = [before, after].map(({ things }) => new Map(things.map(({ id, name }) => [id, name])))
  const names = (all: readonly string[]) => [...new Set(all)].join(', ')
  const [came, left] = [
    [...is].filter(([id]) => !was.has(id)),
    [...was].filter(([id]) => !is.has(id) && id !== after.carries?.id),
  ]
  const turned = Object.entries(after.run.placementStates).filter(
    ([id, state]) => was.has(id) && is.has(id) && before.run.placementStates[id] !== state,
  )
  return [
    ...(came.length > 0 ? [`there now: ${names(came.map(([, name]) => name))}`] : []),
    ...(left.length > 0 ? [`gone: ${names(left.map(([, name]) => name))}`] : []),
    ...(turned.length > 0 ? [`changed: ${names(turned.map(([id]) => is.get(id) ?? id))}`] : []),
  ]
}
