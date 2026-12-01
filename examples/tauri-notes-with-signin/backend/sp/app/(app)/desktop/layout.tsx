import type { LayoutProps } from "spacepress/app";
import "./native.css";
import "./app.css";
import "./glass.css";
import "./wordpress.css";

// The desktop app's window. native.css is the look of the Mac it runs on, glass.css adds Liquid
// Glass where Apple's guidelines put it, app.css is the app's own, and wordpress.css takes back
// what the theme sets on every page.
export const metadata = { title: "Space Notes", robots: { index: false } };

export default function Desktop({ children }: LayoutProps) {
  return <div className="sp-desktop">{children}</div>;
}
