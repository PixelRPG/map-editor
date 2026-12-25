import { gettext as _ } from 'gettext'
import Gtk from '@girs/gtk-4.0'
import type { EditorTool } from '@pixelrpg/engine'
import { type CoachStep, forInput, type RightInspector, type SceneEditor } from '@pixelrpg/gjs'

import type { FirstStepId } from '../../services/first-steps.model.ts'

/** What "Show me" looks at to find the next thing to press. */
export interface HelpStage {
  editor: SceneEditor
  inspector: RightInspector
  tool: EditorTool
  selectedId: string | null
  signId: string | null
  /** The person's chest that has nothing in it yet. */
  emptyChestId: string | null
  /** A chest is in the hand, ready to be put on the map. */
  holdsChest: boolean
  /** The Things list has a chest. */
  hasChest: boolean
}

export interface FirstStepsHelp {
  mark: CoachStep
  /** The thing to bring to the middle of the map, where the mark points. */
  lookAt?: string
}

export const FIRST_STEPS_MARK = 'first-steps'

function mark(text: string, target: Gtk.Widget, position: Gtk.PositionType, centre = false): CoachStep {
  return { id: FIRST_STEPS_MARK, text, target: () => target, position: () => position, centre }
}

/** Beside a control: over the bar on a phone, under the pill on wide. */
function atControl(stage: HelpStage, text: string, target: Gtk.Widget): FirstStepsHelp {
  const phone = stage.editor.layout === 'phone'
  return { mark: mark(text, target, phone ? Gtk.PositionType.TOP : Gtk.PositionType.BOTTOM) }
}

function onMap(stage: HelpStage, text: string, lookAt?: string): FirstStepsHelp {
  return { mark: mark(text, stage.editor.canvasHolder, Gtk.PositionType.BOTTOM, true), lookAt }
}

function atTool(stage: HelpStage, tool: EditorTool, text: string): FirstStepsHelp {
  const { toolGroup, brushBadge } = stage.editor
  return atControl(stage, text, toolGroup.get_mapped() ? toolGroup.toggleFor(tool) : brushBadge)
}

/** The way to a thing's settings, one press at a time: Select, the thing, its page. */
function changeThing(stage: HelpStage, thingId: string, tapIt: string, change: string): FirstStepsHelp {
  const { editor, inspector, selectedId } = stage
  if (selectedId !== thingId) {
    return stage.tool === 'select' ? onMap(stage, tapIt, thingId) : atTool(stage, 'select', _('Choose Select here'))
  }
  if (editor.layout === 'phone') return atControl(stage, change, editor.editButton)
  if (inspector.get_mapped()) {
    return inspector.visiblePage === 'selected'
      ? { mark: mark(change, inspector, Gtk.PositionType.LEFT) }
      : { mark: mark(_('Choose Selected here'), inspector.selectedTab, Gtk.PositionType.BOTTOM) }
  }
  return atControl(stage, change, editor.inspectorToggle)
}

function helpWithChest(stage: HelpStage): FirstStepsHelp {
  const { editor, emptyChestId } = stage
  if (emptyChestId) {
    const words = forInput(editor, { mouse: _('Click your chest'), finger: _('Tap your chest') })
    return changeThing(stage, emptyChestId, words, _('Put something in the chest here'))
  }
  if (stage.holdsChest) {
    const words = {
      mouse: _('Click the map where the chest should stand'),
      finger: _('Tap the map where the chest should stand'),
    }
    return onMap(stage, forInput(editor, words))
  }
  if (stage.hasChest) return atControl(stage, _('Open this and choose the chest under Things'), editor.brushBadge)
  return { mark: mark(_('Go back, then make a chest in the Library'), editor.backButton, Gtk.PositionType.BOTTOM) }
}

/** Where to point for `step` as things are now. It only points; the person does it. */
export function firstStepsHelp(step: FirstStepId, stage: HelpStage): FirstStepsHelp | null {
  const words = (mouse: string, finger: string) => forInput(stage.editor, { mouse, finger })
  const play = (text: string) => ({ mark: mark(text, stage.editor.floatingPlay, Gtk.PositionType.TOP) })
  switch (step) {
    case 'read-sign':
      return play(_('Start here, then walk up to the sign'))
    case 'own-text':
      return stage.signId
        ? changeThing(stage, stage.signId, words(_('Click the sign'), _('Tap the sign')), _('Change the words here'))
        : null
    case 'paint':
      return stage.tool === 'pencil' || stage.tool === 'fill'
        ? onMap(stage, words(_('Click the map to paint'), _('Tap the map to paint')))
        : atTool(stage, 'pencil', _('Choose Paint here'))
    case 'chest':
      return helpWithChest(stage)
    case 'open-chest':
      return play(_('Start here, then walk up to your chest'))
  }
}
