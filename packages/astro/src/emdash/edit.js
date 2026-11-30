// EmDash field annotations for a row returned by WordPress's signed preview endpoint.
const metadata = Symbol.for("__emdash");
const annotation = (ref) => ({ "data-emdash-ref": JSON.stringify(ref) });

export function getEditMeta(value) {
  if (!value || typeof value !== "object") return undefined;
  const meta = Object.getOwnPropertyDescriptor(value, metadata)?.value;
  if (typeof meta?.collection === "string" && typeof meta.id === "string" && typeof meta.field === "string") return meta;
}

export function annotatePreview(entry, collection) {
  const id = entry.data.id;
  const ref = { collection, id, ...(entry.data.status ? { status: entry.data.status } : {}), hasDraft: true };
  entry.edit = new Proxy(annotation(ref), {
    get(target, field) {
      if (Object.hasOwn(target, field)) return target[field];
      if (typeof field === "string" && field !== "toJSON") return annotation({ ...ref, field });
    },
  });
  for (const [field, value] of Object.entries(entry.data)) {
    if (Array.isArray(value) && (field === "content" || typeof value[0]?._type === "string")) {
      Object.defineProperty(value, metadata, { value: { collection, id, field }, configurable: true });
    }
  }
}
