export const SLOWEST_RATE: number
export function middle(all: readonly number[]): number
export function rateOf(ratesOfEach: readonly (readonly number[])[]): number | null
export function limitOf(rate: number | null): number
export function tooLateInWords(rate: number | null, minutes: number): string
