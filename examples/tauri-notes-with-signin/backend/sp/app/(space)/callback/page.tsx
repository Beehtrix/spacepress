// /callback: the redirect URL of the app's Sign in with Spacefast.
//
// Spacefast sends the browser here with the sign-in's answer, because its authorization endpoint
// takes an HTTPS address. The component on this page hands the browser on to the app, which is
// listening on that person's computer.
import { Forward } from "../../../components/Forward";

export const metadata = { title: "Space Notes", robots: { index: false } };

export default function Callback() {
  return (
    <main>
      <Forward />
    </main>
  );
}
