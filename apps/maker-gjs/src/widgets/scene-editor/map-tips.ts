import { gettext as _ } from 'gettext'
import Gtk from '@girs/gtk-4.0'
import type { EditorTool, EntityDefinition } from '@pixelrpg/engine'
import {
  CoachMarks,
  type CoachStep,
  type CoachStore,
  forInput,
  type RightInspector,
  type SceneEditor,
} from '@pixelrpg/gjs'

import { FIRST_STEP_TASKS, isChest } from '../../services/first-steps.model.ts'
import type { OpenStep } from '../../services/first-steps.ts'
import { FIRST_STEPS_MARK, firstStepsHelp } from './first-steps-help.ts'

/** What of the map page the tips point at and ask about. */
export interface MapTipsHost {
  editor(): SceneEditor
  inspector(): RightInspector
  /** A run is on: the tips are about making the map. */
  isPlaying(): boolean
  tool(): EditorTool
  /** The one thing that is chosen on the map. */
  selectedId(): string | null
  /** The thing in the hand, ready to be put on the map. */
  armedObjectId(): string | null
  library(): readonly EntityDefinition[]
  /** Bring a thing to the middle of the map. */
  goTo(placementId: string): void
}

/** What of {@link CoachMarks} is used here. */
type Marks = Pick<CoachMarks, 'start' | 'stop' | 'dismiss' | 'hold' | 'point' | 'visibleId'>

/**
 * The tips on the map page: those of a new game, and "Show me" of the
 * first-steps card. Both share one set of marks, so there is never more than
 * one up. They wait while something lies over what they point at: the sheet of
 * a phone, a dialog, a run. A mark somebody asked for with "Show me" does not
 * come back after a dialog or a run; it is asked for again.
 */
export class MapTips {
  private _marks: Marks | null = null
  private _isUnderDialog = false

  constructor(
    private readonly _host: MapTipsHost,
    private readonly _makeMarks: (steps: readonly CoachStep[], store: CoachStore) => Marks = (steps, store) =>
      new CoachMarks(_host.editor(), steps, store, () => _host.editor().floatingPlay),
  ) {}

  /**
   * Show the first-run tips for a game that has just opened: tap the map,
   * pick a brush, press Play. One at a time, never blocking input; see
   * {@link CoachMarks}.
   */
  start(store: CoachStore): void {
    this._marksFor(store).start()
  }

  /** Id of the tip on screen, or `null` (Control status). */
  get visibleId(): string | null {
    return this._marks?.visibleId ?? null
  }

  /** Dismiss the tip on screen and show the next (`win.dismiss-coach-mark`). */
  dismiss(): void {
    this._marks?.dismiss()
  }

  /** The first-steps card as it should be now; `null` when there is nothing to do here. */
  setFirstStep(step: OpenStep | null): void {
    const editor = this._host.editor()
    const task = step && { ...step, task: _(FIRST_STEP_TASKS[step.id]) }
    if (editor.firstSteps.task?.number !== step?.number) this._dropFirstStepsMark()
    editor.setFirstStepsTask(task)
  }

  /** `win.first-steps`: the keyboard on the card. */
  focusFirstSteps(): void {
    const editor = this._host.editor()
    editor.collapseSheet()
    editor.firstSteps.focusButton()
  }

  /** "Show me": point at the next thing to press for `step`; pressed again, put it away. */
  helpWithStep(step: OpenStep, about: { signId: string | null; emptyChestId: string | null }, store: CoachStore): void {
    if (this.visibleId === FIRST_STEPS_MARK) {
      this._dropFirstStepsMark()
      return
    }
    const host = this._host
    const tool = host.tool()
    const library = host.library()
    const chests = new Set(library.filter(isChest).map(({ id }) => id))
    const help = firstStepsHelp(step.id, {
      editor: host.editor(),
      inspector: host.inspector(),
      tool,
      selectedId: host.selectedId(),
      signId: about.signId,
      emptyChestId: about.emptyChestId,
      holdsChest: tool === 'object' && chests.has(host.armedObjectId() ?? ''),
      hasChest: chests.size > 0,
    })
    if (!help) return
    if (help.lookAt) host.goTo(help.lookAt)
    this._marksFor(store).point(help.mark)
  }

  /** The tips point at things the sheet lies over. */
  sheetMoved(): void {
    this._hold()
  }

  /** A dialog lies over the map: a tip would lie on top of it. What "Show me" pointed at is asked for again. */
  setUnderDialog(isUnder: boolean): void {
    this._isUnderDialog = isUnder
    if (isUnder) this._dropFirstStepsMark()
    this._hold()
  }

  /** A run began or ended. */
  runChanged(): void {
    this._dropFirstStepsMark()
    this._hold()
  }

  private _hold(): void {
    this._marks?.hold(this._host.editor().sheetOpen || this._isUnderDialog || this._host.isPlaying())
  }

  private _dropFirstStepsMark(): void {
    if (this.visibleId === FIRST_STEPS_MARK) this._marks?.stop()
  }

  private _marksFor(store: CoachStore): Marks {
    this._marks ??= this._makeMarks(this._firstRunTips(), store)
    this._hold()
    return this._marks
  }

  private _firstRunTips(): CoachStep[] {
    const editor = this._host.editor()
    return [
      {
        id: 'paint',
        get text() {
          return forInput(editor, { mouse: _('Click the map to paint'), finger: _('Tap the map to paint') })
        },
        target: () => editor.canvasHolder,
        position: () => Gtk.PositionType.TOP,
        centre: true,
      },
      {
        id: 'brush',
        text: _('Pick your brush here'),
        target: () => editor.brushBadge,
        // On a phone above the bar: beside the badge are the tools.
        position: () => (editor.layout === 'phone' ? Gtk.PositionType.TOP : Gtk.PositionType.BOTTOM),
      },
      {
        id: 'play',
        text: _('Press Play to try your game'),
        target: () => editor.floatingPlay,
        // On a phone the tools are beside Play.
        position: () => (editor.layout === 'phone' ? Gtk.PositionType.TOP : Gtk.PositionType.LEFT),
      },
    ]
  }
}
