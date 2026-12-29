import { existsSync, readFileSync } from 'node:fs'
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

    await it('has nothing in it that could open a line, for a game somebody just plays', async () => {
      // Found in `line.js`, so these are the words a line cannot do without.
      const words = ['RTCPeerConnection', 'createDataChannel', 'WebSocket', 'iceServers']
      const wordsIn = (file: string) => words.filter((word) => readFileSync(join(BUILT, file), 'utf8').includes(word))
      expect(wordsIn('line.js')).toStrictEqual(words)
      expect(wordsIn('main.js')).toStrictEqual([])
      const loaded = ['main.js', 'index.html'].filter((file) =>
        /\bline\.js/.test(readFileSync(join(BUILT, file), 'utf8')),
      )
      expect(loaded).toStrictEqual([])
    })

    await it('keeps the line apart from the engine', async () => {
      // The whole engine has 1.4 MB: 60 KB are the line, and no Excalibur came along.
      expect(readFileSync(join(BUILT, 'line.js')).length < 60_000).toBe(true)
    })

    await it('ships the licences and the icon the page links to', async () => {
      const files = ['assets/sounds/LICENSE.txt', 'fonts/fusion-pixel/OFL.txt', 'favicon.svg']
      expect(files.filter((file) => !existsSync(join(BUILT, file)))).toStrictEqual([])
    })
  })
}
