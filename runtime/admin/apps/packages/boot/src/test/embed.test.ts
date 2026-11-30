const mockSetHostTheme = jest.fn();

jest.mock( '@spacepress-admin/admin-toolkit', () => ( {
	HOST_THEME_PRESETS: {
		light: { app: { background: '#fcfcfc' } },
		dark: { app: { background: '#1e1e1e' } },
	},
	setHostThemeColorSettings: ( value: unknown ) => mockSetHostTheme( value ),
} ) );

type Embed = typeof import( '../embed' );

function load(): Embed {
	let embed: Embed | undefined;
	jest.isolateModules( () => {
		embed = jest.requireActual< Embed >( '../embed' );
	} );
	return embed as Embed;
}

describe( 'embed mode', () => {
	beforeEach( () => {
		mockSetHostTheme.mockClear();
		document.documentElement.className = '';
	} );

	it( 'does nothing without embed=1', () => {
		const embed = load();
		embed.configureEmbed( { embed: false, theme: 'dark' } );
		expect( embed.isEmbedded() ).toBe( false );
		expect( mockSetHostTheme ).not.toHaveBeenCalled();
		expect( embed.withEmbedQuery( '/wp-admin/new/users' ) ).toBe(
			'/wp-admin/new/users'
		);
	} );

	it( 'applies the boot theme and keeps embed and theme on every URL', () => {
		const embed = load();
		embed.configureEmbed( { embed: true, theme: 'dark' } );
		expect( embed.isEmbedded() ).toBe( true );
		expect( mockSetHostTheme ).toHaveBeenLastCalledWith( {
			app: { background: '#1e1e1e' },
		} );
		expect(
			document.documentElement.classList.contains( 'sp-admin-theme-dark' )
		).toBe( true );
		expect( embed.withEmbedQuery( '/wp-admin/new/users?page=2' ) ).toBe(
			'/wp-admin/new/users?page=2&embed=1&theme=dark'
		);
		expect(
			embed.withoutEmbedQuery(
				'/wp-admin/new/users?embed=1&page=2&theme=dark'
			)
		).toBe( '/wp-admin/new/users?page=2' );
	} );

	it( 'follows spacepress:theme messages from the parent window only', () => {
		const embed = load();
		embed.configureEmbed( { embed: true, theme: 'light' } );
		window.dispatchEvent(
			new MessageEvent( 'message', {
				data: { type: 'spacepress:theme', theme: 'dark' },
				source: window,
			} )
		);
		// In jsdom this page is not framed, so even its own window is not a host.
		expect( mockSetHostTheme ).toHaveBeenCalledTimes( 1 );
		expect( embed.embedQuery().get( 'theme' ) ).toBe( 'light' );
		embed.applyHostTheme( 'dark' );
		expect( embed.embedQuery().get( 'theme' ) ).toBe( 'dark' );
	} );

	it( 'announces ready with the first router path, then each route', () => {
		const embed = load();
		const parent = { postMessage: jest.fn() };
		const original = Object.getOwnPropertyDescriptor( window, 'parent' );
		Object.defineProperty( window, 'parent', { value: parent, configurable: true } );
		try {
			embed.configureEmbed( { embed: true } );
			embed.announceRoute( '/wp-admin/new/users/list/all' );
			embed.announceRoute( '/wp-admin/new/users/profile/2' );
			expect( parent.postMessage.mock.calls ).toEqual( [
				[ { type: 'spacepress:ready', route: '/wp-admin/new/users/list/all' }, '*' ],
				[ { type: 'spacepress:route', route: '/wp-admin/new/users/profile/2' }, '*' ],
			] );
		} finally {
			if ( original ) {
				Object.defineProperty( window, 'parent', original );
			}
		}
	} );
	it( 'reports title and unsaved changes to the parent only when embedded', () => {
		const posted: unknown[] = [];
		const parent = { postMessage: ( message: unknown ) => posted.push( message ) };
		const original = Object.getOwnPropertyDescriptor( window, 'parent' );
		Object.defineProperty( window, 'parent', { configurable: true, value: parent } );
		try {
			const off = load();
			off.configureEmbed( { embed: false } );
			off.announceTitle( 'Posts' );
			off.announceDirty( true );
			expect( posted ).toEqual( [] );

			const on = load();
			on.configureEmbed( { embed: true } );
			on.announceTitle( 'Posts' );
			on.announceDirty( true );
			on.announceDirty( false );
			expect( posted ).toEqual( [
				{ type: 'spacepress:title', title: 'Posts' },
				{ type: 'spacepress:dirty', dirty: true },
				{ type: 'spacepress:dirty', dirty: false },
			] );
		} finally {
			if ( original ) Object.defineProperty( window, 'parent', original );
		}
	} );
} );
