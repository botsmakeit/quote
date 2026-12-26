export type ImageKind = 'jpeg' | 'png';

export function imageKind(name: string): ImageKind | undefined {
  if (/\.jpe?g$/i.test(name)) return 'jpeg';
  if (/\.png$/i.test(name)) return 'png';
}

export function imageTypeMatches(kind: ImageKind, type: string) {
  return !type || type === 'application/octet-stream' || type === 'image/' + kind;
}

// Check the binary container independently in the picker and in Convex.
// The Next upload route also decodes the image before forwarding any bytes.
export function matchesImage(kind: ImageKind, buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const n = bytes.length;
  if (n < 32) return false;
  if (kind === 'png') {
    if (
      view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 ||
      view.getUint32(12) !== 0x49484452 ||
      !view.getUint32(16) ||
      !view.getUint32(20)
    )
      return false;
    let data = false;
    for (let i = 33; i + 12 <= n;) {
      const size = view.getUint32(i);
      const tag = view.getUint32(i + 4);
      if (tag === 0x49444154 && size) data = true; // IDAT
      if (tag === 0x49454e44) return data && size === 0 && i + 12 === n; // IEND
      i += size + 12;
    }
    return false;
  }
  if (view.getUint16(0) !== 0xffd8 || view.getUint16(n - 2) !== 0xffd9) return false;
  let frame = false;
  for (let i = 2; i + 4 < n;) {
    if (bytes[i++] !== 0xff) return false;
    while (bytes[i] === 0xff) i++;
    if (i + 3 >= n) return false;
    const marker = bytes[i++];
    const size = view.getUint16(i);
    if (size < 2 || i + size >= n - 2) return false;
    if (marker >= 0xc0 && marker <= 0xc2)
      frame = size >= 11 && !!view.getUint16(i + 3) && !!view.getUint16(i + 5);
    if (marker === 0xda) return frame && size >= 8; // scan follows frame
    i += size;
  }
  return false;
}
