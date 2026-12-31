import { findArrivals, type GameProjectData, type MapData, type SaveFile } from '@pixelrpg/engine'
import { type Choice, type PlaceThing, type Stage, StageHands, StuckError, ThingRole } from '@pixelrpg/engine/stage'

import type { Deed } from './deeds.ts'
import { newsBetween, type RunState, runState } from './run-news.ts'

/** What happened with one deed. */
export interface Played {
  /** Said by somebody, asked, and what is another now. */
  readonly lines: readonly string[]
  /** Why it could not be done; whatever came before it happened all the same. */
  readonly stuck: string | null
}

/** Somebody who plays deed by deed, and tells after each what came of it. */
export class Playing {
  /** The last moment nothing was open: what waits for an answer is in no save. */
  moment: SaveFile
  private readonly hands: StageHands
  private state: RunState | null

  constructor(
    private readonly stage: Stage,
    private readonly data: GameProjectData,
    private readonly maps: readonly MapData[],
  ) {
    this.hands = new StageHands(stage)
    this.moment = stage.save()
    this.state = runState(stage, data)
  }

  get now(): RunState | null {
    return this.state
  }

  get choice(): Choice | null {
    return this.hands.choice
  }

  /** What goes on by itself as the run begins. */
  begin(): Promise<Played> {
    return this.telling(() => this.hands.settle())
  }

  do(deed: Deed): Promise<Played> {
    return this.telling(() => this.deed(deed))
  }

  private async telling(what: () => Promise<void>): Promise<Played> {
    const before = this.state
    let stuck: string | null = null
    try {
      await what()
    } catch (error) {
      if (!(error instanceof StuckError)) throw error
      stuck = /[.!?]$/.test(error.message) ? error.message : `${error.message}.`
    }
    const { choice, hands } = this
    this.state = runState(this.stage, this.data)
    if (!choice) this.moment = this.stage.save()
    const said = hands.said.splice(0).map(({ speaker, text }) => `${speaker ? `${speaker}: ` : ''}"${text}"`)
    const news = before && this.state ? newsBetween(before, this.state, this.data) : []
    return { lines: [...said, ...(choice ? [choiceWords(choice)] : []), ...news], stuck }
  }

  private async deed(deed: Deed): Promise<void> {
    const { hands } = this
    if (deed.verb === 'choose') return this.choose(deed.answer)
    if (deed.verb === 'leave') return hands.leave()
    if (deed.verb === 'look') return
    if (this.choice) throw new StuckError('Something waits for "choose" or "leave" first')
    switch (deed.verb) {
      case 'go':
        return this.go(deed.map)
      case 'walk':
        return this.onTheWay([deed.x, deed.y], () => hands.walkTo(deed.x, deed.y))
      case 'use':
      case 'hit': {
        const { id, x, y } = this.thingCalled(deed.what)
        return this.onTheWay([x, y], () => (deed.verb === 'hit' ? hands.beat(id) : hands.use(id)))
      }
      case 'press':
        await hands.press(deed.key)
        return hands.settle()
      case 'wait':
        await this.stage.pass(deed.seconds * 1000)
        return hands.settle()
    }
  }

  private async choose(answer: string): Promise<void> {
    const { choice } = this
    if (!choice) throw new StuckError('Nothing is asked now')
    const word = answer.toLowerCase()
    const buttons = choice.rows.map((row, i) => ({ ...row, i })).filter(({ isButton }) => isButton)
    // An answer may be called "3" and stand in the first place: then it is meant by its name.
    const named = buttons.find(({ label }) => label.toLowerCase() === word)
    const byId = buttons.find(({ id }) => id.toLowerCase() === word)
    const alike = buttons.filter(({ label }) => label.toLowerCase().includes(word))
    const row = named ?? buttons[Number(answer) - 1] ?? byId ?? (alike.length === 1 ? alike[0] : undefined)
    if (!row) throw new StuckError(`There is no "${answer}" to choose`)
    await this.hands.choose(row.i)
  }

  private async go(map: string): Promise<void> {
    const from = this.stage.tell().map
    if (from === map) throw new StuckError(`The hero is on ${map} already`)
    const doors = this.stage.tell().things.filter(({ leadsTo }) => leadsTo.some((to) => to.map === map))
    if (doors.length === 0) throw new StuckError(`No door of ${from} leads to ${map} now.${this.routeWords(from, map)}`)
    const door = this.nearest(doors)
    await this.onTheWay([door.x, door.y], () => this.hands.use(door.id))
    await this.hands.settle()
    if (!this.choice && this.stage.tell().map === from) throw new StuckError(`"${door.name}" did not lead away`)
  }

  /** Which maps to go over, by the doors as they were made. */
  private routeWords(from: string, to: string): string {
    const doors = findArrivals(this.data, this.maps)
    const ways = [[from]]
    const seen = new Set([from])
    // Grows while it is read.
    for (const way of ways) {
      const here = way[way.length - 1]
      if (here === to) return way.length > 2 ? ` The way there: ${way.slice(1).join(', then ')}.` : ''
      for (const { from: door, mapId } of doors) {
        if (door?.mapId !== here || seen.has(mapId)) continue
        seen.add(mapId)
        ways.push([...way, mapId])
      }
    }
    return ' None of the doors of the game leads there from here.'
  }

  private thingCalled(name: string): PlaceThing {
    const word = name.trim().toLowerCase()
    const { things, away, map } = this.stage.tell()
    const isMeant = (one: Pick<PlaceThing, 'id' | 'name'>) => [one.id, one.name].some((it) => it.toLowerCase() === word)
    const found = things.filter(isMeant)
    if (found.length > 0) return this.nearest(found)
    if (away.some(isMeant)) throw new StuckError(`"${name}" is not on ${map} at this moment`)
    const names = [...new Set(things.filter(({ role }) => role !== ThingRole.Scenery).map((one) => one.name))]
    throw new StuckError(`Nobody and nothing on ${map} is called "${name}". There are: ${names.join(', ')}`)
  }

  /** The one with the shortest way; one that can be got to before all others. */
  private nearest(things: readonly PlaceThing[]): PlaceThing {
    if (things.length === 1) return things[0]
    const far = (one: PlaceThing) => {
      const { tiles, arrives } = this.hands.wayTo(
        [one.x, one.y],
        ([x, y]) => Math.abs(x - one.x) + Math.abs(y - one.y) <= 1,
      )
      return tiles.length + (arrives ? 0 : 10_000)
    }
    return things.reduce((best, one) => (far(one) < far(best) ? one : best))
  }

  /** Says of a way that is none where it ends, and at what. */
  private async onTheWay(goal: readonly [number, number], walk: () => Promise<void>): Promise<void> {
    const from = this.now?.run.playerTile
    try {
      await walk()
    } catch (error) {
      if (!(error instanceof StuckError)) throw error
      const { end, arrives } = this.hands.wayTo(goal)
      if (arrives) throw error
      const start = from ? ` from ${from.x},${from.y}` : ''
      throw new StuckError(
        `${error.message}${start} to ${goal.join(',')}. One gets as near as ${end.join(',')}${this.barrierWords(end, goal)}`,
      )
    }
  }

  /** What stands beside `end` on the side of `goal`. */
  private barrierWords([x, y]: readonly [number, number], goal: readonly [number, number]): string {
    const [dx, dy] = [goal[0] - x, goal[1] - y]
    const [nextX, nextY] = Math.abs(dx) > Math.abs(dy) ? [x + Math.sign(dx), y] : [x, y + Math.sign(dy)]
    const { things, painted } = this.stage.tell()
    const names = [
      ...things.filter((one) => one.x === nextX && one.y === nextY).map(({ name }) => name),
      ...painted
        .filter(({ from, to }) => nextX >= from[0] && nextX <= to[0] && nextY >= from[1] && nextY <= to[1])
        .flatMap(({ name }) => name ?? []),
    ]
    return `; at ${nextX},${nextY} is ${[...new Set(names)].join(' and ') || 'a wall'}`
  }
}

/** A question with its answers, or a page with its rows, each with the number to choose it by. */
export function choiceWords({ kind, page, rows, canLeave }: Choice): string {
  const read = rows.filter(({ isButton }) => !isButton).map(({ label }) => `"${label.replaceAll('\n', ' ')}"`)
  const buttons = rows.filter(({ isButton }) => isButton).map(({ label }, i) => `${i + 1} ${label}`)
  const title = kind === 'question' ? 'ASKS' : `PAGE ${page}`
  return `${[title, ...read].join(' ')}: ${[...buttons, ...(canLeave ? ['or leave'] : [])].join(' | ')}`
}
