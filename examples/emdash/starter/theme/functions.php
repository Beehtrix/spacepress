<?php
/** Original Zero counterpart of the pinned EmDash publishing examples; see ../README.md. */
declare(strict_types=1);

require_once __DIR__ . '/import.php';

function zp_mode(): string {
	return (string) get_option( 'sp_publication_mode', 'starter' ); }
function zp_type( string $kind ): string {
	return zp_mode() === 'blank' ? ( 'posts' === $kind ? 'post' : 'page' ) : 'sp_' . $kind;
}
function zp_url( WP_Post $post ): string {
	$prefix = in_array( $post->post_type, array( 'sp_pages', 'page' ), true )
		? ( zp_mode() === 'blog' ? '/pages/' : '/' ) : '/posts/';
	return home_url( $prefix . $post->post_name );
}
function zp_excerpt( WP_Post $post ): string {
	if ( post_password_required( $post ) ) {
		return '';
	}
	return zp_mode() === 'blank' ? $post->post_excerpt : (string) get_post_meta( $post->ID, 'sp_excerpt', true );
}
function zp_cover( WP_Post $post ): int {
	if ( post_password_required( $post ) ) {
		return 0;
	}
	return zp_mode() === 'blank' ? (int) get_post_thumbnail_id( $post ) : (int) get_post_meta( $post->ID, 'sp_cover', true );
}
function zp_query( array $args = array() ): WP_Query {
	return new WP_Query(
		array_merge(
			array(
				'post_type'           => zp_type( 'posts' ),
				'post_status'         => 'publish',
				'posts_per_page'      => 20,
				'orderby'             => array(
					'date' => 'DESC',
					'ID'   => 'DESC',
				),
				'ignore_sticky_posts' => true,
				'has_password'        => false,
			),
			$args
		)
	);
}
// Continue the public blog archive from its last (publication date, ID) pair.
// Equal dates are common after an import. A newly published post must not shift the next page.
function zp_blog_archive( string $cursor, int $page ): array {
	$limit = 20;
	$args  = array( 'posts_per_page' => $limit + 1, 'no_found_rows' => true );
	if ( '' !== $cursor ) {
		$after = base64_decode( strtr( $cursor, '-_', '+/' ), true );
		if ( false === $after || ! preg_match( '/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\|([1-9]\d*)$/D', $after, $parts ) ) {
			return array( null, null );
		}
		$args['zp_archive_after'] = array( $parts[1], (int) $parts[2] );
	} elseif ( $page > 1 ) {
		// Preserve existing numbered bookmarks.
		$args['offset'] = ( $page - 1 ) * $limit;
	}
	$query = zp_query( $args );
	$next  = null;
	if ( count( $query->posts ) > $limit ) {
		array_pop( $query->posts );
		$last = end( $query->posts );
		$next = rtrim( strtr( base64_encode( $last->post_date . '|' . $last->ID ), '+/', '-_' ), '=' );
	}
	return array( $query, $next );
}

add_filter(
	'posts_where',
	static function ( string $where, WP_Query $query ): string {
		global $wpdb;
		$after = $query->get( 'zp_archive_after' );
		if ( ! is_array( $after ) ) {
			return $where;
		}
		return $where . $wpdb->prepare(
			" AND ({$wpdb->posts}.post_date < %s OR ({$wpdb->posts}.post_date = %s AND {$wpdb->posts}.ID < %d))",
			$after[0], $after[0], $after[1]
		);
	},
	10,
	2
);
function zp_terms( WP_Post $post, string $taxonomy ): void {
	$terms = get_the_terms( $post, $taxonomy );
	if ( ! $terms || is_wp_error( $terms ) ) {
		return;
	}
	echo '<div class="terms" aria-label="' . esc_attr( 'category' === $taxonomy ? 'Categories' : 'Tags' ) . '">';
	foreach ( $terms as $term ) {
		$prefix = 'category' === $taxonomy ? '/category/' : '/tag/';
		echo '<a href="' . esc_url( home_url( $prefix . $term->slug ) ) . '">' . esc_html( $term->name ) . '</a>';
	}
	echo '</div>';
}
/** Render editorial names only. Private account fields never supply a pen name. */
function zp_authors( WP_Post $post, bool $with_roles = false ): array {
	if ( post_password_required( $post ) ) {
		return array();
	}
	$terms = taxonomy_exists( 'sp_credits' )
		? wp_get_object_terms( $post->ID, 'sp_credits', array( 'orderby' => 'term_order' ) )
		: array();
	if ( is_wp_error( $terms ) ) {
		return array();
	}
	if ( ! $terms ) {
		$plugin = \SpacePress\Wp\Plugin::instance();
		$author = (int) $post->post_author;
		return $author && $plugin && \SpacePress\Wp\Authors::visible( $plugin->schema, $author )
			? array( (string) get_the_author_meta( 'display_name', $author ) )
			: array();
	}
	$locale = function_exists( 'pll_get_post_language' ) ? pll_get_post_language( $post->ID, 'slug' ) : null;
	$locale = $locale ?: get_post_meta( $post->ID, 'sp_bylineLocale', true ) ?: explode( '_', get_locale() )[0];
	$roles = json_decode( (string) get_post_meta( $post->ID, 'sp_creditRoles', true ), true );
	$names = array();
	foreach ( $terms as $term ) {
		$translations = get_term_meta( $term->term_id, 'sp_displayNames', true );
		$name = '' === $translations ? $term->name : ( json_decode( (string) $translations, true )[ $locale ] ?? null );
		if ( ! is_string( $name ) || '' === trim( $name ) ) {
			continue;
		}
		$role = $roles[ $term->term_id ] ?? null;
		$names[] = $with_roles && is_string( $role ) && '' !== $role ? "$name ($role)" : $name;
	}
	return $names;
}

function zp_byline( WP_Post $post ): string {
	return implode( ', ', zp_authors( $post, true ) );
}
function zp_card( WP_Post $post ): void {
	echo '<article class="card"><a href="' . esc_url( zp_url( $post ) ) . '">';
	if ( zp_cover( $post ) ) {
		echo wp_get_attachment_image( zp_cover( $post ), 'large', false, array( 'loading' => 'lazy' ) );
	}
	echo '<h2>' . esc_html( get_the_title( $post ) ) . '</h2></a>';
	$byline = zp_byline( $post );
	echo '<p class="byline">' . ( '' !== $byline ? esc_html( $byline ) . ' · ' : '' ) . '<time datetime="' . esc_attr( get_post_time( 'c', true, $post ) ) . '">' . esc_html( get_the_date( '', $post ) ) . '</time></p>';
	if ( zp_excerpt( $post ) !== '' ) {
		echo '<p>' . esc_html( zp_excerpt( $post ) ) . '</p>';
	}
	zp_terms( $post, 'category' );
	zp_terms( $post, 'post_tag' );
	echo '</article>';
}
function zp_sidebar(): void {
	echo '<aside aria-label="Publication sidebar">';
	if ( is_active_sidebar( 'publication-sidebar' ) ) {
		dynamic_sidebar( 'publication-sidebar' );
		echo '</aside>';
		return;
	}
	echo '<h2>Explore</h2>';
	foreach ( array(
		'category' => 'Categories',
		'post_tag' => 'Tags',
	) as $taxonomy => $label ) {
		echo '<h3>' . esc_html( $label ) . '</h3><ul>';
		$terms = get_terms(
			array(
				'taxonomy'   => $taxonomy,
				'hide_empty' => true,
				'object_ids' => zp_query(
					array(
						'posts_per_page' => -1,
						'fields'         => 'ids',
						'no_found_rows'  => true,
					)
				)->posts,
			)
		);
		if ( ! is_wp_error( $terms ) ) {
			foreach ( $terms as $term ) {
				$prefix = 'category' === $taxonomy ? '/category/' : '/tag/';
				echo '<li><a href="' . esc_url( home_url( $prefix . $term->slug ) ) . '">' . esc_html( $term->name ) . '</a></li>';
			}
		}
		echo '</ul>';
	}
	echo '<h3>Recent posts</h3><ul>';
	foreach ( zp_query(
		array(
			'posts_per_page' => 5,
			'no_found_rows'  => true,
		)
	)->posts as $post ) {
		echo '<li><a href="' . esc_url( zp_url( $post ) ) . '">' . esc_html( get_the_title( $post ) ) . '</a></li>';
	}
	echo '</ul></aside>';
}
add_action(
	'widgets_init',
	static function (): void {
		register_sidebar( array(
			'id' => 'publication-sidebar', 'name' => 'Publication sidebar',
			'before_widget' => '<section id="%1$s" class="widget %2$s">', 'after_widget' => '</section>',
			'before_title' => '<h2>', 'after_title' => '</h2>',
		) );
	}
);
add_action(
	'after_setup_theme',
	static function (): void {
		add_theme_support( 'post-thumbnails' );
		add_theme_support( 'html5', array( 'search-form', 'comment-form', 'comment-list' ) );
		register_nav_menu( 'primary', 'Primary navigation' );
	}
);
add_action(
	'init',
	static function (): void {
		foreach ( array( 'category', 'post_tag' ) as $taxonomy ) {
			register_taxonomy_for_object_type( $taxonomy, zp_type( 'posts' ) );
		}
		if ( zp_mode() === 'blog' ) {
			add_post_type_support( zp_type( 'posts' ), 'comments' );
		}
	},
	30
);
add_filter(
	'post_type_link',
	static function ( string $url, WP_Post $post ): string {
		return in_array( $post->post_type, array( 'sp_posts', 'sp_pages' ), true ) ? zp_url( $post ) : $url;
	},
	10,
	2
);
// Our public routes query published CPTs directly. Admin, REST, plugins and uploads
// retain WordPress's routing; the theme does not change SpacePress's content registration.
add_filter(
	'redirect_canonical',
	static function ( $url ) {
		$path = wp_parse_url( $_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH );
		return preg_match( '~^/(posts|pages|category|tag|search|rss\.xml)(/|$)~', (string) $path ) ? false : $url;
	}
);
add_action(
	'wp_enqueue_scripts',
	static function (): void {
		wp_enqueue_style( 'spacepress-publication', get_stylesheet_uri(), array(), '1' );
		wp_enqueue_script( 'spacepress-publication-theme', get_template_directory_uri() . '/theme.js', array(), '1', true );
	}
);
add_action(
	'customize_register',
	static function ( WP_Customize_Manager $customizer ): void {
		$customizer->add_section( 'sp_publication', array( 'title' => 'Publication appearance' ) );
		$customizer->add_setting(
			'sp_accent',
			array(
				'default'           => '#355e42',
				'sanitize_callback' => 'sanitize_hex_color',
			)
		);
		$customizer->add_control(
			new WP_Customize_Color_Control(
				$customizer,
				'sp_accent',
				array(
					'label'   => 'Accent color',
					'section' => 'sp_publication',
				)
			)
		);
		$customizer->add_setting(
			'sp_footer',
			array(
				'default'           => 'Made with SpacePress. Published with care.',
				'sanitize_callback' => 'sanitize_text_field',
			)
		);
		$customizer->add_control(
			'sp_footer',
			array(
				'label'   => 'Footer text',
				'section' => 'sp_publication',
			)
		);
	}
);
