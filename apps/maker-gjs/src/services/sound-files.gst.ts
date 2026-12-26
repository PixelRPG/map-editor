/** What GStreamer does for the sounds a person makes: listen, make a file, look into one. Loaded on demand. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gst from '@girs/gst-1.0'
import { openPcmSource } from '@gjsify/media-capture'

import { RECORDING_RATE } from './recording.ts'
import type { LookAtFile } from './sound-file-check.ts'
import type { SampleSource } from './sound-recorder.ts'

/** The microphone of this computer. It is opened by the first read. */
export function openMicrophone(): SampleSource {
  return openPcmSource({ sampleRate: RECORDING_RATE, format: 'F32LE' })
}

/** Small, and there is no browser that does not play it. */
const ENCODER = 'lamemp3enc'
const BIT_RATE_KBPS = 96
/** Longer than any encoder needs for a minute of sound. */
const GIVE_UP_MS = 20_000
const PULL_EVERY_MS = 4

interface Emitter {
  emit(signal: string, ...args: unknown[]): unknown
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function canMakeFiles(): boolean {
  Gst.init(null)
  return Gst.ElementFactory.find(ENCODER) !== null
}

/** `samples` as an MP3 file; `null` where this computer cannot make one. */
export async function asMp3(samples: Float32Array): Promise<Uint8Array | null> {
  if (!canMakeFiles()) return null
  const caps = `audio/x-raw,format=F32LE,rate=${RECORDING_RATE},channels=1,layout=interleaved`
  const pipeline = Gst.parse_launch(
    `appsrc name=in caps="${caps}" format=time ! audioconvert ! ` +
      `${ENCODER} target=bitrate cbr=true mono=true bitrate=${BIT_RATE_KBPS} ! appsink name=out sync=false`,
  ) as Gst.Pipeline
  const [input, output] = ['in', 'out'].map((name) => pipeline.get_by_name(name) as unknown as Emitter)
  const buffer = Gst.Buffer.new_wrapped(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength))
  buffer.pts = 0
  buffer.duration = Math.floor((samples.length / RECORDING_RATE) * Number(Gst.SECOND))
  const parts: Uint8Array[] = []
  try {
    pipeline.set_state(Gst.State.PLAYING)
    input.emit('push-buffer', buffer)
    input.emit('end-of-stream')
    const bus = pipeline.get_bus()
    for (const began = Date.now(); Date.now() - began < GIVE_UP_MS; ) {
      const sample = output.emit('try-pull-sample', 0) as Gst.Sample | null
      const piece = sample?.get_buffer()
      if (piece) parts.push(piece.extract_dup(0, piece.get_size()))
      else {
        const message = bus?.pop_filtered(Gst.MessageType.ERROR | Gst.MessageType.EOS)
        if (message?.type === Gst.MessageType.EOS) return bytesOf(parts)
        if (message) return null
        await sleep(PULL_EVERY_MS)
      }
    }
    return null
  } finally {
    pipeline.set_state(Gst.State.NULL)
  }
}

function bytesOf(parts: readonly Uint8Array[]): Uint8Array | null {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all.length > 0 ? all : null
}

/** A rate is enough that only counts the seconds. */
const LOOK_RATE = 8000

/** How long the sound in the file `path` is, or `most` when it is longer; `null` when there is no sound in it. */
export async function secondsOfSound(path: string, most: number): Promise<number | null> {
  const source = openPcmSource({ file: path, sampleRate: LOOK_RATE, format: 'S16LE', pollIntervalMs: PULL_EVERY_MS })
  // A file that begins like a sound and goes on like none would be waited for without an end.
  const waiting = setTimeout(() => source.stop(), GIVE_UP_MS)
  let count = 0
  try {
    while (count < most * LOOK_RATE) {
      const chunk = await source.read()
      if (!chunk) break
      count += chunk.length / 2
    }
  } catch (error) {
    console.warn('[sound-files] No sound in the file:', error)
    return null
  } finally {
    clearTimeout(waiting)
    source.stop()
  }
  return count > 0 ? Math.min(most, count / LOOK_RATE) : null
}

/** A file somebody chose, read beside the window and not in its way. */
export function lookAt(path: string): LookAtFile {
  const file = Gio.File.new_for_path(path)
  return {
    size: () =>
      new Promise((resolve, reject) => {
        const { NONE } = Gio.FileQueryInfoFlags
        file.query_info_async('standard::size', NONE, GLib.PRIORITY_DEFAULT, null, (_f, result) => {
          try {
            resolve(Number(file.query_info_finish(result).get_size()))
          } catch (error) {
            reject(error)
          }
        })
      }),
    read: () =>
      new Promise((resolve, reject) => {
        file.load_contents_async(null, (_f, result) => {
          try {
            resolve(file.load_contents_finish(result)[1])
          } catch (error) {
            reject(error)
          }
        })
      }),
    seconds: (most) => secondsOfSound(path, most),
  }
}
