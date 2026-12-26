import {
  DEFAULT_ITEM_STACK,
  equippedRows,
  type FlagData,
  type FlagKind,
  type FlagUsage,
  type FlagValue,
  friendsOf,
  gearSlot,
  ITEM_SLOTS,
  type ItemDefinition,
  type LocalizedText,
  type PlayerRecord,
  resolveText,
  type SaveCardFailure,
  type SaveSlotId,
  type SaveSlotInfo,
  type SlotId,
} from '@pixelrpg/engine'
import type { QuestionChoice } from './question-picker.model.ts'

/**
 * What the Game memory panel shows during a test run, as plain data.
 *
 * The panel lists the project's flags twice over: the ones that hold one
 * value for the whole game, then — per placement — the ones each thing
 * remembers for itself (`scope: 'thing'`). A thing shows under its NAME;
 * its placement id is the save key and never reaches the screen.
 */

/** The range a number flag's spinner covers, the same the action editor offers. */
export const FLAG_NUMBER_RANGE = { min: -100000, max: 100000, step: 1 }

/** One editable line: a flag, and whose value it is. */
export interface MemoryRow {
  /** `flag` for a game-scoped value, `placementId/flag` for a thing's. Stable across value changes. */
  key: string
  flag: string
  name: string
  kind: FlagKind
  /** The owning placement for a thing-scoped value, `null` for the whole game. */
  thing: string | null
  value: FlagValue
}

/** One placement and its own values. */
export interface MemoryThing {
  placementId: string
  name: string
  /** Where it stands, so two chests of one kind can be told apart. */
  tileX: number
  tileY: number
  rows: MemoryRow[]
}

export interface MemorySections {
  game: MemoryRow[]
  things: MemoryThing[]
}

/** A placement the panel may list; the host resolves its name. */
export interface MemoryPlacement {
  id: string
  /** The library entry it instantiates; usages that sit on the entry itself count for every placement of it. */
  defId?: string
  name: string
  tileX: number
  tileY: number
}

/** The record's two value bags, as `RuntimeSnapshot` carries them. */
export interface MemoryValues {
  flags: Readonly<Record<string, FlagValue>>
  thingFlags: Readonly<Record<string, Readonly<Record<string, FlagValue>>>>
}

/** The flags a placement's own data names (its states, its actions), thing-scoped only. */
function thingFlagsOf(
  placement: MemoryPlacement,
  defs: readonly FlagData[],
  usages: ReadonlyMap<string, readonly FlagUsage[]>,
): FlagData[] {
  return defs.filter(
    (def) =>
      def.scope === 'thing' &&
      (usages.get(def.id) ?? []).some(
        (u) =>
          u.placementId === placement.id ||
          (u.placementId === null && u.owner.kind === 'thing' && u.owner.id === placement.defId),
      ),
  )
}

/**
 * The panel's rows for the current values.
 *
 * A value nobody has written yet reads as the flag's `initial`, which is
 * what the game itself would read. A placement shows only when its data
 * names a thing-scoped flag, so a map of fifty decorations does not
 * become fifty empty groups; placements are listed in reading order
 * (top to bottom, left to right) rather than in the order they were made.
 */
export function memorySections(
  defs: readonly FlagData[],
  placements: readonly MemoryPlacement[],
  usages: ReadonlyMap<string, readonly FlagUsage[]>,
  values: MemoryValues,
): MemorySections {
  const row = (def: FlagData, thing: string | null, value: FlagValue | undefined): MemoryRow => ({
    key: thing === null ? def.id : `${thing}/${def.id}`,
    flag: def.id,
    name: def.name,
    kind: def.kind,
    thing,
    value: value ?? def.initial,
  })
  const game = defs.filter((d) => d.scope !== 'thing').map((d) => row(d, null, values.flags[d.id]))
  const things: MemoryThing[] = []
  for (const p of [...placements].sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX)) {
    const own = thingFlagsOf(p, defs, usages)
    if (own.length === 0) continue
    things.push({
      placementId: p.id,
      name: p.name,
      tileX: p.tileX,
      tileY: p.tileY,
      rows: own.map((d) => row(d, p.id, values.thingFlags[p.id]?.[d.id])),
    })
  }
  return { game, things }
}

/**
 * What decides whether the panel's rows have to be rebuilt: the set of
 * rows and the names they carry, never their values. A value change must
 * update a row in place — rebuilding it would take the focus from the
 * spinner the person is dragging.
 */
export function memoryShape(sections: MemorySections): string {
  const line = (r: MemoryRow) => `${r.key}:${r.kind}:${r.name}`
  return JSON.stringify([
    sections.game.map(line),
    sections.things.map((t) => [t.placementId, t.name, t.tileX, t.tileY, t.rows.map(line)]),
  ])
}

/** The range a purse spinner covers. */
export const GOLD_RANGE = { min: 0, max: 99999, step: 1 }

/** One item of the project and how many of it a player holds; shown by NAME, the id is the write key. */
export interface MemoryBagRow {
  itemId: string
  name: string
  qty: number
  /** The most one bag holds. */
  stack: number
}

/** The slots of the run, as `RuntimeSnapshot.saves` carries them. */
export interface MemorySlots {
  slots: readonly SaveSlotInfo[]
  failed: Readonly<Partial<Record<SaveSlotId, SaveCardFailure>>>
}

/** One slot of the run. */
export interface MemorySave {
  slotId: SaveSlotId
  /** `damaged` = something is there that does not load. */
  kind: SaveSlotInfo['kind']
  mapName: LocalizedText
  playTimeMs: number
  savedAt: string | null
  /** Written by a newer version. It loads. */
  newer: boolean
  /** Why the last save into it did not work. */
  failure: SaveCardFailure | null
}

/** The slots, and where "Save now" goes. */
export interface MemorySaves {
  slots: MemorySave[]
  /** `null` = every slot holds something that must not be written over unasked. */
  target: { slotId: SaveSlotId; isFree: boolean } | null
}

/**
 * The panel's Saves rows. "Save now" goes into the first free slot, and when
 * all are full over the one saved longest ago: the row names it beforehand,
 * so there is one button and nothing to ask. It never goes into the slot the
 * game saves into by itself, nor over a damaged or a newer save.
 */
export function memorySaveSlots({ slots, failed }: MemorySlots): MemorySaves {
  const own = slots.filter(({ slotId }) => slotId !== 'auto')
  const free = own.find(({ kind }) => kind === 'empty')
  const oldest = own
    .flatMap((slot) => (slot.kind === 'ok' && !slot.header.newer ? [slot] : []))
    .sort((a, b) => timeOf(a.header.savedAt) - timeOf(b.header.savedAt))[0]
  const target = free ?? oldest
  return {
    slots: slots.map((slot) => {
      const header = slot.kind === 'ok' ? slot.header : null
      return {
        slotId: slot.slotId,
        kind: slot.kind,
        mapName: header?.mapName ?? '',
        playTimeMs: header?.playTimeMs ?? 0,
        savedAt: header?.savedAt ?? null,
        newer: header?.newer ?? false,
        failure: failed[slot.slotId] ?? null,
      }
    }),
    target: target ? { slotId: target.slotId, isFree: target === free } : null,
  }
}

function timeOf(savedAt: string | null): number {
  return (savedAt && Date.parse(savedAt)) || 0
}

/** One slot of a player: what it holds, and what it could hold (gear that fits and sits in the bag). */
export interface MemoryWearRow {
  slot: SlotId
  itemId: string | null
  /** The item's name, or "Nothing yet". */
  name: string
  options: { itemId: string; name: string }[]
}

/** Somebody the player talked to or walks with. */
export interface MemoryPerson {
  entityId: string
  /** `null` = somebody the project does not have any more. */
  name: string | null
  comesAlong: boolean
  talked: boolean
}

/** One player's purse, gear, bag and the people they know. */
export interface MemoryPlayer {
  playerId: string
  gold: number
  wearing: MemoryWearRow[]
  bag: MemoryBagRow[]
  people: MemoryPerson[]
  /** What the player last answered to each question. */
  answers: MemoryAnswer[]
}

/** An answer of the player; the words are `null` for what the game does not have any more. */
export interface MemoryAnswer {
  question: string | null
  answer: string | null
}

/** What a run holds, as `RuntimeSnapshot` carries it. */
export interface MemoryHeld {
  players: Readonly<Record<string, PlayerRecord>>
  bags: Readonly<Record<string, Readonly<Record<string, number>>>>
  gold: Readonly<Record<string, number>>
  localPlayerId: string
}

/**
 * The panel's Wearing and Bag rows, one {@link MemoryPlayer} per player
 * (the local one first). Names come from the project's items in `locale`;
 * the wearing rows are `equippedRows` itself, so the panel and the in-game
 * question read one answer. `people` is what everybody is called, by definition
 * id, `questions` what they ask.
 */
export function memoryPlayers(
  items: readonly ItemDefinition[],
  held: MemoryHeld,
  locale: string,
  fallback: string,
  people: ReadonlyMap<string, string> = new Map(),
  questions: readonly QuestionChoice[] = [],
): MemoryPlayer[] {
  const text = (name: ItemDefinition['name']) => resolveText(name, locale, fallback)
  const ids = [held.localPlayerId, ...Object.keys(held.players).filter((id) => id !== held.localPlayerId)]
  return ids.map((playerId) => {
    const bag = held.bags[playerId] ?? {}
    const rows = equippedRows({ players: held.players }, playerId, { items })
    return {
      playerId,
      gold: held.gold[playerId] ?? 0,
      wearing: rows.map((r) => ({
        slot: r.slot,
        itemId: r.itemId,
        name: text(r.name),
        options: items
          .filter((i) => gearSlot(i) === r.slot && (bag[i.id] ?? 0) > 0)
          .map((i) => ({ itemId: i.id, name: text(i.name) })),
      })),
      bag: items.map((i) => ({
        itemId: i.id,
        name: text(i.name),
        qty: bag[i.id] ?? 0,
        stack: i.stack ?? DEFAULT_ITEM_STACK,
      })),
      people: knownPeople(held.players[playerId], people),
      answers: Object.entries(held.players[playerId]?.answers ?? {}).map(([key, optionId]) => {
        const question = questions.find(({ value }) => value === key)
        const answer = question?.answers.find(({ value }) => value === optionId)
        return { question: question?.label ?? null, answer: answer?.label ?? null }
      }),
    }
  })
}

/** Who comes along first, then whom the player talked to, in that order. */
function knownPeople(player: PlayerRecord | undefined, names: ReadonlyMap<string, string>): MemoryPerson[] {
  const friends = player ? friendsOf(player).map(({ entityId }) => entityId) : []
  const talkedTo = player?.talkedTo ?? []
  return [...new Set([...friends, ...talkedTo])].map((entityId) => ({
    entityId,
    name: names.get(entityId) ?? null,
    comesAlong: friends.includes(entityId),
    talked: talkedTo.includes(entityId),
  }))
}

/** Like {@link memoryShape} for one player's bag: the rows and their names, never the quantities. */
export function memoryBagShape(player: MemoryPlayer): string {
  return JSON.stringify([player.playerId, player.bag.map((b) => `${b.itemId}:${b.name}:${b.stack}`)])
}

/** What the Wearing rows of one player are built from: slots and the choices each offers, never what is chosen. */
export function memoryWearingShape(player: MemoryPlayer): string {
  return JSON.stringify([
    player.playerId,
    player.wearing.map((w) => [w.slot, w.options.map((o) => `${o.itemId}:${o.name}`)]),
  ])
}

export { ITEM_SLOTS }
