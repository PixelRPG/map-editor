import { describe, expect, it } from '@gjsify/unit'
import { BuildingInRun, type BuildingInRunHost } from './building-in-run.ts'
import { type Matter, Matters } from './matters.ts'
import { editWaitsToastText, friendsPlayOnToastText } from './run-toast-texts.ts'

export default async () => {
  await describe('the window while somebody builds in a run', async () => {
    const setUp = () => {
      const open: string[] = []
      const did: string[] = []
      const matters = new Matters<string>((toast) => void open.splice(open.indexOf(toast), 1))
      const run = {
        isBuilding: false,
        setBuilding(isBuilding: boolean) {
          run.isBuilding = isBuilding
        },
      }
      const toasts = {
        about: (matter: Matter, show: () => string) => matters.say(matter, show),
        settle: (...settled: Matter[]) => matters.settle(...settled),
        showToast: (words: string) => {
          open.push(words)
          return words
        },
      } as unknown as BuildingInRunHost['toasts']
      const building = new BuildingInRun({
        run,
        toasts,
        show: (isBuilding) => did.push(isBuilding ? 'tools' : 'run'),
        placeChanged: () => did.push('place'),
      })
      return { building, run, open, did }
    }

    await it('takes the tools into the run, shows them, says why and tells the friends', async () => {
      const { building, run, open, did } = setUp()
      building.set(true)
      expect(run.isBuilding).toBe(true)
      expect(building.isOn).toBe(true)
      expect(did).toStrictEqual(['tools', 'place'])
      expect(open).toStrictEqual([friendsPlayOnToastText()])
    })

    await it('shows the tools after the engine has them, which the page asks about', async () => {
      const { building, run } = setUp()
      const seen: boolean[] = []
      const late = new BuildingInRun({
        run,
        toasts: {
          about: () => null,
          settle: () => {},
          showToast: () => null,
        } as unknown as BuildingInRunHost['toasts'],
        show: () => seen.push(run.isBuilding),
        placeChanged: () => {},
      })
      late.set(true)
      expect(seen).toStrictEqual([true])
      expect(building.isOn).toBe(true)
    })

    await it('takes back what it said once they play again', async () => {
      const { building, open, did } = setUp()
      building.set(true)
      building.set(false)
      expect(building.isOn).toBe(false)
      expect(did).toStrictEqual(['tools', 'place', 'run', 'place'])
      expect(open).toStrictEqual([])
    })

    await it('says one thing at a time: that a change waits takes the place of the first words', async () => {
      const { building, open } = setUp()
      building.set(true)
      building.editWaits()
      building.editWaits()
      expect(open).toStrictEqual([editWaitsToastText()])
    })

    await it('opens no other map while they build, says so, and any map otherwise', async () => {
      const { building, open } = setUp()
      expect(building.mayOpenAnother()).toBe(true)
      expect(open).toStrictEqual([])
      building.set(true)
      expect(building.mayOpenAnother()).toBe(false)
      expect(open).toContain('Stop the game first.')
    })
  })
}
