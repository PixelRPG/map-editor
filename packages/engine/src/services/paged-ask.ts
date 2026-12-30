import { ASK_MAX_OPTIONS, type ActionData, type AskOption } from '../types/data/ActionData.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'

/**
 * The one paging shape every generated list shares (the bag, a shop's
 * buy and sell lists): at most four answers, three entries and "More…"
 * while more follow, "Close" as the way out when there is room.
 */

const TEXT = {
  more: { en: 'More…', de: 'Mehr…' },
  close: { en: 'Close', de: 'Schließen' },
} as const satisfies Record<string, LocalizedText>

/** Answers of a page that lists entries and leads on: one answer is spent on "More…". */
const PAGED_ASK_PAGE_SIZE = ASK_MAX_OPTIONS - 1

export interface PagedAskSpec<E> {
  entries: readonly E[]
  prompt: LocalizedText
  /** Ids of the generated asks and options start with this. */
  idPrefix: string
  /** The answer one entry becomes. */
  optionOf: (entry: E) => AskOption
}

/** The questions made here. On a full page nothing says "never mind", though every one of them may be left. */
const made = new WeakSet<ActionData>()

/** Whether `ask` only shows a list, so that whoever is not there picks nothing of it. */
export function isPagedAsk(ask: ActionData): boolean {
  return made.has(ask)
}

/** The `ask` for page `n` of `spec.entries` (the later pages hang off its "More…"). */
export function pagedAsk<E>(spec: PagedAskSpec<E>, n = 0): ActionData {
  const { entries, prompt, idPrefix, optionOf } = spec
  const last = entries.length <= ASK_MAX_OPTIONS
  const shown = last ? entries : entries.slice(0, PAGED_ASK_PAGE_SIZE)
  const options: AskOption[] = shown.map(optionOf)
  let cancelOptionId: string | undefined
  if (!last) {
    options.push({
      id: `${idPrefix}-more-${n}`,
      label: TEXT.more,
      actions: [pagedAsk({ ...spec, entries: entries.slice(PAGED_ASK_PAGE_SIZE) }, n + 1)],
    })
  } else if (options.length < ASK_MAX_OPTIONS) {
    cancelOptionId = `${idPrefix}-close-${n}`
    options.push({ id: cancelOptionId, label: TEXT.close, actions: [] })
  }
  const ask: ActionData = {
    id: `${idPrefix}-ask-${n}`,
    type: 'ask',
    prompt,
    options,
    ...(cancelOptionId !== undefined ? { cancelOptionId } : {}),
  }
  made.add(ask)
  return ask
}
