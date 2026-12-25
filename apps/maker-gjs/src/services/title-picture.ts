import GdkPixbuf from '@girs/gdkpixbuf-2.0'

/** As large as a screen: more would only make the game heavier, and a friend takes no picture that is much larger. */
const LONGEST_SIDE = 1920

/** The picture file `path` as a PNG for the title page, `null` when it is none. A photo stands as it was taken. */
export function titlePicture(path: string): Uint8Array | null {
  try {
    const read = GdkPixbuf.Pixbuf.new_from_file(path)
    const picture = read?.apply_embedded_orientation() ?? read
    if (!picture) return null
    const [width, height] = [picture.get_width(), picture.get_height()]
    const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height))
    const side = (length: number) => Math.max(1, Math.round(length * scale))
    const fitting = scale < 1 ? picture.scale_simple(side(width), side(height), GdkPixbuf.InterpType.BILINEAR) : picture
    const [isSaved, png] = fitting?.save_to_bufferv('png', [], []) ?? [false, null]
    return isSaved && png ? png : null
  } catch (error) {
    console.warn('[TitlePicture] Cannot read the picture:', error)
    return null
  }
}
