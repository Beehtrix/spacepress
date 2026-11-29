<?php

declare(strict_types=1);

/*
 * Prebuilt pages next to server-rendered ones (tests/app_router.rs `prebuilt_pages_serve_before_wordpress_and_rebuild_after_writes`):
 * tests/fixtures/app-prebuilt, built by `spacepress build`, on WordPress-on-SQLite served by php -S with
 * the theme front end on. Action Scheduler runs in this process, as WP-Cron would run it. Prints JSON.
 *
 *   SP_WP_THEMES=1 php tests/php/app_prebuilt.php <wp-content dir>
 */

require __DIR__ . '/wp.php';

$site = wpSite(
	'app-prebuilt',
	array(
		'wpContent' => $argv[1],
		'users'     => array( 'chief' => 'editor' ),
	)
);
wp_set_current_user( 1 );
$hello = \SpacePress\db()->insert(
	'notes',
	array(
		'title'  => 'Hello',
		'slug'   => 'hello',
		'status' => 'published',
	),
	true
)[0];
\SpacePress\db()->insert(
	'notes',
	array(
		'title'  => 'Secret',
		'slug'   => 'secret',
		'status' => 'draft',
	)
);
$site->actAs( null );
$site->startServer();
$url = $site->url();

// The end of the request that wrote: WordPress post writes outside a transaction announce what they
// changed at shutdown (SpacePress\Wp\Purges), which this long-running test process never reaches.
$written = static fn () => \SpacePress\Wp\Purges::flush();

function fetch( string $url, array $headers = array() ): array {
	$ch  = curl_init( $url );
	$out = array();
	// The path as written: curl would otherwise resolve `/./` and `/../` before sending.
	curl_setopt( $ch, CURLOPT_PATH_AS_IS, true );
	curl_setopt_array(
		$ch,
		array(
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_TIMEOUT        => 30,
			CURLOPT_HTTPHEADER     => $headers,
			CURLOPT_HEADERFUNCTION => static function ( $ch, string $line ) use ( &$out ): int {
				if ( str_contains( $line, ':' ) ) {
					[$name, $value]                       = explode( ':', $line, 2 );
					$out[ strtolower( trim( $name ) ) ][] = trim( $value );
				}
				return strlen( $line );
			},
		)
	);
	$body = (string) curl_exec( $ch );
	return array(
		'status'   => (int) curl_getinfo( $ch, CURLINFO_RESPONSE_CODE ),
		'prebuilt' => isset( $out['x-spacepress-prebuilt'] ),
		'cache'    => $out['cache-control'][0] ?? null,
		'type'     => $out['content-type'][0] ?? null,
		'body'     => $body,
	);
}

$drain  = static function (): int {
	$ran = 0;
	for ( $i = 0; $i < 10 && as_has_scheduled_action( \SpacePress\Render\Prebuilt::ACTION, null, 'spacepress' ); $i++ ) {
		$ran += ActionScheduler_QueueRunner::instance()->run( 'SpacePress tests' );
	}
	return $ran;
};
$cookie = static function ( string $user ) use ( $site ): string {
	$id = $site->userId( $user );
	return 'Cookie: ' . LOGGED_IN_COOKIE . '=' . rawurlencode( wp_generate_auth_cookie( $id, time() + 3600, 'logged_in' ) );
};
$text   = static fn ( array $r, string $class ): ?string => preg_match( '#class="' . $class . '"[^>]*>(.*?)</#s', $r['body'], $m ) === 1 ? $m[1] : null;

// What setting the site up changed (the hidden Pages of static routes) is announced before measuring.
$written();
$out = array();
// What to build, as an editor lists it (spacepress export uses the same answer).
[$status, $list]        = $site->call( 'GET', '/prerender', as: 'chief' );
$out['list']            = array( $status, array_column( $list['urls'] ?? array(), 'path' ) );
$out['list anonymous']  = $site->call( 'GET', '/prerender' )[0];
$out['list subscriber'] = $site->call( 'GET', '/prerender', as: 'subscriber' )[0];

// Before the prebuild has run, every page renders per request.
$out['before'] = fetch( "$url/about/" )['prebuilt'];
// Init schedules the build once; Action Scheduler runs it.
$out['scheduled'] = as_has_scheduled_action( \SpacePress\Render\Prebuilt::ACTION, null, 'spacepress' );
$out['ran']       = $drain() > 0;
$dir              = \SpacePress\Render\Prebuilt::dir();
$out['files']     = array_values(
	array_map(
		static fn ( string $f ): string => substr( $f, strlen( $dir ) + 1 ),
		array_filter(
			iterator_to_array( new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $dir, FilesystemIterator::SKIP_DOTS ) ), false ),
			static fn ( $f ) => $f->isFile(),
		)
	)
);
sort( $out['files'] );

$about           = fetch( "$url/about/" );
$out['about']    = array( $about['status'], $about['prebuilt'], $about['cache'], $text( $about, 'about' ) !== null, str_contains( $about['body'], '<title>About · Prebuilt</title>' ) );
$twin            = fetch( "$url/about.md" );
$out['about.md'] = array( $twin['status'], $twin['prebuilt'], $twin['type'], $twin['body'] );
$out['note']     = array( fetch( "$url/notes/hello/" )['prebuilt'], $text( fetch( "$url/notes/hello/" ), 'note' ) );
$out['tag']      = array( fetch( "$url/tags/lab%20notes/" )['prebuilt'], $text( fetch( "$url/tags/lab%20notes/" ), 'tag' ) );
// Not prebuilt: per request, as before.
$out['home'] = fetch( "$url/" )['prebuilt'];
$out['live'] = fetch( "$url/live/" )['prebuilt'];
// A draft is never listed, so never written; it stays a 404 for visitors.
$out['draft'] = array( fetch( "$url/notes/secret/" )['status'], fetch( "$url/notes/secret/" )['prebuilt'] );
// A signed-in visitor, a query string, and a POST all fall through to WordPress.
$out['signed in'] = fetch( "$url/about/", array( $cookie( 'chief' ) ) )['prebuilt'];
$out['query']     = fetch( "$url/about/?utm=x" )['prebuilt'];
// A link's tracking tags alone (`utm_*`, `fbclid`) are the page itself: its file answers.
$out['tagged'] = array( fetch( "$url/about/?utm_source=x&fbclid=1" )['prebuilt'], fetch( "$url/about.md?utm_source=x" )['prebuilt'] );
// A prerender header that isn't this site's is an ordinary request.
$out['forged'] = fetch( "$url/notes/hello/", array( 'X-SpacePress-Prerender: ' . str_repeat( '0', 64 ), $cookie( 'chief' ) ) )['prebuilt'];

// On-demand regeneration: an edit deletes the note's files at once, so the next visitor gets the
// new title from WordPress; the action then writes the new files.
wp_set_current_user( 1 );
\SpacePress\db()->update( 'notes', array( 'title' => 'Hello again' ), array( 'id' => (int) $hello['id'] ) );
$written();
$site->actAs( null );
$after              = fetch( "$url/notes/hello/" );
$out['after write'] = array( $after['prebuilt'], $text( $after, 'note' ) );
$out['about kept']  = fetch( "$url/about/" )['prebuilt'];
$drain();
$rebuilt        = fetch( "$url/notes/hello/" );
$out['rebuilt'] = array( $rebuilt['prebuilt'], $text( $rebuilt, 'note' ) );
// A note published later gets its file from the same action, and unpublishing removes it.
wp_set_current_user( 1 );
$late = \SpacePress\db()->insert(
	'notes',
	array(
		'title'  => 'Late',
		'slug'   => 'late',
		'status' => 'published',
	),
	true
)[0];
$written();
$site->actAs( null );
$drain();
$out['published later'] = fetch( "$url/notes/late/" )['prebuilt'];
wp_set_current_user( 1 );
\SpacePress\db()->update( 'notes', array( 'status' => 'draft' ), array( 'id' => (int) $late['id'] ) );
$written();
$site->actAs( null );
$out['unpublished'] = array( fetch( "$url/notes/late/" )['status'], fetch( "$url/notes/late/" )['prebuilt'] );
$drain();
$out['unpublished after rebuild'] = array( fetch( "$url/notes/late/" )['status'], fetch( "$url/notes/late/" )['prebuilt'] );


// A field stored outside the core post fields: the page read the item, so the write still names it.
wp_set_current_user( 1 );
\SpacePress\db()->update( 'notes', array( 'summary' => 'Fresh summary' ), array( 'id' => (int) $hello['id'] ) );
$written();
$site->actAs( null );
$out['meta field'] = array( fetch( "$url/notes/hello/" )['prebuilt'], $text( fetch( "$url/notes/hello/" ), 'summary' ) );
$drain();
$out['meta field rebuilt'] = array( fetch( "$url/notes/hello/" )['prebuilt'], $text( fetch( "$url/notes/hello/" ), 'summary' ) );
// A site-wide setting no content write announces: every file goes, and the next build has it.
update_option( 'blogname', 'Renamed' );
\SpacePress\Wp\Purges::flush();
$out['renamed'] = array( fetch( "$url/about/" )['prebuilt'], fetch( "$url/notes/hello/" )['prebuilt'] );
do_action( 'init' );
$drain();
$out['renamed rebuilt'] = fetch( "$url/about/" )['prebuilt'];
// A file past MAX_AGE is not served; the next full build replaces it.
$file = \SpacePress\Render\Prebuilt::dir() . '/about.html';
touch( $file, time() - \SpacePress\Render\Prebuilt::MAX_AGE - 10 );
clearstatcache();
$out['too old'] = fetch( "$url/about/" )['prebuilt'];
// `/index` is not the home page.
$out['index'] = fetch( "$url/index" )['prebuilt'];
// A gate (a private-site plugin) vetoes serving files; the request reaches WordPress.
file_put_contents( $site->content . '/mu-plugins/gate.php', "<?php add_filter('sp_prebuilt_serve', '__return_false');" );
$out['gated'] = fetch( "$url/notes/hello/" )['prebuilt'];
unlink( $site->content . '/mu-plugins/gate.php' );
// An expired or reused-past-expiry token is an ordinary request.
$expired = \SpacePress\Render\Prebuilt::token( '/live/', time() - 5 );
// An expired token is no prerender: the ordinary page, at its one address.
$live                 = fetch( "$url/live/", array( 'X-SpacePress-Prerender: ' . $expired ) );
$out['expired token'] = $live['cache'];
// The same token, unexpired, for the same path: a prerender, so the expiry is what refused it above.
$out['unexpired token'] = fetch( "$url/live/", array( 'X-SpacePress-Prerender: ' . \SpacePress\Render\Prebuilt::token( '/live/' ) ) )['cache'];
$fresh                  = fetch( "$url/live", array( 'X-SpacePress-Prerender: ' . \SpacePress\Render\Prebuilt::token( '/live' ) ) );
$out['fresh token']     = $fresh['cache'];
// A value staticParams no longer lists loses its file at the next build.
update_option( 'prebuilt_drop', 'lab notes' );
\SpacePress\Render\Prebuilt::stale( array( '/tags/lab%20notes' ) );
$drain();
$out['dropped value'] = array( is_file( \SpacePress\Render\Prebuilt::dir() . '/tags/lab%20notes.html' ), fetch( "$url/tags/field/" )['prebuilt'] );

// Another spelling of a prebuilt path is not its URL: `/%61bout` renders per request.
$out['encoded spelling'] = fetch( "$url/%61bout" )['prebuilt'];
// A coming-soon site serves no file, whatever plugin does the hiding.
update_option( 'wpcom_public_coming_soon', 1 );
do_action( 'init' );
$drain();
$out['coming soon'] = fetch( "$url/notes/hello/" )['prebuilt'];
delete_option( 'wpcom_public_coming_soon' );
// A whole-site purge before any file exists is not an error.
\SpacePress\Render\Prebuilt::forget();
\SpacePress\Render\Prebuilt::stale( array( '/*' ) );
$out['purge all, no files'] = true;
// A render older than a write that named its path is dropped, even inside one batch.
do_action( 'init' );
$drain();
$before = fetch( "$url/about/" )['prebuilt'];
\SpacePress\Render\Prebuilt::stale( array( '/about' ) );
$started     = microtime( true ) - 5; // as if the render began before the write
$m           = new ReflectionMethod( \SpacePress\Render\Prebuilt::class, 'write' );
$written     = $m->invoke( null, \SpacePress\Render\Prebuilt::dir() . '/about.html', 'old', '/about', $started );
$out['race'] = array( $before, $written, is_file( \SpacePress\Render\Prebuilt::dir() . '/about.html' ) );

// `Accept: text/markdown` on a prebuilt HTML URL is never answered with the HTML file: the file lane
// steps aside and the request reaches WordPress. (A host's engine lane answers it with Markdown
// through MarkdownTwins::negotiate(); this harness has none, so here the router renders the HTML.)
// The `.md` URL is served from its file.
do_action( 'init' );
$drain();
$negotiated             = fetch( "$url/about/", array( 'Accept: text/markdown' ) );
$out['accept markdown'] = array( $negotiated['prebuilt'], fetch( "$url/about.md" )['prebuilt'] );
// More spellings that aren't a prebuilt page's URL: an empty segment, a `.` segment, `/.md`.
$out['spellings'] = array( fetch( "$url/notes//hello" )['prebuilt'], fetch( "$url/./about" )['prebuilt'], fetch( "$url/.md" )['prebuilt'], fetch( "$url/about/.md" )['prebuilt'], fetch( "$url/about//.md" )['prebuilt'] );
// The bare spelling of a prebuilt page is never its file: the router redirects it to the page's address.
$bareAbout         = fetch( "$url/about" );
$out['bare about'] = array( $bareAbout['status'], $bareAbout['prebuilt'] );
// A render that began before a forget() writes no file, and a full build that began before it
// records nothing, so the next request schedules the build again.
do_action( 'init' );
$drain();
$started = microtime( true ) - 5;
\SpacePress\Render\Prebuilt::forget();
$m                  = new ReflectionMethod( \SpacePress\Render\Prebuilt::class, 'write' );
$out['forget race'] = array( $m->invoke( null, \SpacePress\Render\Prebuilt::dir() . '/about.html', 'old', '/about', $started ), is_file( \SpacePress\Render\Prebuilt::dir() . '/about.html' ) );

// A prebuilt path longer than the read index holds (Cache::MAX_URL): the render can't be recorded,
// so no write would mark a file stale. Neither the page nor its twin becomes a file.
wp_set_current_user( 1 );
$long = str_repeat( 'a', 190 );
\SpacePress\db()->insert(
	'notes',
	array(
		'title'  => 'Long',
		'slug'   => $long,
		'status' => 'published',
	),
	true
);
\SpacePress\Wp\Purges::flush();
$site->actAs( null );
do_action( 'init' );
$drain();
$longPage            = fetch( "$url/notes/$long/" );
$longTwin            = fetch( "$url/notes/$long.md" );
$out['long address'] = array(
	is_file( \SpacePress\Render\Prebuilt::dir() . "/notes/$long.html" ),
	is_file( \SpacePress\Render\Prebuilt::dir() . "/notes/$long.md" ),
	$longPage['status'],
	$longPage['prebuilt'],
	$longTwin['status'],
	$longTwin['prebuilt'],
);

// A loose deployment can replace only a public module and its map, with the same size and mtime.
// Its prebuilt HTML must still stop sending the old digest in a script URL.
wp_mkdir_p( $dir );
file_put_contents( $dir . '/about.html', $about['body'] );
$cached  = fetch( "$url/about/" );
$appRoot = \SpacePress\Wp\Runtime::plugin()->dir;
$asset   = $appRoot . '/public/about-module.mjs';
$map     = $appRoot . '/sp/app/public-files.json';
$prior   = substr( hash_file( 'sha256', $asset ), 0, 12 );
$script  = str_replace( 'version = 1', 'version = 2', (string) file_get_contents( $asset ) );
$next    = substr( hash( 'sha256', $script ), 0, 12 );
$mtime   = filemtime( $map );
$mapSize = filesize( $map );
file_put_contents( $asset, $script );
file_put_contents( $map, str_replace( $prior, $next, (string) file_get_contents( $map ) ) );
touch( $map, $mtime );
clearstatcache();
$updated                      = fetch( "$url/about/" );
$out['public script updated'] = array(
	$cached['prebuilt'],
	str_contains( $cached['body'], 'spv=' . $prior ),
	filesize( $map ) === $mapSize && filemtime( $map ) === $mtime,
	$updated['status'],
	$updated['prebuilt'],
	str_contains( $updated['body'], 'spv=' . $next ),
);

echo json_encode( $out, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT ), "\n";
$site->destroy();
