// bun tests/differential/bun/bytes.oracle.mjs > tests/differential/bun/bytes.expected.json
import { vectors } from "./bytes.mjs";

console.log(JSON.stringify(vectors({
  xxHash32: Bun.hash.xxHash32,
  deflateSync: Bun.deflateSync,
  inflateSync: Bun.inflateSync,
  gzipSync: Bun.gzipSync,
  gunzipSync: Bun.gunzipSync,
}), null, 2));
