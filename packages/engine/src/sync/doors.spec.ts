import { describe, expect, it } from '@gjsify/unit'

import { anyDoor, type OpenDoor } from './doors.ts'

/** A door that says what happens to it. */
function door(name: string, seen: string[], fails = false): OpenDoor {
  return async (roomId) => {
    if (fails) throw new Error(`${name} is stuck`)
    seen.push(`${name} opens for ${roomId}`)
    return {
      close: () => void seen.push(`${name} closes`),
      rest: (is) => void seen.push(`${name} ${is ? 'rests' : 'goes on'}`),
    }
  }
}

const ON = { onPeerConnected: () => {} }

export default async () => {
  await describe('several doors with one code', async () => {
    await it('open and close together', async () => {
      const seen: string[] = []
      const open = await anyDoor(door('a', seen), door('b', seen))('code', ON)
      open.close()
      expect(seen.join()).toBe('a opens for code,b opens for code,a closes,b closes')
    })

    await it('rest together, and one that has no list to go off needs to do nothing', async () => {
      const seen: string[] = []
      const plain: OpenDoor = async () => ({ close: () => {} })
      const open = await anyDoor(door('a', []), plain, door('b', seen))('code', ON)
      seen.length = 0
      open.rest?.(true)
      open.rest?.(false)
      open.close()
      expect(seen.join()).toBe('b rests,b goes on,b closes')
    })

    await it('are open when one of them is, and say why when none is', async () => {
      const seen: string[] = []
      const open = await anyDoor(door('a', seen, true), door('b', seen))('code', ON)
      open.close()
      expect(seen.join()).toBe('b opens for code,b closes')
      let why = ''
      await anyDoor(door('a', seen, true), door('b', seen, true))('code', ON).catch((error: Error) => {
        why = error.message
      })
      expect(why).toBe('a is stuck')
    })

    await it('need no WebRTC when one of them needs none', async () => {
      const whole = Object.assign(door('b', []), { isWholeLine: true as const })
      expect(anyDoor(door('a', []), whole).isWholeLine).toBe(true)
      expect(anyDoor(door('a', [])).isWholeLine).toBe(undefined)
    })
  })
}
