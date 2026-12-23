import { isProjectRelativePath } from '../types/data/SoundEntry.ts'
import { base64ToBytes } from '../utils/base64.ts'
import { SKIN_SHEET_SIZE } from './skin-sheet.ts'

/** Far more than a picture of this size needs, and little enough to take from anyone. */
export const MAX_SKIN_FILE_BYTES = 256 * 1024

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * What a PNG measures, or `null` when `bytes` are no complete PNG. Reads the
 * structure, not the pixels: a picture whose pixels are broken fails to load
 * later, and the base picture is drawn.
 */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (PNG_START.some((byte, i) => bytes[i] !== byte)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let size: { width: number; height: number } | null = null
  let pixels = false
  // A chunk: length, name, that many bytes, checksum.
  for (let at = PNG_START.length; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at)
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (at + 12 + length > bytes.length) return null
    if (!size) {
      if (name !== 'IHDR' || length !== 13) return null
      size = { width: view.getUint32(at + 8), height: view.getUint32(at + 12) }
    }
    if (name === 'IDAT') pixels = true
    if (name === 'IEND') return pixels ? size : null
    at += 12 + length
  }
  return null
}

/** Whether a project's skin picture may be stored and sent under `path`. */
export function isSkinFilePath(path: unknown): path is string {
  return isProjectRelativePath(path) && /\.png$/i.test(path)
}

/** Whether `bytes` are a skin picture: a PNG as large as the sheet. */
export function isSkinFile(bytes: Uint8Array): boolean {
  const size = bytes.length <= MAX_SKIN_FILE_BYTES ? pngSize(bytes) : null
  return size?.width === SKIN_SHEET_SIZE.width && size.height === SKIN_SHEET_SIZE.height
}

/** The bytes of a skin picture somebody sent, or `null` when it is none. */
export function receivedSkinFile(base64: unknown): Uint8Array | null {
  if (typeof base64 !== 'string' || base64.length > (MAX_SKIN_FILE_BYTES * 4) / 3 + 4) return null
  try {
    const bytes = base64ToBytes(base64)
    return isSkinFile(bytes) ? bytes : null
  } catch {
    return null
  }
}
