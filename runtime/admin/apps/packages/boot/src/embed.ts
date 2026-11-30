/**
 * Embed mode: a host page frames `/wp-admin/new/<route>?embed=1[&theme=light|dark]`.
 * The admin then renders without its sidebar, keeps `embed` and `theme` on every
 * URL it navigates to (so reloading the frame stays embedded), and follows the
 * host's theme as the host changes it:
 *
 *     frame.contentWindow.postMessage(
 *         { type: 'spacepress:theme', theme: 'dark' },
 *         'https://<space-origin>'
 *     );
 *
 * Only messages from the parent window are read, and only when it is the
 * window that frames this page. When the first route renders the admin tells
 * the parent `{ type: 'spacepress:ready', route }`, and `{ type:
 * 'spacepress:route', route }` after each navigation, both sent to `*` with no
 * data beyond the router path (`/wp-admin/new/users/list/all`). It also sends
 * `{ type: 'spacepress:title', title }` when the screen title changes and
 * `{ type: 'spacepress:dirty', dirty }` when unsaved changes appear or clear,
 * so the host can label its frame and warn before navigating away.
 */
import {
	HOST_THEME_PRESETS,
	setHostThemeColorSettings,
} from '@spacepress-admin/admin-toolkit';

export type HostTheme = 'light' | 'dark';

const KEYS = [ 'embed', 'theme' ] as const;

let embedded = false;
let theme: HostTheme | undefined;

export function isEmbedded(): boolean {
	return embedded;
}

function parseTheme( value: unknown ): HostTheme | undefined {
	return value === 'light' || value === 'dark' ? value : undefined;
}

/** Applies a host theme to the admin and to the page behind it. */
export function applyHostTheme( next: HostTheme | undefined ): void {
	theme = next;
	setHostThemeColorSettings( next ? HOST_THEME_PRESETS[ next ] : undefined );
	const root = document.documentElement;
	root.classList.toggle( 'sp-admin-theme-dark', next === 'dark' );
	root.style.colorScheme = next ?? '';
}

/** The query the admin keeps on its URLs in embed mode. */
export function embedQuery(): URLSearchParams {
	const query = new URLSearchParams();
	if ( embedded ) {
		query.set( 'embed', '1' );
		if ( theme ) {
			query.set( 'theme', theme );
		}
	}
	return query;
}

/** `href` with the embed query added (embed mode) or untouched. */
export function withEmbedQuery( href: string ): string {
	if ( ! embedded ) {
		return href;
	}
	const url = new URL( href, window.location.origin );
	for ( const [ key, value ] of embedQuery() ) {
		url.searchParams.set( key, value );
	}
	return `${ url.pathname }${ url.search }${ url.hash }`;
}

/** `href` without the embed query: routes never see `embed` or `theme`. */
export function withoutEmbedQuery( href: string ): string {
	const url = new URL( href, window.location.origin );
	for ( const key of KEYS ) {
		url.searchParams.delete( key );
	}
	return `${ url.pathname }${ url.search }${ url.hash }`;
}

function tellParent( message: Record< string, unknown > ): void {
	if ( window.parent !== window ) {
		window.parent.postMessage( message, '*' );
	}
}

let announced = false;

/**
 * Tells the framing host which route is showing: `spacepress:ready` with the
 * first route the router renders, then `spacepress:route` on each navigation.
 */
export function announceRoute( route: string ): void {
	if ( ! embedded ) {
		return;
	}
	tellParent( {
		type: announced ? 'spacepress:route' : 'spacepress:ready',
		route,
	} );
	announced = true;
}

/** Tells the framing host the current screen title. */
export function announceTitle( title: string ): void {
	if ( embedded ) {
		tellParent( { type: 'spacepress:title', title } );
	}
}

/** Tells the framing host whether the screen has unsaved changes. */
export function announceDirty( dirty: boolean ): void {
	if ( embedded ) {
		tellParent( { type: 'spacepress:dirty', dirty } );
	}
}

/**
 * Reads embed mode from the boot context (the page read `?embed=1&theme=`) and
 * starts listening to the host.
 */
export function configureEmbed( context: {
	embed?: unknown;
	theme?: unknown;
} ): void {
	embedded = context.embed === true;
	if ( ! embedded ) {
		return;
	}
	document.documentElement.classList.add( 'is-embedded' );
	applyHostTheme( parseTheme( context.theme ) );
	window.addEventListener( 'message', ( event: MessageEvent ) => {
		if ( event.source !== window.parent || window.parent === window ) {
			return;
		}
		const data: unknown = event.data;
		if (
			! data ||
			typeof data !== 'object' ||
			( data as { type?: unknown } ).type !== 'spacepress:theme'
		) {
			return;
		}
		const next = parseTheme( ( data as { theme?: unknown } ).theme );
		if ( next ) {
			applyHostTheme( next );
		}
	} );
}
