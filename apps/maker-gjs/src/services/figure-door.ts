import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { base64ToBytes, bytesToBase64, type CharacterAnimation, isPlainFilename, sameJsonValue } from '@pixelrpg/engine'

import {
  addToFigure,
  type FigurePictures,
  type FigureProblem,
  type FigureStore,
  type KeptStep,
  takeFromFigure,
} from './figure-pictures.ts'
import {
  isPointsStep,
  type NamedPoints,
  type PointsStep,
  readNamedPoints,
  setFigurePoints,
  takePointsBack,
} from './figure-points-step.ts'
import { type BuiltStep, readBuiltStep } from './built-step.ts'
import { openNameOf } from './game-holds.ts'
import type { MovesStore } from './moves-in-game.ts'
import {
  giveSteps,
  hasDrawnSteps,
  isAsLeft,
  isStepsStep,
  readStepsStep,
  type StepsStep,
  takeStepsBack,
} from './steps-step.ts'

/**
 * How an assistant works on a game while it is open in the app: the app has the
 * game in memory, so it does it itself, and the person sees it at once.
 *
 * This is no way to drive the app. Who calls can add pictures to a figure of the
 * game that is open, say where its hand and its head are, draw steps for a picture
 * nobody else drew any for, and take back what was done so; no picture that was
 * there before can be changed. And it can paint on the maps of that game and put
 * there, change, move and take away what stands on them (`built-step.ts`), which
 * the person undoes as a step of their own. With that it can make and change people, things,
 * items, tasks, flags and lists (`built-entries.ts`), and switch on the part of the game they
 * need. It can take out only what it brought itself. Nothing else of the game or of the app is in
 * reach, and nothing at all while the person has paused the assistant. Whoever is on
 * the session bus can call: the programs of this person on this computer, which could
 * write the files of the game as well. So it is there without `PIXELRPG_CONTROL`.
 */

/** What was done for an assistant, and how to take it back. */
export type AssistantStep = KeptStep | PointsStep | StepsStep

/** What an assistant can ask for. */
export type FigureDeed =
  | { readonly do: 'add'; readonly pictures: FigurePictures }
  | { readonly do: 'points'; readonly spriteSetId: string; readonly points: NamedPoints }
  | ({ readonly do: 'steps' } & StepsStep)
  | { readonly do: 'take-back'; readonly step: AssistantStep }

/** What only the app itself can do: write what the person did, so that it can be read, and build on the maps. */
export type AppDeed = FigureDeed | { readonly do: 'save' } | { readonly do: 'build'; readonly step: BuiltStep }

/** Why the app did not do one of those. `names`: what somebody changed meanwhile. */
type AppProblem =
  | { readonly kind: 'busy' | 'run' | 'unsaved' }
  | { readonly kind: 'changed'; readonly names: readonly string[] }

/** What became of it. `step`: how to take back what was done; `null` where there is nothing the caller has to keep for that. */
export type FigureOutcome =
  | { readonly step: AssistantStep | null }
  | { readonly problem: AppProblem }
  /** `earlier`: this app did not do the step, so nobody here can tell whether it is one. */
  | { readonly problem: FigureProblem | { readonly kind: 'closed' | 'paused' | 'earlier' } }

/** Does it to the game somebody has in memory: the app, or the assistant for a game nobody has open. */
export async function doForFigure(store: FigureStore & MovesStore, deed: FigureDeed): Promise<FigureOutcome> {
  if (deed.do === 'take-back') {
    const { step } = deed
    const problem = isStepsStep(step)
      ? takeStepsBack(store, step)
      : isPointsStep(step)
        ? takePointsBack(store, step)
        : takeFromFigure(store, step)
    return problem ? { problem } : { step: null }
  }
  const step =
    deed.do === 'steps'
      ? giveSteps(store, deed)
      : deed.do === 'points'
        ? setFigurePoints(store, deed.spriteSetId, deed.points)
        : await addToFigure(store, deed.pictures)
  return 'kind' in step ? { problem: step } : { step }
}

const PATH = '/org/pixelrpg/maker/Figures'
const INTERFACE = 'org.pixelrpg.maker.Figures'
const XML = `<node><interface name="${INTERFACE}"><method name="Do">
  <arg type="s" name="deed" direction="in"/><arg type="s" name="outcome" direction="out"/>
</method></interface></node>`

/** Reading, writing and drawing a sheet anew takes a moment. */
const LIMIT_MS = 20_000

/** What the door needs of the app. */
export interface FigureDoorHost {
  /** The path of the open game. */
  projectPath(): string | null
  isAssistantPaused(): boolean
  do(deed: AppDeed): Promise<FigureOutcome>
}

/** The side of the app. */
export class FigureDoor {
  private exported: Gio.DBusExportedObject | null = null
  /** What came through the door. Nothing else goes out through it, whatever a caller says it had added. */
  private readonly done: { readonly path: string; readonly step: AssistantStep }[] = []

  constructor(private readonly host: FigureDoorHost) {}

  open(bus: Gio.DBusConnection): void {
    if (this.exported) return
    this.exported = Gio.DBusExportedObject.wrapJSObject(XML, this)
    this.exported.export(bus, PATH)
  }

  close(): void {
    this.exported?.unexport()
    this.exported = null
  }

  /** The method on the bus. The name it was called by says which game is meant. */
  DoAsync([text]: [string], invocation: Gio.DBusMethodInvocation): void {
    const answer = (outcome: FigureOutcome) =>
      invocation.return_value(new GLib.Variant('(s)', [JSON.stringify(outcome)]))
    this.answer(text, invocation.get_message().get_destination()).then(answer, (error: unknown) => {
      console.warn('[FigureDoor] An assistant asked for what cannot be done:', error)
      answer({ problem: { kind: 'not-stored' } })
    })
  }

  /** `name`: the one of the game that is meant. */
  async answer(text: string, name: string | null): Promise<FigureOutcome> {
    const path = this.host.projectPath()
    if (!path || openNameOf(path) !== name) return { problem: { kind: 'closed' } }
    if (this.host.isAssistantPaused()) return { problem: { kind: 'paused' } }
    const deed = readAppDeed(text)
    if (!deed) return { problem: { kind: 'size' } }
    if (deed.do === 'take-back' && !this.done.some((one) => isSame(one, { path, step: deed.step }))) {
      return { problem: { kind: 'earlier' } }
    }
    if (deed.do === 'steps' && !this.mayReplace(path, deed)) return { problem: { kind: 'earlier' } }
    const outcome = await this.host.do(deed)
    if ('step' in outcome && outcome.step) this.done.push({ path, step: outcome.step })
    return outcome
  }

  /** Steps that are there are those of a person, except the ones that came through this door and were left alone since. */
  private mayReplace(path: string, { place, moves }: StepsStep): boolean {
    const isOurs = ({ path: where, step }: { readonly path: string; readonly step: AssistantStep }) =>
      where === path && isStepsStep(step) && isAsLeft(step, place, moves.before)
    return !hasDrawnSteps(moves.before) || this.done.some(isOurs)
  }
}

/** The side of the assistant: `null` when no app has this game open, or it is too old to have the door. */
export async function askOpenApp(projectPath: string, deed: AppDeed): Promise<FigureOutcome | null> {
  const name = openNameOf(projectPath)
  if (!name) return null
  const { promise, resolve } = Promise.withResolvers<FigureOutcome | null>()
  const [input, output] = [new GLib.Variant('(s)', [writtenDeed(deed)]), new GLib.VariantType('(s)')]
  const bus = Gio.bus_get_sync(Gio.BusType.SESSION, null)
  const { NO_AUTO_START } = Gio.DBusCallFlags
  bus.call(name, PATH, INTERFACE, 'Do', input, output, NO_AUTO_START, LIMIT_MS, null, (_bus, result) => {
    try {
      const [text] = bus.call_finish(result).deepUnpack() as [string]
      resolve(JSON.parse(text) as FigureOutcome)
    } catch (error) {
      // Nobody has the name: the game is not open.
      const { SERVICE_UNKNOWN, NAME_HAS_NO_OWNER } = Gio.DBusError
      const isNobody =
        error instanceof GLib.Error &&
        [SERVICE_UNKNOWN, NAME_HAS_NO_OWNER].some((code) => error.matches(Gio.DBusError, code))
      if (!isNobody) console.warn('[askOpenApp] The maker did not answer:', error)
      resolve(null)
    }
  })
  return promise
}

/** As both are once they went over the bus. */
const isSame = (one: object, other: object) => sameJsonValue(JSON.parse(JSON.stringify(one)), other)

export function writtenDeed(deed: AppDeed): string {
  if (deed.do !== 'add') return JSON.stringify(deed)
  const pictures = deed.pictures.pictures.map(({ id, png }) => ({ id, png: bytesToBase64(png) }))
  return JSON.stringify({ do: deed.do, pictures: { ...deed.pictures, pictures } })
}

/** What came over the bus, `null` for what is no deed. */
function readAppDeed(text: string): AppDeed | null {
  const deed = parsed(text)
  if (deed?.do === 'save') return { do: 'save' }
  if (deed?.do !== 'build') return readDeed(text)
  const step = readBuiltStep(deed.step)
  return step && { do: 'build', step }
}

/** `null` for what is no deed for a figure or a picture. Whether its pictures fit the figure is looked at when it is done. */
export function readDeed(text: string): FigureDeed | null {
  const deed = parsed(text)
  if (deed?.do === 'add' && isRecord(deed.pictures)) {
    const { spriteSetId, animations, pictures } = deed.pictures
    if (!isId(spriteSetId) || !isAnimations(animations) || !Array.isArray(pictures)) return null
    if (!pictures.every((one) => isRecord(one) && isNumber(one.id) && typeof one.png === 'string')) return null
    const read = (pictures as { id: number; png: string }[]).map(({ id, png }) => ({ id, png: base64ToBytes(png) }))
    return { do: 'add', pictures: { spriteSetId, animations, pictures: read } }
  }
  if (deed?.do === 'points') {
    const points = readNamedPoints(deed.points)
    return isId(deed.spriteSetId) && points ? { do: 'points', spriteSetId: deed.spriteSetId, points } : null
  }
  if (deed?.do === 'steps') {
    const step = readStepsStep(deed)
    return step && { do: 'steps', ...step }
  }
  if (deed?.do === 'take-back' && isRecord(deed.step) && isStepsStep(deed.step)) {
    const step = readStepsStep(deed.step)
    return step && { do: 'take-back', step }
  }
  if (deed?.do === 'take-back' && isRecord(deed.step) && isRecord(deed.step.points)) {
    const { spriteSetId, points } = deed.step
    const [before, after] = [readNamedPoints(points.before), readNamedPoints(points.after)]
    return isId(spriteSetId) && before && after
      ? { do: 'take-back', step: { spriteSetId, points: { before, after } } }
      : null
  }
  if (deed?.do === 'take-back' && isRecord(deed.step)) {
    const { spriteSetId, before, after, added, looks } = deed.step
    // What an assistant did had nothing before it; anything else would write over what is there.
    if (!isId(spriteSetId) || !Array.isArray(before) || before.length > 0 || !isAnimations(after)) return null
    if (!Array.isArray(added) || !added.every(isNumber) || !Array.isArray(looks)) return null
    return { do: 'take-back', step: { spriteSetId, before: [], after, added, looks: looks.map(String) } }
  }
  return null
}

function parsed(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const isId = (value: unknown): value is string => typeof value === 'string' && isPlainFilename(value)

const isAnimations = (value: unknown): value is CharacterAnimation[] =>
  Array.isArray(value) &&
  value.every(
    (one) => isRecord(one) && typeof one.id === 'string' && Array.isArray(one.frames) && one.frames.every(isFrame),
  )

const isFrame = (value: unknown): boolean =>
  isRecord(value) &&
  isNumber(value.spriteId) &&
  isNumber(value.duration) &&
  Object.keys(value).every((key) => ['spriteId', 'duration', 'mirrored'].includes(key))
