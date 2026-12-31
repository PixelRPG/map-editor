import GLib from '@girs/glib-2.0'
import type { Picture } from '@pixelrpg/drawing'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { GjsStdioTransport } from '@pixelrpg/mcp-bridge/stdio-transport'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

import { callTool, TOOLS } from './tool-list.ts'
import type { Workbench } from './workbench.ts'

/** The tools as MCP offers them, on whatever line is connected to it. */
export function toolServer(bench: Workbench, version: string): Server {
  const server = new Server({ name: 'pixelrpg-maker', version }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: TOOLS.map(({ name, description, input, isReading }) => ({
      name,
      description,
      inputSchema: input as { type: 'object' },
      annotations: { readOnlyHint: isReading, openWorldHint: false },
    })),
  }))
  // One after the other: two steps on one paper at once would each begin from the same state.
  let last: Promise<unknown> = Promise.resolve()
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    const answer = last.then(() => callTool(bench, params.name, params.arguments ?? {}))
    last = answer.catch(() => undefined)
    return answer.then(({ text, pictures = [], isRefused }) => ({
      content: [{ type: 'text' as const, text }, ...pictures.flatMap(asImage)],
      isError: isRefused,
    }))
  })
  return server
}

/** Offers the tools on the standard streams until the agent goes away. */
export async function serveTools(bench: Workbench, version: string, onGone: () => void): Promise<void> {
  await toolServer(bench, version).connect(new GjsStdioTransport(onGone))
}

function asImage(picture: Picture) {
  const png = pngOf(textureOf(picture))
  return png ? [{ type: 'image' as const, data: GLib.base64_encode(png), mimeType: 'image/png' }] : []
}
