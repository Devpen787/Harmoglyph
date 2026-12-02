type Entry = { name: string; flags: number; method: number; crc: number; size: number; compressed: number; offset: number };
const LIMIT = 5 * 1024 * 1024;
const crc32 = (bytes: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
};
const fail = (s: string): never => { throw new Error(s); };

/** A limited, in-memory ZIP reader for MusicXML container and score bytes only. */
export function musicXmlZipReader(archive: Uint8Array): (path: string) => Promise<Uint8Array> {
  const data = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const length = archive.byteLength;
  const u16 = (i: number) => data.getUint16(i, true);
  const u32 = (i: number) => data.getUint32(i, true);
  let eocd = length - 22;
  while (eocd >= Math.max(0, length - 65557) && (u32(eocd) !== 0x06054b50 || eocd + 22 + u16(eocd + 20) !== length)) eocd--;
  if (eocd < Math.max(0, length - 65557)) fail('Compressed MusicXML does not contain a valid ZIP directory.');
  if (u16(eocd + 4) || u16(eocd + 6) || u16(eocd + 8) !== u16(eocd + 10)) fail('Multi-volume .mxl archives are unsupported.');
  const count = u16(eocd + 10), directorySize = u32(eocd + 12), directory = u32(eocd + 16);
  if (count < 1 || count > 128 || directory + directorySize !== eocd) fail('Unsupported or invalid .mxl ZIP directory.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parseName = (start: number, size: number) => {
    try { return decoder.decode(archive.subarray(start, start + size)); }
    catch { return fail('Unsupported non-UTF-8 file path in .mxl archive.'); }
  };
  const entries = new Map<string, Entry>();
  let pos = directory;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > eocd || u32(pos) !== 0x02014b50) fail('Truncated central directory in .mxl archive.');
    const flags = u16(pos + 8), method = u16(pos + 10), crc = u32(pos + 16), compressed = u32(pos + 20), size = u32(pos + 24);
    const nameSize = u16(pos + 28), extraSize = u16(pos + 30), commentSize = u16(pos + 32), offset = u32(pos + 42);
    const next = pos + 46 + nameSize + extraSize + commentSize;
    if (next > eocd || u16(pos + 34) || offset + 30 > directory || compressed === 0xffffffff || size === 0xffffffff) fail('Invalid .mxl file entry; ZIP64 is not supported.');
    const name = parseName(pos + 46, nameSize);
    if (!name || entries.has(name)) fail('Duplicate or missing path in .mxl archive.');
    entries.set(name, { name, flags, method, crc, size, compressed, offset });
    pos = next;
  }
  if (pos !== eocd) fail('The .mxl directory size does not match its entries.');

  return async (path: string) => {
    if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').some(s => s === '.' || s === '..' || !s)) fail('The .mxl score path is not a safe archive-relative path.');
    const entry = entries.get(path);
    if (!entry) return fail(`Compressed MusicXML is missing ${path}.`);
    if (entry.size > LIMIT || entry.compressed > LIMIT || (entry.flags & 1) || ![0, 8].includes(entry.method)) fail('The .mxl entry is too large, encrypted or uses an unsupported compression method.');
    const at = entry.offset;
    if (u32(at) !== 0x04034b50 || u16(at + 6) !== entry.flags || u16(at + 8) !== entry.method) fail('Invalid local entry header in .mxl archive.');
    const nameSize = u16(at + 26), extraSize = u16(at + 28), start = at + 30 + nameSize + extraSize;
    if (start + entry.compressed > directory || parseName(at + 30, nameSize) !== entry.name) fail('Local .mxl entry does not match its directory.');
    const compressed = archive.subarray(start, start + entry.compressed);
    if (entry.method === 0) {
      if (compressed.length !== entry.size || crc32(compressed) !== entry.crc) fail('Corrupted stored .mxl entry.');
      return compressed;
    }
    let decoder: DecompressionStream;
    try { decoder = new DecompressionStream('deflate-raw'); }
    catch { return fail('This browser cannot decompress .mxl. Export an uncompressed .musicxml file instead.'); }
    const stream = new Blob([new Uint8Array(compressed).buffer]).stream().pipeThrough(decoder).getReader();
    const out = new Uint8Array(entry.size);
    let written = 0;
    try {
      while (true) {
        const { value, done } = await stream.read();
        if (done) break;
        if (written + value.length > entry.size) fail('The .mxl entry expanded beyond its declared size.');
        out.set(value, written);
        written += value.length;
      }
    } catch {
      await stream.cancel().catch(() => {});
      return fail('Corrupted or oversized compressed .mxl entry.');
    } finally { stream.releaseLock(); }
    if (written !== entry.size || crc32(out) !== entry.crc) fail('Corrupted compressed .mxl entry.');
    return out;
  };
}
