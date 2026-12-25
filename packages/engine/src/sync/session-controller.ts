import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { groundAfter, TileCommand } from '../commands/paint-tile.command.ts'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { editNameOf, tileHistoryOf } from '../services/tile-history.ts'
import { decodeOperation } from './apply-operation.ts'
import type { Command, CommandDirection, CommandRegistry, Operation } from '../commands/types.ts'
import type { Engine } from '../engine.ts'
import { EngineEvent } from '../types/index.ts'

import type { PeerSession } from './peer-session.ts'
import { isProjectOp } from './project-operations.ts'
import { isSessionProtocolOp, type SessionProtocolOp } from './session-protocol.ts'

interface SessionControllerOptions {
  engine: Engine
  session: PeerSession
  /** This peer's stable id — stamped onto every emitted `Operation`. */
  peerId: string
  /** Override the built-in command registry (e.g. to register custom commands). */
  registry?: CommandRegistry
  /**
   * Hook for session-protocol messages (`__session/*` kinds — see
   * {@link SessionProtocolOp}). The CollabSession layer uses this
   * to react to snapshot requests / responses without polluting
   * the command path with non-mutation traffic.
   *
   * Optional — when undefined, session-protocol messages are
   * silently dropped (matches the behaviour of an unknown command
   * kind, but without the noisy warn).
   */
  onSessionProtocol?: (op: SessionProtocolOp) => void
  /**
   * Sequence number of the first op sent. A session that outlives one engine
   * goes on counting where the last controller stopped ({@link SessionController.peekNextSeq}).
   */
  firstSeq?: number
  /**
   * `false`: the owner hands ops over through {@link SessionController.applyRemoteOperation}
   * instead of this controller listening itself. For an owner that also has
   * ops for maps this engine does not show.
   */
  listens?: boolean
  /** Last word on an op before it is sent. `lift` as in `EngineEvent.COMMAND_EXECUTED`. */
  stamp?: (op: Operation, lift?: Command) => Operation
}

/**
 * Glue between the local {@link Engine} and a {@link PeerSession}.
 *
 *   - Local mutations: `Engine.events(COMMAND_EXECUTED)` →
 *     serialise as `Operation` → `session.sendOp`.
 *
 *   - Remote mutations: `session.events('op-received')` →
 *     resolve the concrete `Command` via the registry →
 *     `engine.applyRemote(edit)`.
 *
 * One controller owns one peer session. Hosting multiple peers
 * (Phase 4+) would expand this to fan-out + per-peer ordering,
 * but v1's Pair-Editing is point-to-point so the simpler shape
 * lands first.
 *
 * Sequence numbers are monotone per-peer — the future host-
 * sequencer (concept doc § "The host-sequencer flow") will
 * rewrite `seq` on receipt, but the receiver does not depend on
 * it for v1's apply-on-arrival semantics.
 */
export class SessionController {
  private readonly engine: Engine
  private readonly session: PeerSession
  private readonly peerId: string
  private readonly registry: CommandRegistry
  private readonly onSessionProtocol: ((op: SessionProtocolOp) => void) | null
  private readonly stamp: (op: Operation, lift?: Command) => Operation
  private localSeq: number
  private commandSub: { close(): void } | null = null
  private revertSub: { close(): void } | null = null
  private settledSub: { close(): void } | null = null
  /** Edits nobody can undo any more, by map: the next op says so. */
  private settled: Record<string, readonly string[]> = {}
  private sessionSub: { close(): void } | null = null
  private closed = false

  constructor(opts: SessionControllerOptions) {
    this.engine = opts.engine
    this.session = opts.session
    this.peerId = opts.peerId
    this.registry = opts.registry ?? BUILT_IN_COMMANDS
    this.onSessionProtocol = opts.onSessionProtocol ?? null
    this.stamp = opts.stamp ?? ((op) => op)
    this.localSeq = opts.firstSeq ?? 0

    this.settledSub = this.engine.events.on(EngineEvent.EDITS_SETTLED, ({ mapId, edits }) => {
      this.settled = { ...this.settled, [mapId]: [...(this.settled[mapId] ?? []), ...edits] }
    })

    // Local → wire (initial execute + redo). `origin`
    // (the initiating actor when not the local user — e.g. the AI
    // collaborator) rides along so peers can attribute the edit.
    this.commandSub = this.engine.events.on(EngineEvent.COMMAND_EXECUTED, ({ command, redo, lift, ...from }) => {
      if (this.closed) return
      this.session.sendOp(this.toOperation(command, redo ? 'redo' : 'apply', from, lift))
    })

    // Local → wire (revert path: undo). Relayed with
    // `Operation.direction = 'revert'` so the receiving peer
    // runs `command.revert` instead of `apply`. Without this hook
    // a peer's undo of their own paint would never reach peers.
    this.revertSub = this.engine.events.on(EngineEvent.COMMAND_REVERTED, ({ command, lift, ...from }) => {
      if (this.closed) return
      this.session.sendOp(this.toOperation(command, 'revert', from, lift))
    })

    if (opts.listens === false) return
    // Wire → local
    this.sessionSub = this.session.events.on('op-received', ({ op }) => {
      if (this.closed) return
      this.applyInbound(op)
    })
  }

  /**
   * The next sequence number this controller will stamp onto an
   * outgoing op — i.e. every op already sent has `seq < peekNextSeq()`.
   *
   * Snapshot hosts read this synchronously at capture START to build
   * the {@link SnapshotOpWatermark} included in the snapshot: a
   * command is applied to the local engine BEFORE `COMMAND_EXECUTED`
   * fires and the seq is stamped (see `executeCommandOnScene`), so any
   * op sequenced below this value has already mutated the state the
   * capture is about to read.
   */
  peekNextSeq(): number {
    return this.localSeq
  }

  /** Send an edit that was not made through the engine: one on a map it does not show. */
  send(command: Command, mapId: string, direction: CommandDirection = 'apply'): void {
    if (!this.closed) this.session.sendOp(this.toOperation(command, direction, { mapId }))
  }

  /**
   * Feed a raw inbound op through the same pipeline as a live
   * `op-received` event — registry lookup, echo/protocol/project
   * filtering, apply-vs-revert routing. Used by the CollabSession to
   * hand over what is meant for the map on screen.
   */
  applyRemoteOperation(rawOp: unknown): void {
    if (this.closed) return
    this.applyInbound(rawOp)
  }

  /**
   * Detach from both engine + session. Idempotent. The peer
   * session itself is NOT closed — the controller can be replaced
   * mid-session (e.g. host migration in Phase 8) without
   * disrupting the data channel.
   */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.commandSub?.close()
    this.commandSub = null
    this.revertSub?.close()
    this.revertSub = null
    this.settledSub?.close()
    this.settledSub = null
    this.sessionSub?.close()
    this.sessionSub = null
  }

  /**
   * `origin` is attribution-only and deliberately separate from
   * `peerId`: the op is still sent (sequenced, echo-filtered and
   * watermark-deduped) as THIS peer's op — swapping `peerId` to the
   * assistant's id would fork the `(peerId, seq)` key those
   * mechanisms rely on. Omitted entirely when the local user
   * initiated the command, matching what pre-origin peers send.
   */
  private toOperation(
    command: Command,
    direction: CommandDirection,
    { origin, mapId = this.engine.currentMapId }: { origin?: string; mapId?: string | null },
    lift?: Command,
  ): Operation {
    const settled = this.settled
    this.settled = {}
    const op = {
      ...this.asHeard(command, direction),
      peerId: this.peerId,
      seq: this.localSeq++,
      ...(origin !== undefined ? { origin } : {}),
      ...(mapId ? { mapId } : {}),
      ...(Object.keys(settled).length > 0 ? { settled } : {}),
    }
    return this.stamp(op, lift)
  }

  /**
   * What the friend has to do. An undo of a tile edit names the edit; one that
   * is older than the friend's copy of the map says what the ground is now.
   */
  private asHeard(
    command: Command,
    direction: CommandDirection,
  ): Pick<Operation, 'kind' | 'payload' | 'direction' | 'edit'> {
    const { kind, payload } = command
    // A new size lies over old tiles by its name too, but does not need the friend to know it.
    if (command instanceof ResizeMapCommand) return { kind, payload, direction, edit: editNameOf(command) }
    if (!(command instanceof TileCommand)) return { kind, payload, direction }
    const edit = editNameOf(command)
    const map =
      this.engine.excalibur?.currentScene instanceof MapScene ? this.engine.excalibur.currentScene.mapResource : null
    if (direction === 'apply' || !map || tileHistoryOf(map.mapData).isShared(edit)) {
      return { kind, payload, direction, edit }
    }
    const ground = groundAfter(map, command)
    return ground
      ? { kind: ground.kind, payload: ground.payload, direction: 'apply', edit: editNameOf(ground) }
      : { kind, payload, direction, edit }
  }

  private applyInbound(rawOp: unknown): void {
    const op = rawOp as Partial<Operation> | null
    if (!op || typeof op.kind !== 'string') {
      // Malformed wire frame — log + drop. A real protocol violation
      // should be rare; PeerSession already validated the JSON shape
      // on receive.
      console.warn('SessionController: dropped inbound op with missing kind')
      return
    }
    if (op.peerId === this.peerId) {
      // Defence against a malformed peer echoing our own ops back.
      return
    }
    // Session-protocol messages (snapshot-request / -response, etc.)
    // ride the same op channel for transport convenience but are
    // NOT commands — route them around the command registry.
    if (isSessionProtocolOp(rawOp)) {
      this.onSessionProtocol?.(rawOp)
      return
    }
    // Project-level ops (`__project/*` — cast mutations) ride the same
    // channel but mutate the GameProjectResource, not a scene. The
    // engine-independent CollabSession layer applies them; skip here so
    // they don't hit the command registry (which would warn).
    if (isProjectOp(rawOp)) {
      return
    }
    if (op.mapId !== undefined && op.mapId !== this.engine.currentMapId) {
      // Only the open map has a scene to apply to — see `Operation.mapId`.
      console.warn(`SessionController: skipped ${op.kind} for map "${op.mapId}", which is not open here`)
      return
    }
    const decoded = decodeOperation(op as Operation, this.registry)
    if (!decoded) return
    this.engine.applyRemote(decoded)
  }
}
