import { describe, expect, it } from '@gjsify/unit'
import { endStream } from './end-stream.ts'

/** The element of a browser, as far as `endStream` knows it. */
class Element extends EventTarget {
  readonly seen: string[] = []
  constructor(
    public readyState: number,
    public networkState: number | undefined,
  ) {
    super()
  }
  removeAttribute(name: string) {
    this.seen.push(`without ${name}`)
  }
  load() {
    this.seen.push('lets go')
  }
}

const GONE = ['without src', 'lets go']
const end = (element: unknown) => endStream(element as HTMLAudioElement)

export default async () => {
  await describe('endStream', async () => {
    await it('lets go at once of music that has loaded', async () => {
      const element = new Element(4, 1)
      void end(element)
      expect(element.seen).toStrictEqual(GONE)
    })

    await it('waits for music that still loads, or WebKitGTK locks up', async () => {
      for (const event of ['canplaythrough', 'error']) {
        const element = new Element(0, 2)
        const ends = end(element)
        await Promise.resolve()
        expect(element.seen).toStrictEqual([])
        element.dispatchEvent(new Event(event))
        await ends
        expect(element.seen).toStrictEqual(GONE)
      }
    })

    await it('does not wait for ever', async () => {
      const element = new Element(1, 2)
      await endStream(element as unknown as HTMLAudioElement, 1)
      expect(element.seen).toStrictEqual(GONE)
    })

    await it('takes the file from an element that knows no network', async () => {
      const element = { src: 'forest.ogg', readyState: 0 }
      void end(element)
      expect(element.src).toBe('')
    })
  })
}
