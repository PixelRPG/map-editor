/** Bytes built like a PNG of the given size, `padding` bytes of it pixels. Enough for what reads the structure. */
export function fakePng(width: number, height: number, padding = 4): Uint8Array {
  const number = (value: number) => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255)
  const chunk = (name: string, data: readonly number[]) => [
    ...number(data.length),
    ...[...name].map((letter) => letter.charCodeAt(0)),
    ...data,
    ...number(0),
  ]
  return new Uint8Array([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...number(width), ...number(height), 8, 6, 0, 0, 0]),
    ...chunk('IDAT', new Array(padding).fill(0)),
    ...chunk('IEND', []),
  ])
}
