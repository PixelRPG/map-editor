import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectData, SpriteSetData } from '../types/index.ts'
import { bytesToBase64 } from '../utils/base64.ts'
import { fakePng } from '../utils/fake-png.fixture.ts'
import {
  fileNameProblem,
  fileProblem,
  MAX_FILE_BYTES,
  namedFiles,
  projectPathFrom,
  receivedFile,
  receivedSheet,
} from './received-file.ts'

const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0))

export default async () => {
  await describe('a file from somebody else', async () => {
    await it('is taken when its first bytes fit its ending', async () => {
      for (const [path, start] of [
        ['a.ogg', 'OggS\0\x02'],
        ['a.opus', 'OggS\0\x02'],
        ['a.wav', 'RIFF\x24\0\0\0WAVEfmt '],
        ['a.mp3', 'ID3\x04'],
        ['a.MP3', '\xff\xfb\x90\x64'],
        ['a.flac', 'fLaC\0'],
      ]) {
        expect(fileProblem(`sounds/${path}`, 'sound', bytes(start))).toBeNull()
      }
      expect(fileProblem('ui/title.png', 'picture', fakePng(320, 180))).toBeNull()
      expect(fileProblem('sounds/LICENSE.txt', 'text', new TextEncoder().encode('Frei für alle'))).toBeNull()
    })

    await it('is left out when it is something else than its ending says', async () => {
      const text = bytes('#!/bin/sh\necho hello world\n')
      for (const ending of ['ogg', 'opus', 'wav', 'mp3', 'flac']) {
        expect(fileProblem(`a.${ending}`, 'sound', text)).toBe('content')
        expect(fileProblem(`a.${ending}`, 'sound', new Uint8Array())).toBe('content')
      }
      expect(fileProblem('a.png', 'picture', bytes('OggS'))).toBe('content')
      expect(fileProblem('a.png', 'picture', fakePng(320, 180).slice(0, 40))).toBe('content')
      expect(fileProblem('a.txt', 'text', bytes('MZ\0\x03'))).toBe('content')
      expect(fileProblem('a.txt', 'text', bytes('\xff\xfe\xfd'))).toBe('content')
    })

    await it('is left out with an ending that is not on the list, or that belongs to another kind', async () => {
      for (const path of ['a.sh', 'a.desktop', 'a.ogg.exe', 'ogg', 'a.', 'a.constructor', 'a.svg', 'a.png']) {
        expect(fileProblem(path, 'sound', bytes('OggS'))).toBe('ending')
      }
      expect(fileNameProblem('game-project.json', 'text')).toBe('ending')
    })

    await it('is left out when it is too large, also a small picture that unpacks to a huge one', async () => {
      expect(fileNameProblem('a.ogg', 'sound', MAX_FILE_BYTES.sound)).toBeNull()
      expect(fileNameProblem('a.ogg', 'sound', MAX_FILE_BYTES.sound + 1)).toBe('size')
      expect(fileProblem('a.png', 'picture', fakePng(4096, 4096))).toBeNull()
      expect(fileProblem('a.png', 'picture', fakePng(4097, 1))).toBe('content')
      expect(fileProblem('a.png', 'picture', fakePng(0, 16))).toBe('content')
    })

    await it('is left out when its path leaves the project', async () => {
      for (const path of ['../a.ogg', '/a.ogg', 'C:/a.ogg', 'a\\b.ogg', 'https://a.example/a.ogg', 'x/%2e%2e/a.ogg']) {
        expect(fileProblem(path, 'sound', bytes('OggS'))).toBe('path')
      }
    })

    await it('is not decoded when it is no base64, or too long to be one', async () => {
      expect(receivedFile('a.ogg', 'sound', bytesToBase64(bytes('OggS')))).toStrictEqual(bytes('OggS'))
      for (const base64 of [undefined, 7, { length: 4 }, '***', 'A'.repeat((MAX_FILE_BYTES.text * 4) / 3 + 5)]) {
        expect(receivedFile('a.txt', 'text', base64)).toBeNull()
      }
    })
  })

  await describe('the files a game names', async () => {
    await it('are its own sounds, the title picture and the licence texts', async () => {
      const project = {
        sounds: [
          { id: 'step', name: 'Step', kind: 'sfx', path: 'builtin:step' },
          { id: 'dog', name: 'Dog', kind: 'sfx', path: './sounds/dog.ogg', licenseFile: 'sounds/dog.txt' },
        ],
        startup: { initialMapId: 'm', title: { image: { id: 't', type: 'image', path: 'ui/title.png' } } },
      } as unknown as GameProjectData
      const set = { id: 'rocks', properties: { licenseFile: 'rocks.LICENSE.txt' } } as unknown as SpriteSetData
      expect([...namedFiles(project, [{ path: './spritesets/rocks.json', data: set }])]).toStrictEqual([
        ['sounds/dog.ogg', 'sound'],
        ['sounds/dog.txt', 'text'],
        ['ui/title.png', 'picture'],
        ['spritesets/rocks.LICENSE.txt', 'text'],
      ])
      expect(namedFiles({ startup: { initialMapId: 'm' } } as GameProjectData).size).toBe(0)
    })

    await it('are never outside the project', async () => {
      const sounds = ['../../secret.ogg', '/etc/secret.ogg', 'file:///etc/secret.ogg'].map((path, i) => ({
        id: `${i}`,
        name: 'S',
        kind: 'sfx',
        path,
      }))
      const set = { id: 's', properties: { licenseFile: '../../notes.txt' } } as unknown as SpriteSetData
      const project = { sounds, startup: { initialMapId: 'm' } } as unknown as GameProjectData
      expect(namedFiles(project, [{ path: 'spritesets/s.json', data: set }]).size).toBe(0)
    })

    await it('have one path each, whoever names them', async () => {
      expect(projectPathFrom('./spritesets', '../ui/./a.png')).toBe('ui/a.png')
      expect(projectPathFrom('', './a//b.png')).toBe('a/b.png')
      expect(projectPathFrom('spritesets', '../../a.png')).toBeNull()
      expect(projectPathFrom('spritesets', '/a.png')).toBeNull()
      expect(projectPathFrom('spritesets', 'file:///a.png')).toBeNull()
    })
  })

  await describe('a sheet from somebody else', async () => {
    const withPicture = (path: string) =>
      ({ id: 'rocks', image: { id: 'main', type: 'image', path } }) as unknown as SpriteSetData
    const pathOf = (path: string) => receivedSheet(withPicture(path)).image?.path

    await it('keeps a picture beside it and one inside it', async () => {
      const inside = `data:image/png;base64,${bytesToBase64(fakePng(16, 16))}`
      for (const path of ['rocks.png', '../ui/rocks.png', inside]) expect(pathOf(path)).toBe(path)
      expect(receivedSheet({ id: 'none' } as SpriteSetData).image).toBe(undefined)
    })

    await it('gets no new address out of its own id', async () => {
      const sheet = { ...withPicture('https://a.example/rocks.png'), id: 'http:a.example?rocks' }
      expect(receivedSheet(sheet).image?.path).toBe('missing.png')
    })

    await it('loses every other address, so its picture is missing', async () => {
      for (const path of [
        'https://a.example/rocks.png',
        'HTTP://a.example/rocks.png',
        ' https://a.example/rocks.png',
        'ht\ttps://a.example/rocks.png',
        '//a.example/rocks.png',
        '\\\\a.example\\rocks.png',
        'file:///etc/rocks.png',
        'data:image/svg+xml;base64,AAAA',
        'data:image/png;base64,AAAA',
      ]) {
        expect(pathOf(path)).toBe('missing.png')
      }
    })
  })
}
