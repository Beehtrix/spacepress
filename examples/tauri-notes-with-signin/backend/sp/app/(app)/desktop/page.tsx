// The app's whole window: one client component. `spacepress export` writes this page as
// desktop.html, and the Tauri shell in ../../../../../desktop/ opens it.
import { Notes } from "../../../components/Notes";

export default function Desktop() {
  return <Notes />;
}
