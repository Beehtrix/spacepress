import { Link } from "spacepress/app";

export default function Start() {
  return <main><Link href="/deferred" prefetch={false}>Open islands</Link></main>;
}
