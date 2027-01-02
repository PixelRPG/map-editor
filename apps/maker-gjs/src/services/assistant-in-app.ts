import { ASSISTANT_PEER_ID, type Command, type Engine, type JoinedCommand } from '@pixelrpg/engine'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _ } from 'gettext'

import { type BuiltOnMaps, type BuiltStep, changedSince, editsOf, fitsGame, inverseOf, mapsOf } from './built-step.ts'
import { type AppDeed, doForFigure, type FigureOutcome } from './figure-door.ts'
import { type FigureToasts, reportFigureStep } from './figure-news.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** Somebody reads it beside two buttons. */
const LONGEST_WHY = 60

export interface AssistantToasts extends FigureToasts {
  /** What an assistant built: one message, the newest. `show` goes there. */
  showBuilt(words: string, offer: UndoOffer, show: () => void): void
}

export interface AssistantInAppHost {
  readonly store: ProjectStore
  readonly toasts: AssistantToasts
  engine(): Pick<Engine, 'currentMapId' | 'isStroking' | 'pointAt'> | null
  /** Write the edits of the maps now. The map that could not be written, or `null`. */
  saveMaps(): string | null
  /** Open the map, or look at it if it is open. */
  openMap(mapId: string, ready: () => void): void
}

/** A call that was done here. The commands of its edits all lead to it. */
interface Built {
  readonly did: BuiltOnMaps
  readonly edits: readonly JoinedCommand[]
  readonly isUndo: boolean
}

/**
 * What an assistant asks the open app for is done here, where the game is, as a
 * step of the person: with a message, and with the Undo of the map.
 */
export class AssistantInApp {
  private readonly built = new WeakMap<Command, Built>()

  constructor(private readonly host: AssistantInAppHost) {}

  async do(deed: AppDeed): Promise<FigureOutcome> {
    if (deed.do === 'save') return this.save()
    if (deed.do === 'build') return this.build(deed.step)
    const { store, toasts } = this.host
    const outcome = await doForFigure(store, deed)
    if ('step' in outcome && outcome.step) reportFigureStep(store, toasts, outcome.step)
    return outcome
  }

  /** What an undo or redo by hand did to a step of the assistant, in words; `null` for a step of somebody else. */
  wordsOfStep(command: Command, direction: 'undo' | 'redo'): string | null {
    const built = this.built.get(command)
    if (!built) return null
    return (direction === 'undo') === built.isUndo
      ? _('There again: what the assistant built')
      : _('Taken back: what the assistant built')
  }

  /** So that an assistant reads the game as it is. A stroke goes on and words that are being typed stay where they are. */
  private save(): FigureOutcome {
    const { store, saveMaps } = this.host
    if (this.host.engine()?.isStroking()) return { problem: { kind: 'busy' } }
    const map = saveMaps()
    store.saveAgain()
    return map !== null || store.unsaved ? { problem: { kind: 'unsaved' } } : { step: null }
  }

  /** All of it or nothing. In one go from the first look to the last edit, so nobody gets in between. */
  private build(step: BuiltStep): FigureOutcome {
    const { store } = this.host
    const { resource } = store
    if (!resource?.data) return { problem: { kind: 'closed' } }
    if (!fitsGame(step, resource)) return { problem: { kind: 'size' } }
    if (this.host.engine()?.isStroking()) return { problem: { kind: 'busy' } }
    const names = this.changed(step)
    if (names.length > 0) return { problem: { kind: 'changed', names } }

    const edits = editsOf(step, (id) => store.mapNow(id))
    const attach = () => {
      for (const { mapId, sheets } of step.painted) store.mapSheets.attach(mapId, sheets.come)
    }
    const done = store.stepOnMaps(edits, ASSISTANT_PEER_ID, attach)
    if (typeof done === 'string') return { problem: { kind: done } }
    for (const { mapId, sheets } of step.painted) for (const id of sheets.go) store.mapSheets.takeOff(mapId, id)

    const built: Built = { did: step, edits, isUndo: step.isUndo === true }
    for (const { command } of edits) this.built.set(command, built)
    this.report(step, built)
    // The assistant looks at the files next. One that cannot be written has told the person.
    this.host.saveMaps()
    return { step: null }
  }

  private changed(step: BuiltOnMaps): string[] {
    const { store } = this.host
    const maps = new Map(mapsOf(step).map((id) => [id, store.mapNow(id)]))
    return changedSince(step, (id) => maps.get(id) ?? null, store.data?.entityLibrary)
  }

  private report({ why, isUndo }: BuiltStep, built: Built): void {
    const short = why.length > LONGEST_WHY ? `${why.slice(0, LONGEST_WHY - 1)}…` : why
    const words = isUndo
      ? // Translators: %s is what the assistant had built, in its own words, as "a fence around the pond".
        _('An assistant took back: %s')
      : // Translators: %s is what the assistant built, in its own words, as "a fence around the pond".
        _('An assistant built: %s')
    const offer = { left: () => this.stepOf(built) !== null, undo: () => this.takeBack(built) }
    this.host.toasts.showBuilt(fillPlaceholders(words, short), offer, () => this.show(built))
  }

  /** The command that stands for all of it now, see `EditHistories.bringUp`; `null` once it was undone. */
  private stepOf({ edits }: Built): Command | null {
    return edits.find(({ command }) => this.host.store.isStepDone(command))?.command ?? null
  }

  /** What came since stays, and where that is the very same, so does this. */
  private takeBack(built: Built): void {
    const { store, toasts } = this.host
    const step = this.stepOf(built)
    if (!step) return
    if (this.changed(inverseOf(built.did)).length > 0) toasts.showToast(_('The same was changed since, so it stays.'))
    else if (!store.takeStepBack(step)) toasts.showToast(_('That cannot be undone right now.'))
  }

  private show({ edits }: Built): void {
    const here = this.host.engine()?.currentMapId
    const seen = edits.filter(({ command }) => command.footprint?.())
    const edit = seen.find(({ mapId }) => mapId === here) ?? seen[0] ?? edits[0]
    this.host.openMap(edit.mapId, () => this.host.engine()?.pointAt(edit.command))
  }
}
