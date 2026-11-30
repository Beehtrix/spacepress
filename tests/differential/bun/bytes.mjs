// Run this fixture with the compiled spacepress/server byte helpers or the native Bun equivalents.
export function vectors(bytes) {
  const frame = new Uint8Array([255, 97, 98, 99, 255]);
  const input = frame.subarray(1, 4);
  const raw = bytes.deflateSync(input);
  const gzip = bytes.gzipSync(input);
  const members = Buffer.concat([gzip, bytes.gzipSync("second")]);
  return {
    hash: [bytes.xxHash32(""), bytes.xxHash32(input, 1), bytes.xxHash32(new DataView(frame.buffer, 1, 3), 4294967295),
      bytes.xxHash32("é😀", 2147483648), bytes.xxHash32(frame.buffer)],
    raw: Buffer.from(raw).toString("hex"),
    gzip: Buffer.from(gzip).toString("hex"),
    types: [raw instanceof Uint8Array, Buffer.isBuffer(raw), gzip instanceof Uint8Array, Buffer.isBuffer(gzip)],
    roundTrip: [Buffer.from(bytes.inflateSync(raw)).toString(), Buffer.from(bytes.gunzipSync(members)).toString(),
      Buffer.from(bytes.inflateSync(bytes.deflateSync(""))).toString()],
  };
}
