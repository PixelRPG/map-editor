import { describe, expect, it } from '@gjsify/unit'
import { locateAppFiles } from './app-files.ts'

const workspace = { app: '/src/apps/maker-gjs', data: '/src/apps/maker-gjs/data' }

export default async () => {
  await describe('locateAppFiles', async () => {
    await it('an installed copy uses what lies beside it, even where the workspace exists too', async () => {
      const files = locateAppFiles('/app/lib/pixelrpg-maker/org.pixelrpg.maker', workspace, () => true)
      expect(files.games).toBe('/app/lib/pixelrpg-maker/games')
      expect(files.engine).toBe('/app/lib/pixelrpg-maker/engine')
      expect(files.data).toBe('/app/lib/pixelrpg-maker')
    })

    await it('a program in a checkout uses the workspace', async () => {
      const files = locateAppFiles('/src/apps/maker-gjs/org.pixelrpg.maker', workspace, () => false)
      expect(files.games).toBe('/src/apps/maker-gjs/../../games')
      expect(files.engine).toBe('/src/apps/maker-gjs/../../packages/engine')
      expect(files.data).toBe('/src/apps/maker-gjs/data')
    })

    await it('without a program path it is the workspace', async () => {
      expect(locateAppFiles(null, workspace, () => true).data).toBe('/src/apps/maker-gjs/data')
    })
  })
}
