"use client";
import { useState } from "react";

export const islandLoading = { media: "(min-width: 1500px)" };

export function Media() {
  const [count, setCount] = useState(0);
  return <button id="media" onClick={() => setCount(count + 1)}>{count}</button>;
}

// These two also request media loading. WordPress must run them during native event dispatch.
export function Cancel() {
  const [count, setCount] = useState(0);
  const cancel = (event: Event) => { event.preventDefault(); setCount(count + 1); };
  return <a id="cancel" href="/deferred/start" onClick={cancel}>{count}</a>;
}

export function OpenWindow() {
  return <button onClick={() => window.open("/deferred/start")}>Open</button>;
}
