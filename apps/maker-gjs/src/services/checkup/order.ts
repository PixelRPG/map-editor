import type { CheckupFact, CheckupRow, CheckupSeverity } from './row.ts'

type Kind = CheckupFact['kind']

/** "Ready to play" or what is wrong, problems first; what is no fault stands below. */
const SEVERITIES: readonly CheckupSeverity[] = ['ready', 'problem', 'hint', 'note']

/** Takes a list only when no kind is missing in it. */
const everyKind = <const T extends readonly Kind[]>(
  kinds: T & (Exclude<Kind, T[number]> extends never ? T : { readonly missing: Exclude<Kind, T[number]> }),
): readonly Kind[] => kinds

/** The order of the page. It is fixed, so the rows do not reshuffle while somebody works through them. */
const KINDS = everyKind([
  'ready',
  'no-hero',
  'no-start-map',
  'starts-in-wall',
  'start-shut-in',
  'no-end',
  'stays-shut',
  'takes-nowhere',
  'gone-too-early',
  'held-gate',
  'alone-no-end',
  'map-missing',
  'map-parts-unread',
  'entries-unread',
  'door-goes-nowhere',
  'more-doors',
  'leads-beyond',
  'arrives-in-wall',
  'walled-in',
  'picture-missing',
  'pieces-unread',
  'buildings-unread',
  'hard-to-read',
  'silent',
  'silent-here',
  'hero-cannot-fight',
  'hero-holds-nothing',
  'player-cannot-fight',
  'old-bridges',
  'half-enemy',
  'half-enemy-here',
  'beyond-map',
  'out-of-reach',
  'on-wall',
  'without-words',
  'empty-line',
  'never-lifted',
  'gold-in-vain',
  'asks-for-gold',
  'seen-at-start',
  'system-off',
  'enemy-unseen',
  'person-unseen',
  'picture-gone',
  'task-lost-ref',
  'task-never-done',
  'more-tasks-never-done',
  'round-and-round',
  'unfinished',
  'item-nobody-gives',
  'more-items-nobody-gives',
  'too-few-keys',
  'more-too-few-keys',
  'asks-for-nobody',
  'asks-for-absent',
  'waits-in-vain',
  'asks-for-too-many',
  'asks-for-gone-task',
  'asks-for-gone-answer',
  'needs-gone-thing',
  'never-happens',
  'never-its-turn',
  'two-starts',
  'no-stops',
  'more-no-stops',
  'things-gone',
  'tiles-gone',
  'ground-holes',
  'texts-missing',
  'map-unreachable',
  'more-unreachable',
  'maps-apart',
  'no-end-yet',
  'left-to-do',
])

/** Rows in the order of the page. Those of one kind stay as they come. */
export function inOrder(rows: readonly CheckupRow[]): CheckupRow[] {
  const placeOf = ({ severity, fact }: CheckupRow) =>
    SEVERITIES.indexOf(severity) * KINDS.length + KINDS.indexOf(fact.kind)
  return rows.toSorted((a, b) => placeOf(a) - placeOf(b))
}
