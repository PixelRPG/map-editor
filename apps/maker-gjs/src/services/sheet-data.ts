import { isSameValue, type SpriteSetData, SpriteSetFormat } from '@pixelrpg/engine'

/** A sheet and the file of its picture, as far as they could be read. */
export interface ReadSheet {
  readonly data: SpriteSetData | undefined
  readonly image: Uint8Array | null
}

/** A deleted sheet, as both sides of a session remember it while the game is open. `DeletedParts` keeps it for longer. */
export interface RememberedSheet {
  readonly by: 'us' | 'friend'
  /** The maps it was on, and those a friend put it on meanwhile. */
  readonly onMaps: Set<string>
  data: SpriteSetData | undefined
  image: Uint8Array | null
}

/** Whether a file can hold it: what a friend sends may be anything. */
export function isSheet(value: unknown): value is SpriteSetData {
  try {
    SpriteSetFormat.serialize(value as SpriteSetData)
    return true
  } catch {
    return false
  }
}

/** Whether both are the same under the id `id`, also in what somebody drew: a stroke changes the picture alone. */
export function isSameSheet(id: string, one: ReadSheet, other: ReadSheet): boolean {
  if (!one.data || !other.data || !isSameValue({ ...one.data, id }, { ...other.data, id })) return false
  const [bytes, others] = [one.image, other.image]
  return !!bytes && bytes.length === others?.length && bytes.every((byte, at) => byte === others[at])
}
