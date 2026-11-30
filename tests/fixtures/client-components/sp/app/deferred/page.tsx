import { Link } from "spacepress/app";
import { Visible } from "../../components/Visible";
import { Idle } from "../../components/Idle";
import { Cancel, Media, OpenWindow } from "../../components/Media";

export default function Deferred() {
  return <main>
    <Link href="/deferred/start" prefetch={false}>Leave islands</Link>
    <Idle /><Media /><Cancel /><OpenWindow />
    <div style={{ height: "200vh" }}></div>
    <Visible />
  </main>;
}
