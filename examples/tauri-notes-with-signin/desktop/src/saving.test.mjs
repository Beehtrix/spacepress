// node --test src/saving.test.mjs   (Node.js 22.18+ reads saving.ts as it is)
import assert from "node:assert/strict";
import { test } from "node:test";
import { saving } from "./saving.ts";

/** A backend whose saves finish when the test says so. */
function backend() {
  const calls = [];
  const save = (text) => new Promise((resolve, reject) => calls.push({ text, resolve, reject }));
  const settle = () => new Promise((done) => setTimeout(done, 0));
  return { calls, save, settle, texts: () => calls.map((call) => call.text) };
}

test("saves one text at a time, and the newest last", async () => {
  const { calls, save, settle, texts } = backend();
  const note = saving("A", save);
  note.want("B");
  note.want("BC");
  note.want("BCD");
  await settle();
  assert.deepEqual(texts(), ["B"], "the second save waits for the first");
  calls[0].resolve();
  await settle();
  assert.deepEqual(texts(), ["B", "BCD"], "what was typed meanwhile is saved in one go");
  calls[1].resolve();
  await settle();
  assert.equal(note.held, "BCD");
  assert.equal(note.dirty, false);
});

test("an undo back to the saved text, while a save is on its way, is saved too", async () => {
  const { calls, save, settle, texts } = backend();
  const note = saving("A", save);
  note.want("B");
  await settle();
  note.want("A");
  assert.equal(note.dirty, false, "nothing differs from what the backend holds yet");
  calls[0].resolve();
  await settle();
  assert.deepEqual(texts(), ["B", "A"], "the backend holds B now, so A is sent again");
  calls[1].resolve();
  await settle();
  assert.equal(note.held, "A");
});

test("a failed save keeps the text, and tries again when asked", async () => {
  const { calls, save, settle, texts } = backend();
  const note = saving("A", save);
  note.want("B");
  await settle();
  calls[0].reject(new Error("offline"));
  await settle();
  assert.equal(note.wanted, "B");
  assert.equal(note.dirty, true);
  assert.deepEqual(texts(), ["B"], "it does not hammer the backend on its own");
  note.retry();
  await settle();
  calls[1].resolve();
  await settle();
  assert.deepEqual(texts(), ["B", "B"]);
  assert.equal(note.dirty, false);
});

test("a save that failed may still have landed: the text is sent again even if it looks saved", async () => {
  const { calls, save, settle, texts } = backend();
  const note = saving("A", save);
  note.want("B");
  await settle();
  note.want("A");
  // The backend took B, and the answer got lost.
  calls[0].reject(new Error("connection closed"));
  await settle();
  assert.equal(note.dirty, true, "A looks saved, but what the backend holds is unknown");
  assert.equal(note.took("B"), false, "the list's B is not newer than what was typed");
  note.retry();
  await settle();
  assert.deepEqual(texts(), ["B", "A"]);
  calls[1].resolve();
  await settle();
  assert.equal(note.dirty, false);
  assert.equal(note.held, "A");
});

test("the list's text is taken only when nothing here is unsaved", async () => {
  const { calls, save, settle } = backend();
  const note = saving("A", save);
  assert.equal(note.took("Z"), true);
  assert.equal(note.wanted, "Z");
  note.want("ZZ");
  assert.equal(note.took("elsewhere"), false, "unsaved text here is newer");
  assert.equal(note.wanted, "ZZ");
  await settle();
  calls[0].resolve();
  await settle();
  assert.equal(note.took("elsewhere"), true);
});

test("nothing is saved after the note is dropped", async () => {
  const { calls, save, settle, texts } = backend();
  const note = saving("A", save);
  note.want("B");
  await settle();
  note.want("C");
  note.drop();
  calls[0].resolve();
  await settle();
  assert.deepEqual(texts(), ["B"]);
});
