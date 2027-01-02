import { describe, expect, it } from '@gjsify/unit'
import { blobShelf } from './sound-shelf.ts'

export default async () => {
  await describe('the sounds of somebody else in the memory of a page', async () => {
    await it('say what kind of file they are, and are let go at the end, each once', async () => {
      const { createObjectURL, revokeObjectURL } = URL
      const made: string[] = []
      const revoked: string[] = []
      URL.createObjectURL = ((blob: Blob) => `blob:${made.push(blob.type)}`) as typeof createObjectURL
      URL.revokeObjectURL = (url) => void revoked.push(url)
      try {
        const shelf = blobShelf()
        const urls = ['a.ogg', 'b.MP3', 'c.odd'].map((path) => shelf.keep(new Uint8Array([1]), path))
        expect([urls, made]).toStrictEqual([
          ['blob:1', 'blob:2', 'blob:3'],
          ['audio/ogg', 'audio/mpeg', ''],
        ])
        shelf.clear()
        shelf.clear()
        expect(revoked).toStrictEqual(urls)
      } finally {
        Object.assign(URL, { createObjectURL, revokeObjectURL })
      }
    })
  })
}
