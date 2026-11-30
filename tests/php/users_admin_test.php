<?php

declare(strict_types=1);

/*
 * SpacePress Admin's Users (runtime/admin/lib/users.php) on an in-process WordPress with
 * SpacePress Identity: app users and Space members on one wp_users table, the member guard on
 * /wp/v2/users, the account actions and the Identity facade (SpacePress\Identity\Users) a host's
 * Abilities call, BYO provider variables, and the admin's framing policy.
 */

require __DIR__ . '/wp.php';
require __DIR__ . '/harness.php';

$admin = var_export( dirname( __DIR__, 2 ) . '/runtime/admin/spacepress-admin.php', true );
$wp    = wpSite(
	'users-admin',
	array(
		'schema'    => array(
			'name'        => 'users-admin',
			'collections' => array(),
		),
		'identity'  => true,
		'users'     => array( 'alice' => 'subscriber' ),
		'muPlugins' => array(
			'admin' => "<?php require_once $admin;",
			// A host's member rows and its two filters, as a host's runtime registers them. It names
			// itself only further down, through `sp_host_label`.
			'host'  => <<<'PHP'
<?php
add_filter('sp_member_role', static fn ($role, $id) => 'Manager', 10, 2);
add_filter('sp_members_url', static fn ($url, $id) => 'https://my.spacefast.test/spaces/s1/members', 10, 2);
PHP,
		),
	)
);

$adminId = $wp->userId( 'admin' );
$appId   = $wp->userId( 'alice' );
$member  = wp_insert_user(
	array(
		'user_login'   => 'spacefast_' . str_repeat( 'a', 32 ),
		'user_pass'    => wp_generate_password( 32 ),
		'user_email'   => 'ana@example.com',
		'display_name' => 'Ana Member',
		'role'         => 'editor',
	)
);
update_user_meta( $member, '_spacefast_principal_kind', 'user' );
update_user_meta( $member, '_spacefast_principal_avatar_url', 'https://cdn.spacefast.test/ana.png' );
// The same address as an app user: never merged with the member.
$twin = wp_insert_user(
	array(
		'user_login' => 'ana-app',
		'user_pass'  => wp_generate_password( 32 ),
		'user_email' => 'ana+app@example.com',
	)
);

/** @return array{int, mixed} */
$rest = static function ( string $method, string $path, array $params = array() ) use ( $adminId ): array {
	wp_set_current_user( $adminId );
	$request = new WP_REST_Request( $method, $path );
	foreach ( $params as $key => $value ) {
		$request->set_param( $key, $value );
	}
	$response = rest_do_request( $request );
	wp_set_current_user( 0 );
	return array( $response->get_status(), $response->get_data() );
};

// The account descriptor and the member's display.
[, $memberRow] = $rest( 'GET', "/wp/v2/users/$member", array( 'context' => 'edit' ) );
eq(
	'a member row carries the host, its Space role and the link back',
	array_intersect_key( $memberRow['sp_account'], array_flip( array( 'type', 'managed_by', 'role', 'manage_url' ) ) ),
	array(
		'type'       => 'member',
		'managed_by' => null,
		'role'       => 'Manager',
		'manage_url' => 'https://my.spacefast.test/spaces/s1/members',
	)
);
eq( 'the synthetic login is never shown', $memberRow['username'], 'Ana Member' );
eq( "the member's avatar is the host's", $memberRow['avatar_urls']['96'] ?? null, 'https://cdn.spacefast.test/ana.png' );
[, $appRow] = $rest( 'GET', "/wp/v2/users/$appId", array( 'context' => 'edit' ) );
eq( 'an app user is an app user', array( $appRow['sp_account']['type'], $appRow['sp_account']['managed_by'] ), array( 'app', null ) );
eq( 'an app user keeps its login', $appRow['username'], 'alice' );

// The split, and no merging by email.
$ids = static fn ( array $rows ): array => array_map( static fn ( $row ) => $row['id'], $rows );
[, $members] = $rest( 'GET', '/wp/v2/users', array( 'account_type' => 'member', 'context' => 'edit' ) );
[, $apps]    = $rest( 'GET', '/wp/v2/users', array( 'account_type' => 'app', 'context' => 'edit', 'per_page' => 100 ) );
eq( 'account_type=member lists the member alone', $ids( $members ), array( $member ) );
check( 'account_type=app lists the app users and not the member', ! in_array( $member, $ids( $apps ), true ) && in_array( $twin, $ids( $apps ), true ) && in_array( $appId, $ids( $apps ), true ), $ids( $apps ) );
check( 'the tabs include the split once a member exists', in_array( 'members', array_column( apply_filters( 'sp_admin_entity_view_config_root_user', array() )['tabs'], 'slug' ), true ) );

// The member guard: credentials, role and existence are the host's; display fields stay editable.
foreach ( array( 'email' => 'other@example.com', 'password' => 'x-new-password-1', 'roles' => array( 'administrator' ) ) as $field => $value ) {
	eq( "a member's $field is refused", $rest( 'POST', "/wp/v2/users/$member", array( $field => $value ) )[0], 409 );
}
wp_set_current_user( $member );
$own = new WP_REST_Request( 'POST', '/wp/v2/users/me' );
$own->set_param( 'email', 'ana2@example.com' );
eq( "a member's own email through /users/me is refused", rest_do_request( $own )->get_status(), 409 );
wp_set_current_user( 0 );
$mixed = new WP_REST_Request( 'POST', "/wp/v2/Users/$member" );
$mixed->set_param( 'password', 'x-new-password-1' );
wp_set_current_user( $adminId );
eq( 'the guard matches the route in any case', rest_do_request( $mixed )->get_status(), 409 );
wp_set_current_user( 0 );
$anonymous = rest_do_request( new WP_REST_Request( 'DELETE', "/wp/v2/users/$member" ) )->get_status();
eq( 'an anonymous caller learns nothing about who is a member', $anonymous, rest_do_request( new WP_REST_Request( 'DELETE', "/wp/v2/users/$twin" ) )->get_status() );
$public = rest_do_request( new WP_REST_Request( 'GET', "/wp/v2/users/$member" ) )->get_data();
check( 'an anonymous caller sees no account details', ! is_array( $public['sp_account'] ?? null ), $public['sp_account'] ?? null );
check( 'a member gets no password reset email', is_wp_error( apply_filters( 'allow_password_reset', true, $member ) ) && true === apply_filters( 'allow_password_reset', true, $appId ) );
eq( 'a member gets no application password', array( wp_is_application_passwords_available_for_user( $member ), wp_is_application_passwords_available_for_user( $appId ) ), array( false, true ) );
$classic = new WP_Error();
do_action_ref_array( 'user_profile_update_errors', array( &$classic, true, (object) array( 'ID' => $member, 'user_pass' => 'x', 'user_email' => 'ana@example.com' ) ) );
eq( "the classic profile screen refuses a member's password", $classic->get_error_code(), 'sp_member_managed' );
[$status, $refusal] = $rest( 'DELETE', "/wp/v2/users/$member", array( 'force' => true, 'reassign' => $adminId ) );
eq( 'deleting a member is refused, naming no host by default', array( $status, $refusal['message'] ?? null ), array( 409, 'Space members are managed by the host.' ) );
add_filter( 'sp_host_label', static fn () => 'Acme <b>Cloud</b>' );
eq( 'a host names itself through sp_host_label, as text', $rest( 'GET', "/wp/v2/users/$member", array( 'context' => 'edit' ) )[1]['sp_account']['managed_by'] ?? null, 'Acme Cloud' );
eq(
	'the refusals name the host',
	$rest( 'POST', "/wp/v2/users/$member", array( 'password' => 'x-new-password-1' ) )[1]['message'] ?? null,
	'This Space member signs in with Acme Cloud; its email, password and role are managed there.'
);
eq( 'the admin actions name the host', $rest( 'POST', "/spacepress-admin/v1/users/$member/suspend" )[1]['message'] ?? null, 'Space members are managed in Acme Cloud.' );
remove_all_filters( 'sp_host_label' );
eq( "a member's display fields stay editable", $rest( 'POST', "/wp/v2/users/$member", array( 'nickname' => 'Ana' ) )[0], 200 );
eq( 'an app user is edited as before', $rest( 'POST', "/wp/v2/users/$appId", array( 'email' => 'alice2@example.com' ) )[0], 200 );

// Account actions on app users, through the Identity facade.
eq( 'a member is not suspended from the admin', $rest( 'POST', "/spacepress-admin/v1/users/$member/suspend" )[0], 409 );
eq( 'an administrator cannot suspend themself', $rest( 'POST', "/spacepress-admin/v1/users/$adminId/suspend" )[0], 409 );
\SpacePress\Identity\Plugin::$accounts->ensure( $appId );
$session = \SpacePress\Identity\Plugin::$sessions->create( $appId );
[$status, $out] = $rest( 'POST', "/spacepress-admin/v1/users/$appId/suspend" );
eq( 'suspending an app user', array( $status, $out['status'] ?? null ), array( 200, 'suspended' ) );
check( "suspension ends the user's sessions", null === \SpacePress\Identity\Plugin::$sessions->find( $session['secret'] ?? '' ) );
check( 'the suspended user authenticates as nobody', 0 === (int) apply_filters( 'determine_current_user', $appId ) );
eq( 'restoring', $rest( 'POST', "/spacepress-admin/v1/users/$appId/restore" )[1]['status'] ?? null, 'active' );
\SpacePress\Identity\Users::revoke( $appId );
eq( 'the facade lists sessions without secrets', array_keys( \SpacePress\Identity\Users::sessions( $appId )[0] ?? array() ), array( 'id', 'label', 'created_at', 'expires_at', 'revoked_at' ) );
check( 'every listed session is revoked after sign-out', array() === array_filter( \SpacePress\Identity\Users::sessions( $appId ), static fn ( $s ) => null === $s['revoked_at'] ) );
eq( 'the facade marks members', array( \SpacePress\Identity\Users::member( $member ), \SpacePress\Identity\Users::member( $appId ) ), array( true, false ) );
try {
	\SpacePress\Identity\Users::suspend( 999999, true );
	check( 'the facade refuses an unknown user', false, 'no failure' );
} catch ( \SpacePress\Identity\Failure $e ) {
	eq( 'the facade refuses an unknown user', array( $e->kind, $e->status ), array( 'account_unavailable', 404 ) );
}

// BYO providers from variables, beside a host's.
// The app's own variables, as a managed build binds them.
\SpacePress\Env::isolate(
	array(
		'SP_IDENTITY_OIDC_ISSUER'    => 'https://login.example.com',
		'SP_IDENTITY_OIDC_CLIENT_ID' => 'byo-client',
		'SP_IDENTITY_OIDC_NAME'      => 'okta',
	)
);
add_filter( 'sp_identity_providers', static fn ( $providers ) => $providers + array( 'spacefast' => array( 'issuer' => 'https://api.spacefast.test/v1/auth', 'client_id' => 'spacefast-share:s1', 'secret' => '' ) ) );
$providers = \SpacePress\Identity\Providers::config();
eq( 'a BYO provider and the host provider sit side by side', array_keys( $providers ), array( 'okta', 'spacefast' ) );
eq( "the BYO provider's client", array( $providers['okta']['issuer'], $providers['okta']['client_id'], $providers['okta']['secret'] ), array( 'https://login.example.com', 'byo-client', '' ) );
check( "its redirect URI is on the site's own domain", str_starts_with( \SpacePress\Identity\Providers::callbackUrl( 'okta' ), home_url( '/' ) ) );
\SpacePress\Env::isolate(
	array(
		'SP_IDENTITY_OIDC_ISSUER'    => 'http://login.example.com',
		'SP_IDENTITY_OIDC_CLIENT_ID' => 'byo-client',
	)
);
check( 'an issuer without HTTPS is ignored', ! isset( \SpacePress\Identity\Providers::config()['okta'] ) );
\SpacePress\Env::isolate(
	array(
		'SP_IDENTITY_OIDC_ISSUER'    => 'https://tenant.auth0.example/',
		'SP_IDENTITY_OIDC_CLIENT_ID' => 'byo-client',
	)
);
eq( 'the issuer is kept exactly, trailing slash included', \SpacePress\Identity\Providers::config()['oidc']['issuer'] ?? null, 'https://tenant.auth0.example/' );
define( 'SP_IDENTITY_GOOGLE_CLIENT_ID', 'wp-config-client' );
eq( "a wp-config constant still configures Google when the app's variables don't", \SpacePress\Identity\Providers::config()['google']['client_id'] ?? null, 'wp-config-client' );

// Embed mode and framing.
$_GET = array(
	'page'  => 'spacepress-admin',
	'p'     => '/users?embed=1&theme=dark',
);
eq( 'embed mode from the query form', sp_admin_embed_request(), array( 'embed' => true, 'theme' => 'dark' ) );
$_GET = array(
	'embed' => '1',
	'theme' => 'sepia',
);
eq( 'an unknown theme is ignored', sp_admin_embed_request(), array( 'embed' => true, 'theme' => null ) );
$_GET = array();
eq( 'self-hosted: the admin frames itself', sp_admin_frame_ancestors(), array( "'self'" ) );
add_filter( 'sp_admin_frame_ancestors', static fn ( $sources ) => array_merge( $sources, array( 'https://my.spacefast.test', 'bad; source' ) ) );
eq( 'a host adds its dashboard; malformed sources drop', sp_admin_frame_ancestors(), array( "'self'", 'https://my.spacefast.test' ) );
add_action( 'admin_init', 'send_frame_options_header' );
sp_admin_send_frame_headers();
check( "the admin page drops core's X-Frame-Options", false === has_action( 'admin_init', 'send_frame_options_header' ) );

finish( 'users_admin' );
