import type { LayoutProps } from "spacepress/app";
import "./site.css";

// What the Space shows in a browser: its home page, and the page a sign-in comes back to.
export const metadata = {
  title: "Space Notes",
  description: "A notes app for the Mac. Your notes are kept on Spacefast, and only you can read them.",
};

export default function Space({ children }: LayoutProps) {
  return <div className="landing">{children}</div>;
}
