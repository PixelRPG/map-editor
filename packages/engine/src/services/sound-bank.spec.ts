import { describe, expect, it } from '@gjsify/unit'

import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { applySoundsSet, createSoundsSetOp, isProjectOp, SOUNDS_SET_KIND } from '../sync/project-operations.ts'
import type { GameProjectData, SoundEntry } from '../types/index.ts'
import { resolveSound, soundBankErrors, soundFilesToCheck } from './sound-bank.ts'

const theme: SoundEntry = {
  id: 'theme',
  name: { en: 'Village theme', de: 'Dorfmelodie' },
  path: 'sounds/theme.ogg',
  kind: 'music',
  license: 'CC0',
  licenseFile: 'sounds/theme.LICENSE.txt',
  url: 'https://example.org/theme',
  loop: true,
  volume: 0.5,
}
const step: SoundEntry = { id: 'step', name: 'Step', path: 'builtin:step', kind: 'sfx' }

function project(sounds?: unknown): GameProjectData {
  return {
    version: '1.0.0',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'm', initialX: 0, initialY: 0, initialDirection: 'down' },
    maps: [{ id: 'm', name: 'M', path: './m.json', type: 'map' }],
    spriteSets: [],
    ...(sounds === undefined ? {} : { sounds }),
  } as GameProjectData
}

export default async () => {
  await describe('sound bank', async () => {
    await it('resolves a sound by its stable id', async () => {
      const p = project([theme, step])
      expect(resolveSound(p, 'step')).toStrictEqual(step)
      expect(resolveSound(p, 'nope')).toBeUndefined()
      expect(resolveSound(project(), 'step')).toBeUndefined()
    })

    await it('reports no errors for a sound bank that is fine', async () => {
      expect(soundBankErrors(project([theme, step]))).toStrictEqual([])
      expect(soundBankErrors(project())).toStrictEqual([])
    })

    await it('reports a duplicate id, an unknown kind, an escaping path and a non-http url', async () => {
      const errors = soundBankErrors(
        project([
          theme,
          { ...theme },
          { ...step, id: 'a', kind: 'voice' },
          { ...step, id: 'b', path: '../outside.ogg' },
          { ...step, id: 'c', path: '/etc/x.ogg' },
          { ...step, id: 'd', url: 'javascript:alert(1)' },
        ]),
      )
      expect(errors.length).toBe(5)
      expect(errors[0]).toContain('duplicate id')
      expect(errors[1]).toContain('unknown kind')
      expect(errors[2]).toContain('inside the project')
      expect(errors[3]).toContain('inside the project')
      expect(errors[4]).toContain('http(s)')
    })

    await it('lists the declared files and skips builtin: paths', async () => {
      expect(soundFilesToCheck(project([theme, step]))).toStrictEqual(['sounds/theme.ogg', 'sounds/theme.LICENSE.txt'])
      expect(soundFilesToCheck(project())).toStrictEqual([])
    })

    await it('GameProjectFormat accepts a good bank and rejects a bad one', async () => {
      expect(GameProjectFormat.validate(project([theme, step]))).toBe(true)
      const back = GameProjectFormat.deserialize(GameProjectFormat.serialize(project([theme, step])))
      expect(back.sounds).toStrictEqual([theme, step])
      expect(() => GameProjectFormat.validate(project([theme, theme]))).toThrow()
      expect(() => GameProjectFormat.validate(project([{ ...step, path: '../x.ogg' }]))).toThrow()
      expect(() => GameProjectFormat.validate(project([{ ...step, kind: 'voice' }]))).toThrow()
      expect(() => GameProjectFormat.validate(project([{ ...step, volume: 2 }]))).toThrow()
      expect(() => GameProjectFormat.validate(project({}))).toThrow()
    })
  })

  await describe('sounds.set', async () => {
    await it('builds a project op recognised by isProjectOp', async () => {
      const op = createSoundsSetOp({ peerId: 'p1', seq: 1, sounds: [theme] })
      expect(op.kind).toBe(SOUNDS_SET_KIND)
      expect(op.kind).toBe('__project/sounds.set')
      expect(isProjectOp(op)).toBe(true)
    })

    await it('send → apply replaces the whole list and survives a JSON wire round-trip', async () => {
      const data = project([step])
      const op = createSoundsSetOp({ peerId: 'p1', seq: 2, sounds: [theme] })
      const wire = JSON.parse(JSON.stringify(op)) as typeof op
      applySoundsSet(data, wire.payload.sounds)
      expect(data.sounds).toStrictEqual([theme])
    })

    await it('is idempotent and an empty list clears the bank', async () => {
      const data = project()
      applySoundsSet(data, [theme, step])
      const once = structuredClone(data.sounds)
      applySoundsSet(data, [theme, step])
      expect(data.sounds).toStrictEqual(once)
      applySoundsSet(data, [])
      expect(data.sounds).toStrictEqual([])
    })

    await it('drops invalid peer entries, keeps the first of a duplicate id, and what this build does not know stays', async () => {
      const data = project()
      applySoundsSet(data, [
        { ...step, later: 'x' },
        { ...step, name: 'Again' },
        { ...step, id: 'x', path: '../escape.ogg' },
        { ...step, id: 'y', url: 'file:///etc/passwd' },
        'junk',
        null,
      ])
      expect(data.sounds as unknown).toStrictEqual([{ ...step, later: 'x' }])
    })
  })
}
