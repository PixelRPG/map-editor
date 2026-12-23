/** The engine's `assets/` lie beside the page: `package.json#scripts.build` copies them there. */
export function pageAssetRoot(pageUrl: string): string {
  return new URL('.', pageUrl).href
}
