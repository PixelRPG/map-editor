import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import { emptyFriendsSounds, friendsSounds } from './friends-sounds.disk.ts'

const namesIn = (folder: string) => {
  const dir = GLib.Dir.open(folder, 0)
  const names: string[] = []
  for (let name = dir.read_name(); name !== null; name = dir.read_name()) names.push(name)
  dir.close()
  return names
}

export default async () => {
  await describe('the sounds of a run somebody else leads', async () => {
    const folder = GLib.build_filenamev([GLib.get_user_cache_dir(), 'friends-sounds-spec'])

    await it('are files with names of our own, and go with the run', async () => {
      const shelf = friendsSounds(folder)
      const other = friendsSounds(folder)
      const files = ['../../evil.ogg', '/etc/passwd', 'a.ogg'].map((path) =>
        shelf.keep(new Uint8Array([1, 2, 3]), path),
      )
      const theirs = other.keep(new Uint8Array([4]), 'a.ogg')
      expect(files.every((file) => /^\d+$/.test(GLib.path_get_basename(file)))).toBe(true)
      expect(files.every((file) => GLib.path_get_dirname(file) === folder)).toBe(true)
      expect([...GLib.file_get_contents(files[2])[1]]).toStrictEqual([1, 2, 3])
      shelf.clear()
      expect(namesIn(folder)).toStrictEqual([GLib.path_get_basename(theirs)])
    })

    await it('that a crash has left go as well', async () => {
      friendsSounds(folder).keep(new Uint8Array([1]), 'a.ogg')
      emptyFriendsSounds(folder)
      expect(namesIn(folder)).toStrictEqual([])
      // There is none yet on most devices.
      emptyFriendsSounds(`${folder}-never`)
    })
  })
}
