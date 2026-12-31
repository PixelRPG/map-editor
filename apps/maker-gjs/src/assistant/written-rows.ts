import { BENEATH, CLEAR } from '@pixelrpg/drawing'

import { Refusal } from './tool.ts'

const NUMBERED = /^\s*(\d+)\|(.*)$/

/**
 * Rows as a model sends them, often just as it read them: with the number in
 * front, which has to be the right one, and with the mark for what lies
 * underneath, which is a clear pixel.
 */
export function rowsAsWritten(rows: readonly string[], firstRow = 0): string[] {
  return rows.map((text, i) => {
    const [, number, row = text] = NUMBERED.exec(text) ?? []
    if (number !== undefined && Number(number) !== firstRow + i) {
      throw new Refusal(`This is row ${firstRow + i}, but ${number}| stands in front of it: ${text.trim()}`)
    }
    return row.replaceAll(BENEATH, CLEAR)
  })
}
