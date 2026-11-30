// "spacepress/server": server-only runtime APIs (compiled to PHP by SpacePress).
// Never import this module from "use client" components or browser bundles.
import type {
  AccessCtx,
  AnyFileBucket,
  Awaitable,
  Database,
  EnqueueOptions,
  FieldAccessCtx,
  FileBucket,
  FileRule,
  HookCtx,
  Id,
  JobCtx,
  Locale,
  MailAddress,
  MailMessage,
  PrivateFileInfo,
  Role,
  RouteQuery,
  RouteRequest,
  RouteResponse,
  Status,
  User,
  ValidateCtx,
} from "./index.d.ts";

export type {
  AccessCtx,
  AnyFileBucket,
  Database,
  EnqueueOptions,
  FieldAccessCtx,
  FileBucket,
  FileRule,
  HookCtx,
  Id,
  JobCtx,
  Locale,
  MailAddress,
  MailMessage,
  PrivateFileInfo,
  Role,
  RouteQuery,
  RouteRequest,
  RouteResponse,
  Status,
  User,
  ValidateCtx,
};

/** Trusted database handle available inside hooks, actions, routes, pages, and jobs. */
export declare const db: Database;

/** Throw from a hook, action, or route to choose the HTTP response. */
export declare class HttpError extends Error {
  /** `pointer` names the input field the error is about (`"/email"`), so a form shows it beside that field. */
  constructor(status: number, code: string, message: string, pointer?: string);
  readonly status: number;
  readonly code: string;
}

/** Run an idempotent side effect once per key inside a background job or handler. */
export declare function once<T>(key: string, fn: () => Awaitable<T>): Promise<T>;

/**
 * Email from hooks, actions, routes and jobs. `send` queues the message in the handler's
 * transaction and hands it to the site's mail transport after commit, retrying a refusal; a
 * rollback sends nothing. It resolves to the queued delivery's id, or `""` while a preview binding
 * seeds, which checks the message and queues nothing. `render` turns a React Email
 * template from `emails/` into the `html` and `text` a message carries.
 */
export declare const mail: {
  send(message: MailMessage): Promise<{ id: string }>;
  /** The HTML and plain text of an `emails/` template's default export, rendered with `props`. */
  render<P>(template: (props: P) => unknown, props: P): { html: string; text: string };
};

/**
 * Host-managed connectors (a Space's Slack, GitHub, …), reached through the host's
 * `sp_connectors_call` filter. Credentials stay with the host.
 */
export declare const connectors: {
  call(role: string, tool: string, args?: Record<string, unknown>): Promise<unknown>;
  enqueue(
    role: string,
    tool: string,
    args?: Record<string, unknown>,
    options?: { key?: string; delay?: number },
  ): Promise<{ id: string }>;
};

/** Server byte helpers backed by PHP hash and zlib. Views use only their selected bytes. */
export declare const bytes: {
  /** Bun.hash.xxHash32 with an optional unsigned 32-bit integer seed. */
  xxHash32(input: string | ArrayBuffer | ArrayBufferView, seed?: number): number;
  /** Raw DEFLATE. All compression helpers use default settings and cap output at 16 MiB. */
  deflateSync(input: string | ArrayBuffer | ArrayBufferView): Uint8Array;
  inflateSync(input: string | ArrayBuffer | ArrayBufferView): Uint8Array;
  gzipSync(input: string | ArrayBuffer | ArrayBufferView): Uint8Array;
  /** Decode the first gzip member, like Bun.gunzipSync. */
  gunzipSync(input: string | ArrayBuffer | ArrayBufferView): Uint8Array;
};

/**
 * Read up to 256 KiB, 4096 records and 65536 cells using PHP's permissive CSV quoting.
 * A blank record contains one empty string. Invalid delimiters and limit violations throw HttpError (422, invalid_input).
 */
export declare function parseCsv(text: string, delimiter: string): string[][];

/** Explicit decimal notation shared by parseMinorUnits and formatMinorUnits. */
export interface MoneyFormat {
  /** Digits after the decimal separator, from 0 through 12. */
  scale: number;
  /** A period or a comma. */
  decimalSeparator: string;
  /** Empty disables grouping. Otherwise groups of three use a distinct separator. */
  groupSeparator: string;
}

/** Convert signed decimal text to a JS-safe integer. Invalid input or overflow throws HttpError (422, invalid_input). */
export declare function parseMinorUnits(text: string, format: MoneyFormat): number;

/** Print a JS-safe integer at the given scale, including trailing fractional zeros. */
export declare function formatMinorUnits(minorUnits: number, format: MoneyFormat): string;
