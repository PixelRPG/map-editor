import { DrawingError } from '@pixelrpg/drawing'

import { buildTool } from './building/build.tool.ts'
import { checkTool } from './check.tool.ts'
import { drawTool } from './draw.tool.ts'
import { keepPictureTool } from './keep-picture.tool.ts'
import { lookAtGameTool } from './look-at-game.tool.ts'
import { lookAtPicturesTool } from './look-at-pictures.tool.ts'
import { lookAtPlaceTool } from './look-at-place.tool.ts'
import { makeSetTool } from './make-set.tool.ts'
import { playTool } from './play.tool.ts'
import { type Answer, Refusal, type Tool } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** All the assistant can do, in the order it reads them. */
export const TOOLS: readonly Tool[] = [
  lookAtGameTool,
  lookAtPlaceTool,
  buildTool,
  playTool,
  checkTool,
  lookAtPicturesTool,
  drawTool,
  makeSetTool,
  keepPictureTool,
]

export type CallResult = Answer & { readonly isRefused: boolean }

/** The one way to every tool, with a window or without. What was asked wrongly is an answer and no error. */
export async function callTool(bench: Workbench, name: string, input: unknown): Promise<CallResult> {
  try {
    const tool = TOOLS.find((one) => one.name === name)
    if (!tool) throw new Refusal(`There is no tool "${name}". There are: ${TOOLS.map((one) => one.name).join(', ')}.`)
    const run = () => tool.run(input, bench)
    const isAlone = !tool.isReading && !tool.onlyReads?.(input) && !tool.isForFigure?.(input)
    if (isAlone) {
      const answer = await (tool === buildTool ? bench.game.build(run) : bench.game.change(run))
      return { ...answer, isRefused: false }
    }
    await bench.game.refresh()
    return { ...(await run()), isRefused: false }
  } catch (error) {
    if (!(error instanceof Refusal || error instanceof DrawingError)) throw error
    return { text: `${error.message}\nNothing was changed.`, isRefused: true }
  }
}
