// Read the column descriptions rather than guessing from names in JSON fields. Media in a nested
// block/repeater can't be expanded by a top-level "with"; batch those attachment IDs across rows.
export async function shapeContentRows(rows, columns, fetchMedia, mediaValue) {
  const missing = new Map();
  function mapMedia(value, assign) {
    if (value == null || typeof value === "object") {
      assign(value ? mediaValue(value) : null);
      return;
    }
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) { assign(null); return; }
    if (!missing.has(id)) missing.set(id, []);
    missing.get(id).push(assign);
  }

  function object(source, fields, path) {
    const out = { ...source };
    for (const [key, col] of Object.entries(fields ?? {})) {
      const val = source[key];
      if (val == null) continue;
      switch (col.type) {
        case "media":
          mapMedia(val, media => { out[key] = media; });
          break;
        case "mediaList":
          if (Array.isArray(val)) {
            out[key] = [];
            val.forEach((v, i) => mapMedia(v, media => { out[key][i] = media; }));
          }
          break;
        case "group":
          out[key] = object(val, col.fields, `${path}.${key}`);
          break;
        case "repeater":
          out[key] = val.map((v, i) => object(v, col.fields, `${path}.${key}.${i}`));
          break;
        case "blocks":
          out[key] = val.map((v, i) => {
            const blockPath = `${path}.${key}.${i}`;
            const layout = v.layout ?? v._type;
            return Object.assign(object(v, col.layouts?.[layout], blockPath), { _type: layout,
              _key: v._key ?? blockPath, _version: v._version ?? 1 });
          });
          break;
      }
    }
    return out;
  }

  const result = rows.map(row => object(row, columns, String(row.id)));
  const ids = [...missing.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const found = new Map((await fetchMedia(chunk)).map(attachment => [attachment.id, mediaValue(attachment)]));
    for (const id of chunk) for (const assign of missing.get(id)) assign(found.get(id) ?? null);
  }
  return result;
}
