import type { LeftKind, LeftToDo } from '../left-to-do.ts'
import type { LinkRow } from '../link-row.ts'
import type { LostTaskRef } from '../lost-task-refs.ts'
import type { NeverHappens } from '../never-happens.ts'
import type { EndFact } from '../reach/end-finding.ts'
import type { GoneFact } from '../reach/gone-finding.ts'
import type { SeveralFact } from '../reach/several-finding.ts'
import type { StartFact } from '../reach/start-shut-in.ts'
import type { UsageOwnerRow } from '../usage-owner.model.ts'
import type { Walled } from '../walled-in.ts'

/** How a row reads: a blocker, a smell worth saying, the all-clear, or something to know that is no fault. */
export type CheckupSeverity = 'problem' | 'hint' | 'ready' | 'note'

/** Where one picture is in its set, counted from 1; the number is its place in the file, when it does not say where it begins. */
export type PiecePlace = { readonly column: number; readonly row: number } | { readonly number: number }

/**
 * One thing the checkup found. Discriminated so the widget's `switch`
 * is exhaustive and a new fact cannot be added without wording it.
 */
export type CheckupFact =
  /** Nothing is wrong — the single row a clean project shows. */
  | { readonly kind: 'ready' }
  /** No `playerActorId`. `characterCount` decides between "pick one" and "make one". */
  | { readonly kind: 'no-hero'; readonly characterCount: number }
  /** No `startup.initialMapId`. `mapCount` 0 means there is no map to pick either. */
  | { readonly kind: 'no-start-map'; readonly mapCount: number }
  /** A door whose target map is missing or unknown — `collectAtlasTeleports`' `to: null`. */
  | {
      readonly kind: 'door-goes-nowhere'
      readonly mapId: string
      readonly mapName: string
      readonly placementId: string
      /** The door's own label, or `''` when it carries none. */
      readonly doorLabel: string
    }
  /** More dangling doors than the group lists one by one. */
  | { readonly kind: 'more-doors'; readonly count: number }
  /** Cells of a map where nothing covers the ground. `others` maps have some, too. */
  | { readonly kind: 'ground-holes'; readonly mapName: string; readonly count: number; readonly others: number }
  /** Tiles whose picture, or the whole sheet, is gone, by cells. `others` maps have some, too. */
  | { readonly kind: 'tiles-gone'; readonly mapName: string; readonly count: number; readonly others: number }
  /** Things on a map whose entry in the Library is gone. `others` maps have some, too. */
  | { readonly kind: 'things-gone'; readonly mapName: string; readonly count: number; readonly others: number }
  /** Texts without words in one of the game's languages; `label` is the language's own name. */
  | { readonly kind: 'texts-missing'; readonly code: string; readonly label: string; readonly count: number }
  /** A door that puts the hero into a wall. `others` doors do that, too. */
  | {
      readonly kind: 'arrives-in-wall'
      readonly name: string
      readonly mapName: string
      readonly others: number
      /** The hero never gets out (`ArrivalInWall.isForEver`); else they can walk out. */
      readonly isForEver: boolean
    }
  /** Walls keep the hero from a gate or a door, or from getting through. `others` are like that, too. */
  | {
      readonly kind: 'walled-in'
      readonly walled: Walled
      readonly name: string
      readonly mapName: string
      readonly others: number
    }
  /** A map no door leads into — reachable only by being the start map. */
  | { readonly kind: 'map-unreachable'; readonly mapId: string; readonly mapName: string }
  /** A sprite set whose picture did not load; `file` is `''` when it is not a file. */
  | {
      readonly kind: 'picture-missing'
      readonly name: string
      readonly file: string
      /** The maps painted with it. */
      readonly mapNames: readonly string[]
    }
  /** Pictures of more than one tile that a sheet names wrongly, each by where it begins or by its number in the file. */
  | { readonly kind: 'pieces-unread'; readonly name: string; readonly places: readonly PiecePlace[] }
  /** Buildings of a sheet that are told wrongly; `names` of those that have one. */
  | {
      readonly kind: 'buildings-unread'
      readonly name: string
      readonly names: readonly string[]
      readonly count: number
    }
  /** A map whose file could not be read. */
  | { readonly kind: 'map-missing'; readonly name: string; readonly file: string }
  /** Entries of the project file this build cannot read; `names` of those that have one. */
  | { readonly kind: 'entries-unread'; readonly names: readonly string[]; readonly count: number }
  /** Parts of a map this build cannot read; `names` of those that have one. */
  | {
      readonly kind: 'map-parts-unread'
      readonly mapName: string
      readonly names: readonly string[]
      readonly count: number
    }
  /** A text colour the project chose cannot be read on its windows. */
  | { readonly kind: 'hard-to-read' }
  /** Fighting is on, and the hero has nothing to hit with. */
  | { readonly kind: 'hero-cannot-fight' }
  /** There are enemies, the hero hits only with something in the hand, and nobody gives anything for it. */
  | { readonly kind: 'hero-holds-nothing' }
  /** The same for the figure of a further player. */
  | { readonly kind: 'player-cannot-fight'; readonly player: number; readonly id: string; readonly name: string }
  /** The game is older than the bridges of its sheet (`oldBridges`). */
  | { readonly kind: 'old-bridges' }
  /** Enemies of the library that no blow ever beats. */
  | { readonly kind: 'half-enemy'; readonly name: string; readonly others: number }
  /** One that is such an enemy on its map only. */
  | { readonly kind: 'half-enemy-here'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Things of the library with words or actions nothing ever starts. */
  | { readonly kind: 'silent'; readonly name: string; readonly others: number }
  /** One that is like that on its map only. */
  | { readonly kind: 'silent-here'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Somebody has a place for words and none in it. `others` do, too. */
  | { readonly kind: 'without-words'; readonly name: string; readonly mapName: string; readonly others: number }
  /** A line of what somebody says is still empty. So is one of `others`. */
  | { readonly kind: 'empty-line'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Something can be carried, but the button does something else there. `others` are like that, too. */
  | { readonly kind: 'never-lifted'; readonly name: string; readonly mapName: string; readonly others: number }
  /** A shop or an inn wants gold in a game that has none. `others` do, too. */
  | { readonly kind: 'gold-in-vain'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Water or walls on every tile around somebody who has something for the hero. `others` stand like that, too. */
  | { readonly kind: 'out-of-reach'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Something the hero has to step on lies on a wall or in water. `others` do, too. */
  | { readonly kind: 'on-wall'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Something stands beyond the edge of its map. `others` do, too. */
  | { readonly kind: 'beyond-map'; readonly name: string; readonly mapName: string; readonly others: number }
  /** An enemy comes for the hero as the game begins. `others` do, too. */
  | { readonly kind: 'seen-at-start'; readonly name: string; readonly mapName: string; readonly others: number }
  /** A game system is off, and `firstUser` and `others` more in the project use it. `label` is a msgid. */
  | {
      readonly kind: 'system-off'
      readonly systemId: string
      readonly label: string
      readonly firstUser: string
      readonly others: number
    }
  /** Enemies without a picture: a run does not show them. */
  | { readonly kind: 'enemy-unseen'; readonly count: number }
  | { readonly kind: 'person-unseen'; readonly count: number }
  /** A thing, an item or a scene has a picture that is gone, or whose sheet is. `others` do, too. */
  | { readonly kind: 'picture-gone'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A task asks about a flag, an item or a person that is gone; `refId` is `''` when none was picked yet. */
  | {
      readonly kind: 'task-lost-ref'
      readonly title: string
      readonly ref: LostTaskRef['kind']
      readonly refId: string
    }
  /** A task nothing in the game ever ticks off. */
  | { readonly kind: 'task-never-done'; readonly title: string; readonly itemNobodyGives?: string }
  /** A lock, a question or a state waits for an item nobody gives. `others` wait for one, too. */
  | {
      readonly kind: 'item-nobody-gives'
      readonly itemName: string
      readonly asker: UsageOwnerRow
      readonly others: number
    }
  /** `gates` of them each use up such an item, and there are only `count`. */
  | { readonly kind: 'too-few-keys'; readonly itemName: string; readonly count: number; readonly gates: number }
  /** Something in a thing is still to be chosen. `others` things have that, too. */
  | { readonly kind: 'unfinished'; readonly name: string; readonly others: number }
  /** A list or a state asks about somebody who is gone. `others` do that, too. */
  | { readonly kind: 'asks-for-nobody'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A list or a state waits for somebody who stands on no map. `others` do that, too. */
  | { readonly kind: 'asks-for-absent'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A list or a state asks about a task that is gone. `others` do that, too. */
  | { readonly kind: 'asks-for-gone-task'; readonly owner: UsageOwnerRow; readonly others: number }
  /** Something waits for coins in a game that has none. `others` do, too. */
  | { readonly kind: 'asks-for-gold'; readonly owner: UsageOwnerRow; readonly others: number }
  /** Something waits until `atLeast` play, and the game is for `players`. `others` wait for too many, too. */
  | {
      readonly kind: 'asks-for-too-many'
      readonly owner: UsageOwnerRow
      readonly atLeast: number
      readonly players: number
      readonly others: number
    }
  /** A list or a state asks about a question or an answer that is gone. `others` do that, too. */
  | { readonly kind: 'asks-for-gone-answer'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A list or a state waits for a value that no step gives a flag, though it `isChanged`. `others` wait for such a one, too. */
  | {
      readonly kind: 'waits-in-vain'
      readonly owner: UsageOwnerRow
      readonly flagName: string
      readonly isChanged: boolean
      readonly others: number
    }
  /** A door or a step leads beyond the edge of a map. `others` do, too. */
  | { readonly kind: 'leads-beyond'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A step is about a thing that stands on no map any more, or a scene that is gone. `others` have one, too. */
  | { readonly kind: 'needs-gone-thing'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A list goes on behind a step that takes the hero away or ends the game. `others` have that, too. */
  | { readonly kind: 'never-happens'; readonly owner: NeverHappens['owner']; readonly others: number }
  /** An "if" that one further up in the list always comes before. `others` have that, too. */
  | { readonly kind: 'never-its-turn'; readonly owner: NeverHappens['owner']; readonly others: number }
  /** Somebody on a map should walk a round, and has no stops to walk to. */
  | { readonly kind: 'no-stops'; readonly name: string; readonly mapName: string }
  /** A second start on a map: the hero begins at the first. */
  | { readonly kind: 'two-starts'; readonly mapName: string }
  /** A thing that starts by itself and sends the hero to its own map again. */
  | { readonly kind: 'round-and-round'; readonly name: string; readonly mapName: string; readonly certain: boolean }
  /** More of them than the group lists one by one. */
  | { readonly kind: 'more-no-stops'; readonly count: number }
  | { readonly kind: 'more-tasks-never-done'; readonly count: number }
  | { readonly kind: 'more-items-nobody-gives'; readonly count: number }
  | { readonly kind: 'more-too-few-keys'; readonly count: number }
  /** Nobody ever gets to the end of the game, or it has none yet. */
  | EndFact
  | StartFact
  | GoneFact
  | SeveralFact
  /** Maps that lead to each other, and nothing leads there from the start; `others` besides the one named. */
  | { readonly kind: 'maps-apart'; readonly mapName: string; readonly others: number }
  /** `count` of one kind that nobody uses yet, or of all that somebody put away as meant to be so. */
  | { readonly kind: 'left-to-do'; readonly what: LeftKind | 'meant-so'; readonly count: number }
  /** More unreachable maps than the group lists one by one. */
  | { readonly kind: 'more-unreachable'; readonly count: number }

/**
 * The `win.*` action a row activates. A string for an `s` action, a pair
 * for `focus-placement`'s `(ss)`, `null` for a parameterless one — and
 * the whole link is `null` for a row the Game page answers itself.
 */
export interface CheckupLink {
  readonly action: string
  readonly target: string | readonly [string, string] | null
  /** The row of that page to land on. */
  readonly row?: LinkRow
}

/** One row of the Checkup group. */
export interface CheckupRow {
  /**
   * Stable within one build of the model — the widget keys nothing on
   * it, but a test naming the row it means reads better than an index.
   */
  readonly id: string
  readonly fact: CheckupFact
  readonly severity: CheckupSeverity
  readonly link: CheckupLink | null
  /** Everybody it is about, where the words of the row name one and count the rest. */
  readonly places?: readonly UsageOwnerRow[]
  /** What it is about, each to be put away as meant to be so, or brought back. */
  readonly left?: readonly LeftToDo[]
}
