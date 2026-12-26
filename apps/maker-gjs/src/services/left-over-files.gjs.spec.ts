import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { leftOverFiles, putLeftOversAway } from './left-over-files.ts'

const MARK = '0123456789abcdef'
const SKIN = `ui/skin-${MARK}.png`
const TITLE = `title/picture-${MARK}.png`
const SOUND = `sounds/door-2-${MARK}.ogg`
const DAY = 24 * 60 * 60

const today = () => Date.now() / 1000
const isThere = (path: string) => GLib.file_test(path, GLib.FileTest.EXISTS)

/** A game in a folder of its own with `files` by path and content. */
function gameWith(files: Record<string, string>): string {
  const dir = GLib.dir_make_tmp('pixelrpg-left-over-XXXXXX')
  for (const [path, text] of Object.entries({ 'game-project.json': '{}', ...files })) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(`${dir}/${path}`), 0o700)
    GLib.file_set_contents(`${dir}/${path}`, text)
  }
  return dir
}

const OWN = { [SKIN]: 'skin', [TITLE]: 'title', [SOUND]: 'sound' }

/** Where `file` of `game` lies in the cache when it was put away at `now`. */
function awayPath(game: string, file: string, now: number): string {
  const mark = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, game, -1)?.slice(0, 8)
  const day = new Date(now * 1000).toISOString().slice(0, 10)
  const folder = `${GLib.path_get_basename(game)}-${mark}`
  return `${GLib.get_user_cache_dir()}/pixelrpg-maker/left-over/${day}/${folder}/${file}`
}

export default async () => {
  await on('Gjs', async () => {
    await describe('files a game no longer uses', async () => {
      const later = today() + 2 * DAY

      await it('are the app’s own that nothing names', async () => {
        expect(leftOverFiles(gameWith(OWN), later).sort()).toStrictEqual([SOUND, TITLE, SKIN])
      })

      await it('are not those that any file of the game names, a broken one too', async () => {
        const game = gameWith({
          ...OWN,
          'game-project.json': `{"sounds":[{"path":"${SOUND}"}]}`,
          'maps/town.json': `{"own": "../${SKIN}"`,
          'more/deep/unknown.json': `["${TITLE}"]`,
        })
        expect(leftOverFiles(game, later)).toStrictEqual([])
      })

      await it('are never files the person put there', async () => {
        const game = gameWith({
          'sounds/door.ogg': '',
          'sounds/notes-0123456789abcdef.txt': '',
          'ui/skin-old.png': '',
          [`skin-${MARK}.png`]: '',
          [`maps/skin-${MARK}.png`]: '',
          [`ui/mine/skin-${MARK}.png`]: '',
        })
        expect(leftOverFiles(game, later)).toStrictEqual([])
      })

      await it('are never from the last day', async () => {
        expect(leftOverFiles(gameWith(OWN), today() + DAY / 2)).toStrictEqual([])
      })

      await it('stay where a folder of the game leads elsewhere', async () => {
        const other = gameWith({ 'sound.json': `"${SOUND}"` })
        const game = gameWith(OWN)
        GLib.spawn_command_line_sync(`ln -s ${other} ${game}/maps`)
        putLeftOversAway(game, later)
        expect(isThere(`${game}/${SOUND}`)).toBe(true)
      })

      await it('move to the cache, and are gone from there after a month', async () => {
        const game = gameWith({ ...OWN, 'maps/town.json': `"${SKIN}"` })
        putLeftOversAway(game, later)
        expect(isThere(`${game}/${SKIN}`)).toBe(true)
        expect(isThere(`${game}/${SOUND}`)).toBe(false)
        const away = awayPath(game, SOUND, later)
        expect(new TextDecoder().decode(GLib.file_get_contents(away)[1])).toBe('sound')

        putLeftOversAway(gameWith({}), later + 29 * DAY)
        expect(isThere(away)).toBe(true)
        putLeftOversAway(gameWith({}), later + 32 * DAY)
        expect(isThere(away)).toBe(false)
      })
    })
  })
}
