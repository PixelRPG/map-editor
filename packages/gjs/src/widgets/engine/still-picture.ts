type Call = (...args: unknown[]) => unknown
type Calls = Record<string, Call | undefined>

/** What a picture is made of: the numbers that go to the graphics card, and in which order. */
const NUMBERS = ['drawArrays', 'drawArraysInstanced', 'drawElements', 'viewport', 'clearColor', 'blendFunc'] as const
const UNIFORMS = ['1f', '2f', '3f', '4f', '1i', '1fv', '2fv', '3fv', '4fv', 'Matrix2fv', 'Matrix3fv', 'Matrix4fv']
/** After these the picture may be another one whatever the numbers say: new pixels, or points the card moves by itself. */
const CHANGES = ['texImage2D', 'texSubImage2D', 'beginTransformFeedback'] as const

/**
 * Tells whether a frame drew exactly what the one before it did, by adding up
 * what Excalibur hands to WebGL. Whoever looks for changes in the scene instead
 * has to know everything that can ever move there.
 */
export class StillPicture {
  /** Off, it costs one look per call: in a run nobody asks. */
  isWatching = false
  private sum = 0
  private last: number | null = null
  private hasChanged = false
  private readonly names = new WeakMap<object, number>()
  private nextName = 1
  private readonly bits = new WeakMap<Float32Array, Uint32Array>()
  private readonly gl: Calls
  private readonly wrapped: string[] = []

  constructor(gl: object) {
    this.gl = gl as Calls
    for (const name of NUMBERS) this.watch(name, (args) => this.addAll(args))
    for (const kind of UNIFORMS) this.watch(`uniform${kind}`, ([, ...values]) => this.addAll(values))
    for (const name of CHANGES) this.watch(name, () => (this.hasChanged = true))
    this.watch('bindTexture', (args) => this.addAll(args))
    this.watch('bufferData', ([, data]) => this.add(data))
    this.watch('bufferSubData', ([, offset, data, from, count]) => {
      this.add(offset)
      this.add(data, Number(from ?? 0), Number(count ?? 0))
    })
  }

  /** A frame is drawn: whether it was the same as the last one. */
  endFrame(): boolean {
    const isSame = !this.hasChanged && this.sum === this.last
    this.last = this.isWatching ? this.sum : null
    this.sum = 0
    this.hasChanged = false
    return isSame
  }

  /** Its methods are those of the class again. */
  close(): void {
    for (const name of this.wrapped) delete this.gl[name]
    this.wrapped.length = 0
  }

  private watch(name: string, note: (args: unknown[]) => void): void {
    const call = this.gl[name]
    if (typeof call !== 'function') return
    this.gl[name] = (...args) => {
      if (this.isWatching) note(args)
      return call.apply(this.gl, args)
    }
    this.wrapped.push(name)
  }

  private addAll(args: unknown[]): void {
    for (const arg of args) this.add(arg)
  }

  private add(value: unknown, from = 0, count = 0): void {
    if (typeof value === 'number') this.mix(Math.round(value * 1024) ^ Math.trunc(value))
    else if (value instanceof Float32Array) {
      const bits = this.bitsOf(value)
      const end = count ? from + count : bits.length
      for (let i = from; i < end; i++) this.mix(bits[i])
    } else if (Array.isArray(value)) for (const part of value) this.add(part)
    else if (typeof value === 'object' && value !== null) this.mix(this.nameOf(value))
  }

  /** The same memory as whole numbers, which add up exactly and faster. */
  private bitsOf(list: Float32Array): Uint32Array {
    const known = this.bits.get(list)
    if (known) return known
    const bits = new Uint32Array(list.buffer, list.byteOffset, list.length)
    this.bits.set(list, bits)
    return bits
  }

  private mix(part: number): void {
    this.sum = Math.imul(this.sum ^ part, 0x01000193) + 0x9e3779b9
  }

  private nameOf(value: object): number {
    const known = this.names.get(value)
    if (known) return known
    this.names.set(value, this.nextName)
    return this.nextName++
  }
}
