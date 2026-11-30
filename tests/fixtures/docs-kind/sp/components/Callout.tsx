// Server components content may use as blocks: in a Markdown file, `<Callout type="warning">…</Callout>`.
import type { ReactNode } from "spacepress/app";

export const blocks = ["Callout", "Badge", "Status", "Plans", "Glyph"];

export function Callout({ type, title, children }: { type: "note" | "warning"; title?: string; children?: ReactNode }) {
  return (
    <aside className={`callout callout-${type}`} role="note">
      {title && <p className="callout-title">{title}</p>}
      <div className="callout-body">{children}</div>
    </aside>
  );
}

export function Badge({ label, count }: { label: string; count?: number }) {
  return <span className="badge">{label}{count !== undefined && <b> {count}</b>}</span>;
}

// Optional props only, and nothing to show until it has a label.
export function Status({ label, kind }: { label?: string; kind?: "draft" | "live" }) {
  return label ? <em className={`status status-${kind ?? "none"}`}>{label}</em> : null;
}

// A list of objects, a picture and a link: each is edited on the block's own preview.
export function Plans({ heading, image, ctaLabel, ctaHref, tiers }: { heading: string; image?: string; ctaLabel?: string; ctaHref?: string; tiers: { name: string; price: number }[] }) {
  return (
    <section className="plans">
      <h2>{heading}</h2>
      {image && <img src={image} alt="" />}
      <ul>{tiers.map((tier) => <li className="tier"><b>{tier.name}</b> ${tier.price}</li>)}</ul>
      {ctaHref && <a className="cta" href={ctaHref}>{ctaLabel}</a>}
    </section>
  );
}

// A prop used as a key: the marked preview can't find `ICONS[name]`, so the editor renders it unmarked.
const ICONS: Record<string, string> = { star: "★", heart: "♥" };
export function Glyph({ name }: { name: string }) {
  const icon = ICONS[name];
  if (icon === undefined) {
    throw new Error(`no icon named ${name}`);
  }
  return <span className="glyph">{icon}</span>;
}
