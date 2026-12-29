// A file of its own beside the page, `dist/line.js`: a game that is played alone
// never loads it and is no larger for it. Whoever wants the line imports it:
// `const { joinDevice } = await import('./line.js')`.
export * from '@pixelrpg/engine/line'
