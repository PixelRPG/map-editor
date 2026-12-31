import { describe, expect, it } from '@gjsify/unit'
import { FullScreen, NO_FULL_SCREEN_KEY } from './full-screen.ts'
import { screenRig } from './full-screen.fixture.ts'

export default async () => {
  await describe('the whole screen of a page', async () => {
    await it('is asked for in the moment of the tap, without the bars of the browser', async () => {
      const rig = screenRig()
      const entering = rig.screen.enter()
      expect(rig.requests).toStrictEqual([{ navigationUI: 'hide' }])
      expect(await entering).toBe(true)
      expect([rig.screen.isOn, rig.screen.state]).toStrictEqual([true, true])
    })

    await it('is no error where the browser refuses', async () => {
      const rig = screenRig({ refuses: true })
      expect(await rig.screen.enter()).toBe(false)
      expect([rig.screen.isOn, rig.screen.isWelcome]).toStrictEqual([false, true])
    })

    await it('is never spoken of where the page cannot do it, or is there already', async () => {
      const seen = (options: Parameters<typeof screenRig>[0]) => {
        const { screen } = screenRig(options)
        return [screen.state, screen.isWelcome]
      }
      expect(seen({})).toStrictEqual([false, true])
      expect(seen({ isEnabled: false })).toStrictEqual([undefined, false])
      // An iPhone has neither the word nor the function.
      expect(seen({ isKnown: false })).toStrictEqual([undefined, false])
      expect(seen({ fillsAlready: true })).toStrictEqual([undefined, false])
      expect(seen({ isOn: true })).toStrictEqual([true, false])
    })

    await it('is not offered again to whoever left it, also when the page is loaded anew', async () => {
      const rig = screenRig()
      await rig.screen.enter()
      rig.left()
      expect([rig.screen.state, rig.screen.isWelcome]).toStrictEqual([false, false])
      expect(new FullScreen(rig.view, rig.page, rig.shelf).isWelcome).toBe(false)
      // They changed their mind.
      await rig.screen.enter()
      expect(rig.kept.has(NO_FULL_SCREEN_KEY)).toBe(false)
    })

    await it('is not offered again to whoever left before the browser had told that it was there', async () => {
      const rig = screenRig({ tellsLate: true })
      await rig.screen.enter()
      rig.left()
      rig.nextPicture()
      expect([rig.screen.state, rig.screen.isWelcome]).toStrictEqual([false, false])
    })

    await it('is not offered again to whoever said no, also where the browser keeps nothing', async () => {
      const shut = () => {
        throw new Error('no storage here')
      }
      for (const shelf of [undefined, { getItem: shut, setItem: shut, removeItem: shut }]) {
        const { view, page } = screenRig()
        const screen = new FullScreen(view, page, shelf)
        expect(screen.isWelcome).toBe(true)
        screen.sayNo()
        expect(screen.isWelcome).toBe(false)
      }
    })

    await it('is welcome again after a page that went or was hidden, which nobody wanted', async () => {
      const gone = screenRig()
      await gone.screen.enter()
      gone.view.dispatchEvent(new Event('pagehide'))
      gone.left()
      expect(gone.screen.isWelcome).toBe(true)
      const hidden = screenRig()
      await hidden.screen.enter()
      hidden.page.hidden = true
      hidden.left()
      expect(hidden.screen.isWelcome).toBe(true)
    })

    await it('says when it is another one, also when the window itself came to fill the screen', async () => {
      const rig = screenRig()
      const heard: (boolean | undefined)[] = []
      rig.screen.onChanged(() => heard.push(rig.screen.state))
      await rig.screen.enter()
      rig.screen.leave()
      rig.fill(true)
      rig.fill(false)
      expect(heard).toStrictEqual([true, false, undefined, false])
    })
  })
}
