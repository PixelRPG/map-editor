/**
 * The id rules every named piece of project data shares (flags, items,
 * routines): one pattern, one slug, one way to find a free id.
 */

/** What a project-data id may look like. */
export const STABLE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** Is `value` an id project data may carry? */
export function isStableId(value: unknown): value is string {
  return typeof value === 'string' && STABLE_ID.test(value)
}

/** FNV-1a, 32 bit — a stable, dependency-free hash for ids. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * The id a free-text name becomes. Deterministic and idempotent: a name
 * that already looks like an id is kept as it is, any other name becomes
 * a readable slug (or `fallback`) plus a hash of the original, so two
 * names never share an id.
 */
export function stableIdFromName(name: string, fallback: string): string {
  if (STABLE_ID.test(name)) return name
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return `${slug || fallback}-${fnv1a(name)}`
}

/** `base`, or `base` with the first counter that no entry of `list` uses. */
export function unusedId(list: readonly { id: string }[], base: string): string {
  const taken = new Set(list.map((entry) => entry.id))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 58)}-${n}`
    if (!taken.has(candidate)) return candidate
  }
}
