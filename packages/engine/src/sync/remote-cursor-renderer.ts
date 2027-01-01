import { Actor, Color, type Scene, Vector } from 'excalibur'

import type { Engine } from '../engine.ts'
import { NameTagGraphic } from '../services/name-tag-graphic.ts'
import { isPlayedHere, whenPlayTurns } from '../services/runtime-mode.ts'
import {
  createSelectionRing,
  findPlacementActor,
  isRingTarget,
  syncSelectionHighlightPositions,
} from '../services/selection-highlight.ts'
import { EngineEvent } from '../types/engine-events.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { type AwarenessManager, type AwarenessPeerState, DEFAULT_PEER_COLOR } from './awareness.ts'

/**
 * In-canvas renderer for remote peers' cursors.
 *
 * Why an in-canvas Excalibur actor (and not a GTK overlay)? The
 * canvas is the world-coordinate surface — its transform already
 * tracks camera + zoom. A GTK overlay would have to mirror that
 * transform on every camera tick (re-computing world→screen for
 * each peer), which is solvable but error-prone at zoom
 * boundaries and during smooth-pan animations. An Excalibur actor
 * just *is* at its world position; the scene graph handles the
 * rest, including hi-DPI scaling and the editor view-mode's grid
 * overlay z-order.
 *
 * One {@link Actor} per tracked peer, drawn by a {@link NameTagGraphic}:
 * a dot at the cursor position and the display name beside it, both in
 * screen pixels whatever the zoom.
 *
 * Lifetime:
 *
 *   - Subscribes to `awareness.on('peer-changed' / 'peer-left')`
 *     in the constructor; calling {@link close} disposes both.
 *   - On `peer-changed` for a peer whose cursor is null (peer
 *     announced presence but hasn't moved yet) — actor stays
 *     hidden until the first cursor arrives.
 *   - On `peer-changed` whose `cursor.sceneId` differs from the
 *     engine's active map — actor is removed; the peer is editing
 *     somewhere else and we don't want a stale dot left behind.
 *   - On a peer who plays — dot and rings are removed until they build
 *     again: a run is their own, so nothing they do in it is on this map.
 *   - While the game runs here — the same for everybody: whoever plays has
 *     a game before them, not a map somebody builds on.
 *   - On `peer-left` — actor is removed.
 *
 * Re-binds across `MAP_LOADED` so the renderer keeps working
 * after the user opens a different scene mid-session.
 */
export class RemoteCursorRenderer {
  private readonly actors = new Map<string, Actor>()
  /** Per-peer selection-ring pools: peerId → (placementId → ring + target). */
  private readonly selectionPools = new Map<string, Map<string, { ring: Actor; target: Actor }>>()
  private readonly disposers: Array<() => void> = []
  private closed = false
  private stopWatchingRun = () => {}

  constructor(
    private readonly engine: Engine,
    private readonly awareness: AwarenessManager,
  ) {
    this.disposers.push(awareness.on('peer-changed', (peer) => this.applyPeer(peer)))
    this.disposers.push(awareness.on('peer-left', ({ peerId }) => this.removePeer(peerId)))
    // Re-paint every existing peer when the map changes — actors
    // were attached to the OLD scene and went away with it.
    this.disposers.push(
      (() => {
        const sub = this.engine.events.on(EngineEvent.MAP_LOADED, () => {
          // The old actors + selection rings are torn down with the
          // previous scene graph. Re-create from the awareness snapshot
          // for the new map.
          this.actors.clear()
          this.selectionPools.clear()
          for (const peer of awareness.getPeers()) this.applyPeer(peer)
          this.watchRun()
        })
        return () => sub.close()
      })(),
    )
    this.watchRun()
    this.disposers.push(() => this.stopWatchingRun())
    // A thing that was moved or changed has a new actor: the frame goes there.
    const things = engine.events.on(EngineEvent.PLACEMENTS_CHANGED, () => {
      const scene = this.engine.excalibur?.currentScene
      if (scene) for (const peer of awareness.getPeers()) this.applyPeerSelection(scene, peer)
    })
    this.disposers.push(() => things.close())
    const steps = engine.excalibur?.on('postupdate', () => this.followTargets())
    this.disposers.push(() => steps?.close())
  }

  /** In a run things walk, and with the map as the game begins a sign stands for each of them. */
  private followTargets(): void {
    const scene = this.engine.excalibur?.currentScene
    if (!scene) return
    for (const peer of this.awareness.getPeers()) {
      const pool = this.selectionPools.get(peer.peerId)
      if (!pool?.size) continue
      if ([...pool.values()].some(({ target }) => !isRingTarget(scene, target))) this.applyPeerSelection(scene, peer)
      syncSelectionHighlightPositions(pool)
    }
  }

  /** A run begins or ends on the map that is open. */
  private watchRun(): void {
    this.stopWatchingRun()
    const scene = this.engine.excalibur?.currentScene
    this.stopWatchingRun = scene
      ? whenPlayTurns(scene, () => {
          for (const peer of this.awareness.getPeers()) this.applyPeer(peer)
        })
      : () => {}
  }

  /** Drop every actor + subscription. Idempotent. */
  close(): void {
    if (this.closed) return
    this.closed = true
    for (const dispose of this.disposers) {
      try {
        dispose()
      } catch {
        /* listener map may already be gone */
      }
    }
    this.disposers.length = 0
    for (const actor of this.actors.values()) actor.kill()
    this.actors.clear()
    for (const pool of this.selectionPools.values()) for (const { ring } of pool.values()) ring.kill()
    this.selectionPools.clear()
  }

  private applyPeer(peer: AwarenessPeerState): void {
    if (this.closed) return
    const scene = this.engine.excalibur?.currentScene
    if (!scene) return
    this.engine.events.emit(EngineEvent.FRIEND_MOVED, { peerId: peer.peerId })
    // Selection rings are independent of the cursor — a peer can select
    // a placement without having moved the pointer yet.
    this.applyPeerSelection(scene, peer)
    // No cursor yet OR peer is editing a different scene — make
    // sure we don't have a stale cursor actor lying around.
    const activeMapId = (scene as { mapResource?: { mapData?: { id?: string } } }).mapResource?.mapData?.id
    if (!peer.cursor || isSomebodyPlaying(scene, peer) || peer.cursor.sceneId !== activeMapId) {
      this.removeActor(peer.peerId)
      return
    }
    if (debugEnabled()) {
      console.log(
        `[cursor-debug] recv peer="${peer.peerId}" world=(${peer.cursor.x.toFixed(1)},${peer.cursor.y.toFixed(1)}) sceneId="${peer.cursor.sceneId}"`,
      )
    }
    const existing = this.actors.get(peer.peerId)
    if (existing) {
      existing.pos = new Vector(peer.cursor.x, peer.cursor.y)
      // Colour / name may have changed via `presence`.
      this.applyGraphics(existing, peer)
      return
    }
    const actor = new Actor({
      pos: new Vector(peer.cursor.x, peer.cursor.y),
      // Above every tilemap and actor, so the cursor floats on top of the
      // map, and below what a run draws on the screen (from 990 on).
      z: 950,
    })
    this.applyGraphics(actor, peer)
    scene.add(actor)
    this.actors.set(peer.peerId, actor)
  }

  private applyGraphics(actor: Actor, peer: AwarenessPeerState): void {
    const engine = this.engine.excalibur
    if (!engine) return
    const colour = parseAwarenessColour(peer.info.color)
    const current = actor.graphics.current
    if (current instanceof NameTagGraphic) current.setPeer(peer.info.displayName, colour)
    else actor.graphics.use(new NameTagGraphic(engine, peer.info.displayName, colour))
  }

  /**
   * Reconcile a peer's selection rings against its awareness `selection`.
   * Each selected placement on the active map gets an outline ring in the
   * PEER's colour (so each collaborator's selection is visually distinct).
   * Placements not on the active map (peer on another scene, unspawned id)
   * are silently skipped.
   */
  private applyPeerSelection(scene: Scene, peer: AwarenessPeerState): void {
    const want = isSomebodyPlaying(scene, peer) ? [] : (peer.selection?.placementIds ?? [])
    let pool = this.selectionPools.get(peer.peerId)
    if (!pool) {
      pool = new Map()
      this.selectionPools.set(peer.peerId, pool)
    }
    // Drop rings for placements no longer selected, or no longer drawn by that actor.
    for (const [id, entry] of pool) {
      if (!want.includes(id) || !isRingTarget(scene, entry.target)) {
        entry.ring.kill()
        pool.delete(id)
      }
    }
    // Add rings for newly-selected placements, in the peer's colour.
    const colour = parseAwarenessColour(peer.info.color)
    for (const id of want) {
      if (pool.has(id)) continue
      const target = findPlacementActor(scene, id)
      if (!target) continue
      const ring = createSelectionRing(id, target, colour, EDITOR_CONSTANTS.SELECTION_HIGHLIGHT_LINE_WIDTH)
      scene.add(ring)
      pool.set(id, { ring, target })
    }
  }

  /** Remove everything for a peer (cursor + selection rings) — on peer-left. */
  private removePeer(peerId: string): void {
    this.removeActor(peerId)
    const pool = this.selectionPools.get(peerId)
    if (pool) {
      for (const { ring } of pool.values()) ring.kill()
      this.selectionPools.delete(peerId)
    }
  }

  private removeActor(peerId: string): void {
    const actor = this.actors.get(peerId)
    if (!actor) return
    actor.kill()
    this.actors.delete(peerId)
  }
}

/** The friend tries the game out, or the person here does. */
const isSomebodyPlaying = (scene: Scene, { info }: AwarenessPeerState): boolean =>
  info.place?.playing === true || isPlayedHere(scene)

/**
 * Receiver-side counterpart to the sender-side debug flag in
 * `Engine.onPointerMoved` — set
 * `globalThis.__PIXELRPG_CURSOR_DEBUG = true` to log every inbound
 * cursor update with the peer's reported world coord. Paired with
 * the sender's log, the two together cover the full round-trip:
 *
 *   sender:   screen → world (joiner-side)
 *   receiver: world arrived (host-side)
 *
 * If a peer's `world` here matches the joiner's logged value, the
 * wire is faithful and the visible offset is camera/zoom/render
 * geometry. If the values diverge, the wire serialiser / awareness
 * frame layout is the culprit.
 */
function debugEnabled(): boolean {
  return (globalThis as { __PIXELRPG_CURSOR_DEBUG?: boolean }).__PIXELRPG_CURSOR_DEBUG === true
}

/**
 * Parse a CSS-style colour token (`#rgb` / `#rrggbb`) into an Excalibur
 * Color. Falls back to mid-grey on parse failure so a peer (or the AI
 * assistant) with a bogus colour still renders. Shared by the cursor
 * renderer and the engine's assistant-edit highlight.
 */
export function parseAwarenessColour(token: string): Color {
  try {
    return Color.fromHex(token)
  } catch {
    return Color.fromHex(DEFAULT_PEER_COLOR)
  }
}
