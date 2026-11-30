import { LikeButton } from "../components/LikeButton";
import { Effects } from "../components/Effects";
import { Toggle } from "../components/Toggle";
import { Shelf } from "../components/Shelf";
import { Guestbook } from "../components/Guestbook";
import { Card } from "../components/Card";
import { Switch } from "../components/Switch";
import { Relay } from "../components/Relay";
import { Loops } from "../components/Loops";
import { Later } from "../components/Later";

export default function Home() {
  return (
    <main>
      <LikeButton postId={41} count={1} />
      <Effects step={2} />
      <Toggle />
      <Card postId={42} />
      <Switch />
      <Shelf books={[{ id: 1, title: "Dune" }, { id: 2, title: "Emma" }]} />
      <Guestbook limit={10} />
      <Relay base={5} />
      <Loops items={[2, 5, -1]} />
      <Later items={[2, 5, -1]} />
    </main>
  );
}
