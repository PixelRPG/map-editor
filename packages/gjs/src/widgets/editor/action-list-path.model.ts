import {
  type ActionData,
  type ComponentData,
  type LocalizedText,
  type MoveStep,
  type Named,
  nameText,
  type TextLanguages,
} from '@pixelrpg/engine'
import type { DoorFacing } from './door-target.model.ts'

/**
 * GTK-free half of the nested action lists: where a sub-list sits inside
 * one `actions` component, and the session every editor of that
 * component shares while some of its bodies are open as pages.
 *
 * A body is addressed by the chain of blocks leading to it, never by an
 * array index: ids are unique per component and survive a reorder, a
 * remote edit and the copy a host makes when it re-sends the data.
 */

/** One step into a block: the block's action id, and which of its lists. */
export interface PathStep {
  readonly action: string
  /**
   * `then` / `otherwise` of an `if`, `actions` of a `repeat`, an answer's id of
   * an `ask`, or {@link STEPS_BODY} of a `move-route`, which ends a path.
   */
  readonly body: string
}

/** The body of a `move-route`: its steps, which are no action list. */
export const STEPS_BODY = 'steps'

/** The steps from the component's own list to a sub-list; `[]` is the component's own. */
export type ActionPath = readonly PathStep[]

/** What a list at some path may hold, as far as the "Add action" chooser cares. */
export interface ListPlace {
  /** The list's level: the component's own is 0, a body inside a block is 1. */
  readonly depth: number
  /** False inside an answer and in an item's use: those lists may not ask anything. */
  readonly questions: boolean
}

/** A path that still leads somewhere: the list itself and its place. */
export interface ResolvedList {
  readonly list: ActionData[]
  readonly place: ListPlace
}

/** The list `body` names inside `action`, or `undefined` when it has none of that name. */
export function bodyList(action: ActionData, body: string): ActionData[] | undefined {
  switch (action.type) {
    case 'if':
      if (body === 'then') return action.then
      return body === 'otherwise' ? action.otherwise : undefined
    case 'repeat':
      return body === 'actions' ? action.actions : undefined
    case 'ask':
      return action.options.find((option) => option.id === body)?.actions
    default:
      return undefined
  }
}

/**
 * Walk `path` from `root`. `undefined` once a step no longer resolves —
 * the block was removed, its `otherwise` dropped, the answer deleted.
 * The arrays returned are the ones inside `root`, so an edit made through
 * them is an edit of `root`.
 */
export function resolveList(root: ActionData[], path: ActionPath, rootQuestions = true): ResolvedList | undefined {
  let list = root
  let questions = rootQuestions
  for (const step of path) {
    const action = list.find((a) => a.id === step.action)
    const next = action ? bodyList(action, step.body) : undefined
    if (!action || !next) return undefined
    // An answer's list runs while the question box is up: no second question.
    if (action.type === 'ask') questions = false
    list = next
  }
  return { list, place: { depth: path.length, questions } }
}

/**
 * Who speaks in a text that is new in the list at `path`: whoever does in the
 * texts beside it, else in those around the block it is in.
 */
export function speakerAt(root: ActionData[], path: ActionPath): LocalizedText | undefined {
  for (let length = path.length; length >= 0; length--) {
    const list = resolveList(root, path.slice(0, length))?.list ?? []
    const inner = path[length]
    const at = inner ? list.findIndex(({ id }) => id === inner.action) : list.length
    // What is said before the block comes nearer to it than what is said after it.
    for (const action of [...list.slice(0, at).reverse(), ...list.slice(at)]) {
      if (action.type === 'show-text' && action.speaker) return action.speaker
    }
  }
  return undefined
}

/** The steps of the walk `path` leads to, or `undefined` when it leads to none. */
export function resolveSteps(root: ActionData[], path: ActionPath, rootQuestions = true): MoveStep[] | undefined {
  const last = path[path.length - 1]
  if (last?.body !== STEPS_BODY) return undefined
  const parent = resolveList(root, path.slice(0, -1), rootQuestions)
  const action = parent?.list.find((a) => a.id === last.action)
  return action?.type === 'move-route' ? action.steps : undefined
}

/** One action of a component: the list it is in, and which one it is there. */
export interface ActionPlace {
  readonly path: ActionPath
  readonly action: string
}

/** What asked for a tap on a map: an action, or `null` for the thing itself, whose "Goes to" is no action. */
export type AskingPlace = ActionPlace | null

/** What somebody showed on a map: where the hero arrives, where the camera looks, or the way of a walk. */
export type MapAnswer =
  | {
      readonly kind: 'arrival'
      readonly mapId: string
      readonly tile: { readonly x: number; readonly y: number }
      /** For a door that says nothing itself. */
      readonly facing?: DoorFacing
    }
  | { readonly kind: 'look'; readonly tile: { readonly x: number; readonly y: number } }
  | { readonly kind: 'way'; readonly steps: readonly MoveStep[] }

/**
 * `root` with `answer` in the action at `place`, everything else as it was (the
 * facing of a teleport is an answer to a question nobody asked again). `null`
 * when the action that asked is not there any more.
 */
export function withMapAnswer(root: readonly ActionData[], place: ActionPlace, answer: MapAnswer): ActionData[] | null {
  const next = JSON.parse(JSON.stringify(root)) as ActionData[]
  const action = resolveList(next, place.path)?.list.find(({ id }) => id === place.action)
  if (answer.kind === 'arrival' && action?.type === 'teleport') {
    Object.assign(action, { targetMapId: answer.mapId, targetTileX: answer.tile.x, targetTileY: answer.tile.y })
  } else if (answer.kind === 'look' && action?.type === 'camera-look-at' && action.target === 'tile') {
    Object.assign(action, { tileX: answer.tile.x, tileY: answer.tile.y })
  } else if (answer.kind === 'way' && action?.type === 'move-route') {
    action.steps = answer.steps.map((step) => ({ ...step }))
  } else {
    return null
  }
  return next
}

/** `path` one step further, into `body` of the block `action`. */
export function childPath(path: ActionPath, action: string, body: string): ActionPath {
  return [...path, { action, body }]
}

/**
 * `next` in the arrays of `held`: a list that is in both stays the same array,
 * and an action nobody changed the same object. So a card whose action is as it
 * was can stay on screen, with whoever is typing in it.
 */
export function adoptList(held: ActionData[], next: readonly ActionData[]): ActionData[] {
  const merged = next.map((action) => {
    const before = held.find(({ id }) => id === action.id)
    if (!before) return action
    return JSON.stringify(before) === JSON.stringify(action) ? before : adoptBodies(before, action)
  })
  held.splice(0, held.length, ...merged)
  return held
}

function adoptBodies(held: ActionData, next: ActionData): ActionData {
  const adopt = (body: string, list: ActionData[]) => {
    const before = bodyList(held, body)
    return before ? adoptList(before, list) : list
  }
  switch (next.type) {
    case 'if':
      return {
        ...next,
        // biome-ignore lint/suspicious/noThenProperty: `then` is the name of the branch in the file format.
        then: adopt('then', next.then),
        ...(next.otherwise ? { otherwise: adopt('otherwise', next.otherwise) } : {}),
      }
    case 'repeat':
      return { ...next, actions: adopt('actions', next.actions) }
    case 'ask':
      return {
        ...next,
        options: next.options.map((option) => ({ ...option, actions: adopt(option.id, option.actions) })),
      }
    default:
      return next
  }
}

/** Something that shows part of a session and redraws when another member changed it. */
export interface ActionListMember {
  /** `isWhole`: more than actions of the list changed, so every card is drawn again. */
  refresh(isWhole: boolean): void
  /** A field was edited in another member: what a row says of the list behind it may be old. */
  fieldChanged?(): void
  /** The action `id` came into another list: whoever shows that list brings it into sight. */
  arrived?(id: string): void
}

/**
 * One `actions` component while it is being edited — by the inline list
 * and by every page opened from it. The session holds the ONE value; a
 * page edits the sub-list at its path inside it, and every change hands
 * the host the whole component again. Nesting therefore changes the
 * value's shape, never the contract: one `data-changed`, one
 * last-writer-wins value per component, exactly as before pages existed.
 */
export class ActionListSession {
  /** The name of the thing that "This thing" means here; empty where that is not known. */
  thingName = ''
  /** Takes the talk that the `if` with this id asks for out of what the thing says; `false` where it is none. */
  takeOutTalk: (id: string) => boolean = () => false
  /** Who says the thing's own words, where it has some. */
  thingSpeaker: LocalizedText | undefined
  /** A person says the words that name nobody; `null` for a thing, a routine and an item. */
  person: Named | null = null
  /** What the component holds beside its list: fields of a newer app. */
  others: Readonly<Record<string, unknown>> = {}
  private readonly _root: ActionData[] = []
  private readonly _members = new Set<ActionListMember>()

  /**
   * `questions`: whether the component's own list may ask (an item's use
   * may not). `onChange` gets the whole component after every edit.
   */
  constructor(
    readonly questions: boolean,
    private readonly _onChange: (value: ComponentData) => void,
  ) {}

  /** The component's own list. */
  get root(): ActionData[] {
    return this._root
  }

  /** The whole component as the host stores it. */
  value(): ComponentData {
    return { ...this.others, type: 'actions', actions: this._root } as ComponentData
  }

  /** The list at `path` and its place, or `undefined` when the path no longer leads anywhere. */
  resolve(path: ActionPath): ResolvedList | undefined {
    return resolveList(this._root, path, this.questions)
  }

  /** The steps of the walk at `path`, or `undefined` when there is none there. */
  resolveSteps(path: ActionPath): MoveStep[] | undefined {
    return resolveSteps(this._root, path, this.questions)
  }

  /** Who speaks in a new text at `path`. */
  speakerAt(path: ActionPath): LocalizedText | undefined {
    return speakerAt(this._root, path) ?? this.thingSpeaker
  }

  /** Whom the game names over a text without a speaker (`ownSpeaker` in the engine). */
  ownSpeaker(languages: TextLanguages): LocalizedText | undefined {
    return this.thingSpeaker ?? (this.person ? nameText(this.person, languages) : undefined)
  }

  /** Whether a page at `path` still has something to show. */
  isLive(path: ActionPath): boolean {
    return this.resolve(path) !== undefined || this.resolveSteps(path) !== undefined
  }

  /**
   * Take a value the host sent. False (and nothing redrawn) when it is
   * the value already held — the echo of this session's own edit, which
   * must not rebuild the row the person is typing in.
   */
  replace(actions: ActionData[]): boolean {
    if (JSON.stringify(actions) === JSON.stringify(this._root)) return false
    adoptList(this._root, JSON.parse(JSON.stringify(actions)) as ActionData[])
    for (const member of [...this._members]) member.refresh(false)
    return true
  }

  /** Every member draws again — the project's options changed under all of them. */
  refreshAll(): void {
    for (const member of [...this._members]) member.refresh(true)
  }

  /** Bring the action `id` into sight, wherever its list is shown. */
  announceArrival(id: string): void {
    for (const member of [...this._members]) member.arrived?.(id)
  }

  join(member: ActionListMember): void {
    this._members.add(member)
  }

  leave(member: ActionListMember): void {
    this._members.delete(member)
  }

  /**
   * `origin` edited the value in place. The host hears about it once;
   * after a `structural` edit (an action added, moved or removed) the
   * other members redraw too, because their counts and titles changed.
   * After an edit of a field they only say again what they quote of it.
   */
  changed(origin: ActionListMember, structural: boolean): void {
    for (const member of [...this._members]) {
      if (member === origin) continue
      if (structural) member.refresh(true)
      else member.fieldChanged?.()
    }
    this._onChange(this.value())
  }
}
