import { describe, expect, it } from '@gjsify/unit'

import { Walk } from './walk.test-data.ts'

const messageOf = (walk: Promise<unknown>): Promise<string> =>
  walk.then(
    () => 'it came to its end',
    (error: Error) => error.message,
  )

export default async () => {
  await describe('a walk through many places', async () => {
    await it('hands on what it found', async () => {
      const walk = new Walk()
      const found = await walk.within(5_000, async () => {
        walk.at('find', 'opens')
        return 7
      })
      expect(found).toBe(7)
    })

    await it('says where it stands and what it waits for when nothing comes', async () => {
      const walk = new Walk()
      const said = await messageOf(
        walk.within(50, () => {
          walk.at('find', 'opens')
          walk.at('music of a map', 'opens')
          walk.does('waits for the map')
          return new Promise(() => {})
        }),
      )
      expect(said).toMatch(/at "music of a map" for .*in the step "waits for the map" for .*; 2 places before it took/)
      expect(said).toContain('find 0.0 s')
      expect(said.includes('\n')).toBe(false)
    })

    await it('goes no further once its time is over', async () => {
      const walk = new Walk()
      let goOn = () => {}
      const places: string[] = []
      const way = async () => {
        walk.at('find', 'opens')
        places.push('find')
        await new Promise<void>((resolve) => {
          goOn = resolve
        })
        walk.at('zone', 'opens')
        places.push('zone')
      }
      let left: Promise<string> = Promise.resolve('')
      await messageOf(
        walk.within(20, () => {
          const going = way()
          left = messageOf(going)
          return going
        }),
      )
      goOn()
      expect(await left).toContain('over before')
      expect(places).toStrictEqual(['find'])
    })
  })
}
