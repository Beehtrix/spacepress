import type { LayoutProps } from "spacepress/app";

// Every page draws everything itself: the blank block template, so the theme adds no header or
// footer. The two groups beside this file each have a layout of their own.
export const template = "blank";

export default function Root({ children }: LayoutProps) {
  return <div className="sp-root">{children}</div>;
}
