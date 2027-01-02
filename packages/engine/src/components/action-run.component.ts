import { Component } from 'excalibur'
import type { ActionData } from '../types/data/ActionData.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import type { CameraFocusComponent } from './camera-focus.component.ts'

/** Why a run was started — the `by` of the `TRIGGER_FIRED` that began it, or `bag` for a row of the bag page. */
export type ActionRunCause = 'walk-onto' | 'walk-off' | 'action-button' | 'near' | 'auto' | 'defeated' | 'bag'

/**
 * Why a frame is on the stack. Runtime only, like the frame itself: it
 * is what `stop` and a skip read when they unwind, and what a spec
 * asserts the stack shape against.
 */
export type FrameKind = 'list' | 'branch' | 'repeat' | 'routine' | 'answer'

/** One list a run is walking: the steps and the index of the next one. */
export interface ActionFrame {
  actions: readonly ActionData[]
  cursor: number
  /** What put this frame here; absent reads as `'list'`. */
  kind?: FrameKind
  /** Turns left AFTER the current one; only a `repeat` frame carries it. */
  repeatLeft?: number
  /** The routine this frame walks; only a `routine` frame carries it. The recursion guard reads it. */
  routineId?: string
}

/** What answers the questions of a scene nobody is there for: its way out, or without one the first answer. */
export type SceneChoice = 'cancel' | 'first'

/** Why the current step has not finished yet. */
export type ActionPending = { kind: 'timer'; remainingMs: number } | { kind: 'ack'; token: string }

/**
 * A list in flight, attached to the entity whose trigger fired. Runtime
 * only — never serialised, never on the wire (it runs where the run
 * is led, and the others hear what it says and does). `EventActionSystem` is the only writer.
 *
 * `frames` is a stack so a step can enter a sub-list and come back;
 * exactly one step is live across the whole stack, hence `pending` lives
 * on the run. See `docs/concepts/action-sequencer.md`.
 */
export class ActionRunComponent extends Component {
  static readonly isUnderway = true

  public pending: ActionPending | null = null

  /**
   * Steps this run has executed, across every tick and every frame. The
   * fence `MAX_STEPS_PER_RUN` is measured against it — a `repeat` of
   * `repeat`s ends with a log naming the thing rather than a tick that
   * never returns.
   */
  public steps = 0

  /** Whose turn it is while this run holds the game up; `null` = nobody set it off, so anybody reads on. */
  public turn: string | null

  /**
   * Somebody asked to skip this run: what is only to see, hear or wait for
   * is passed over until the run ends or a question comes up. Set by `SKIP_REQUESTED`, on a blocking run only.
   */
  public skipping = false

  /** It is brought to its end without anybody there, and its questions are answered by this. Set by `SCENE_END_REQUESTED`. */
  public endsBy: SceneChoice | null = null

  /**
   * The last camera look a skip passed over. The camera only goes there if
   * the skip stops while the scene goes on; at the end it is the hero's again.
   */
  public unseenLook: CameraFocusComponent | null = null

  /** Whether it has said or asked something, seen or skipped: only then was it a talk. */
  public hasSpoken = false

  /** Who says a text that names nobody: whoever the list belongs to. Absent = its box has no name. */
  public speaker?: LocalizedText

  /** The last name a text gave, for a question, which has none of its own. */
  public asker?: LocalizedText

  /** How long this run has been going on; what the Skip control's delay is measured by. */
  public elapsedMs = 0

  /**
   * Whether a skip would still save the player time beyond the page of text
   * on screen, which one press closes anyway. Worked out when a step begins
   * to wait, so nothing has to read the lists per frame.
   */
  public worthSkipping = false

  /** What this run already logged about steps it skipped, so a loop around one says it once. */
  public readonly skipped = new Set<string>()

  constructor(
    public frames: ActionFrame[],
    public blocking: boolean,
    public by: ActionRunCause,
    /** The player whose trigger started the run: whose bag and gold its steps change. */
    public playerId: string,
    /**
     * The project's routines as they were when the run began. The whole
     * run reads these, so an edit arriving in between (a collaborator's,
     * or the author's own) changes the next run and never this one.
     */
    public readonly routines: readonly RoutineDefinition[] = [],
  ) {
    super()
    this.turn = playerId
  }
}
