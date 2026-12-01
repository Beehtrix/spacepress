// GET /callback: the redirect URL of the app's Sign in with Spacefast.
//
// Spacefast sends the browser here with the sign-in's answer, because its authorization endpoint
// takes an HTTPS address. This page hands the browser on to the app, which is listening on that
// person's computer. The address is fixed, so the page forwards nowhere else, and the answer is
// worth nothing on its own: only the app holds the PKCE verifier that trades it for a session.
export const access = "anyone";

const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>Space Notes</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 17px/1.5 system-ui, sans-serif; }
main { width: min(100% - 48px, 420px); text-align: center; }
h1 { margin: 0 0 8px; font-size: 1.4rem; line-height: 1.2; }
p { margin: 0; opacity: 0.7; }
</style>
<main>
<h1 id="title">Space Notes</h1>
<p id="lead">This page finishes signing in to the Space Notes app. Start from the app.</p>
</main>
<script>
const APP = "http://127.0.0.1:47811/callback";
const answer = new URLSearchParams(location.search);
if (answer.has("state") && (answer.has("code") || answer.has("error"))) {
  document.getElementById("title").textContent = "Going back to Space Notes…";
  document.getElementById("lead").textContent = "If nothing happens, open the app and sign in again.";
  location.replace(APP + location.search);
}
</script>
`;

export function GET() {
  return {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" },
    body: PAGE,
  };
}
