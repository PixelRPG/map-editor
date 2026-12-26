import { describe, expect, it } from '@gjsify/unit'

import { type OpenRecording, type Recording, SoundMaker, type SoundTools } from './sound-maker.ts'

const MP3 = new TextEncoder().encode('ID3 and a bark')

function maker(size = MP3.length) {
  const log: string[] = []
  let answer: (taken: Recording | 'file' | null) => void = () => {}
  const tools = {
    lookAt: () => ({ size: async () => size, read: async () => MP3, seconds: async () => 1 }),
  } as unknown as SoundTools
  const sounds = new SoundMaker<string>({
    tools: async () => tools,
    present: ({ kind, limitSeconds, name }): OpenRecording => {
      log.push(`open ${kind} ${limitSeconds} ${name}`)
      return {
        taken: new Promise((resolve) => {
          answer = resolve
        }),
        stopListening: () => void log.push('stop'),
      }
    },
    chooseFile: (_parent, onChosen) => onChosen('/music/dog.mp3'),
    nextName: () => 'My sound 1',
    add: (kind, fileName, _bytes, own) => {
      log.push(`add ${kind} ${fileName} ${own ?? '-'}`)
      return 'id'
    },
    report: (problem, fileName) => void log.push(`${problem} ${fileName}`),
  })
  const recording = async () => {
    const taken = sounds.record('sfx', 'row')
    await Promise.resolve()
    await Promise.resolve()
    return { taken, close: (how: Recording | 'file' | null) => answer(how) }
  }
  return { sounds, log, recording }
}

export default async () => {
  await describe('a sound of one’s own', async () => {
    await it('is stored only when somebody takes the recording', async () => {
      const { log, recording } = maker()
      const left = await recording()
      left.close(null)
      expect(await left.taken).toBeNull()
      expect(log).toStrictEqual(['open sfx 10 My sound 1'])
      const kept = await recording()
      kept.close({ name: 'Bello', file: MP3 })
      expect(await kept.taken).toBe('id')
      expect(log.at(-1)).toBe('add sfx recording.mp3 Bello')
    })

    await it('can still come from a file where nothing can be recorded', async () => {
      const { log, recording } = maker()
      const { taken, close } = await recording()
      close('file')
      expect(await taken).toBe('id')
      expect(log.at(-1)).toBe('add sfx dog.mp3 -')
    })

    await it('says why a file is not taken', async () => {
      const { sounds, log } = maker(60 * 1024 * 1024)
      expect(await sounds.addFile('music', '/music/long song.mp3')).toBeNull()
      expect(log).toStrictEqual(['too-large long song.mp3'])
    })

    await it('lets go of the microphone when the window says so, and only while one is open', async () => {
      const { sounds, log, recording } = maker()
      sounds.stopListening()
      const { taken, close } = await recording()
      sounds.stopListening()
      expect(log.slice(1)).toStrictEqual(['stop'])
      // A second tap opens no second window.
      expect(await sounds.record('sfx', 'row')).toBeNull()
      close(null)
      await taken
      sounds.stopListening()
      expect(log).toHaveLength(2)
    })
  })
}
