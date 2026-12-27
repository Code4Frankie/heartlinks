// Checks that a file is laid out as a JPG and drops the parts that can hold a location,
// a camera serial number or a comment. The colour profile (E2) and Adobe marker (EE) stay.
const KEEP_APP = new Set([0xe0, 0xe2, 0xee]);

export function cleanJpeg(file) {
  if (file.length < 4 || file.readUInt16BE(0) !== 0xffd8) return null;
  const parts = [file.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= file.length) {
    if (file[at] !== 0xff) return null;
    const marker = file[at + 1];
    const end = at + 2 + file.readUInt16BE(at + 2);
    if (end < at + 4 || end > file.length) return null;
    const metadata = (marker >= 0xe0 && marker <= 0xef && !KEEP_APP.has(marker)) || marker === 0xfe;
    if (marker === 0xda) return Buffer.concat([...parts, file.subarray(at)]); // the picture itself starts here
    if (!metadata) parts.push(file.subarray(at, end));
    at = end;
  }
  return null;
}
