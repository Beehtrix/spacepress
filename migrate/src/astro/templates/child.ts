import type { ReactNode } from "spacepress/app";

// Astro prints true as text, including inside arrays returned by a template expression.
export function astroChild(value: ReactNode): ReactNode {
  if (value === true) return "true";
  if (Array.isArray(value)) return (value as ReactNode[]).map((item) => astroChild(item));
  return value;
}
