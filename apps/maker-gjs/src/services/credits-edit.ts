import {
  type CreditEntry,
  type CreditRole,
  DRAWN_WITH_AI,
  editedLike,
  isHttpUrl,
  resolveText,
  type SpriteSetData,
} from '@pixelrpg/engine'

import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * Editing the project's credits list — pure, so the dialog and the page
 * stay thin and the rules can be specced headlessly.
 *
 * Every function returns a NEW list: the result goes whole into
 * `ProjectStore.setCredits` (`__project/credits.set`, which replaces the
 * list on every peer).
 */

/** What the edit dialog holds while it is open: plain text, nothing trusted yet. */
export interface CreditDraft {
  name: string
  role: CreditRole
  license: string
  url: string
}

/** What is wrong with a draft; both `false` means it can be saved. */
export interface CreditDraftProblems {
  nameMissing: boolean
  urlInvalid: boolean
}

/** A fresh draft for "Add someone": art is what most credits are. */
export function emptyCreditDraft(): CreditDraft {
  return { name: '', role: 'art', license: '', url: '' }
}

export function draftOfCredit(entry: CreditEntry): CreditDraft {
  return { name: entry.name, role: entry.role, license: entry.license ?? '', url: entry.url ?? '' }
}

export function creditDraftProblems(draft: CreditDraft): CreditDraftProblems {
  const url = draft.url.trim()
  return { nameMissing: draft.name.trim().length === 0, urlInvalid: url.length > 0 && !isHttpUrl(url) }
}

/** The entry a valid draft makes of `base`; empty optional fields are left out, what the dialog does not know stays. */
export function creditFromDraft(
  draft: CreditDraft,
  { id, ...base }: Partial<CreditEntry> & { id: string },
): CreditEntry {
  const { license: _license, url: _url, ...others } = base
  const entry: CreditEntry = { ...others, id, role: draft.role, name: draft.name.trim() }
  const license = draft.license.trim()
  const url = draft.url.trim()
  if (license) entry.license = license
  if (url) entry.url = url
  return entry
}

/**
 * `url` when it may be opened, else `null`. The one place a link button
 * asks: a url that arrived from a peer is no more trusted than a typed one.
 */
export function safeCreditUrl(url: string | undefined): string | null {
  return url !== undefined && isHttpUrl(url) ? url : null
}

/** An id no entry of `list` uses. `random` is injectable for the spec. */
export function newCreditId(list: readonly CreditEntry[], random: () => number = Math.random): string {
  const taken = new Set(list.map((c) => c.id))
  for (;;) {
    const id = `credit-${random().toString(36).slice(2, 8)}`
    if (id.length > 'credit-'.length && !taken.has(id)) return id
  }
}

export function addCredit(list: readonly CreditEntry[], entry: CreditEntry): CreditEntry[] {
  return [...list, entry]
}

/** In the properties of the game: it had the line once, so whoever deletes it does not get it back. */
const AI_WAS_NAMED = `credited.${DRAWN_WITH_AI.id}`

/** The slice of the `ProjectStore` a model is named through. */
type AiCreditStore = CreditStore & Pick<ProjectStore, 'editProjectProperties'>

/**
 * Names in the credits that a language model drew pictures, for a sheet that does not say itself who made it.
 * Once in a game: the line belongs to the person then, who may reword or delete it. It has no licence, for
 * nobody wrote one down. Answers whether the line is new.
 */
export function creditAi(
  store: AiCreditStore,
  sheet: Pick<SpriteSetData, 'properties'> | undefined,
  language: string,
): boolean {
  const { id, words } = DRAWN_WITH_AI
  const { credits = [], properties = {} } = store.data ?? {}
  if (sheet?.properties?.author || properties[AI_WAS_NAMED] || credits.some((one) => one.id === id)) return false
  store.setCredits(addCredit(credits, { id, role: 'art', name: resolveText({ ...words }, language, 'en') }))
  store.editProjectProperties({ [AI_WAS_NAMED]: true })
  return true
}

/**
 * Swap the entry with `entry.id` in place. When a peer removed it while
 * the dialog was open the edit is kept as a new line rather than lost; what
 * they changed in it since `opened` stays where the dialog did not touch it.
 */
export function replaceCredit(list: readonly CreditEntry[], entry: CreditEntry, opened?: CreditEntry): CreditEntry[] {
  if (!list.some((c) => c.id === entry.id)) return [...list, entry]
  return list.map((c) => (c.id === entry.id ? (opened ? editedLike(c, opened, entry) : entry) : c))
}

/** Drop `id`; `null` when it is not in the list (nothing to remove, nothing to undo). */
export function removeCredit(list: readonly CreditEntry[], id: string): CreditEntry[] | null {
  return list.some((c) => c.id === id) ? list.filter((c) => c.id !== id) : null
}

/** The slice of the `ProjectStore` a credit is removed through. */
type CreditStore = Pick<ProjectStore, 'data' | 'setCredits'>

/** Remove a credit at once and offer Undo, which puts back that one only. */
export function removeCreditWithUndo(
  store: CreditStore,
  host: { reportCreditRemoved(name: string, offer: UndoOffer): void },
  id: string,
): void {
  const credits = () => store.data?.credits ?? []
  const index = credits().findIndex((credit) => credit.id === id)
  const removed = credits()[index]
  const next = removeCredit(credits(), id)
  if (!removed || !next) return
  store.setCredits(next)
  host.reportCreditRemoved(removed.name, {
    undo: () => void store.setCredits(restoreCredit(credits(), removed, index)),
    left: () => credits().some((credit) => credit.id === id),
  })
}

/** Put a removed entry back where it stood. What was added or changed since stays. */
export function restoreCredit(list: readonly CreditEntry[], entry: CreditEntry, index: number): CreditEntry[] {
  return [...list.slice(0, index), entry, ...list.slice(index)]
}
