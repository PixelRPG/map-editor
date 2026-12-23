import { describe, expect, it } from '@gjsify/unit'
import { bytesToBase64 } from '../utils/base64.ts'
import { isSkinFile, isSkinFilePath, MAX_SKIN_FILE_BYTES, pngSize, receivedSkinFile } from './skin-file.ts'
import { fakePng } from '../utils/fake-png.fixture.ts'

export default async () => {
  await describe('pngSize', async () => {
    await it('reads the size of a whole PNG only', async () => {
      const png = fakePng(144, 40)
      expect(pngSize(png)).toStrictEqual({ width: 144, height: 40 })
      expect(pngSize(png.subarray(0, png.length - 1))).toBeNull()
      expect(pngSize(png.subarray(0, 40))).toBeNull()
      expect(pngSize(new TextEncoder().encode('{"not": "a picture"}'))).toBeNull()
      expect(pngSize(new Uint8Array())).toBeNull()
    })
  })

  await describe('skin files', async () => {
    await it('have the size of the sheet and a limit in bytes', async () => {
      expect(isSkinFile(fakePng(144, 40))).toBe(true)
      expect(isSkinFile(fakePng(40, 144))).toBe(false)
      expect(isSkinFile(fakePng(144, 40, MAX_SKIN_FILE_BYTES))).toBe(false)
    })

    await it('stay inside the project', async () => {
      expect(isSkinFilePath('ui/skin-1.png')).toBe(true)
      for (const path of [
        '../skin.png',
        '/tmp/skin.png',
        'ui/%2e%2e/skin.png',
        'game-project.json',
        'C:/skin.png',
        7,
      ]) {
        expect(isSkinFilePath(path)).toBe(false)
      }
    })

    await it('are checked when somebody sends one', async () => {
      const png = fakePng(144, 40)
      expect(receivedSkinFile(bytesToBase64(png))).toStrictEqual(png)
      for (const bad of [bytesToBase64(fakePng(16, 16)), 'AAAA', '%%%', '', null, { length: 1 }]) {
        expect(receivedSkinFile(bad)).toBeNull()
      }
    })
  })
}
