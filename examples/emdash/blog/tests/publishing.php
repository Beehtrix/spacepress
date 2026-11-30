<?php
/** Public blog and WXR acceptance on independent WordPress sites. Run via native-blog.test.mjs. */
declare(strict_types=1);

require dirname( __DIR__, 4 ) . '/tests/php/wp.php';
require dirname( __DIR__, 4 ) . '/tests/php/harness.php';

function run_process( array $args ): void {
	$process = proc_open( $args, array( STDIN, STDOUT, STDERR ), $pipes );
	if ( ! is_resource( $process ) || 0 !== proc_close( $process ) ) {
		throw new RuntimeException( 'Child process failed: ' . basename( $args[0] ) );
	}
}

function page( string $url, int $expected = 200 ): string {
	$ch = curl_init( $url );
	curl_setopt_array( $ch, array( CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20 ) );
	$html = curl_exec( $ch );
	$status = curl_getinfo( $ch, CURLINFO_RESPONSE_CODE );
	if ( $expected !== $status || false === $html ) {
		throw new RuntimeException( sprintf( 'GET %s expected %d, got %d', parse_url( $url, PHP_URL_PATH ), $expected, $status ) );
	}
	return $html;
}

function document( string $html ): DOMXPath {
	$doc = new DOMDocument();
	$doc->loadHTML( $html, LIBXML_NOERROR | LIBXML_NOWARNING | LIBXML_NONET );
	return new DOMXPath( $doc );
}

function publish( string $slug, array $overrides = array() ): int {
	$id = wp_insert_post( $overrides + array(
		'post_type' => 'sp_posts', 'post_status' => 'publish', 'post_title' => $slug,
		'post_name' => $slug, 'post_author' => 1, 'post_date' => '2020-01-01 12:00:00',
	), true );
	if ( is_wp_error( $id ) ) {
		throw new RuntimeException( $id->get_error_message() );
	}
	return $id;
}

$site = wpSite( 'emdash-blog', array( 'wpContent' => $argv[1], 'server' => true ) );
wpCopy( dirname( __DIR__, 2 ) . '/starter/theme', $site->content . '/themes/spacepress-publication' );
switch_theme( 'spacepress-publication' );
update_option( 'sp_publication_mode', 'blog' );
register_taxonomy_for_object_type( 'category', 'sp_posts' );
flush_rewrite_rules( false );
wp_set_current_user( 1 );
$url = $site->url();

if ( isset( $argv[2] ) ) {
	// The stock importer fetches the WXR's attachment URL. Allow only the fixture's
	// exact loopback media URL through WordPress's safe-port check on this disposable site.
	$wxr = $argv[2];
	$source_image = $argv[3];
	$source_image_port = (int) parse_url( $source_image, PHP_URL_PORT );
	if ( '127.0.0.1' !== parse_url( $source_image, PHP_URL_HOST ) ) {
		throw new RuntimeException( 'Expected an owned loopback media URL.' );
	}
	$port_filter = '<?php add_filter("http_allowed_safe_ports", static function ($ports, $host, $url) {
		if ($url === ' . var_export( $source_image, true ) . ') { $ports[] = ' . $source_image_port . '; }
		return $ports;
	}, 10, 3);';
	file_put_contents( $site->content . '/mu-plugins/fixture-media.php', $port_filter );
	$importer = wpPlugin( 'wordpress-importer', '0.9.5', '0d60e58269d8dadf938442e073456d7d1f0cd02ac5c75bd77409ed67b79ad699' );
	wpCopy( $importer, $site->content . '/plugins/wordpress-importer' );
	require_once ABSPATH . 'wp-admin/includes/plugin.php';
	$activated = activate_plugin( 'wordpress-importer/wordpress-importer.php' );
	if ( is_wp_error( $activated ) ) {
		throw new RuntimeException( $activated->get_error_message() );
	}
	// Occupy source IDs so the post, comment and attachment cannot work by ID coincidence.
	for ( $i = 0; $i < 12; ++$i ) {
		publish( 'destination-' . $i );
	}
	$mapping = $site->dir . '/authors.csv';
	file_put_contents( $mapping, "old_user_login,new_user_login\nadmin,editor\n" );
	run_process( array( PHP_BINARY, '-d', 'error_reporting=E_ALL & ~E_DEPRECATED', wpCliPhar(), '--path=' . wpCliRoot( $site->dir ), 'import', $wxr, '--authors=' . $mapping ) );
	$imported = get_page_by_path( 'portable-story', OBJECT, 'sp_posts' );
	check( 'WXR imported the native collection post', $imported instanceof WP_Post );
	eq( 'source author maps to an existing destination editor', (int) $imported->post_author, $site->userId( 'editor' ) );
	eq( 'native postmeta survived WXR', get_post_meta( $imported->ID, 'sp_seoTitle', true ), 'From the field' );
	eq( 'Gutenberg markup survived WXR', parse_blocks( $imported->post_content )[0]['blockName'], 'core/paragraph' );
	$html = page( $url . '/posts/portable-story' );
	check( 'imported story renders its approved comment and Gutenberg text', str_contains( $html, 'An approved field note' ) && str_contains( $html, 'A portable paragraph' ) );
	check( 'its term archive opens the imported post', str_contains( page( $url . '/category/fieldwork' ), '/posts/portable-story' ) );
	$image = get_page_by_path( 'field-photo', OBJECT, 'attachment' );
	$new_image = wp_get_attachment_url( $image->ID );
	eq( 'SCF cover points to the remapped image ID', (int) get_post_meta( $imported->ID, 'sp_cover', true ), $image->ID );
	eq( 'imported post advertises its local cover', document( $html )->evaluate( 'string(//meta[@property="og:image"]/@content)' ), $new_image );
	check( 'imported content refers to the destination attachment', str_starts_with( $new_image, $url . '/' ) && str_contains( $html, $new_image ) && ! str_contains( $imported->post_content, $source_image ) );
	eq( 'target serves the original bytes', hash( 'sha256', page( $new_image ) ), $argv[4] );
	finish( 'EmDash WXR destination' );
}

$image_bytes = base64_decode( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1sAAAAASUVORK5CYII=' );
$upload = wp_upload_bits( 'field-photo.png', null, $image_bytes );
$image = wp_insert_attachment( array( 'post_title' => 'field-photo', 'post_name' => 'field-photo', 'post_mime_type' => 'image/png' ), $upload['file'] );
$image_url = wp_get_attachment_url( $image );
$body = '<!-- wp:paragraph --><p>A portable paragraph</p><!-- /wp:paragraph --><!-- wp:image --><figure class="wp-block-image"><img src="' . esc_url( $image_url ) . '" alt="Field"/></figure><!-- /wp:image -->';
$post = publish( 'portable-story', array( 'post_content' => $body, 'comment_status' => 'open',
	'meta_input' => array( 'sp_seoTitle' => 'From the field', 'sp_seoDescription' => 'An edited description', 'sp_cover' => $image ),
) );
wp_set_object_terms( $post, array( 'Fieldwork' ), 'category' );
wp_insert_comment( array( 'comment_post_ID' => $post, 'comment_content' => 'An approved field note', 'comment_approved' => 1 ) );
publish( 'hidden-story', array( 'post_status' => 'draft' ) );
publish( 'locked-story', array( 'post_password' => 'fixture-only' ) );

$detail = document( page( "$url/posts/portable-story" ) );
$article = json_decode( $detail->evaluate( 'string(//script[@type="application/ld+json"])' ), true, 512, JSON_THROW_ON_ERROR );
eq( 'public structured data reflects native post, author, image and SEO fields', array( $article['@type'], $article['headline'], $article['description'], $article['url'], $article['author'], $article['image'] ), array( 'BlogPosting', 'From the field', 'An edited description', get_permalink( $post ), array(), $image_url ) );
eq( 'one canonical and matching Open Graph URL and image', array( $detail->evaluate( 'count(//link[@rel="canonical"])' ), $detail->evaluate( 'string(//meta[@property="og:url"]/@content)' ), $detail->evaluate( 'string(//meta[@property="og:image"]/@content)' ) ), array( 1.0, $article['url'], $image_url ) );
check( 'robots advertises the sitemap index', str_contains( page( "$url/robots.txt" ), "Sitemap: $url/wp-sitemap.xml" ) );
$map = "$url/wp-sitemap-spacepress-posts-1.xml";
check( 'the public sitemap index links the post sitemap', str_contains( page( "$url/wp-sitemap.xml" ), $map ) );
$xml = simplexml_load_string( page( $map ) );
eq( 'sitemap lists only the published public post', array_map( 'strval', $xml->xpath( '//*[local-name()="loc"]' ) ), array( get_permalink( $post ) ) );
page( "$url/posts/hidden-story", 404 );
check( 'password page omits structured metadata', ! str_contains( page( "$url/posts/locked-story" ), 'application/ld+json' ) );

$save = static function ( string $path, array $body, string $method = 'POST', int $expected = 200 ) use ( $site ): array {
	$ch = curl_init( $site->url() . '/wp-json/' . $path );
	curl_setopt_array( $ch, array(
		CURLOPT_USERPWD => $site->appPassword( 'admin' ), CURLOPT_CUSTOMREQUEST => $method,
		CURLOPT_HTTPHEADER => array( 'Content-Type: application/json' ), CURLOPT_POSTFIELDS => wp_json_encode( (object) $body ),
		CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20,
	) );
	$result = json_decode( curl_exec( $ch ), true, 512, JSON_THROW_ON_ERROR );
	if ( curl_getinfo( $ch, CURLINFO_RESPONSE_CODE ) !== $expected ) {
		throw new RuntimeException( "$method $path failed: " . ( $result['message'] ?? $result['code'] ?? 'unexpected status' ) );
	}
	return $result['data'] ?? $result;
};
$staged = "spacepress/v1/posts/$post/staged";
$save( $staged, array( 'title' => 'Staged headline', 'body' => '<p>Staged paragraph</p>' ), 'PATCH' );
$link = $save( "$staged/preview", array() );
$preview = page( $link['url'] );
check( 'signed page renders both staged title and body', str_contains( $preview, 'Staged headline' ) && str_contains( $preview, 'Staged paragraph' ) );
foreach ( array( "$url/posts/portable-story", "$url/posts/portable-story?sp_preview=invalid" ) as $live ) {
	$html = page( $live );
	check( 'ordinary and invalid-token pages show only live content', str_contains( $html, 'A portable paragraph' ) && ! str_contains( $html, 'Staged paragraph' ) );
}

$ids = array();
foreach ( array( 'Guest writer', 'Guest illustrator' ) as $credit ) {
	$term = $save( 'spacepress/v1/credits', array( 'name' => $credit ), 'POST', 201 );
	$ids[] = $term['id'];
}
$credited = $save( "spacepress/v1/posts/$post", array( 'credits' => $ids ), 'PATCH' );
eq( 'the native API reads both reusable credits', $credited['credits'], $ids );
$credits = document( page( "$url/posts/portable-story" ) );
$credited_article = json_decode( $credits->evaluate( 'string(//script[@type="application/ld+json"])' ), true, 512, JSON_THROW_ON_ERROR );
eq( 'structured data carries the public editorial credits in order', array_column( $credited_article['author'], 'name' ), array( 'Guest writer', 'Guest illustrator' ) );
$byline = $credits->evaluate( 'string(//article//p[@class="byline"])' );
check( 'both guest identities appear on the public byline', str_contains( $byline, 'Guest writer' ) && str_contains( $byline, 'Guest illustrator' ) );

$widget = $save( 'wp/v2/widgets', array( 'id_base' => 'block', 'sidebar' => 'publication-sidebar',
	'instance' => array( 'raw' => array( 'content' => '<!-- wp:paragraph --><p>Sidebar original</p><!-- /wp:paragraph -->' ) ),
), 'POST', 201 );
$placements = array( "$url/posts", "$url/posts/portable-story" );
$save( 'wp/v2/sidebars/publication-sidebar', array( 'widgets' => array( $widget['id'] ) ) );
foreach ( $placements as $public_page ) {
	check( 'native sidebar widget appears at each placement', str_contains( page( $public_page ), 'Sidebar original' ) );
}
$save( 'wp/v2/widgets/' . $widget['id'], array( 'instance' => array( 'raw' => array( 'content' => '<!-- wp:paragraph --><p>Sidebar updated</p><!-- /wp:paragraph -->' ) ) ) );
foreach ( $placements as $public_page ) {
	$rendered = page( $public_page );
	check( 'one widget edit updates every placement', str_contains( $rendered, 'Sidebar updated' ) && ! str_contains( $rendered, 'Sidebar original' ) );
}

foreach ( array( 'default-layout' => 'Default', 'wide-layout' => 'Full Width' ) as $slug => $template ) {
	$save( 'wp/v2/sp_pages', array( 'slug' => $slug, 'title' => $template, 'acf' => array( 'sp_template' => $template ),
		'content' => '<!-- wp:paragraph --><p>Layout content</p><!-- /wp:paragraph -->', 'status' => 'publish',
	), 'POST', 201 );
}
run_process( array( 'node', __DIR__ . '/layout.mjs', $url ) );

// Follow the old slug after a native editor renames a published post.
$rename = $save( 'wp/v2/sp_posts', array( 'title' => 'Changing route', 'slug' => 'before-rename', 'status' => 'publish' ), 'POST', 201 );
$save( 'wp/v2/sp_posts/' . $rename['id'], array( 'slug' => 'after-rename' ) );
$old = curl_init( "$url/posts/before-rename" );
curl_setopt_array( $old, array( CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20 ) );
curl_exec( $old );
eq( 'renamed publication URL redirects permanently to its canonical route', array( curl_getinfo( $old, CURLINFO_RESPONSE_CODE ), rtrim( curl_getinfo( $old, CURLINFO_REDIRECT_URL ), '/' ) ), array( 301, "$url/posts/after-rename" ) );
$save( 'wp/v2/sp_posts/' . $rename['id'], array( 'status' => 'draft' ) );

// Export the actual source, then let a separate PHP process install and import into another site.
require_once ABSPATH . 'wp-admin/includes/export.php';
ob_start();
export_wp();
$package = $site->dir . '/site.xml';
file_put_contents( $package, ob_get_clean() );
run_process( array( PHP_BINARY, __FILE__, $argv[1], $package, $image_url, hash( 'sha256', $image_bytes ) ) );

$expected = array();
for ( $i = 1; $i <= 22; ++$i ) {
	publish( 'archive-' . $i );
	array_unshift( $expected, "$url/posts/archive-$i" );
}
$expected[] = "$url/posts/portable-story";
$archive = document( page( "$url/posts" ) );
$next = $archive->evaluate( 'string(//a[@rel="next"]/@href)' );
check( 'archive emits an opaque continuation', str_starts_with( $next, "$url/posts?cursor=" ) );
$bookmark = document( page( "$url/posts?page=2" ) );
eq( 'numbered archive bookmark opens the remaining original posts', array_map( static fn ( $link ) => $link->value, iterator_to_array( $bookmark->query( '//article[@class="card"]/a/@href' ) ) ), array_slice( $expected, 20 ) );
eq( 'a final numbered bookmark links back to its previous page', $bookmark->evaluate( 'string(//a[@rel="prev"]/@href)' ), "$url/posts?page=1" );
publish( 'newer-story', array( 'post_date' => '2021-01-01 00:00:00' ) );
$end = document( page( $next ) );
$links = array();
foreach ( array( $archive, $end ) as $doc ) {
	foreach ( $doc->query( '//article[@class="card"]/a/@href' ) as $href ) {
		$links[] = $href->value;
	}
}
eq( 'every original post appears once across tied dates and a concurrent insertion', $links, $expected );
eq( 'final archive page has no continuation', $end->evaluate( 'count(//a[@rel="next"])' ), 0.0 );
page( "$url/posts?cursor=invalid", 404 );
finish( 'EmDash native blog' );
