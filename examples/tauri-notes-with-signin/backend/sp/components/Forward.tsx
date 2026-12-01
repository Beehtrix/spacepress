"use client";
// Hands a sign-in's answer on to the desktop app. The address is fixed, so the page forwards
// nowhere else, and the answer is worth nothing on its own: only the app holds the PKCE verifier
// that trades it for a session.
import { useState } from "react";
import { useMount } from "spacepress/react";

export function Forward() {
  const [going, setGoing] = useState(false);
  useMount(() => {
    const answer = new URLSearchParams(window.location.search);
    if (answer.has("state") && (answer.has("code") || answer.has("error"))) {
      setGoing(true);
      // The port the app listens on: REDIRECT_PORT in ../../../desktop/src-tauri/src/sign_in.rs.
      window.location.replace("http://127.0.0.1:47811/callback" + window.location.search);
    }
  });
  return (
    <div className="forward">
      <h1>{going ? "Going back to Space Notes…" : "Space Notes"}</h1>
      <p className="lead">
        {going
          ? "If nothing happens, open the app and sign in again."
          : "This page finishes signing in to the Space Notes app. Start from the app."}
      </p>
    </div>
  );
}
