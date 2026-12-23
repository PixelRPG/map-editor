import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@gjsify/unit'
import { builtinSoundBank, soundUrlResolver } from '@pixelrpg/engine'
import { pageAssetRoot } from './page-assets.ts'

/** `gjsify test` runs in the package directory; the specs read what `build` left there. */
const BUILT = join(process.cwd(), 'dist')
const SERVED = 'https://example.org/game/'

export default async () => {
  await describe('the built page', async () => {
    await it('holds every built-in sound where the page asks for it', async () => {
      const urlFor = soundUrlResolver(pageAssetRoot(`${SERVED}index.html`), (path) => path)
      const asked = builtinSoundBank().map((entry) => urlFor(entry) ?? entry.path)
      expect(asked.length > 0).toBe(true)
      expect(
        asked.filter((url) => !url.startsWith(SERVED) || !existsSync(join(BUILT, url.slice(SERVED.length)))),
      ).toStrictEqual([])
    })

    await it('ships the licences and the icon the page links to', async () => {
      const files = ['assets/sounds/LICENSE.txt', 'fonts/fusion-pixel/OFL.txt', 'favicon.svg']
      expect(files.filter((file) => !existsSync(join(BUILT, file)))).toStrictEqual([])
    })
  })
}
