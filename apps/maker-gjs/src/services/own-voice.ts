import { RECORDING_RATE } from './recording.ts'

/** Play a recording from memory; answers how to stop it. `onEnd` is called when it ended by itself. */
export function playSamples(samples: Float32Array, volume: number, onEnd: () => void): () => void {
  const context = new AudioContext()
  const buffer = context.createBuffer(1, samples.length, RECORDING_RATE)
  buffer.getChannelData(0).set(samples)
  const gain = context.createGain()
  gain.gain.value = volume
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(gain)
  gain.connect(context.destination)
  let isOver = false
  const stop = () => {
    if (isOver) return
    isOver = true
    void context.close()
  }
  source.onended = () => {
    if (isOver) return
    stop()
    onEnd()
  }
  source.start()
  return stop
}
