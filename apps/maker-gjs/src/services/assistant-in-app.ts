import {
  ASSISTANT_PEER_ID,
  type Command,
  type Engine,
  GAME_SYSTEMS_SET_KIND,
  type JoinedCommand,
  isCharacterEntity,
  isGameSystemOn,
  MAP_CREATE_CHUNK_KIND,
} from '@pixelrpg/engine'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _ } from 'gettext'

import { entriesChangedSince, recordsNow } from './built-entries.ts'
import { type BuiltStep, changedSince, editsOf, fitsGame, inverseOf, mapsOf, mapsWith } from './built-step.ts'
import type { CheckupLink } from './game-checkup.model.ts'
import { type AppDeed, doForFigure, type FigureOutcome } from './figure-door.ts'
import { type FigureToasts, reportFigureStep } from './figure-news.ts'
import type { StepOnMaps } from './one-step.ts'
import type { ProjectStore } from './project-store.ts'
import { type ChangedRecord, turned } from './step-records.ts'
import { mapsAfter, mapsChangedSince, mapTurned } from './step-maps.ts'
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
  engine(): Pick<Engine, 'currentMapId' | 'isStroking' | 'mayChangeProject' | 'pointAt'> | null
  /** Write the edits of the maps now. The map that could not be written, or `null`. */
  saveMaps(): string | null
  /** Open the map, or look at it if it is open. */
  openMap(mapId: string, ready: () => void): void
  /** Open the page of an entry. */
  openPage(link: CheckupLink): void
}

/** A call that was done here. The commands of its edits all lead to it. */
interface Built {
  readonly did: BuiltStep
  readonly edits: readonly JoinedCommand[]
  readonly step: StepOnMaps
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

    const comingOn = step.systems.filter((id) => !isGameSystemOn(resource.data, id))
    // While friends play it would count for nobody before the next run.
    const kinds = [
      ...(comingOn.length > 0 ? [GAME_SYSTEMS_SET_KIND] : []),
      ...(step.maps.length > 0 ? [MAP_CREATE_CHUNK_KIND] : []),
    ]
    if (kinds.some((kind) => this.host.engine()?.mayChangeProject(kind) === false)) return { problem: { kind: 'run' } }

    const edits = editsOf(step, (id) => store.mapNow(id))
    const records = recordsNow(step.records, store.data)
    let isWritten = true
    const bring = () => {
      isWritten = store.steps.bringMaps(step.maps, () => {
        for (const id of comingOn) store.setGameSystemEnabled(id, true)
        store.steps.put(records.filter(({ after }) => after))
      })
      if (!isWritten) return false
      for (const { mapId, sheets } of step.painted) store.mapSheets.attach(mapId, sheets.come)
      return true
    }
    const { answer: isDone, step: made } = store.steps.keep(() => {
      if (!(edits.length > 0 ? store.stepOnMaps(edits, ASSISTANT_PEER_ID, bring) : bring())) return false
      store.steps.takeMaps(step.maps)
      store.steps.put(records.filter(({ after }) => !after).toReversed())
      return true
    })
    if (!isDone) return { problem: { kind: isWritten ? 'busy' : 'unsaved' } }
    for (const { mapId, sheets } of step.painted) for (const id of sheets.go) store.mapSheets.takeOff(mapId, id)

    const built: Built = { did: step, edits, step: made, isUndo: step.isUndo === true }
    for (const { command } of edits) this.built.set(command, built)
    this.report(step, built)
    // The assistant looks at the files next. One that cannot be written has told the person.
    this.host.saveMaps()
    return { step: null }
  }

  /** What is no longer as `step` found it, by name. */
  private changed(step: BuiltStep): string[] {
    const { store } = this.host
    const { data } = store
    const maps = new Map(mapsOf(step).map((id) => [id, store.mapNow(id)]))
    const onMaps = changedSince(step, (id) => maps.get(id) ?? null, data?.entityLibrary)
    if (!data || step.records.length + step.maps.length === 0) return onMaps
    // What was painted there a moment ago is somebody's work, too.
    for (const { id, before } of step.maps) if (before) store.mapNow(id)
    const then = mapsWith(store.mapDatas(), step.places)
    const language = store.languages().default
    return [
      ...new Set([
        ...onMaps,
        ...mapsChangedSince(step.maps, data, then, { taken: store.maps.takenMapIds(), language }),
        ...entriesChangedSince(step.records, data, mapsAfter(then, step.maps), language),
      ]),
    ]
  }

  private report({ why, isUndo }: BuiltStep, built: Built): void {
    const short = why.length > LONGEST_WHY ? `${why.slice(0, LONGEST_WHY - 1)}…` : why
    const words = isUndo
      ? // Translators: %s is what the assistant had built, in its own words, as "a fence around the pond".
        _('An assistant took back: %s')
      : // Translators: %s is what the assistant built, in its own words, as "a fence around the pond".
        _('An assistant built: %s')
    const offer = { left: () => this.host.store.steps.isDone(built.step), undo: () => this.takeBack(built) }
    this.host.toasts.showBuilt(fillPlaceholders(words, short), offer, () => this.show(built))
  }

  /** What came since stays, and where that is the very same, or needs somebody new, so does all of this. */
  private takeBack({ did, step }: Built): void {
    const { store, toasts } = this.host
    if (!store.steps.isDone(step)) return
    const back = { ...did, ...inverseOf(did), records: did.records.map(turned), maps: did.maps.map(mapTurned) }
    const names = this.changed(back)
    if (names.length > 0) toasts.showToast(_('Some of it was changed or used since, so all of it stays.'))
    else if (!store.steps.takeBack(step)) toasts.showToast(_('That cannot be undone right now.'))
  }

  private show({ did, edits }: Built): void {
    const here = this.host.engine()?.currentMapId
    const seen = edits.filter(({ command }) => command.footprint?.())
    const edit = seen.find(({ mapId }) => mapId === here) ?? seen[0] ?? edits[0]
    if (edit) {
      this.host.openMap(edit.mapId, () => this.host.engine()?.pointAt(edit.command))
      return
    }
    const map = did.maps.find(({ after }) => after)
    if (map) {
      this.host.openMap(map.id, () => {})
      return
    }
    const page = did.records.flatMap((record) => pageOf(record) ?? [])[0]
    if (page) this.host.openPage(page)
  }
}

const PAGES = { items: 'win.edit-item', tasks: 'win.edit-task', routines: 'win.edit-routine' } as const

/** Where a person sees an entry; `null` for one that is gone, and for a flag, which has no page. */
function pageOf({ list, id, after }: ChangedRecord): CheckupLink | null {
  if (!after || list === 'flags') return null
  if (list !== 'entityLibrary') return { action: PAGES[list], target: id }
  return { action: isCharacterEntity(after) ? 'win.open-character' : 'win.open-object', target: id }
}
