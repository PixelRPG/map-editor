import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import { paintBaseSkin, pngSize, resolveUiSkin, SKIN_SHEET_SIZE } from '@pixelrpg/engine'

import { importSkinFile, skinTemplate } from './skin-import.ts'

const SMALL =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR42mM4ISf3nxLMMGrAqAGjBgwXAwAG2gMfkOrhWAAAAABJRU5ErkJggg=='

/** Node stubs `gi://`: no textures there. */
const hasGdk = typeof (GLib as { base64_decode?: unknown }).base64_decode === 'function'

export default async () => {
  await describe('importSkinFile', async () => {
    await it('says what is wrong with a file', async () => {
      expect(importSkinFile(new TextEncoder().encode('no picture'))).toStrictEqual({ kind: 'no-picture' })
      const small = Uint8Array.from(atob(SMALL), (letter) => letter.charCodeAt(0))
      expect(importSkinFile(small)).toStrictEqual({ kind: 'wrong-size', width: 16, height: 16 })
    })

    if (!hasGdk) return
    await it('takes the template back, and the same file twice as the same bytes', async () => {
      const template = skinTemplate(paintBaseSkin(resolveUiSkin({ base: 'wood' })))
      expect(pngSize(template)).toStrictEqual({ ...SKIN_SHEET_SIZE })
      const imported = importSkinFile(template)
      expect(imported instanceof Uint8Array && pngSize(imported)).toStrictEqual({ ...SKIN_SHEET_SIZE })
      expect(importSkinFile(template)).toStrictEqual(imported)
    })

    await it('refuses a picture that is built right but cannot be decoded', async () => {
      const broken = skinTemplate(paintBaseSkin(resolveUiSkin(undefined))).slice()
      const at = [...broken].findIndex((_byte, i) => String.fromCharCode(...broken.subarray(i, i + 4)) === 'IDAT')
      broken.fill(255, at + 4, at + 40)
      expect(importSkinFile(broken)).toStrictEqual({ kind: 'no-picture' })
    })
  })
}
