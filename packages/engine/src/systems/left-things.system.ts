import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import {
  emptyPlayerRecord,
  GameSaveStateComponent,
  type LeftThings,
  LOCAL_PLAYER_ID,
} from '../components/game-save-state.component.ts'
import { carryOut, type ThingsPlan, planGivingBack, planLeaving, type StackOf } from '../services/left-things.ts'
import { hasHeroInRun } from '../services/heroes.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { isHeld, mapsOfRun } from '../services/scene-life.ts'
import { nameOfPlayer, seatsOf } from '../services/seats.ts'
import { DEFAULT_ITEM_STACK, type ItemDefinition } from '../types/data/items.ts'
import type { HandedWay } from '../types/left-things.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { numberOfPlayer } from '../utils/players.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * Whoever stops playing leaves their things to the first player, or the others
 * may never get on without them: a key thing, the coins for it, the one tool that
 * opens the way. When they are back they get what is still there of it.
 *
 * It asks one thing only: who has belongings in the record and no seat. So it
 * is the same rule however a seat was given up (the menu, a host, a line that is
 * gone for good) and for a save of two that one goes on with. Who only waits for
 * their gamepad or their line still has their seat, and who sits out has it too.
 *
 * It waits for the end of a text, a sale or a scene on any map of the run, which may count on what somebody has.
 * But not on a map that stands still because nobody is on it: that may take minutes.
 *
 * Beside `InventorySystem` the one writer of bags and gold, because
 * here they go from one to the other in one step. Design: `docs/concepts/save-record.md`.
 *
 * Before `SeatedHeroesSystem`: whoever comes back wears their gear before their
 * hearts are counted, and whoever goes has theirs counted while they still wear it.
 */
export class LeftThingsSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null
  private readonly stackOf: StackOf

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    items: readonly ItemDefinition[] = [],
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
    const stacks = new Map(items.map(({ id, stack = DEFAULT_ITEM_STACK }) => [id, stack]))
    this.stackOf = (itemId) => stacks.get(itemId)
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
  }

  public dispose(): void {
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    const store = scene && SessionState.get(scene, GameSaveStateComponent)
    if (!scene || !store) return
    const others = Object.keys(store.players).filter((playerId) => playerId !== this.localPlayerId)
    if (others.length === 0 || !isRuntimeModeActive(scene) || mapsOfRun(scene).some(isInTheMiddle)) return
    for (const playerId of others) {
      if (seatsOf(scene.engine).some((seat) => seat.playerId === playerId)) this.giveBack(scene, store, playerId)
      // Their hero goes first, with all they wear.
      else if (!hasHeroInRun(scene, playerId)) this.takeOver(scene, store, playerId)
    }
  }

  private takeOver(scene: Scene, store: GameSaveStateComponent, playerId: string): void {
    const first = store.players[this.localPlayerId] ?? emptyPlayerRecord()
    const plan = planLeaving(store.players[playerId], first, this.stackOf)
    if (plan) this.move(scene, store, { from: playerId, to: this.localPlayerId, way: 'over', plan })
  }

  private giveBack(scene: Scene, store: GameSaveStateComponent, playerId: string): void {
    const first = store.players[this.localPlayerId] ?? emptyPlayerRecord()
    const plan = planGivingBack(first, store.players[playerId], this.stackOf)
    if (!plan) return
    this.move(scene, store, { from: this.localPlayerId, to: playerId, way: 'back', plan, isLess: plan.isLess })
    for (const itemId of Object.values(plan.moves.equipped)) {
      if (plan.moves.bag[itemId]) this.events.emit(EngineEvent.EQUIP_REQUESTED, { itemId, playerId })
    }
  }

  private move(scene: Scene, store: GameSaveStateComponent, { from, to, way, plan, isLess }: Handing): void {
    const guest = way === 'over' ? from : to
    store.commit(({ players }) => {
      players[to] ??= emptyPlayerRecord()
      carryOut(players[from], players[to], plan.moves)
      if (plan.owed) players[guest].leftThings = plan.owed
      else delete players[guest].leftThings
    })
    SessionState.notifyMutation(scene, store)
    this.tellOfBags(store, { from, to, way }, plan.moves)
    const seats = seatsOf(scene.engine)
    const name = nameOfPlayer(scene.engine, guest)
    this.events.emit(EngineEvent.THINGS_CHANGED_HANDS, {
      way,
      number: numberOfPlayer(guest, seats, this.localPlayerId),
      ...(name !== undefined && { name }),
      ...(way === 'over' && seats.length > 1 && { to: 1 }),
      gold: plan.moves.gold,
      items: Object.entries(plan.moves.bag).map(([itemId, qty]) => ({ itemId, qty })),
      ...(isLess && { isLess }),
    })
  }

  /** Everybody who watches a bag hears of both, like of any other change. */
  private tellOfBags(store: GameSaveStateComponent, { from, to, way: handed }: Way, { bag, gold }: LeftThings): void {
    for (const [itemId, qty] of Object.entries(bag)) {
      for (const [playerId, moved] of [
        [from, -qty],
        [to, qty],
      ] as const) {
        const total = store.players[playerId].bag[itemId] ?? 0
        this.events.emit(EngineEvent.INVENTORY_CHANGED, { playerId, itemId, qty: moved, total, handed })
      }
    }
    if (gold === 0) return
    for (const [playerId, amount] of [
      [from, -gold],
      [to, gold],
    ] as const) {
      this.events.emit(EngineEvent.GOLD_CHANGED, { playerId, amount, total: store.players[playerId].gold, handed })
    }
  }
}

/** Whether somebody on `map` may count on what they have. Nobody does where it stands still. */
function isInTheMiddle(map: Scene): boolean {
  return !isHeld(map) && isPlayerBusy(map)
}

/** From whom to whom. */
interface Way {
  readonly from: string
  readonly to: string
  readonly way: HandedWay
}

interface Handing extends Way {
  readonly plan: ThingsPlan
  readonly isLess?: boolean
}
