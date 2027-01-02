/**
 * Recording a sound and Game › Sounds on real widgets, with a made-up
 * microphone. Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Sounds of one’s own', async () => {
    const probe = isGjs ? await import('./own-sounds.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the microphone, the window, the page')
      return
    }

    await it('listens between two taps, plays what it heard and hands it over with its name', async () => {
      const window = probe.openRecorder()
      expect(window.width() <= 360).toBe(true)
      expect(window.opened()).toBe(0)
      expect(window.words()).toContain('Tap the button and make a noise.')
      window.press('Record')
      await window.until(() => window.words().includes('I can hear you!'))
      expect(window.isOpen()).toBe(true)
      expect(window.words()).toContain('0 of 10 seconds')
      window.press('Stop')
      await window.until(() => window.has('Take this'))
      expect(window.isOpen()).toBe(false)
      expect(window.played.length).toBe(1)
      window.press('Stop')
      window.press('Listen')
      expect(window.played.map((what) => what.split(' ')[0])).toStrictEqual(['play', 'stop', 'play'])
      expect(window.width() <= 360).toBe(true)
      expect(window.taken()).toBe(undefined)
      window.type('Bello')
      window.press('Take this')
      await window.until(() => window.taken() !== undefined)
      const taken = window.taken()
      expect(taken && taken !== 'file' && taken.name).toBe('Bello')
      window.destroy()
    })

    await it('forgets the first one at "Once more", and all of it when it is closed', async () => {
      const window = probe.openRecorder()
      window.press('Record')
      await window.until(() => window.words().includes('I can hear you!'))
      window.press('Stop')
      await window.until(() => window.has('Once more'))
      window.press('Once more')
      await window.until(window.isOpen)
      expect(window.opened()).toBe(2)
      expect(window.has('Take this')).toBe(false)
      await window.close()
      expect(window.isOpen()).toBe(false)
      expect(window.taken()).toBeNull()
      window.destroy()
    })

    await it('says it when it heard nothing, and lets one try again', async () => {
      const window = probe.openRecorder({ loud: 0.001 })
      window.press('Record')
      await window.until(window.isOpen)
      expect(window.words()).toContain('I do not hear anything yet.')
      window.press('Stop')
      await window.until(() => window.has('Record'))
      expect(window.words()).toContain('I did not hear anything. Go closer to the microphone and try again.')
      await window.close()
      window.destroy()
    })

    await it('says it without a microphone or an encoder, and leaves the way with a file', async () => {
      const deaf = probe.openRecorder({ synthetic: true })
      deaf.press('Record')
      await deaf.until(() => deaf.has('Choose a file'))
      expect(deaf.words().some((line) => line.startsWith('I cannot find a microphone'))).toBe(true)
      deaf.press('Choose a file')
      await deaf.until(() => deaf.taken() !== undefined)
      expect(deaf.taken()).toBe('file')
      deaf.destroy()
      const mute = probe.openRecorder({ encodes: false })
      // Said before anybody has made a noise for nothing.
      expect(mute.has('Record')).toBe(false)
      expect(mute.has('Choose a file')).toBe(true)
      await mute.close()
      mute.destroy()
    })

    for (const how of ['page', 'map', 'run', 'quit'] as const) {
      const words = { page: 'the page changes', map: 'a map opens', run: 'a run starts', quit: 'the app goes' }[how]
      await it(`closes the microphone when ${words}`, async () => {
        expect(await probe.leaveWhileRecording(how)).toStrictEqual([true, false])
      })
    }

    await it('calls a recording by the next free number, and music by its own', async () => {
      const window = probe.soundsOfWindow()
      expect(window.nextName('sfx', [])).toBe('My sound 1')
      expect(window.nextName('sfx', ['My sound 1', 'My sound 3', 'My music 2'])).toBe('My sound 2')
      expect(window.nextName('music', ['My music 1', 'My sound 2'])).toBe('My music 2')
      window.close()
    })

    await it('says why a file is not taken, with its very name, and puts in what is', async () => {
      const window = probe.soundsOfWindow()
      for (const problem of ['no-sound', 'too-large', 'too-long'] as const) window.report(problem)
      expect(window.add()).toBe('bark')
      expect(window.log).toStrictEqual([
        'There is no sound in “Bello $& 50%d.mp3” that a game can play.',
        '“Bello $& 50%d.mp3” is too big. A sound can be 10 MB at most.',
        '“Bello $& 50%d.mp3” is longer than 30 seconds. Add it as music instead.',
        'sfx bello.mp3 3 Bello',
      ])
      window.close()
    })

    await it('plays a recording as loud as the person plays their games now', async () => {
      const window = probe.soundsOfWindow()
      expect(window.loudness({ muted: false, volumeMaster: 0.5, volumeEffects: 0.5 })).toBe(0.25)
      expect(window.loudness({ muted: true, volumeMaster: 0.5, volumeEffects: 0.5 })).toBe(0)
      window.close()
    })

    await it('lists the sounds of the game within the width of a phone', async () => {
      const page = probe.openSounds()
      expect(page.width() <= 360).toBe(true)
      expect(page.words()).toContain('Used in 2 places')
      expect(page.words()).toContain('Music · Not used yet')
      expect(page.roles()).toStrictEqual(['Bello bellt hinter dem Gartenzaun', 'No sound', 'No sound', 'No sound'])
      // A new one comes below the button that made it.
      expect(page.words().indexOf('Record a sound…') < page.words().indexOf('Bello bellt hinter dem Gartenzaun')).toBe(
        true,
      )
      page.play()
      page.record()
      expect(page.log).toStrictEqual(['play bark', 'record sfx'])
      page.close()
    })

    await it('offers the sounds of carrying only in a game that has it', async () => {
      const page = probe.openSounds()
      expect(page.carrying(false)).toStrictEqual([])
      expect(page.carrying(true)).toStrictEqual([
        'No sound',
        'Bello bellt hinter dem Gartenzaun',
        'No sound',
        'No sound',
        'No sound',
      ])
      expect(page.width() <= 360).toBe(true)
      expect(page.carrying(false)).toStrictEqual([])
      page.close()
    })

    await it('says where a sound is played before it can go, and removes one nothing plays', async () => {
      const page = probe.openSounds()
      const [used, unused] = page.remove()
      expect(used?.split('\n')).toStrictEqual([
        '“Bello bellt hinter dem Gartenzaun” is still in use',
        'Bello: Plays it, on Garten',
        'Hunde: When somebody is hit',
        'Choose another sound there first. Then you can delete this one.',
      ])
      expect(unused).toBeNull()
      expect(page.log).toStrictEqual(['remove song'])
      expect(page.empty().some((line) => line.startsWith('You have no sounds'))).toBe(true)
      page.close()
    })
  })
}
