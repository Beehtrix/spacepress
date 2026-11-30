"use client";
import { useState } from "react";
import { useMount } from "spacepress/react";

export const islandLoading = "idle";

export function Idle() {
  const [ready, setReady] = useState(false);
  useMount(() => { setReady(true); });
  return <output id="idle">{ready ? "active" : "waiting"}</output>;
}
