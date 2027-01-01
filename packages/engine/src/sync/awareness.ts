/**
 * Awareness layer — "who's here, what are they doing right now"
 *
 * Lives on top of the unreliable channel exposed by
 * {@link PeerSession.sendAwareness} / `awareness-received`. The
 * transport already enforces drop-on-overload semantics for the
 * underlying SCTP channel, so this module focuses on:
 *
 *  - Typing the wire envelope (`AwarenessMessage`) so producers +
 *    consumers don't reinvent it.
 *  - Tracking remote peer state so UI consumers can iterate "every
 *    peer's current cursor / selection / display info" without
 *    threading state through every callback.
 *  - Throttling outgoing cursor updates so a 60-Hz mouse drag does
 *    not flood the unreliable channel with redundant frames.
 *
 * Concurrency model: every method runs on the engine thread (single-
 * threaded JS). No locks, no reentrancy guards — emit handlers must
 * NOT call back into `AwarenessManager.send*` synchronously or the
 * manager will recurse.
 */

import { CursorThrottle } from './cursor-throttle.ts'
import { sessionColours } from './session-colours.ts'

/** Stable peer id for the in-process AI assistant collaborator. */
export const ASSISTANT_PEER_ID = 'ai-assistant'

/**
 * Where a peer is working, coarsely: a destination of the host app's
 * router plus the id of the thing open there (a map, a character, a
 * tileset). Both halves are opaque strings here — the engine never
 * routes, it only carries them — so a new editor destination needs no
 * change to the wire format.
 *
 * It rides {@link AwarenessPeerInfo} rather than {@link AwarenessCursor}
 * because "which map is Mia in" must not depend on Mia having moved her
 * pointer since joining, and because it changes per navigation, not per
 * frame: presence is announced on change, the cursor is throttled.
 */
export interface AwarenessPlace {
  /** Router destination id — `'map'`, `'library'`, … (host-defined). */
  readonly view: string
  /** Stable id of the thing open there, when the view has one. */
  readonly id?: string
  /** Trying the game out there right now instead of building. */
  readonly playing?: true
}

export interface AwarenessPeerInfo {
  /** Human-readable label shown next to the cursor / in roster lists. */
  readonly displayName: string
  /** CSS-style colour token (`#rrggbb`) used to colour the cursor + chip. */
  readonly color: string
  /** Where the peer is working — absent until it first navigates. */
  readonly place?: AwarenessPlace
}

/** Whether two places point at the same thing (`undefined` counts as equal). */
export function isSamePlace(a: AwarenessPlace | undefined, b: AwarenessPlace | undefined): boolean {
  if (!a || !b) return a === b
  return a.view === b.view && (a.id ?? '') === (b.id ?? '') && !a.playing === !b.playing
}

export interface AwarenessCursor {
  /** Stable id of the scene the peer's cursor is over. */
  readonly sceneId: string
  /** World-space pixel coordinates. Sub-pixel allowed. */
  readonly x: number
  readonly y: number
}

export interface AwarenessSelection {
  /** Stable placement ids currently selected by the peer. May be empty. */
  readonly placementIds: readonly string[]
}

/**
 * A stroke that is being drawn. Only something to look at: the finished one is
 * an edit of its own, and a lost or late frame does no harm.
 */
export interface AwarenessStroke {
  /** A later stroke of the same peer has a higher one. */
  readonly id: number
  /** Counts the frames of the stroke: they may overtake each other. */
  readonly seq: number
  /** `more`: these pixels, too. `whole`: these and no others. `done`: it is in the picture. `gone`: it was broken off. */
  readonly state: 'more' | 'whole' | 'done' | 'gone'
  /** The pixels by the picture they are in. Both are opaque here, as the id of a scene is. */
  readonly tiles: readonly { readonly place: string; readonly pixels: unknown }[]
}

/**
 * Discriminated union of every awareness frame. Each variant carries
 * the originating peer's id explicitly so receivers don't have to
 * thread sender metadata through a side channel.
 *
 * Variants:
 *
 *  - `presence` — the peer joined the awareness scope or its display
 *    info changed. Always sent at start-of-session so late-joiners
 *    learn the existing roster from each peer's first heartbeat.
 *
 *  - `cursor` — pointer moved. Throttled by the producer; the
 *    receiver caches the latest only (a missed frame is fine —
 *    next one supersedes it).
 *
 *  - `selection` — placement-id set changed.
 *
 *  - `stroke` — a part of a stroke on a picture while the hand is still
 *    down. Kept nowhere here: whoever shows it listens to `peer-stroke`.
 *
 *  - `leave` — peer explicitly disconnects (UI removes the cursor
 *    immediately rather than waiting for the connection-close timeout).
 */
export type AwarenessMessage =
  | { type: 'presence'; peerId: string; info: AwarenessPeerInfo }
  | { type: 'cursor'; peerId: string; cursor: AwarenessCursor }
  | { type: 'selection'; peerId: string; selection: AwarenessSelection }
  | { type: 'stroke'; peerId: string; stroke: AwarenessStroke }
  | { type: 'leave'; peerId: string }

/**
 * Per-peer aggregate the {@link AwarenessManager} maintains. Each
 * field tracks the most recent update of its type; cursor/selection
 * are nullable because a peer may have announced presence without
 * yet moving the pointer or selecting anything.
 */
export interface AwarenessPeerState {
  readonly peerId: string
  readonly info: AwarenessPeerInfo
  readonly cursor: AwarenessCursor | null
  readonly selection: AwarenessSelection | null
  /** Wall-clock ms of the last received update — UI uses for "idle" fade. */
  readonly lastUpdate: number
}

export interface AwarenessEventMap {
  /** A peer's tracked state changed (cursor moved, selection toggled, presence updated). */
  'peer-changed': AwarenessPeerState
  /** A peer draws on a picture. */
  'peer-stroke': { peerId: string; stroke: AwarenessStroke }
  /** A peer left the session — UI removes its cursor / chip. */
  'peer-left': { peerId: string }
}

/**
 * Default throttle window for outgoing cursor updates. Keeps the
 * unreliable channel below ~33 Hz even on a 240-Hz mouse, which the
 * SCTP layer can comfortably absorb while still feeling live.
 */
const DEFAULT_CURSOR_THROTTLE_MS = 30

/**
 * Fallback colour for a peer (or the AI assistant) whose presence info is
 * missing or carries a bogus colour token — mid-grey so it still renders.
 * Shared by the roster fallback ({@link AwarenessManager}) and the cursor
 * renderer's parse-failure path so the two can't drift.
 */
export const DEFAULT_PEER_COLOR = '#888888'

/**
 * Validates a parsed inbound message before applying it. Defends
 * against the relay/transport handing us a buffer that happens to
 * parse as JSON but isn't a real awareness frame (third-party noise
 * on the same data channel, future schema versions, etc.).
 */
function isAwarenessPlace(value: unknown): value is AwarenessPlace {
  if (!value || typeof value !== 'object') return false
  const { view, id, playing } = value as { view?: unknown; id?: unknown; playing?: unknown }
  if (typeof view !== 'string' || view.length === 0) return false
  if (playing !== undefined && playing !== true) return false
  return id === undefined || typeof id === 'string'
}

/** More than fit in what one message may hold. */
const MOST_STROKE_TILES = 64
const STROKE_STATES: ReadonlySet<unknown> = new Set(['more', 'whole', 'done', 'gone'])

function isAwarenessStroke(value: unknown): value is AwarenessStroke {
  if (!value || typeof value !== 'object') return false
  const { id, seq, state, tiles } = value as Record<string, unknown>
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(seq) || !STROKE_STATES.has(state)) return false
  if (!Array.isArray(tiles) || tiles.length > MOST_STROKE_TILES) return false
  return tiles.every((tile) => typeof tile?.place === 'string')
}

export function isAwarenessMessage(value: unknown): value is AwarenessMessage {
  if (!value || typeof value !== 'object') return false
  const m = value as { type?: unknown; peerId?: unknown }
  if (typeof m.peerId !== 'string' || m.peerId.length === 0) return false
  switch (m.type) {
    case 'presence': {
      const info = (m as { info?: unknown }).info
      if (!info || typeof info !== 'object') return false
      const { displayName, color, place } = info as { displayName?: unknown; color?: unknown; place?: unknown }
      if (typeof displayName !== 'string' || typeof color !== 'string') return false
      return place === undefined || isAwarenessPlace(place)
    }
    case 'cursor': {
      const cursor = (m as { cursor?: unknown }).cursor
      if (!cursor || typeof cursor !== 'object') return false
      const { sceneId, x, y } = cursor as { sceneId?: unknown; x?: unknown; y?: unknown }
      return typeof sceneId === 'string' && Number.isFinite(x) && Number.isFinite(y)
    }
    case 'selection': {
      const sel = (m as { selection?: unknown }).selection
      if (!sel || typeof sel !== 'object') return false
      const { placementIds } = sel as { placementIds?: unknown }
      return Array.isArray(placementIds) && placementIds.every((id) => typeof id === 'string')
    }
    case 'stroke':
      return isAwarenessStroke((m as { stroke?: unknown }).stroke)
    case 'leave':
      return true
    default:
      return false
  }
}

export interface AwarenessManagerOptions {
  /** Stable id of the local peer — stamped onto every outgoing message. */
  readonly localPeerId: string
  /** Local display info — broadcast on `announce()`. */
  readonly localInfo: AwarenessPeerInfo
  /**
   * Sends a serialized {@link AwarenessMessage} on the unreliable
   * channel. Provided by `CollabSession` — it forwards to
   * `PeerSession.sendAwareness`.
   */
  readonly send: (message: AwarenessMessage) => void
  /**
   * Wall-clock source used for both `lastUpdate` stamps and cursor
   * throttling. Tests pass a fake; production passes `Date.now`.
   */
  readonly now?: () => number
  /**
   * Minimum gap between two outgoing `cursor` frames. Defaults to
   * 30 ms ≈ 33 Hz, comfortable for SCTP + visibly smooth.
   */
  readonly cursorThrottleMs?: number
}

type Listener<T> = (payload: T) => void

/**
 * Application-layer awareness state machine. One instance per
 * {@link CollabSession} (host or joiner).
 *
 * Outgoing surface:
 *  - {@link announce} — broadcast our presence (call once at session start)
 *  - {@link sendCursor} — throttled cursor-position broadcast
 *  - {@link sendSelection} — selection-set broadcast (already cheap)
 *  - {@link leave} — explicit leave broadcast (call on session close)
 *
 * Incoming surface:
 *  - {@link handleInbound} — feed every `awareness-received` payload here
 *  - {@link on} — subscribe to typed `peer-changed` / `peer-left` events
 *  - {@link getPeers} / {@link getPeer} — read tracked state
 *
 * Listeners must NOT call back into `send*` synchronously — the
 * manager dispatches on the engine thread, so a recursive call
 * would re-enter the throttle/state machine mid-update.
 */
export class AwarenessManager {
  private readonly listeners = new Map<keyof AwarenessEventMap, Set<Listener<unknown>>>()
  /** As they announced themselves; {@link shown} has the colours they get here. */
  private readonly peers = new Map<string, AwarenessPeerState>()
  private colours = new Map<string, string>()
  private readonly now: () => number
  private readonly cursorThrottle: CursorThrottle

  /**
   * The presence payload `announce()` sends. Mutable, unlike
   * `opts.localInfo`, because the user can rename or recolour
   * themselves mid-session (REDESIGN.md § 4.8, Preferences › Together)
   * and the roster everyone else sees has to follow.
   */
  private localInfo: AwarenessPeerInfo

  constructor(private readonly opts: AwarenessManagerOptions) {
    this.now = opts.now ?? Date.now
    this.cursorThrottle = new CursorThrottle(opts.cursorThrottleMs ?? DEFAULT_CURSOR_THROTTLE_MS)
    this.localInfo = opts.localInfo
    this.shareColours()
  }

  /** The colour we have in this session, on every screen; another one than ours where somebody else has it. */
  get localColour(): string {
    return this.colours.get(this.opts.localPeerId) ?? this.localInfo.color
  }

  /** What we currently announce ourselves as. */
  getLocalInfo(): AwarenessPeerInfo {
    return this.localInfo
  }

  /**
   * Change our display name / colour and re-announce. A no-op when
   * nothing changed, so a settings `changed::` storm costs no frames.
   *
   * An `info` without a {@link AwarenessPlace} KEEPS the current one:
   * Preferences knows the identity and nothing about where we are, so
   * a rename must not teleport us out of the map we are editing.
   */
  setLocalInfo(info: AwarenessPeerInfo): void {
    const place = info.place ?? this.localInfo.place
    if (
      info.displayName === this.localInfo.displayName &&
      info.color === this.localInfo.color &&
      isSamePlace(place, this.localInfo.place)
    ) {
      return
    }
    this.localInfo = this.withPlace(info, place)
    this.announce()
    this.tellRecoloured(this.shareColours())
  }

  /**
   * Move our {@link AwarenessPlace} without touching name or colour, and
   * re-announce when it actually changed.
   *
   * Separate from {@link setLocalInfo} because the two have different
   * writers: identity comes from Preferences, the place from the
   * router. Folding them into one call would make every navigation
   * re-read the settings — and a navigation happens while the user is
   * mid-edit, so a stale read there would silently rename them.
   */
  setLocalPlace(place: AwarenessPlace | null): void {
    const next = place ?? undefined
    if (isSamePlace(next, this.localInfo.place)) return
    this.localInfo = this.withPlace(this.localInfo, next)
    this.announce()
  }

  /**
   * `info` with `place` applied, leaving the key OUT when there is no
   * place rather than serialising an explicit `place: undefined` into
   * every presence frame of every solo-navigating peer.
   */
  private withPlace(info: AwarenessPeerInfo, place: AwarenessPlace | undefined): AwarenessPeerInfo {
    const { displayName, color } = info
    return place ? { displayName, color, place } : { displayName, color }
  }

  // ────────────────────────────────────────────────────────────
  // Outgoing
  // ────────────────────────────────────────────────────────────

  /**
   * Broadcast our presence + display info. Called once per session
   * start AND whenever the local user's display info changes
   * (e.g. they rename themselves mid-session). Repeated calls with
   * an unchanged payload are cheap — the receiver dedupes by
   * comparing against the stored state.
   */
  announce(): void {
    this.opts.send({ type: 'presence', peerId: this.opts.localPeerId, info: this.localInfo })
  }

  /**
   * Throttled cursor broadcast. Calls in rapid succession coalesce
   * to AT MOST one network frame per `cursorThrottleMs` window;
   * the next call after the window flushes immediately. The
   * receiver's state is **edge-correct** — the last cursor passed
   * to `sendCursor` always reaches the wire (we flush the
   * coalesced `pendingCursor` on the next call past the window).
   */
  sendCursor(cursor: AwarenessCursor): void {
    const due = this.cursorThrottle.offer(cursor, this.now())
    if (due) this.opts.send({ type: 'cursor', peerId: this.opts.localPeerId, cursor: due })
  }

  /**
   * Send any cursor coalesced by the throttle. Call from a timer
   * driven by the UI (e.g. once per animation frame) to ensure the
   * peer sees the final pointer position even when the local mouse
   * stops moving mid-throttle-window.
   */
  flushCursor(): void {
    const due = this.cursorThrottle.flush(this.now())
    if (due) this.opts.send({ type: 'cursor', peerId: this.opts.localPeerId, cursor: due })
  }

  /** Our pointer is on no map any more. Not throttled: no later frame would correct a lost one. */
  hideCursor(): void {
    this.cursorThrottle.drop()
    this.opts.send({ type: 'cursor', peerId: this.opts.localPeerId, cursor: { sceneId: '', x: 0, y: 0 } })
  }

  /**
   * Broadcast our selection set. Always sent (no throttle) — the
   * caller already debounces selection events at the UI layer, and
   * the payload is tiny.
   */
  sendSelection(selection: AwarenessSelection): void {
    this.opts.send({ type: 'selection', peerId: this.opts.localPeerId, selection })
  }

  /** Tell of a stroke that is being drawn. Whoever draws it says how often. */
  sendStroke(stroke: AwarenessStroke): void {
    this.opts.send({ type: 'stroke', peerId: this.opts.localPeerId, stroke })
  }

  /** Explicit leave broadcast. Call on session close so peers can drop our cursor right away. */
  leave(): void {
    this.opts.send({ type: 'leave', peerId: this.opts.localPeerId })
  }

  /**
   * Send a pre-built awareness frame verbatim — NOT stamped with our
   * `localPeerId`. Used to relay a *virtual* peer (the in-process AI
   * assistant, `peerId: 'ai-assistant'`) to remote peers over the same
   * channel, so a networked human collaborator sees the AI's cursor too.
   * Outbound only; does not touch local tracked state.
   */
  relay(message: AwarenessMessage): void {
    this.opts.send(message)
  }

  // ────────────────────────────────────────────────────────────
  // Incoming
  // ────────────────────────────────────────────────────────────

  /**
   * Apply an inbound awareness frame to the tracked-peer state.
   * Untyped payloads (third-party noise on the channel, future
   * schema versions) are silently dropped — `isAwarenessMessage`
   * is the discriminator.
   *
   * Echo-suppression: a message stamped with our own peer id is
   * ignored. Peer-to-peer RTCDataChannel never loops back, so this
   * is defence against a future hub-style transport.
   */
  handleInbound(payload: unknown): void {
    if (!isAwarenessMessage(payload)) return
    if (payload.peerId === this.opts.localPeerId) return
    switch (payload.type) {
      case 'presence':
        this.updatePeer(payload.peerId, { info: payload.info })
        return
      case 'cursor':
        this.updatePeer(payload.peerId, { cursor: payload.cursor })
        return
      case 'selection':
        this.updatePeer(payload.peerId, { selection: payload.selection })
        return
      case 'stroke':
        this.emit('peer-stroke', { peerId: payload.peerId, stroke: payload.stroke })
        return
      case 'leave':
        if (!this.peers.delete(payload.peerId)) return
        this.tellRecoloured(this.shareColours())
        this.emit('peer-left', { peerId: payload.peerId })
        return
    }
  }

  // ────────────────────────────────────────────────────────────
  // Reading state
  // ────────────────────────────────────────────────────────────

  /** Snapshot of every tracked remote peer's current state. */
  getPeers(): AwarenessPeerState[] {
    return Array.from(this.peers.values(), (peer) => this.shown(peer))
  }

  getPeer(peerId: string): AwarenessPeerState | null {
    const peer = this.peers.get(peerId)
    return peer ? this.shown(peer) : null
  }

  on<K extends keyof AwarenessEventMap>(event: K, listener: Listener<AwarenessEventMap[K]>): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener as Listener<unknown>)
    return () => set?.delete(listener as Listener<unknown>)
  }

  // ────────────────────────────────────────────────────────────
  // Internals
  // ────────────────────────────────────────────────────────────

  private updatePeer(peerId: string, patch: Partial<Pick<AwarenessPeerState, 'info' | 'cursor' | 'selection'>>): void {
    const prev = this.peers.get(peerId)
    const info = patch.info ?? prev?.info ?? { displayName: peerId, color: DEFAULT_PEER_COLOR }
    const cursor = patch.cursor !== undefined ? patch.cursor : (prev?.cursor ?? null)
    const selection = patch.selection !== undefined ? patch.selection : (prev?.selection ?? null)
    const next: AwarenessPeerState = {
      peerId,
      info,
      cursor,
      selection,
      lastUpdate: this.now(),
    }
    this.peers.set(peerId, next)
    const recoloured = info === prev?.info ? [] : this.shareColours()
    this.emit('peer-changed', this.shown(next))
    this.tellRecoloured(recoloured.filter((id) => id !== peerId))
  }

  private shown(peer: AwarenessPeerState): AwarenessPeerState {
    const color = this.colours.get(peer.peerId) ?? peer.info.color
    return color === peer.info.color ? peer : { ...peer, info: { ...peer.info, color } }
  }

  /**
   * Work out again who has which colour, see {@link sessionColours}. Answers
   * whose is another one now. Not with the assistant: its own person has it in
   * no list of peers, and would come to another answer.
   */
  private shareColours(): string[] {
    const wishes = new Map([[this.opts.localPeerId, this.localInfo.color]])
    for (const { peerId, info } of this.peers.values()) {
      if (peerId !== ASSISTANT_PEER_ID) wishes.set(peerId, info.color)
    }
    const before = this.colours
    this.colours = sessionColours(wishes)
    return [...this.colours].filter(([id, colour]) => before.get(id) !== colour).map(([id]) => id)
  }

  /** Whoever draws a peer or lists them hears of the new colour as of any other change. */
  private tellRecoloured(ids: readonly string[]): void {
    for (const id of ids) {
      const peer = this.getPeer(id)
      if (peer) this.emit('peer-changed', peer)
    }
  }

  private emit<K extends keyof AwarenessEventMap>(event: K, payload: AwarenessEventMap[K]): void {
    const set = this.listeners.get(event)
    if (!set) return
    for (const listener of set) (listener as Listener<AwarenessEventMap[K]>)(payload)
  }
}
