import { isEmbedded } from './embed';
import { siteConfig } from './site';

const HISTORY_STATE_KEY = 'spAdminReturnPath';
const MAX_LENGTH = 1024;
const UNSAFE_CHARS = /[\\\x00-\x20\x7f]/;
const MALFORMED_PERCENT = /%(?![0-9a-fA-F]{2})/;
const TRAVERSAL_SEGMENT = /(?:^|\/)\.\.(?:\/|$)/;

let currentReturnPath: string | null = null;

function canonicalizePath( pathname: string ): string {
	const segments: string[] = [];
	for ( const segment of pathname.split( '/' ) ) {
		if ( ! segment || segment === '.' ) {
			continue;
		}
		if ( segment === '..' ) {
			segments.pop();
			continue;
		}
		segments.push( segment );
	}
	return `/${ segments.join( '/' ) }`;
}

function safeDecodePath( value: string ): string {
	try {
		return decodeURIComponent( value );
	} catch {
		return value;
	}
}

function isWithinPrefix( canonical: string, prefix: string ): boolean {
	const norm = canonicalizePath( safeDecodePath( prefix ) )
		.toLowerCase()
		.replace( /\/+$/, '' );
	if ( ! norm ) {
		return false;
	}
	const lower = canonical.toLowerCase();
	return lower === norm || lower.startsWith( `${ norm }/` );
}

function adminPrefixes(): string[] {
	const prefixes = [ '/wp-admin' ];
	const { mountPath, adminUrl } = siteConfig();
	if ( mountPath ) {
		prefixes.push( mountPath );
	}
	try {
		const adminPath = new URL( adminUrl, window.location.origin ).pathname;
		if ( adminPath ) {
			prefixes.push( adminPath );
		}
	} catch {
		// Keep default /wp-admin prefix if adminUrl is unparseable.
	}
	return prefixes;
}

/**
 * Validates a relative live-site path passed via `?return=/posts/hello`.
 * Rejects protocol-relative URLs, backslashes, control/whitespace characters,
 * malformed percent-encodings, traversal segments, and configured admin/mount paths.
 */
export function parseReturnPath( value: unknown ): string | null {
	if ( typeof value !== 'string' ) {
		return null;
	}
	const trimmed = value.trim();
	if (
		! trimmed ||
		trimmed.length > MAX_LENGTH ||
		! trimmed.startsWith( '/' ) ||
		trimmed.startsWith( '//' ) ||
		UNSAFE_CHARS.test( trimmed )
	) {
		return null;
	}
	const rawPathname = trimmed.split( /[?#]/, 1 )[ 0 ] ?? '';
	if ( MALFORMED_PERCENT.test( rawPathname ) ) {
		return null;
	}
	let decoded: string;
	try {
		decoded = decodeURIComponent( rawPathname );
	} catch {
		return null;
	}
	if (
		TRAVERSAL_SEGMENT.test( rawPathname ) ||
		TRAVERSAL_SEGMENT.test( decoded ) ||
		UNSAFE_CHARS.test( decoded )
	) {
		return null;
	}
	const canonical = canonicalizePath( decoded );
	for ( const prefix of adminPrefixes() ) {
		if ( isWithinPrefix( canonical, prefix ) ) {
			return null;
		}
	}
	return trimmed;
}

function readReturnFromSearch( search: string ): string | null {
	const params = new URLSearchParams( search );
	const direct = parseReturnPath( params.get( 'return' ) );
	if ( direct ) {
		return direct;
	}
	const routeParam = params.get( 'p' );
	if ( routeParam ) {
		try {
			const nested = new URL( routeParam, 'http://localhost' );
			return parseReturnPath( nested.searchParams.get( 'return' ) );
		} catch {
			return null;
		}
	}
	return null;
}

function readHistoryReturnPath(): string | null {
	const state: unknown = window.history.state;
	if ( ! state || typeof state !== 'object' ) {
		return null;
	}
	return parseReturnPath(
		( state as Record< string, unknown > )[ HISTORY_STATE_KEY ]
	);
}

/** Returns a history state object carrying the active return path (if any). */
export function withReturnPathState(
	state: unknown,
	path: string | null = currentReturnPath
): unknown {
	if ( ! path || isEmbedded() ) {
		return state;
	}
	const existing =
		state && typeof state === 'object'
			? ( state as Record< string, unknown > )
			: {};
	return { ...existing, [ HISTORY_STATE_KEY ]: path };
}

/** Stamps the active return path into the current browser history entry. */
export function stampReturnPathInHistory(
	path: string | null = currentReturnPath
): void {
	if ( ! path || isEmbedded() ) {
		return;
	}
	try {
		const existing =
			window.history.state && typeof window.history.state === 'object'
				? ( window.history.state as Record< string, unknown > )
				: {};
		if ( existing[ HISTORY_STATE_KEY ] === path ) {
			return;
		}
		window.history.replaceState(
			{ ...existing, [ HISTORY_STATE_KEY ]: path },
			''
		);
	} catch {
		// Ignore history restrictions in sandboxed environments.
	}
}

/**
 * Configures the live-site return path from boot context, URL query, or the
 * current history entry. Never runs in embed mode and never touches shared
 * storage, so embedded frames and fresh opens stay isolated.
 */
export function configureReturnPath(
	context: Record< string, unknown > = {}
): void {
	if ( isEmbedded() ) {
		currentReturnPath = null;
		return;
	}
	const explicit =
		parseReturnPath( context.return_path ) ??
		readReturnFromSearch( window.location.search );
	if ( explicit ) {
		currentReturnPath = explicit;
		stampReturnPathInHistory( explicit );
		return;
	}
	currentReturnPath = readHistoryReturnPath();
}

export function returnPath(): string | null {
	return currentReturnPath;
}

/** Resolves a validated relative return path against the site home origin. */
export function resolveReturnHref(
	homeUrl: string | undefined,
	path: string
): string {
	const fallback = homeUrl ?? '/';
	const valid = parseReturnPath( path );
	if ( ! valid ) {
		return fallback;
	}
	try {
		const base = new URL( fallback, window.location.origin );
		const resolved = new URL( valid, base.origin );
		if ( resolved.origin !== base.origin ) {
			return fallback;
		}
		const canonical = canonicalizePath( safeDecodePath( resolved.pathname ) );
		for ( const prefix of adminPrefixes() ) {
			if ( isWithinPrefix( canonical, prefix ) ) {
				return fallback;
			}
		}
		return resolved.href;
	} catch {
		return fallback;
	}
}

/** Removes the `return` query parameter so routes never see it as search state. */
export function withoutReturnQuery( href: string ): string {
	const url = new URL( href, window.location.origin );
	if ( ! url.searchParams.has( 'return' ) ) {
		return href;
	}
	url.searchParams.delete( 'return' );
	return `${ url.pathname }${ url.search }${ url.hash }`;
}
