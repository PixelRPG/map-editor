import type { Actor } from 'excalibur'
import { heroOf } from '../services/heroes.ts'
import {
  AskStateComponent,
  DialogueStateComponent,
  EntityStatesComponent,
  InputSourceComponent,
  MenuIntentComponent,
  MenuStateComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  SaveCardsComponent,
  type SaveSnapshot,
  saveSnapshot,
  SkipOfferComponent,
} from '../components/index.ts'
import { StatsComponent } from '../components/stats.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { actorFootOffset, actorTile } from '../services/actor-tile.ts'
import { optionsOpen } from '../services/ask-state.ts'
import { isMenuOverRun, topMenuPage } from '../services/menu-state.ts'
import { isRunPaused } from '../services/run-pause.ts'
import type { SaveCardFailure } from '../services/save-menu.ts'
import { captureSnapshot } from '../services/save-snapshot.ts'
import type { SaveSlotId, SaveSlotInfo } from '../services/save-store.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import { whoseTurn } from '../services/whose-turn.ts'
import type { SlotId } from '../types/data/slots.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * What a playtest driver can read back from the running game.
 *
 * The save record's half of it is {@link SaveSnapshot} — `flags` (flat
 * and game-scoped, the shape every existing driver reads), the
 * thing-scoped values beside it, the removed things, and each player's
 * record. The rest is live frame state: where the hero stands right now,
 * what the text box says, what the input source publishes.
 */
export interface RuntimeSnapshot extends SaveSnapshot {
  /** Each player's bag (item id → quantity), copied out of `players` for the panel. */
  bags: Record<string, Record<string, number>>
  /** Each player's purse. */
  gold: Record<string, number>
  /** What each player holds, wears or carries, by slot. */
  equipped: Record<string, Partial<Record<SlotId, string>>>
  /** Whose hero `playerTile`, `facing`, `hp` and `input` are about: the player at this device, or whom they watch. */
  hero: string | null
  /** Who reads on and answers now; `null` = anybody may. */
  turn: string | null
  /** The hero's tile, read off the live actor. */
  playerTile: { x: number; y: number } | null
  /** The state `StateSystem` resolved per placement id that declares states; `null` = base composition. */
  placementStates: Record<string, string | null>
  /** The hero's facing direction. */
  facing: string | null
  /** The hero's live hit points, `null` without a `stats` component. */
  hp: { hp: number; maxHp: number; attack: number; defense: number } | null
  /** Whether the text box is open. */
  dialogueOpen: boolean
  /** The Skip control is on screen: a host's back gesture belongs to the scene then. */
  skipOffered: boolean
  /** The run stands still; a host's back gesture lets it go on. */
  paused: boolean
  /** Whoever plays along from another device has their own menu open, and the run goes on; a host's back gesture leaves one page of it. */
  ownMenuOpen: boolean
  /** The menu page on screen, the title page included: its rows and which one a confirm picks. */
  menu: { page: string; rows: string[]; cursor: number } | null
  /** What the open box says: its speaker and the text of the page on screen (null when closed). */
  dialogue: { speaker: string | null; text: string; page: number; pageCount: number } | null
  /** The open question: option count, highlighted row, rows visible and live, whether the player may back out. */
  ask: { count: number; highlight: number; rowsOpen: boolean; leavable: boolean } | null
  /** What the input source publishes this frame. */
  input: { actionHeld: boolean; confirmHeld: boolean; cancelHeld: boolean; menuY: number } | null
  /**
   * The slots as they were last read (`SAVE_SLOTS_READ`), and what went wrong
   * last with one. `null` outside a run, and where this player cannot save.
   */
  saves: { slots: readonly SaveSlotInfo[]; failed: Partial<Record<SaveSlotId, SaveCardFailure>> } | null
}

/** Read the running game back. See `docs/concepts/save-record.md` for the record's half of it. */
export function runtimeSnapshot(scene: MapScene, localPlayerId: string): RuntimeSnapshot {
  const record = captureSnapshot(scene, scene.componentRegistry)
  const snap = saveSnapshot(record, localPlayerId)
  const hero = whoseEyes(scene, localPlayerId)
  const player = heroOf(scene, hero)
  const map = scene.mapResource?.mapData
  const tw = map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const th = map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const ask = SessionState.get(scene, AskStateComponent)
  const box = SessionState.get(scene, DialogueStateComponent)
  const src = player?.get(InputSourceComponent)
  const menus = SessionState.get(scene, MenuIntentComponent)
  const saves = SessionState.get(scene, SaveCardsComponent)
  const openMenu = SessionState.get(scene, MenuStateComponent)
  const menu = openMenu && topMenuPage(openMenu)
  const placementStates: Record<string, string | null> = {}
  for (const e of scene.world.entities) {
    const states = e.get(EntityStatesComponent)
    const id = e.get(PlacementIdComponent)?.id
    if (states && id) placementStates[id] = states.activeStateId
  }
  return {
    ...snap,
    bags: Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, { ...p.bag }])),
    gold: Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, p.gold])),
    equipped: Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, { ...p.equipped }])),
    hero,
    // A text that is only theirs is no other player's to read on.
    turn: box?.isOwn ? null : whoseTurn(scene),
    placementStates,
    playerTile: player ? footTile(player, tw, th) : null,
    facing: player?.get(PlayerActorComponent)?.facing ?? null,
    hp: (() => {
      const live = player?.get(StatsRuntimeComponent)
      const authored = player?.get(StatsComponent)
      return live
        ? { hp: live.hp, maxHp: live.maxHp, attack: authored?.attack ?? 0, defense: authored?.defense ?? 0 }
        : null
    })(),
    dialogueOpen: box != null,
    skipOffered: SessionState.get(scene, SkipOfferComponent) != null,
    paused: isRunPaused(scene),
    ownMenuOpen: isMenuOverRun(scene),
    menu: menu ? { page: menu.id, rows: menu.rows.map(({ id }) => id), cursor: menu.cursor } : null,
    saves: saves?.slots ? { slots: saves.slots, failed: Object.fromEntries(saves.failures) } : null,
    dialogue: box
      ? {
          speaker: box.speaker,
          text: (box.pages[box.page] ?? []).join(' '),
          page: box.page,
          pageCount: box.pages.length,
        }
      : null,
    ask: ask
      ? {
          count: ask.count,
          highlight: ask.highlight,
          rowsOpen: box ? optionsOpen(box) : false,
          leavable: ask.cancelIndex !== null,
        }
      : null,
    input: menus
      ? {
          actionHeld: src?.actionHeld ?? false,
          confirmHeld: menus.confirmHeld,
          cancelHeld: menus.cancelHeld,
          menuY: menus.menuY,
        }
      : null,
  }
}

/** The tile an actor's feet are on, in the snapshot's `{ x, y }` shape. */
function footTile(actor: Actor, tileWidth: number, tileHeight: number): { x: number; y: number } {
  const { tileX, tileY } = actorTile(actor.pos.x, actor.pos.y, actorFootOffset(actor), tileWidth, tileHeight)
  return { x: tileX, y: tileY }
}
