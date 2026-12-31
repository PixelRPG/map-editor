import GLib from '@girs/glib-2.0'

/** A mark made of what is in a file, for its name: two different files then never meet at one path. */
export function contentMark(bytes: Uint8Array): string {
  return GLib.compute_checksum_for_data(GLib.ChecksumType.SHA256, bytes)?.slice(0, 16) ?? ''
}
