import {
  ACTION_TYPES,
  ASK_MAX_OPTIONS,
  ASK_MIN_OPTIONS,
  type ActionData,
  type AskOption,
  BLOCK_MAX_DEPTH,
  type Condition,
  DEFAULT_LANGUAGES,
  defaultFlagInitial,
  type FlagKind,
  type HeadSign,
  flagKindOfValue,
  flagValueFitsKind,
  isBlockAction,
  isHeadSign,
  TRACE_DEFAULT_TILES,
  isMapMood,
  type LocalizedText,
  type MapMood,
  markedId,
  newIdMark,
  REPEAT_MAX_TIMES,
  resolveText,
} from '@pixelrpg/engine'
import {
  type ConditionText,
  conditionSummary,
  defaultLeaf,
  ENGLISH_CONDITION_TEXT,
  leavesOf,
  type AnsweredWords,
} from './condition-model.ts'
import type { ListPlace } from './action-list-path.model.ts'
import { LOOK_SPEEDS } from './camera-look.model.ts'

/**
 * GTK-free logic for the {@link EventActionListEditor} — summaries,
 * defaults, value parsing + id generation. Kept separate from the widget
 * so it can be unit-tested without pulling `gi://Gtk` into the test
 * bundle (same split as `map-preview.geometry.ts`). It holds no gettext:
 * the sentences a row title is made of come in as a {@link SummaryText}
 * from the widget side (`event-action-summary.ts`, which owns the `_()`
 * calls); {@link ENGLISH_SUMMARY} is what specs and a caller without
 * translations get.
 */

/** The sentences of an action's row title; the widget side translates each. */
export interface SummaryText {
  /** `action` is a whole title; the action behind it runs once. */
  onlyOnce(action: string): string
  showText(text: string): string
  teleport(map: string, x: number, y: number): string
  /** A teleport nobody picked a map for yet. */
  teleportNowhere(): string
  giveItem(qty: number, item: string): string
  takeItem(qty: number, item: string): string
  /** Gold that goes up or down by an amount (never 0 here). */
  changeGold(amount: number): string
  /** A flag that is switched on or off. */
  setFlagYesNo(flag: string, on: boolean): string
  /** A flag that holds a number or a word. */
  setFlagValue(flag: string, value: string): string
  /** A number flag that goes up or down by an amount (`amount` is never 0 here). */
  changeCounter(flag: string, amount: number): string
  playSound(sound: string): string
  /** Other music on this map, by the name of the sound. */
  changeMusic(sound: string): string
  stopMusic(): string
  ownMusic(): string
  /** Another mood on this map. */
  changeMood(mood: MapMood): string
  ownMood(): string
  leaveTrace(tiles: number): string
  /** A sign over somebody's head; `who` is a thing's name. */
  signOver(sign: HeadSign, who: string): string
  signOverThis(sign: HeadSign): string
  signOverPlayer(sign: HeadSign): string
  /** A sign over a thing the maps no longer have. */
  signOverMissing(sign: HeadSign): string
  wait(ms: number): string
  ask(prompt: string, answers: number): string
  /** Hit points handed back: a number of hearts, or all of them. */
  heal(amount: number | 'full'): string
  openBag(): string
  saveGame(): string
  /** Equip an item. */
  equip(item: string): string
  /** Empty a slot; `slot` is already the child-friendly name. */
  unequip(slot: string): string
  /** A condition block; `condition` is its {@link conditionSummary}. */
  ifBlock(condition: string): string
  /** The words that condition is summarised with. */
  conditionText: ConditionText
  /** A loop, by how many turns it takes. */
  repeatBlock(times: number): string
  /** The step that ends the scene. */
  stopHere(): string
  /** A call of a routine, by its name. */
  callRoutine(routine: string): string
  /** The camera looks at a thing, by its name. */
  lookAtThing(thing: string): string
  /** The camera looks at a thing the maps no longer have. */
  lookAtMissingThing(): string
  lookAtTile(x: number, y: number): string
  lookAtPlayer(): string
  /** A call nobody picked a routine for. */
  callNoRoutine(): string
  /** A call of a routine the project no longer has. */
  callMissingRoutine(): string
  /** Somebody walks a number of steps; `who` is one of the two below or a thing's name. */
  walks(who: string): string
  /** The thing the list belongs to, at the start of a sentence. */
  thisThing(): string
  /** The player, at the start of a sentence. */
  thePlayer(): string
  /** A walker the maps no longer have. */
  walksMissingThing(): string
  /** Somebody is gone from the map; `who` is {@link thisThing} or a thing's name. */
  goesAway(who: string): string
  /** One who goes away and whom the maps no longer have. */
  missingGoesAway(): string
  /** Somebody comes along with the hero; `who` is {@link thisThing} or a thing's name. */
  comesAlong(who: string): string
  /** A friend the maps no longer have. */
  missingComesAlong(): string
  goesHome(who: string): string
  friendsGoHome(): string
  /** The game ends; `words` is what the player reads then, `''` for the game's own. */
  endGame(words: string): string
  /** An action of a newer version, which this one does not know. */
  newerAction(): string
}

export const ENGLISH_SUMMARY: SummaryText = {
  onlyOnce: (action) => `${action}, only the first time`,
  showText: (text) => `Show text: ${text}`,
  teleport: (map, x, y) => `Go to ${map} (${x}, ${y})`,
  teleportNowhere: () => 'Go to another place: nowhere yet',
  giveItem: (qty, item) => `Your hero gets ${qty}× ${item}`,
  takeItem: (qty, item) => `Your hero gives away ${qty}× ${item}`,
  changeGold: (amount) => `Change coins by ${amount > 0 ? '+' : ''}${amount}`,
  setFlagYesNo: (flag, on) => `${on ? 'The game remembers' : 'The game forgets'}: “${flag}”`,
  setFlagValue: (flag, value) => `Set “${flag}” to ${value}`,
  changeCounter: (flag, amount) => `Change “${flag}” by ${amount > 0 ? '+' : ''}${amount}`,
  playSound: (sound) => `Play sound: ${sound}`,
  changeMusic: (sound) => `The music changes: ${sound}`,
  stopMusic: () => 'The music stops',
  ownMusic: () => 'The music of the map plays again',
  changeMood: (mood) => `The mood changes: ${mood}`,
  ownMood: () => 'The mood of the map comes back',
  leaveTrace: (tiles) => `Leave a trace for ${tiles} tiles`,
  signOver: (sign, who) => `${sign} over ${who}`,
  signOverThis: (sign) => `${sign} over this thing`,
  signOverPlayer: (sign) => `${sign} over the player`,
  signOverMissing: (sign) => `${sign} over a thing that was removed`,
  wait: (ms) => `Wait ${ms} milliseconds`,
  ask: (prompt, answers) => `Ask: ${prompt} (${answers})`,
  heal: (amount) => (amount === 'full' ? 'Heal fully' : `Heal ${amount}`),
  openBag: () => 'Open the bag',
  saveGame: () => 'Save the game',
  equip: (item) => `Equip ${item}`,
  unequip: (slot) => `Unequip ${slot}`,
  ifBlock: (condition) => `If ${condition}`,
  conditionText: ENGLISH_CONDITION_TEXT,
  repeatBlock: (times) => `Repeat ${times} ${times === 1 ? 'time' : 'times'}`,
  stopHere: () => 'Stop here',
  callRoutine: (routine) => `Run “${routine}”`,
  lookAtThing: (thing) => `Look at ${thing}`,
  lookAtMissingThing: () => 'Look at a thing that was removed',
  lookAtTile: (x, y) => `Look at tile (${x}, ${y})`,
  lookAtPlayer: () => 'Look at the player',
  callNoRoutine: () => 'Run a routine: none chosen',
  callMissingRoutine: () => 'Run a routine that was removed',
  walks: (who) => `${who} walks`,
  thisThing: () => 'This thing',
  thePlayer: () => 'The player',
  walksMissingThing: () => 'A thing that was removed walks',
  goesAway: (who) => `${who} goes away`,
  missingGoesAway: () => 'A thing that was removed goes away',
  comesAlong: (who) => `${who} comes along`,
  missingComesAlong: () => 'A thing that was removed comes along',
  goesHome: (who) => `${who} goes home`,
  friendsGoHome: () => 'All friends go home',
  endGame: (words) => (words ? `The game ends: ${words}` : 'The game ends'),
  newerAction: () => 'From a newer version',
}

/** Prefix icon per action type (Adwaita symbolic names). */
export const ACTION_ICONS: Record<ActionData['type'], string> = {
  'show-text': 'mail-unread-symbolic',
  teleport: 'go-jump-symbolic',
  'give-item': 'package-x-generic-symbolic',
  'take-item': 'package-x-generic-symbolic',
  'change-gold': 'starred-symbolic',
  'set-flag': 'object-select-symbolic',
  'change-counter': 'view-list-ordered-symbolic',
  'play-sfx': 'audio-volume-high-symbolic',
  'show-sign': 'face-smile-symbolic',
  'leave-trace': 'footprints-symbolic',
  'change-music': 'audio-x-generic-symbolic',
  'change-mood': 'weather-clear-night-symbolic',
  wait: 'alarm-symbolic',
  heal: 'emote-love-symbolic',
  'open-bag': 'package-x-generic-symbolic',
  'save-game': 'document-save-symbolic',
  equip: 'object-select-symbolic',
  unequip: 'edit-undo-symbolic',
  ask: 'dialog-question-symbolic',
  if: 'checkbox-checked-symbolic',
  repeat: 'view-refresh-symbolic',
  stop: 'media-playback-stop-symbolic',
  'call-routine': 'media-playback-start-symbolic',
  'camera-look-at': 'find-location-symbolic',
  'move-route': 'route-symbolic',
  'go-away': 'view-conceal-symbolic',
  'friend-join': 'system-users-symbolic',
  'friend-leave': 'go-home-symbolic',
  'end-game': 'video-x-generic-symbolic',
}

/** The icon of an action's row; one of a newer version has a question mark. */
export function actionIcon(action: ActionData): string {
  return isKnownAction(action) ? ACTION_ICONS[action.type] : 'dialog-question-symbolic'
}

/** Whether this version knows what `action` does. */
export function isKnownAction(action: ActionData): boolean {
  return Object.hasOwn(ACTION_ICONS, action.type)
}

/** The headings of the "Add action" chooser, in the order they are shown. */
export enum ActionSection {
  /** What most lists are made of, whatever it does; it stands nowhere else. */
  Usual = 'usual',
  Decide = 'decide',
  MakeItHappen = 'make-it-happen',
  ChangeTheGame = 'change-the-game',
}

/** The chooser section of each action type; a type without one does not compile. */
export const ACTION_SECTIONS: Record<ActionData['type'], ActionSection> = {
  'show-text': ActionSection.Usual,
  ask: ActionSection.Usual,
  'set-flag': ActionSection.Usual,
  'change-counter': ActionSection.ChangeTheGame,
  'give-item': ActionSection.Usual,
  'take-item': ActionSection.Usual,
  'change-gold': ActionSection.ChangeTheGame,
  heal: ActionSection.ChangeTheGame,
  equip: ActionSection.ChangeTheGame,
  unequip: ActionSection.ChangeTheGame,
  'open-bag': ActionSection.ChangeTheGame,
  'save-game': ActionSection.ChangeTheGame,
  teleport: ActionSection.Usual,
  'play-sfx': ActionSection.Usual,
  'show-sign': ActionSection.MakeItHappen,
  'leave-trace': ActionSection.MakeItHappen,
  'change-music': ActionSection.MakeItHappen,
  'change-mood': ActionSection.MakeItHappen,
  wait: ActionSection.MakeItHappen,
  'camera-look-at': ActionSection.MakeItHappen,
  'move-route': ActionSection.MakeItHappen,
  'go-away': ActionSection.MakeItHappen,
  'friend-join': ActionSection.MakeItHappen,
  'friend-leave': ActionSection.MakeItHappen,
  'end-game': ActionSection.MakeItHappen,
  if: ActionSection.Decide,
  repeat: ActionSection.Decide,
  stop: ActionSection.Decide,
  'call-routine': ActionSection.Decide,
}

/** One heading of the chooser with the types under it. */
export interface ActionMenuSection {
  section: ActionSection
  types: ActionData['type'][]
}

/** `types` grouped by section in chooser order, each keeping its own order; a section with nothing in it is dropped. */
export function groupBySection(types: readonly ActionData['type'][]): ActionMenuSection[] {
  return Object.values(ActionSection)
    .map((section) => ({ section, types: types.filter((type) => ACTION_SECTIONS[type] === section) }))
    .filter((group) => group.types.length > 0)
}

/** Build a default action of `type` with the given (list-unique) `id`. */
export function defaultAction(type: ActionData['type'], id: string, ownerWalks?: boolean): ActionData {
  switch (type) {
    case 'show-text':
      return { id, type, text: '' }
    case 'teleport':
      return { id, type, targetMapId: '', targetTileX: 0, targetTileY: 0 }
    case 'give-item':
    case 'take-item':
      return { id, type, itemId: '', qty: 1 }
    case 'change-gold':
      return { id, type, amount: 10 }
    case 'set-flag':
      return { id, type, flag: '', value: true }
    case 'change-counter':
      return { id, type, flag: '', amount: 1 }
    case 'play-sfx':
      return { id, type, sound: '' }
    case 'show-sign':
      return { id, type, target: 'this', sign: 'heart' }
    case 'leave-trace':
      return { id, type, tiles: TRACE_DEFAULT_TILES }
    case 'change-music':
      return { id, type, to: 'sound', soundId: '' }
    case 'change-mood':
      return { id, type, mood: 'night' }
    case 'wait':
      return { id, type, ms: 500 }
    case 'heal':
      return { id, type, amount: 1 }
    case 'open-bag':
    case 'save-game':
      return { id, type }
    case 'equip':
      return { id, type, itemId: '' }
    case 'unequip':
      return { id, type, slot: 'hand' }
    case 'ask':
      return {
        id,
        type,
        prompt: '',
        options: [
          { id: `${id}-opt-1`, label: '', actions: [] },
          { id: `${id}-opt-2`, label: '', actions: [] },
        ],
      }
    case 'if':
      // `otherwise` is absent, not empty: "and nothing if not" is the
      // common shape, and an empty list would be a branch to scroll past.
      return {
        id,
        type,
        condition: defaultLeaf('flag-is'),
        // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block; it holds an action list, never a function, so the object is not a thenable.
        then: [],
      }
    case 'repeat':
      return { id, type, times: 2, actions: [] }
    case 'stop':
      return { id, type }
    case 'call-routine':
      return { id, type, routineId: '' }
    case 'camera-look-at':
      // Gentle, so a new look is one of the speeds the card names.
      return { id, type, target: 'placement', targetPlacementId: '', easeMs: LOOK_SPEEDS.gentle }
    case 'move-route':
      // Whoever has the list, where that is known to walk; else a thing to pick.
      return ownerWalks
        ? { id, type, target: 'this', steps: [] }
        : { id, type, target: 'placement', targetPlacementId: '', steps: [] }
    case 'go-away':
      // Their own list is where somebody says goodbye. A routine's belongs to whoever runs it.
      return { id, type, target: 'this' }
    case 'friend-join':
      // A new friend helps in a fight. A step from before there was this says nothing, and that friend does not.
      return ownerWalks
        ? { id, type, target: 'this', helps: true }
        : { id, type, target: 'placement', targetPlacementId: '', helps: true }
    case 'friend-leave':
      // In somebody's own list it is their goodbye.
      return ownerWalks ? { id, type, target: 'this' } : { id, type }
    case 'end-game':
      return { id, type }
  }
}

/** What may be meant for the first time only: what is handed over, and the words that go with it. */
const MAY_BE_ONCE: ReadonlySet<ActionData['type']> = new Set(['give-item', 'change-gold', 'show-text'])

export const mayBeOnce = (type: ActionData['type']): boolean => MAY_BE_ONCE.has(type)

const REWARDS: ReadonlySet<ActionData['type']> = new Set(['give-item', 'change-gold', 'change-counter'])

/** Whether it may be what one gets for something that is handed over. */
export const isReward = (type: ActionData['type']): boolean => REWARDS.has(type)

/**
 * {@link defaultAction} for a person's or thing's own list: a new gift is given
 * once, or it could be had again and again. A `repeat` means its number. A new
 * text is said by whoever speaks there already.
 */
export function newAction(type: ActionData['type'], id: string, place: NewActionPlace): ActionData {
  const action = defaultAction(type, id, place.ownerWalks)
  if (type === 'if' && place.question) return { ...action, condition: place.question } as ActionData
  if (type === 'show-text' && place.speaker) return { ...action, speaker: place.speaker } as ActionData
  if (!place.hasThing || place.repeats) return action
  const isOnce = place.handsOver ? place.handsOver === 'once' && isReward(type) : type === 'give-item'
  return isOnce ? { ...action, once: true } : action
}

export interface NewActionPlace {
  /** What an "Only if" asks at first; absent = a flag still to be chosen. */
  readonly question?: Condition
  /** See {@link defaultAction}. */
  readonly ownerWalks?: boolean
  /** The list belongs to a thing: no routine's and no item's. */
  readonly hasThing: boolean
  /** The list is in a `repeat`. */
  readonly repeats: boolean
  /** The list follows on an item that is handed over: a reward comes as often as that. */
  readonly handsOver?: 'once' | 'every-time' | null
  /** Who speaks where the action goes. */
  readonly speaker?: LocalizedText
}

/** An authored text as one string. An editor passes `TextLanguageState.words`, the language it writes in. */
export type WordsOf = (text: LocalizedText | undefined) => string

const PLAIN_WORDS: WordsOf = (text) => resolveText(text, DEFAULT_LANGUAGES.default, DEFAULT_LANGUAGES.default)

/** A short, human summary of an action for the collapsed row title. */
export function actionSummary(
  a: ActionData,
  mapLabel: (id: string) => string,
  flagLabel: (id: string) => string = (id) => id,
  text: SummaryText = ENGLISH_SUMMARY,
  itemLabel: (id: string) => string = (id) => id,
  soundLabel: (id: string) => string = (id) => id,
  /** `null` for a routine the project no longer has. */
  routineLabel: (id: string) => string | null = (id) => id,
  /** `null` for a thing the maps no longer have. */
  placementLabel: (id: string) => string | null = (id) => id,
  words: WordsOf = PLAIN_WORDS,
  personLabel: (id: string) => string = (id) => id,
  taskLabel: (id: string) => string = (id) => id,
  answeredWords?: AnsweredWords,
): string {
  if (a.once) {
    const things = [
      itemLabel,
      soundLabel,
      routineLabel,
      placementLabel,
      words,
      personLabel,
      taskLabel,
      answeredWords,
    ] as const
    return text.onlyOnce(actionSummary({ ...a, once: false }, mapLabel, flagLabel, text, ...things))
  }
  switch (a.type) {
    case 'show-text': {
      const shown = words(a.text) || '…'
      const speaker = words(a.speaker)
      return speaker ? `${speaker}: ${shown}` : text.showText(shown)
    }
    case 'teleport':
      return a.targetMapId
        ? text.teleport(mapLabel(a.targetMapId), a.targetTileX, a.targetTileY)
        : text.teleportNowhere()
    case 'give-item':
      return text.giveItem(a.qty ?? 1, a.itemId ? itemLabel(a.itemId) : '…')
    case 'take-item':
      return text.takeItem(a.qty ?? 1, a.itemId ? itemLabel(a.itemId) : '…')
    case 'change-gold':
      return text.changeGold(a.amount)
    case 'set-flag': {
      const flag = a.flag ? flagLabel(a.flag) : '…'
      return typeof a.value === 'boolean' ? text.setFlagYesNo(flag, a.value) : text.setFlagValue(flag, String(a.value))
    }
    case 'change-counter':
      return text.changeCounter(a.flag ? flagLabel(a.flag) : '…', a.amount)
    case 'play-sfx':
      return text.playSound(a.sound ? soundLabel(a.sound) : '…')
    case 'change-music':
      if (a.to === 'silence') return text.stopMusic()
      return a.to === 'map' ? text.ownMusic() : text.changeMusic(a.soundId ? soundLabel(a.soundId) : '…')
    case 'change-mood':
      if (a.mood === 'map') return text.ownMood()
      return isMapMood(a.mood) ? text.changeMood(a.mood) : text.newerAction()
    case 'leave-trace':
      return text.leaveTrace(a.tiles)
    case 'show-sign': {
      if (!isHeadSign(a.sign)) return text.newerAction()
      if (a.target === 'this') return text.signOverThis(a.sign)
      if (a.target === 'player') return text.signOverPlayer(a.sign)
      if (!a.targetPlacementId) return text.signOver(a.sign, '…')
      const name = placementLabel(a.targetPlacementId)
      return name === null ? text.signOverMissing(a.sign) : text.signOver(a.sign, name)
    }
    case 'wait':
      return text.wait(a.ms)
    case 'heal':
      return text.heal(a.amount)
    case 'open-bag':
      return text.openBag()
    case 'save-game':
      return text.saveGame()
    case 'equip':
      return text.equip(a.itemId ? itemLabel(a.itemId) : '…')
    case 'unequip':
      return text.unequip(a.slot)
    case 'ask':
      return text.ask(words(a.prompt) || '…', a.options.length)
    case 'if':
      return text.ifBlock(
        ifCondition(a.condition, flagLabel, text.conditionText, itemLabel, personLabel, taskLabel, answeredWords),
      )
    case 'repeat':
      return text.repeatBlock(a.times)
    case 'stop':
      return text.stopHere()
    case 'call-routine': {
      if (!a.routineId) return text.callNoRoutine()
      const name = routineLabel(a.routineId)
      return name === null ? text.callMissingRoutine() : text.callRoutine(name)
    }
    case 'camera-look-at': {
      if (a.target === 'player') return text.lookAtPlayer()
      if (a.target === 'tile' && a.tileX !== undefined && a.tileY !== undefined) {
        return text.lookAtTile(a.tileX, a.tileY)
      }
      if (a.target !== 'placement' || !a.targetPlacementId) return text.lookAtThing('…')
      const name = placementLabel(a.targetPlacementId)
      return name === null ? text.lookAtMissingThing() : text.lookAtThing(name)
    }
    case 'move-route': {
      // No count: a walk of five tiles is one entry. The way is the row's subtitle.
      if (a.target === 'this') return text.walks(text.thisThing())
      if (a.target === 'player') return text.walks(text.thePlayer())
      if (!a.targetPlacementId) return text.walks('…')
      const name = placementLabel(a.targetPlacementId)
      return name === null ? text.walksMissingThing() : text.walks(name)
    }
    case 'go-away': {
      if (a.target === 'this') return text.goesAway(text.thisThing())
      if (!a.targetPlacementId) return text.goesAway('…')
      const name = placementLabel(a.targetPlacementId)
      return name === null ? text.missingGoesAway() : text.goesAway(name)
    }
    case 'friend-join': {
      if (a.target === 'this') return text.comesAlong(text.thisThing())
      if (!a.targetPlacementId) return text.comesAlong('…')
      const name = placementLabel(a.targetPlacementId)
      return name === null ? text.missingComesAlong() : text.comesAlong(name)
    }
    case 'friend-leave':
      if (!a.target) return text.friendsGoHome()
      if (a.target === 'this') return text.goesHome(text.thisThing())
      return text.goesHome(a.entityId ? personLabel(a.entityId) : '…')
    case 'end-game':
      return text.endGame(words(a.text))
    default:
      return text.newerAction()
  }
}

function ifCondition(
  condition: Condition,
  flagLabel: (id: string) => string,
  text: ConditionText,
  itemLabel: (id: string) => string,
  personLabel: (id: string) => string,
  taskLabel: (id: string) => string,
  answeredWords?: AnsweredWords,
): string {
  const flags = leavesOf(condition).flatMap((leaf) =>
    'flag' in leaf && leaf.flag ? [{ value: leaf.flag, label: flagLabel(leaf.flag) }] : [],
  )
  return conditionSummary(condition, flags, text, itemLabel, personLabel, taskLabel, answeredWords)
}

/**
 * The value a `set-flag` should hold after its flag changed to `kind`: the
 * old value when it still fits, otherwise a sensible one ("yes" for a
 * switch, 0, an empty word) — never a leftover of the wrong type.
 */
export function flagValueForKind(value: unknown, kind: FlagKind): boolean | number | string {
  if (flagValueFitsKind(value, kind)) return value as boolean | number | string
  return kind === 'yes-no' ? true : defaultFlagInitial(kind)
}

/** The kind a `set-flag` value editor follows: the flag's own, else what the stored value looks like. */
export function valueEditorKind(flagKind: FlagKind | undefined, value: unknown): FlagKind {
  return flagKind ?? flagKindOfValue(value)
}

/** An id for a new action. Not counted: two people may add one to the same list in the same moment. */
export function makeActionId(type: ActionData['type'], taken: ReadonlySet<string>): string {
  return freshId(type, taken)
}

function freshId(base: string, taken: ReadonlySet<string>): string {
  for (;;) {
    const id = markedId(base, newIdMark())
    if (!taken.has(id)) return id
  }
}

/** The `ask` variant of {@link ActionData}. */
export type AskAction = Extract<ActionData, { type: 'ask' }>

export function isAskAction(action: ActionData): action is AskAction {
  return action.type === 'ask'
}

/** Whether a block of `type` in a list at `place` would nest past what the validator accepts ({@link BLOCK_MAX_DEPTH}). */
export function isTooDeep(type: ActionData['type'], { depth }: ListPlace): boolean {
  return depth >= BLOCK_MAX_DEPTH && isBlockAction({ type } as ActionData)
}

/** The types an "Add action" chooser offers for a list at `place`, so the editor cannot write a list the validator refuses. */
export function pickableActionTypes(place: ListPlace): ActionData['type'][] {
  return ACTION_TYPES.filter((type) => !isTooDeep(type, place))
}

/** What an "Add action" chooser for a list at `place` shows: its sections, only those with something to pick. */
export function actionMenuSections(place: ListPlace): ActionMenuSection[] {
  return groupBySection(pickableActionTypes(place))
}

export type IfAction = Extract<ActionData, { type: 'if' }>
export type ShowTextAction = Extract<ActionData, { type: 'show-text' }>
export type RepeatAction = Extract<ActionData, { type: 'repeat' }>

/** `action` asking something else; both branches stay as they are. */
export function setIfCondition(action: IfAction, condition: Condition): IfAction {
  return { ...action, condition }
}

/** `action` with another number of turns (whole, 0 to {@link REPEAT_MAX_TIMES}); the body stays. */
export function setRepeatTimes(action: RepeatAction, times: number): RepeatAction {
  return { ...action, times: Math.min(REPEAT_MAX_TIMES, Math.max(0, Math.round(times) || 0)) }
}

/** `action` with an empty "otherwise" branch, the one it had when there was one already. */
export function withOtherwise(action: IfAction): IfAction {
  return action.otherwise === undefined ? { ...action, otherwise: [] } : action
}

/** One body of a block as its row shows it: which one, and how many actions it holds. */
export interface BlockBodyRow {
  body: 'then' | 'otherwise' | 'actions'
  count: number
}

/** The body rows of an `if` or `repeat`; `otherwise` only when the branch exists. */
export function blockBodyRows(action: IfAction | RepeatAction): BlockBodyRow[] {
  if (action.type === 'repeat') return [{ body: 'actions', count: action.actions.length }]
  const rows: BlockBodyRow[] = [{ body: 'then', count: action.then.length }]
  if (action.otherwise !== undefined) rows.push({ body: 'otherwise', count: action.otherwise.length })
  return rows
}

/** The texts `actions` begins with: what is said before anything else happens. */
export function leadingTexts(actions: readonly ActionData[]): ShowTextAction[] {
  const end = actions.findIndex(({ type }) => type !== 'show-text')
  return actions.slice(0, end < 0 ? undefined : end) as ShowTextAction[]
}

/**
 * Every `id` anywhere in a list's data: ids are unique per `actions`
 * component, nested bodies included. Read as raw data, because an action of
 * a newer version is kept and may hold lists under names this one does not
 * know.
 */
export function collectActionIds(data: unknown, into: Set<string> = new Set()): Set<string> {
  if (typeof data !== 'object' || data === null) return into
  if (typeof (data as { id?: unknown }).id === 'string') into.add((data as { id: string }).id)
  for (const value of Object.values(data)) collectActionIds(value, into)
  return into
}

/** A fresh answer id for `ask`, for the same reason not counted. */
export function makeOptionId(ask: AskAction): string {
  return freshId(`${ask.id}-opt`, new Set(ask.options.map(({ id }) => id)))
}

/** `list` with the item at `from` moved to index `to` (clamped); a copy, never the input. */
export function moveItemTo<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  if (from < 0 || from >= next.length) return next
  const target = Math.max(0, Math.min(next.length - 1, to))
  const [item] = next.splice(from, 1)
  next.splice(target, 0, item)
  return next
}

export function removeItem<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index)
}

export function canAddAnswer(ask: AskAction): boolean {
  return ask.options.length < ASK_MAX_OPTIONS
}

export function canRemoveAnswer(ask: AskAction): boolean {
  return ask.options.length > ASK_MIN_OPTIONS
}

/** `ask` with an empty answer appended; unchanged at the maximum. */
export function addAnswer(ask: AskAction): AskAction {
  if (!canAddAnswer(ask)) return ask
  return { ...ask, options: [...ask.options, { id: makeOptionId(ask), label: '', actions: [] }] }
}

/** `ask` without answer `index`; unchanged at the minimum. A cancel choice that pointed at it is dropped. */
export function removeAnswer(ask: AskAction, index: number): AskAction {
  const removed = ask.options[index]
  if (!removed || !canRemoveAnswer(ask)) return ask
  const options = removeItem(ask.options, index)
  if (ask.cancelOptionId !== removed.id) return { ...ask, options }
  const { cancelOptionId: _dropped, ...rest } = ask
  return { ...rest, options }
}

export function moveAnswer(ask: AskAction, from: number, to: number): AskAction {
  return { ...ask, options: moveItemTo(ask.options, from, to) }
}

/** The cancel choice: one of the answers, or none (`undefined` removes the key). */
export function setCancelOption(ask: AskAction, optionId: string | undefined): AskAction {
  if (optionId === undefined || !ask.options.some((o) => o.id === optionId)) {
    const { cancelOptionId: _dropped, ...rest } = ask
    return rest
  }
  return { ...ask, cancelOptionId: optionId }
}

function mapOption(ask: AskAction, index: number, fn: (option: AskOption) => AskOption): AskAction {
  return { ...ask, options: ask.options.map((o, i) => (i === index ? fn(o) : o)) }
}

export function setAnswerLabel(ask: AskAction, index: number, label: LocalizedText): AskAction {
  return mapOption(ask, index, (o) => ({ ...o, label }))
}

export function setAnswerActions(ask: AskAction, index: number, actions: ActionData[]): AskAction {
  return mapOption(ask, index, (o) => ({ ...o, actions }))
}
