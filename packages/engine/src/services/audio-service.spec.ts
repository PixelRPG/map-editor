import { describe, expect, it } from '@gjsify/unit'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { soundUrlResolver } from './audio-service.ts'

const entry = (path: string) => ({ id: 'x', path, kind: 'sfx' }) as unknown as SoundEntry

export default async () => {
  await describe('soundUrlResolver', async () => {
    await it('puts builtin sounds under the asset root as file URLs', async () => {
      const url = soundUrlResolver('/pkg/engine/', (p) => p)(entry('builtin:chest'))
      expect(url).toBe('file:///pkg/engine/assets/sounds/chest.ogg')
    })

    await it('says nothing for a builtin without a root or an unknown id', async () => {
      expect(soundUrlResolver(undefined, (p) => p)(entry('builtin:chest'))).toBeUndefined()
      expect(soundUrlResolver('/r', (p) => p)(entry('builtin:nope'))).toBeUndefined()
    })

    await it('resolves project paths through the project', async () => {
      expect(soundUrlResolver(undefined, (p) => `/proj/${p}`)(entry('sounds/a.ogg'))).toBe('file:///proj/sounds/a.ogg')
    })
  })
}
