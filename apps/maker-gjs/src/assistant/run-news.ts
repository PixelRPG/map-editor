import {
  type GameProjectData,
  heroOfPlayer,
  effectiveLanguages,
  playedText,
  type RuntimeSnapshot,
  type TaskStatus,
  taskStatuses,
} from '@pixelrpg/engine'
import {
  type AwayPlaceThing,
  comesAlong,
  type PlaceHero,
  type PlaceThing,
  type Stage,
  ThingRole,
} from '@pixelrpg/engine/stage'

import { byName, heartsTold } from './place-words.ts'

type PlayerThings = Pick<RuntimeSnapshot['players'][string], 'bag' | 'gold' | 'equipped'>

/** One who plays, and what is theirs alone. */
export interface HeroState extends PlayerThings {
  /** 1 to 4; the first is the one of whom nothing has to be said. */
  readonly number: number
  /** What their figure is called. */
  readonly name: string | undefined
  /** The id of that figure. */
  readonly figure: string | null
  /** `null` while they have no hero on the map. */
  readonly place: PlaceHero | null
}

/** What one can tell of a run at a moment. Two of them say what happened in between. */
export interface RunState {
  readonly run: RuntimeSnapshot
  readonly map: string
  readonly things: readonly PlaceThing[]
  readonly away: readonly AwayPlaceThing[]
  readonly heroes: readonly HeroState[]
  readonly tasks: ReadonlyMap<string, TaskStatus>
}

export function runState(stage: Stage, data: GameProjectData): RunState | null {
  const run = stage.engine.getRuntimeSnapshot()
  if (!run) return null
  const { map, things, away, heroes } = stage.tell()
  const everybody = [...stage.players].map(([number, playerId]): HeroState => {
    const { bag, gold, equipped } = run.players[playerId] ?? { bag: {}, gold: 0, equipped: {} }
    const place = heroes.find((hero) => hero.playerId === playerId) ?? null
    return { number, name: figureName(number, data), figure: heroOfPlayer(data, number), place, bag, gold, equipped }
  })
  return { run, map, things, away, heroes: everybody, tasks: taskStatuses(data.tasks ?? [], stage.save().record) }
}

/**
 * What is another after something was done: what a player has, what came true, who came and went.
 * Of several who play each line says whose it is, and where those are now who did not go themselves.
 */
export function newsBetween(before: RunState, after: RunState, data: GameProjectData, led = 1): string[] {
  const isElsewhere = before.map !== after.map
  const areSeveral = after.heroes.length > 1
  const own = after.heroes.flatMap((is) => {
    const was = before.heroes.find(({ number }) => number === is.number)
    // Somebody who began to play just now.
    if (!was) return []
    const news = heroNews(was, is, { before, after, data })
    if (!areSeveral) return news
    if (!isElsewhere && is.number !== led && isMoved(was, is)) news.push(`now at ${at(is)}`)
    return news.length > 0 ? [`hero ${is.number}: ${news.join('; ')}`] : []
  })
  const places = after.heroes.map((hero) => (areSeveral ? `hero ${hero.number} ${at(hero)}` : at(hero)))
  return [
    ...(isElsewhere ? [`now on ${after.map}${areSeveral ? ':' : ''} ${places.join(', ')}`] : []),
    ...own,
    ...changed(before.run.flags, after.run.flags).map(
      ([flag, value]) => `"${memoryName(flag, data)}" is ${JSON.stringify(value)}`,
    ),
    ...taskNews(before, after, data),
    ...(isElsewhere ? [] : peopleNews(before, after)),
  ]
}

/** Where the run is, in two lines, and one more for each who plays where they are several. */
export function stateWords(state: RunState, data: GameProjectData): string {
  const open = [...state.tasks].filter(([, status]) => status === 'open').map(([id]) => taskName(id, data))
  const [first, ...others] = state.heroes
  const foes = state.things.flatMap(({ name, x, y, hearts }) =>
    hearts ? [{ name: `${name} ${heartsTold(hearts)}`, x, y }] : [],
  )
  const friends = state.things.filter(comesAlong)
  return [
    ...(others.length > 0
      ? [
          `Now: ${state.map}.`,
          ...state.heroes.map((hero) => {
            const name = hero.name === undefined ? '' : ` (${hero.name})`
            return `Hero ${hero.number}${name} ${heroWords(hero, data)}.`
          }),
        ]
      : [`Now: ${state.map} ${heroWords(first, data)}.`]),
    ...(friends.length > 0
      ? [
          `Comes along: ${friends.map(({ name, role }) => `${name}${role === ThingRole.Helper ? ' (helps in fights)' : ''}`).join(', ')}.`,
        ]
      : []),
    ...(foes.length > 0 ? [`Enemies here: ${byName(foes, ({ x, y }) => `${x},${y}`)}.`] : []),
    ...(state.tasks.size > 0 ? [`Open tasks: ${open.join(', ') || 'none'}.`] : []),
  ].join('\n')
}

function heroWords(hero: HeroState, data: GameProjectData): string {
  const { bag, gold, place } = hero
  const things = Object.entries(bag).map(([item, count]) =>
    count > 1 ? `${count} ${itemName(item, data)}` : itemName(item, data),
  )
  const hearts = place?.hearts
  return (
    `${at(hero)}, looks ${place?.facing ?? 'nowhere'}; has ${things.join(', ') || 'nothing'}; ` +
    `${place?.carries ? `carries ${place.carries.name}; ` : ''}` +
    `gold ${gold}${hearts ? `; hearts ${hearts.hp} of ${hearts.maxHp}` : ''}${place?.isOut ? `; ${SITS_OUT}` : ''}`
  )
}

interface Between {
  readonly before: RunState
  readonly after: RunState
  readonly data: GameProjectData
}

/** What one of them has now and had not, or the other way round. */
function heroNews(was: HeroState, is: HeroState, { before, after, data }: Between): string[] {
  const [had, has] = [was.place?.carries, is.place?.carries]
  const [hearts, left] = [was.place?.hearts, is.place?.hearts]
  const how = had && !has && before.map === after.map && after.away.find(({ id }) => id === had.id)?.how
  return [
    ...(has && has.id !== had?.id ? [`carries ${has.name}`] : []),
    // Thrown, and it lies nowhere.
    ...(how ? [`${had.name} ${how === 'sank' ? 'sinks' : 'breaks'}`] : []),
    ...countNews(was.bag, is.bag, data),
    ...(was.gold === is.gold ? [] : [`gold ${was.gold} -> ${is.gold}`]),
    ...(hearts && left && hearts.hp !== left.hp ? [`hearts ${hearts.hp} -> ${left.hp}`] : []),
    ...(is.place?.isOut && !was.place?.isOut ? [SITS_OUT] : []),
    ...(JSON.stringify(was.equipped) === JSON.stringify(is.equipped) ? [] : [wornNews(is.equipped, data)]),
  ]
}

const SITS_OUT = 'sits out until the hearts are back'

const isMoved = ({ place: was }: HeroState, { place: is }: HeroState) => is && (was?.x !== is.x || was.y !== is.y)

const at = ({ place }: HeroState) => (place ? `${place.x},${place.y}` : 'nowhere')

/** The first one's figure, or that of a further player. */
function figureName(number: number, data: GameProjectData): string | undefined {
  const id = heroOfPlayer(data, number)
  return data.entityLibrary?.find((one) => one.id === id)?.name
}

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

export function itemName(id: string, { items, languages }: GameProjectData): string {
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
    [...was].filter(([id]) => !is.has(id) && !after.heroes.some(({ place }) => place?.carries?.id === id)),
  ]
  const turned = Object.entries(after.run.placementStates).filter(
    ([id, state]) => was.has(id) && is.has(id) && before.run.placementStates[id] !== state,
  )
  const hit = after.things.flatMap(({ id, name, hearts }) => {
    const old = before.things.find((one) => one.id === id)?.hearts
    return hearts && old && old.hp !== hearts.hp ? [`${name}: hearts ${old.hp} -> ${hearts.hp}`] : []
  })
  const friends = (from: RunState, to: RunState) =>
    to.things.filter((one) => comesAlong(one) && from.things.some((old) => old.id === one.id && !comesAlong(old)))
  const [joined, stayed] = [friends(before, after), friends(after, before)].map((all) => all.map(({ name }) => name))
  return [
    ...hit,
    ...(joined.length > 0 ? [`comes along: ${names(joined)}`] : []),
    ...(stayed.length > 0 ? [`does not come along any more: ${names(stayed)}`] : []),
    ...(came.length > 0 ? [`there now: ${names(came.map(([, name]) => name))}`] : []),
    ...(left.length > 0 ? [`gone: ${names(left.map(([, name]) => name))}`] : []),
    ...(turned.length > 0 ? [`changed: ${names(turned.map(([id]) => is.get(id) ?? id))}`] : []),
  ]
}
