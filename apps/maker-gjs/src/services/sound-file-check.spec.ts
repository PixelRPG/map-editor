import { describe, expect, it } from '@gjsify/unit'

import { checkSoundFile, type LookAtFile } from './sound-file-check.ts'

const MB = 1024 * 1024
const MP3 = new TextEncoder().encode('ID3 and a song')

function file({ size = MP3.length, bytes = MP3, seconds = 2 as number | null }) {
  const asked: string[] = []
  const look: LookAtFile = {
    size: async () => {
      asked.push('size')
      return size
    },
    read: async () => {
      asked.push('read')
      return bytes
    },
    seconds: async (most) => {
      asked.push('seconds')
      return seconds && Math.min(most, seconds)
    },
  }
  return { look, asked }
}

export default async () => {
  await describe('a file somebody adds as a sound', async () => {
    await it('is taken with its bytes', async () => {
      expect(await checkSoundFile('Dog.MP3', 'sfx', file({}).look)).toBe(MP3)
    })

    await it('is never read when it is too large or has another ending', async () => {
      const song = file({ size: 60 * MB })
      expect(await checkSoundFile('song.mp3', 'music', song.look)).toBe('too-large')
      const film = file({ size: 900 * MB })
      expect(await checkSoundFile('film.mp4', 'music', film.look)).toBe('no-sound')
      expect([song.asked, film.asked]).toStrictEqual([['size'], ['size']])
    })

    await it('is not taken when it only has the name of one, or nothing to hear', async () => {
      const letter = file({ bytes: new TextEncoder().encode('Dear Mia') })
      expect(await checkSoundFile('letter.mp3', 'sfx', letter.look)).toBe('no-sound')
      expect(await checkSoundFile('broken.mp3', 'sfx', file({ seconds: null }).look)).toBe('no-sound')
    })

    await it('may be long as music, but not as a noise', async () => {
      const song = { seconds: 200 }
      expect(await checkSoundFile('song.mp3', 'music', file(song).look)).toBe(MP3)
      expect(await checkSoundFile('song.mp3', 'sfx', file(song).look)).toBe('too-long')
    })
  })
}
