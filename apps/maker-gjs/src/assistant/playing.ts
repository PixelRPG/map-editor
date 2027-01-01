import { findArrivals, type GameProjectData, getComponentData, type MapData, type SaveFile } from '@pixelrpg/engine'
import { type Choice, type PlaceThing, type Stage, StageHands, StuckError, isOnlyThere } from '@pixelrpg/engine/stage'

import type { Deed } from './deeds.ts'
import { itemName, newsBetween, type RunState, runState } from './run-news.ts'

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
    const who = this.whoDoes(deed)
    const playerId = this.stage.players.get(who)
    if (playerId === undefined) return Promise.resolve({ lines: [], stuck: `Hero ${who} does not play any more.` })
    this.hands.playerId = playerId
    return this.telling(() => this.deed(deed))
  }

  /** The number of the player whose deed it is: an answer comes from whoever is asked. */
  whoDoes(deed: Deed): number {
    return deed.who ?? (isAnswer(deed) && this.choice ? this.numberOf(this.hands.answers) : 1)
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
    const news = before && this.state ? newsBetween(before, this.state, this.data, this.numberOf(hands.playerId)) : []
    return { lines: [...said, ...(choice ? [choiceWords(choice, this.asked)] : []), ...news], stuck }
  }

  private async deed(deed: Deed): Promise<void> {
    const { hands } = this
    const { asked } = this
    if (isAnswer(deed) && this.choice && asked !== null && deed.who !== null && deed.who !== asked) {
      throw new StuckError(`Hero ${asked} is asked, and nobody else can answer`)
    }
    if (deed.verb === 'choose') return this.choose(deed.answer)
    if (deed.verb === 'leave') return hands.leave()
    if (deed.verb === 'look') {
      // One who is on no tile has nothing around them.
      hands.standsOn()
      return
    }
    if (this.choice) throw new StuckError('Something waits for "choose" or "leave" first')
    switch (deed.verb) {
      case 'go':
        return this.go(deed.map)
      case 'walk':
        return this.onTheWay([deed.x, deed.y], 0, () => hands.walkTo(deed.x, deed.y))
      case 'use':
      case 'hit': {
        const { id, x, y } = this.thingCalled(deed.what)
        if (deed.verb === 'hit') this.needsSwing()
        return this.onTheWay([x, y], 1, () => (deed.verb === 'hit' ? hands.beat(id) : hands.use(id)))
      }
      case 'press':
        await hands.press(deed.key)
        return hands.settle()
      case 'wait':
        await this.stage.pass(deed.seconds * 1000)
        return hands.settle()
    }
  }

  /** Without a weapon one would hit for minutes, and nothing came of it. */
  private needsSwing(): void {
    const hero = this.state?.heroes.find(({ number }) => number === this.numberOf(this.hands.playerId))
    const figure = this.data.entityLibrary?.find(({ id }) => id === hero?.figure)
    const weapon = figure && getComponentData(figure, 'weapon')
    if (figure && !weapon) throw new StuckError(`${figure.name} cannot hit: "fights" of build changes that`)
    if (weapon?.needsHeldItem && !hero?.equipped.hand) {
      throw new StuckError(`${figure?.name} hits only with something in the hand, and holds nothing`)
    }
  }

  /** Who of several has to answer; `null` = anybody may. */
  private get asked(): number | null {
    const turn = this.stage.engine.getRuntimeSnapshot()?.turn ?? null
    return turn === null || this.stage.players.size === 1 ? null : this.numberOf(turn)
  }

  private numberOf(playerId: string): number {
    return [...this.stage.players].find(([, id]) => id === playerId)?.[0] ?? 1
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
    await this.onTheWay([door.x, door.y], 1, () => this.hands.use(door.id))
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

  /** By its name or id, and with its tile behind that where several are called so: `Rock at 7,10`. */
  private thingCalled(words: string): PlaceThing {
    const { things, away, map } = this.stage.tell()
    const [, called, x, y] = /^(.+?)\s+(?:at\s+)?(-?\d+)\s*,\s*(-?\d+)$/.exec(words.trim()) ?? []
    const name = called ?? words
    const word = name.trim().toLowerCase()
    const isMeant = (one: Pick<PlaceThing, 'id' | 'name'>) => [one.id, one.name].some((it) => it.toLowerCase() === word)
    const named = things.filter(isMeant)
    const alike = named.length > 0 ? named : things.filter(({ id }) => this.givesItem(id, word))
    const found = called ? alike.filter((one) => one.x === Number(x) && one.y === Number(y)) : alike
    if (alike.length > 0 && found.length === 0) {
      const places = alike.map((one) => `${one.x},${one.y}`).join(' ')
      throw new StuckError(`"${name}" is not at ${x},${y}. On ${map} it is at ${places}`)
    }
    // The upper half of a lamp has its name too, and nothing happens at it.
    const able = found.filter((one) => !isOnlyThere(one))
    if (found.length > 0) return this.nearest(able.length > 0 ? able : found)
    if (away.some(isMeant)) throw new StuckError(`"${name}" is not on ${map} at this moment`)
    const names = [...new Set(things.filter((one) => !isOnlyThere(one)).map((one) => one.name))]
    throw new StuckError(`Nobody and nothing on ${map} is called "${name}". There are: ${names.join(', ')}`)
  }

  /** Whether one gets the item called `word` by walking onto a thing, whatever that is called itself. */
  private givesItem(placementId: string, word: string): boolean {
    const placed = this.maps.flatMap(({ objectPlacements = [] }) => objectPlacements)
    const defId = placed.find(({ id }) => id === placementId)?.defId
    const entity = this.data.entityLibrary?.find(({ id }) => id === defId)
    const itemId = entity && getComponentData(entity, 'item')?.itemId
    return typeof itemId === 'string' && [itemId, itemName(itemId, this.data)].some((it) => it.toLowerCase() === word)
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

  /** Says of a way that is none where it ends, and at what. `reach`: one goes beside a thing, and onto a tile. */
  private async onTheWay(goal: readonly [number, number], reach: 0 | 1, walk: () => Promise<void>): Promise<void> {
    const led = this.numberOf(this.hands.playerId)
    const from = this.now?.heroes.find(({ number }) => number === led)?.place
    try {
      await walk()
    } catch (error) {
      if (!(error instanceof StuckError)) throw error
      const { end, arrives } = this.hands.wayTo(goal)
      if (arrives) throw error
      const start = from ? ` from ${from.x},${from.y}` : ''
      throw new StuckError(
        `${error.message}${start} to ${goal.join(',')}. One gets as near as ${end.join(',')}${this.clearWords(goal, reach) ?? this.barrierWords(end, goal)}`,
      )
    }
  }

  /** What one can lift or beat to get there, if that is all it takes. */
  private clearWords(goal: readonly [number, number], reach: 0 | 1): string | null {
    const id = this.hands.inTheWay(goal, reach)
    const { things, heroes } = this.stage.tell()
    const thing = things.find((one) => one.id === id)
    if (!thing) return null
    const place = `${thing.name} at ${thing.x},${thing.y}`
    if (!thing.canBeLifted) return `. ${place} is in the way: "hit ${thing.name}"`
    const load = heroes.find(({ playerId }) => playerId === this.hands.playerId)?.carries
    const first = load ? `put ${load.name} down, then ` : ''
    return `. ${place} is in the way and can be lifted: ${first}"take ${place}"`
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

const isAnswer = ({ verb }: Deed) => verb === 'choose' || verb === 'leave'

/** A question with its answers, or a page with its rows, each with the number to choose it by. */
function choiceWords({ kind, page, rows, canLeave }: Choice, asked: number | null): string {
  const read = rows.filter(({ isButton }) => !isButton).map(({ label }) => `"${label.replaceAll('\n', ' ')}"`)
  const buttons = rows.filter(({ isButton }) => isButton).map(({ label }, i) => `${i + 1} ${label}`)
  const whom = asked === null ? '' : ` hero ${asked}`
  const title = kind === 'question' ? `ASKS${whom}` : `PAGE ${page}${whom}`
  return `${[title, ...read].join(' ')}: ${[...buttons, ...(canLeave ? ['or leave'] : [])].join(' | ')}`
}
