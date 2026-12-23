/**
 * Marks a msgid for the translation catalogue and returns it unchanged. For
 * strings declared far from where they are shown (spec tables, templates): the
 * editor calls `_()` on them there, exactly once.
 */
export const N_ = (msgid: string): string => msgid
