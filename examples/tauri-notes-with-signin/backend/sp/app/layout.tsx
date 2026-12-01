import type { LayoutProps } from "spacepress/app";
import "./site.css";

// The page draws everything itself: the blank block template, so the theme adds no header or footer.
export const template = "blank";

export const metadata = {
  title: "Space Notes",
  description: "A notes app for the Mac. Your notes are kept on Spacefast, and only you can read them.",
};

export default function Root({ children }: LayoutProps) {
  return <div className="landing">{children}</div>;
}
