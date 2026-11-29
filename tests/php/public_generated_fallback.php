<?php

declare(strict_types=1);

/*
 * Generated frontend asset directories in `public/` (`spacepress-assets/`, `spacepress-styles/`,
 * `typedpress-styles/`) are kept out of document-root symlinks, cleaned up on a runtime-only
 * upgrade via the symlink policy fingerprint, and still answered at their legacy root URLs by
 * `PublicFiles::serve_fallback()` (tests/app_router.rs
 * `generated_public_asset_dirs_skip_symlinks_and_fallback_cleanly`).
 *
 *   SP_WP_THEMES=1 php tests/php/public_generated_fallback.php <wp-content dir>
 */

require __DIR__ . '/wp.php';

$site = wpSite( 'public-generated-fallback', array( 'wpContent' => $argv[1] ) );
$site->startServer();
$url = $site->url();

function fetch( string $url, string $method = 'GET', array $headers = array() ): array {
	$ch  = curl_init( $url );
	$out = array();
	curl_setopt_array(
		$ch,
		array(
			CURLOPT_PATH_AS_IS     => true,
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_TIMEOUT        => 60,
			CURLOPT_CUSTOMREQUEST  => $method,
			CURLOPT_NOBODY         => 'HEAD' === $method,
			CURLOPT_HTTPHEADER     => $headers,
			CURLOPT_HEADERFUNCTION => static function ( $ch, string $line ) use ( &$out ): int {
				if ( str_contains( $line, ':' ) ) {
					[$name, $value]                     = explode( ':', $line, 2 );
					$out[ strtolower( trim( $name ) ) ] = trim( $value );
				}

				return strlen( $line );
			},
		)
	);
	$body = (string) curl_exec( $ch );

	return array(
		'status'  => (int) curl_getinfo( $ch, CURLINFO_RESPONSE_CODE ),
		'type'    => $out['content-type'] ?? null,
		'body'    => $body,
		'headers' => $out,
	);
}

$public_root   = $site->dir . '/public-root';
$plugin_public = $site->content . '/plugins/spacepress-app-legacyassets/public';

$style_rel       = 'spacepress-styles/assets/app-abc123.css';
$asset_rel       = 'spacepress-assets/chunk-def456.js';
$typed_style_rel = 'typedpress-styles/assets/theme-7890ab.css';

$initial_option = get_option( \SpacePress\Wp\PublicFiles::SYMLINKS_OPTION );

$out = array(
	'initial' => array(
		'logoSymlinked'        => is_link( $public_root . '/logo.svg' ),
		'stylesSymlinked'      => is_link( $public_root . '/' . $style_rel ),
		'assetsSymlinked'      => is_link( $public_root . '/' . $asset_rel ),
		'typedStylesSymlinked' => is_link( $public_root . '/' . $typed_style_rel ),
		'stylesDirExists'      => is_dir( $public_root . '/spacepress-styles' ),
		'assetsDirExists'      => is_dir( $public_root . '/spacepress-assets' ),
		'typedStylesDirExists' => is_dir( $public_root . '/typedpress-styles' ),
		'policyPresent'        => is_array( $initial_option ) && is_string( $initial_option['policy'] ?? null ) && '' !== $initial_option['policy'],
		'recordedLinks'        => is_array( $initial_option ) && is_array( $initial_option['links'] ?? null ) ? $initial_option['links'] : null,
	),
);

// Simulate a runtime-only upgrade from an older runtime: manifest hash, routes, source, and root
// are unchanged, `pending` is false, there is no `policy` field, and the document root still holds
// previously managed symlinks for generated asset directories.
foreach ( array( 'spacepress-styles/assets', 'spacepress-assets', 'typedpress-styles/assets' ) as $dir ) {
	mkdir( $public_root . '/' . $dir, 0755, true );
}
foreach ( array( $style_rel, $asset_rel, $typed_style_rel ) as $rel ) {
	symlink( (string) realpath( $plugin_public . '/' . $rel ), $public_root . '/' . $rel );
}
$legacy_option = is_array( $initial_option ) ? $initial_option : array();
unset( $legacy_option['policy'] );
$legacy_option['links']   = array( 'logo.svg', $style_rel, $asset_rel, $typed_style_rel );
$legacy_option['dirs']    = array(
	'spacepress-styles',
	'spacepress-styles/assets',
	'spacepress-assets',
	'typedpress-styles',
	'typedpress-styles/assets',
);
$legacy_option['pending'] = false;
update_option( \SpacePress\Wp\PublicFiles::SYMLINKS_OPTION, $legacy_option, true );

$out['plantedBeforeUpgrade'] = array(
	'stylesSymlinked'      => is_link( $public_root . '/' . $style_rel ),
	'assetsSymlinked'      => is_link( $public_root . '/' . $asset_rel ),
	'typedStylesSymlinked' => is_link( $public_root . '/' . $typed_style_rel ),
);

// A normal WordPress request triggers `init` -> `PublicFiles::maybe_sync_symlinks()`, which sees
// the missing policy marker and removes the stale symlinks without any manifest or route change.
$home = fetch( "$url/" );

clearstatcache( true );
wp_cache_delete( 'alloptions', 'options' );
wp_cache_delete( \SpacePress\Wp\PublicFiles::SYMLINKS_OPTION, 'options' );
$upgraded_option = get_option( \SpacePress\Wp\PublicFiles::SYMLINKS_OPTION );

$out['afterRuntimeUpgrade'] = array(
	'homeStatus'            => $home['status'],
	'stylesRemoved'         => ! is_link( $public_root . '/' . $style_rel ) && ! file_exists( $public_root . '/' . $style_rel ),
	'assetsRemoved'         => ! is_link( $public_root . '/' . $asset_rel ) && ! file_exists( $public_root . '/' . $asset_rel ),
	'typedStylesRemoved'    => ! is_link( $public_root . '/' . $typed_style_rel ) && ! file_exists( $public_root . '/' . $typed_style_rel ),
	'stylesDirRemoved'      => ! is_dir( $public_root . '/spacepress-styles' ),
	'assetsDirRemoved'      => ! is_dir( $public_root . '/spacepress-assets' ),
	'typedStylesDirRemoved' => ! is_dir( $public_root . '/typedpress-styles' ),
	'logoStillSymlinked'    => is_link( $public_root . '/logo.svg' ),
	'policyRestored'        => is_array( $upgraded_option ) && is_string( $upgraded_option['policy'] ?? null ) && '' !== $upgraded_option['policy'],
	'recordedLinks'         => is_array( $upgraded_option ) && is_array( $upgraded_option['links'] ?? null ) ? $upgraded_option['links'] : null,
);

// Legacy root URLs still resolve cleanly via `PublicFiles::serve_fallback()` even without symlinks.
$style_resp       = fetch( "$url/$style_rel" );
$asset_resp       = fetch( "$url/$asset_rel" );
$typed_style_resp = fetch( "$url/$typed_style_rel" );
$style_head       = fetch( "$url/$style_rel", 'HEAD' );
$etag             = $style_resp['headers']['etag'] ?? '';
$style_304        = fetch( "$url/$style_rel", 'GET', array( "If-None-Match: $etag" ) );
$missing_resp     = fetch( "$url/spacepress-styles/assets/missing.css/" );

$out['fallback'] = array(
	'style'        => array(
		'status'  => $style_resp['status'],
		'type'    => $style_resp['type'],
		'body'    => $style_resp['body'],
		'cache'   => $style_resp['headers']['cache-control'] ?? null,
		'nosniff' => $style_resp['headers']['x-content-type-options'] ?? null,
		'cors'    => $style_resp['headers']['access-control-allow-origin'] ?? null,
		'hasEtag' => '' !== $etag,
	),
	'asset'        => array(
		'status'  => $asset_resp['status'],
		'type'    => $asset_resp['type'],
		'body'    => $asset_resp['body'],
		'nosniff' => $asset_resp['headers']['x-content-type-options'] ?? null,
	),
	'typedStyle'   => array(
		'status'  => $typed_style_resp['status'],
		'type'    => $typed_style_resp['type'],
		'body'    => $typed_style_resp['body'],
		'nosniff' => $typed_style_resp['headers']['x-content-type-options'] ?? null,
	),
	'head'         => array(
		'status' => $style_head['status'],
		'body'   => $style_head['body'],
		'length' => $style_head['headers']['content-length'] ?? null,
	),
	'notModified'  => $style_304['status'],
	'missingIsCss' => str_contains( (string) ( $missing_resp['type'] ?? '' ), 'text/css' ),
	'missingBody'  => str_contains( $missing_resp['body'], 'catch-all' ),
);

$site->destroy();
echo json_encode( $out, JSON_UNESCAPED_SLASHES ), "\n";
