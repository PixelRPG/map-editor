// A device without a page for `line-in-browser.mjs`, which bundles this for GJS and drives it with the words it has
// for a page (`answer.mjs`).
import '@gjsify/webrtc/register'
import * as line from '@pixelrpg/engine/line'
import GLib from 'gi://GLib?version=2.0'
import { answerStdin } from './answer.mjs'

globalThis.line = line
const loop = new GLib.MainLoop(null, false)
answerStdin(() => loop.quit())
loop.run()
