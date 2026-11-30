<?php

declare(strict_types=1);

/*
 * Content sync runtime (design §5.3) on WordPress, in-process through App::handle (tests/php/wp.php):
 * canonical JSON golden, uid minting, /sync reads/writes/trash, reference uids, body conversion
 * fixtures and the server-side merge. Notes are posts (Markdown sync needs a content designation),
 * people a custom table; sync over HTTP against WordPress is proven by tests/wp/sync.test.ts.
 */

use SpacePress\Sync\Canon;

require __DIR__ . '/wp.php';
require __DIR__ . '/harness.php';

$editor = array(
	'read'   => array( 'role' => 'anyone' ),
	'create' => array( 'role' => 'editor' ),
	'update' => array( 'role' => 'editor' ),
	'delete' => array( 'role' => 'editor' ),
);
$api    = array(
	'list'   => true,
	'get'    => true,
	'create' => true,
	'update' => true,
	'delete' => true,
);
$schema = array(
	'name'        => 'notes',
	'collections' => array(
		'people' => array(
			'primaryKey' => 'id',
			'uid'        => true,
			'sync'       => null,
			'access'     => $editor,
			'api'        => $api,
			'relations'  => array(),
			'hooks'      => array(),
			'columns'    => array(
				'id'    => array(
					'type'          => 'integer',
					'primaryKey'    => true,
					'autoIncrement' => true,
					'notNull'       => true,
				),
				'name'  => array(
					'type'    => 'text',
					'notNull' => true,
				),
				// A unique key only editors read: a reference to it (0.3.0 captures only) must not disclose it.
				'badge' => array(
					'type'   => 'integer',
					'unique' => true,
					'access' => array( 'read' => array( 'role' => 'editor' ) ),
				),
				'uid'   => array(
					'type'   => 'text',
					'unique' => true,
					'system' => true,
					'rules'  => array(
						'pattern' => array(
							'source' => '^zr_[0-9a-f]{20}$',
							'flags'  => '',
						),
					),
				),
			),
		),
		// A synced table whose reference targets a non-id key (0.3.0 captures only).
		'badges' => array(
			'primaryKey' => 'id',
			'editor'     => false,
			'table'      => 'sp_badges',
			'uid'        => true,
			'sync'       => null,
			'access'     => $editor,
			'api'        => $api,
			'relations'  => array(),
			'hooks'      => array(),
			'columns'    => array(
				'id'      => array(
					'type'          => 'integer',
					'primaryKey'    => true,
					'autoIncrement' => true,
					'notNull'       => true,
				),
				'badgeId' => array(
					'type'       => 'integer',
					'references' => array(
						'collection' => 'people',
						'column'     => 'badge',
					),
				),
				'uid'     => array(
					'type'   => 'text',
					'unique' => true,
					'system' => true,
					'rules'  => array(
						'pattern' => array(
							'source' => '^zr_[0-9a-f]{20}$',
							'flags'  => '',
						),
					),
				),
			),
		),
		'notes'  => array(
			'primaryKey' => 'id',
			'editor'     => true,
			'uid'        => true,
			'sync'       => array(
				'dir'    => 'content/notes',
				'format' => 'md',
			),
			'title'      => 'title',
			'content'    => 'body',
			'slug'       => 'slug',
			'drafts'     => true,
			'revisions'  => true,
			'access'     => array(
				'create' => array( 'fn' => 'notes__create' ),
				'update' => array( 'fn' => 'notes__update' ),
				'delete' => array( 'fn' => 'notes__delete' ),
			) + $editor,
			'api'        => $api,
			'relations'  => array(),
			'hooks'      => array(
				'beforeCreate' => 'notes__beforeCreate',
				'beforeUpdate' => 'notes__beforeUpdate',
			),
			'columns'    => array(
				'id'          => array(
					'type'          => 'integer',
					'primaryKey'    => true,
					'autoIncrement' => true,
					'notNull'       => true,
				),
				'title'       => array(
					'type'    => 'text',
					'notNull' => true,
				),
				'slug'        => array(
					'type'   => 'slug',
					'unique' => true,
					'source' => 'title',
				),
				'body'        => array( 'type' => 'richText' ),
				'meta'        => array( 'type' => 'json' ),
				'authorId'    => array(
					'type'       => 'integer',
					'references' => array(
						'collection' => 'people',
						'column'     => 'id',
						'onDelete'   => 'set null',
					),
				),
				'updatedAt'   => array(
					'type'     => 'timestamp',
					'notNull'  => true,
					'default'  => array( 'now' => true ),
					'onUpdate' => array( 'now' => true ),
				),
				'status'      => array(
					'type'    => 'text',
					'notNull' => true,
					'enum'    => array( 'draft', 'published', 'scheduled' ),
					'default' => array( 'value' => 'published' ),
					'system'  => true,
				),
				'publishedAt' => array(
					'type'   => 'timestamp',
					'system' => true,
				),
				'uid'         => array(
					'type'   => 'text',
					'unique' => true,
					'system' => true,
					'rules'  => array(
						'pattern' => array(
							'source' => '^zr_[0-9a-f]{20}$',
							'flags'  => '',
						),
					),
				),
			),
		),
	),
	'globals'     => array(),
	'actions'     => array(),
);
$functions = <<<'PHP'
<?php
declare(strict_types=1);
namespace SpacePressApp;
// Authors and up create; while the test flag is set, only published rows (status comes from its default).
function notes__create($ctx) {
    $rank = ['author' => 1, 'editor' => 2, 'admin' => 3][$ctx->p['user']->p['role'] ?? ''] ?? 0;
    if (empty($GLOBALS['firstCreateNeedsPublished'])) {
        return $rank >= 1;
    }
    // The generated `now` values must be the instant the rule itself reads.
    $now = \SpacePress\Js::iso(\SpacePress\Js::now());
    return $rank >= 1 && ($ctx->p['data']->p['status'] ?? null) === 'published'
        && ($ctx->p['data']->p['publishedAt'] ?? null) === $now && ($ctx->p['data']->p['updatedAt'] ?? null) === $now;
}
// Editors may update every note; authors only notes credited to a person with their name (a filter).
function notes__update($ctx) {
    return match ($ctx->p['user']->p['role'] ?? null) {
        'editor', 'admin' => true,
        'author' => ['authorId' => ['in' => array_column(\SpacePress\db()->findMany('people', ['where' => ['name' => $ctx->p['user']->p['name']]]), 'id')]],
        default => false,
    };
}
function notes__delete($ctx) {
    if (!empty($GLOBALS['firstJsonDeleteFilter'])) {
        return new \SpacePress\JsObject(['meta' => new \SpacePress\JsObject(['eq' => new \SpacePress\JsObject()])]);
    }
    return in_array($ctx->p['user']->p['role'] ?? null, ['editor', 'admin'], true);
}
// Normalisation the client didn't send: titles are trimmed.
function notes__beforeCreate($ctx) {
    $data = $ctx->p['data'];
    if ($data->p['title'] === 'forbidden title') { throw new \SpacePress\JsError('this title is not allowed'); }
    return new \SpacePress\JsObject(['title' => trim($data->p['title'])] + $data->p);
}
// A hook that tries to rewrite identity: the runtime must refuse it after the hook.
// A compiled hook returning `{}` replaces the patch with nothing to change.
function notes__beforeUpdate($ctx) {
    $patch = $ctx->p['patch'];
    return match ($patch->p['title'] ?? null) { 'steal uid' => new \SpacePress\JsObject($patch->p + ['uid' => 'zr_99999999999999999999']), 'drop it' => new \SpacePress\JsObject(), default => $patch }; }
function guestReferences__read($ctx) {
    return $ctx->p['user'] === null ? new \SpacePress\JsObject(['visible' => true]) : true;
}
PHP;

foreach ( array(
	'seedAuthors'  => 'seedArticles',
	'seedArticles' => 'seedAuthors',
	'aSeedItems'   => 'seedAuthors',
) as $name => $target ) {
	$schema['collections'][ $name ] = array(
		'primaryKey' => 'id',
		'editor'     => false,
		'uid'        => true,
		'sync'       => array(
			'dir'    => 'content/' . $name,
			'format' => 'json',
		),
		'access'     => $editor,
		'api'        => $api,
		'relations'  => array(),
		'hooks'      => array(),
		'columns'    => array(
			'id'   => array(
				'type'          => 'integer',
				'primaryKey'    => true,
				'autoIncrement' => true,
				'notNull'       => true,
			),
			'name' => array(
				'type'    => 'text',
				'notNull' => true,
			),
			'peer' => array(
				'type'       => 'integer',
				'references' => array(
					'collection' => $target,
					'column'     => 'id',
					'onDelete'   => 'set null',
				),
			),
			'uid'  => array(
				'type'   => 'text',
				'unique' => true,
				'system' => true,
				'rules'  => array(
					'pattern' => array(
						'source' => '^zr_[0-9a-f]{20}$',
						'flags'  => '',
					),
				),
			),
		),
	);
}
$schema['collections']['seedNodes']                      = $schema['collections']['seedAuthors'];
$schema['collections']['seedNodes']['sync']['dir']       = 'content/seedNodes';
$schema['collections']['seedNodes']['columns']['parent'] = $schema['collections']['seedNodes']['columns']['peer'];
$schema['collections']['seedNodes']['columns']['parent']['references']['collection'] = 'seedNodes';
unset( $schema['collections']['seedNodes']['columns']['peer'] );
$schema['collections']['guestPosts']                = $schema['collections']['notes'];
$schema['collections']['guestPosts']['access']      = array( 'delete' => array( 'role' => 'anyone' ) ) + $editor;
$schema['collections']['guestPosts']['sync']['dir'] = 'content/guestPosts';
$schema['collections']['guestPosts']['hooks']       = array();
$schema['collections']['guestReferences']           = array(
	'primaryKey' => 'id',
	'editor'     => false,
	'access'     => array( 'read' => array( 'fn' => 'guestReferences__read' ) ) + $editor,
	'api'        => $api,
	'relations'  => array(),
	'columns'    => array(
		'id'      => $schema['collections']['notes']['columns']['id'],
		'postId'  => array(
			'type'       => 'integer',
			'references' => array(
				'collection' => 'guestPosts',
				'column'     => 'id',
				'onDelete'   => 'cascade',
			),
		),
		'visible' => array(
			'type'    => 'boolean',
			'notNull' => true,
		),
	),
);
$wp  = wpSite(
	'sync',
	array(
		'schema'    => $schema,
		'functions' => $functions,
		'users'     => array(
			'ed' => 'editor',
			'au' => 'author',
		),
	)
);
$app = $wp->app();
$db  = \SpacePress\db();

/** @return array{int, mixed} [status, data or problem] */
function req( string $method, string $path, mixed $body = null, ?string $as = 'ed', array $query = array() ): array {
	global $wp;
	[$status, $data] = $wp->call( $method, $path, $body, $as, $query );

	return array( $status, $data );
}

function isProblem( string $label, array $r, int $status, string $code, ?string $pointer = null ): void {
	[$s, $p] = $r;
	check( "$label → $status $code" . ( null === $pointer ? '' : " $pointer" ), $s === $status && ( $p['code'] ?? null ) === $code && ( $p['pointer'] ?? null ) === $pointer, $p );
}

/** @return array<string, array> live and trashed records by uid, across every page */
function pull( string $collection, int $first = 100 ): array {
	$out   = array();
	$after = 0;
	do {
		[, $page] = req(
			'GET',
			"/sync/$collection",
			query: array(
				'after' => (string) $after,
				'first' => (string) $first,
			)
		);
		foreach ( $page['records'] as $item ) {
			$out[ $item['uid'] ?? $item['record']['uid'] ] = $item;
		}
		$after = $page['next'];
	} while ( null !== $after );

	return $out;
}

// ================================================================ canonical JSON (golden shared with src/sync/canon.rs)

foreach ( glob( dirname( __DIR__ ) . '/fixtures/canon/*.json' ) as $file ) {
	$base  = substr( $file, 0, -5 );
	$canon = Canon::json( json_decode( file_get_contents( $file ), false, 512, JSON_THROW_ON_ERROR ) );
	eq( 'canonical JSON ' . basename( $base ), $canon, file_get_contents( "$base.canon" ) );
	eq( 'digest ' . basename( $base ), Canon::digest( json_decode( file_get_contents( $file ), false ) ), trim( file_get_contents( "$base.sha256" ) ) );
}

// ================================================================ uid

foreach ( json_decode( file_get_contents( __DIR__ . '/../fixtures/sync-file-uid.json' ), true, 512, JSON_THROW_ON_ERROR ) as $case ) {
	eq( 'file uid ' . $case['collection'] . '/' . $case['basename'], \SpacePress\Sync\Uid::forFile( $case['collection'], $case['basename'] ), $case['uid'] );
}

$ada = $db->insert( 'people', array( 'name' => 'Ada' ), true )[0];
check( 'uid minted on insert', preg_match( '/^zr_[0-9a-f]{20}$/D', $ada['uid'] ) === 1, $ada );
isProblem( 'uid is immutable', req( 'PATCH', "/people/{$ada['id']}", array( 'uid' => 'zr_00000000000000000000' ) ), 422, 'invalid_input', '/uid' );
$hooked = $db->insert( 'notes', array( 'title' => 'Hooked' ), true )[0];
problem( 'a hook cannot change a uid either', fn () => $db->update( 'notes', array( 'title' => 'steal uid' ), array( 'id' => $hooked['id'] ) ), 422, 'invalid_input', '/uid' );
$before = $db->findFirst( 'notes', array( 'where' => array( 'id' => $hooked['id'] ) ) )['title'];
$db->update( 'notes', array( 'title' => 'drop it' ), array( 'id' => $hooked['id'] ) );
eq( 'a beforeUpdate returning {} replaces the patch with nothing', $db->findFirst( 'notes', array( 'where' => array( 'id' => $hooked['id'] ) ) )['title'], $before );
// What sync authorizes (Wire::decode's data) is plain outside json(): a select sent as `{}` is [].
eq(
	'sync hands rules plain arrays outside json() values, and keeps {} inside them',
	\SpacePress\Js::jsonStringify(
		\SpacePress\Sync\Wire::decode(
			'notes',
			\SpacePress\Js::decodeJson( '{"uid":"zr_0f0f0f0f0f0f0f0f0f0f","fields":{"title":"T","meta":{"a":{}}},"body":null}' ),
			true
		)
	),
	'{"title":"T","meta":{"a":{}},"body":null}'
);
eq( 'and the row keeps its uid and title', array( $db->findFirst( 'notes', array( 'where' => array( 'id' => $hooked['id'] ) ) )['uid'], $db->findFirst( 'notes', array( 'where' => array( 'id' => $hooked['id'] ) ) )['title'] ), array( $hooked['uid'], 'Hooked' ) );
$given = $db->insert(
	'people',
	array(
		'name' => 'Grace',
		'uid'  => 'zr_11111111111111111111',
	),
	true
)[0];
eq( 'a writer may supply the uid', $given['uid'], 'zr_11111111111111111111' );
isProblem(
	'uid is unique',
	req(
		'POST',
		'/people',
		array(
			'name' => 'Copy',
			'uid'  => 'zr_11111111111111111111',
		)
	),
	409,
	'unique_violation',
	'/uid'
);
isProblem(
	'uid must look like zr_ + 20 hex',
	req(
		'POST',
		'/people',
		array(
			'name' => 'Bad',
			'uid'  => 'nope',
		)
	),
	422,
	'invalid_input',
	'/uid'
);

// ================================================================ site id

[, $described] = req( 'GET', '/_schema' );
check( 'site id is a uuid in /_schema', preg_match( '/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/D', $described['site']['id'] ?? '' ) === 1, $described['site'] ?? null );
eq( 'site id is stable', req( 'GET', '/_schema' )[1]['site']['id'], $described['site']['id'] );

// ================================================================ push: create, unchanged, stale, normalized

$nativeUid    = 'zr_bbbbbbbbbbbbbbbbbbbb';
$nativeRecord = array(
	'uid'    => $nativeUid,
	'fields' => array( 'title' => 'Native block' ),
	'body'   => '<!-- wp:woocommerce/checkout /-->',
);
isProblem(
	'unrepresentable native blocks are refused before a sync insert',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => $nativeRecord,
			'expect' => 'absent',
		)
	),
	422,
	'not_representable'
);
eq( 'the refused native block was never stored', $db->findFirst( 'notes', array( 'where' => array( 'uid' => $nativeUid ) ) ), null );

$noteUid       = 'zr_aaaaaaaaaaaaaaaaaaaa';
$record        = array(
	'uid'    => $noteUid,
	'fields' => array(
		'title'       => 'SpacePress',
		'slug'        => 'first',
		'meta'        => array(
			'b' => 1,
			'a' => array( true ),
		),
		'authorId'    => $ada['uid'],
		'status'      => 'draft',
		'publishedAt' => null,
	),
	'body'   => "# Hello\n\nWorld.\n",
);
[$s, $created] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $record,
		'expect' => 'absent',
	)
);
eq( 'push creates with expect absent', array( $s, $created['status'], $created['uid'] ), array( 201, 'applied', $noteUid ) );
$row = $db->findFirst( 'notes', array( 'where' => array( 'uid' => $noteUid ) ) );
eq(
	'body stored as blocks, reference stored as id',
	array( $row['body'], $row['authorId'] ),
	array( "<!-- wp:heading {\"level\":1} -->\n<h1 class=\"wp-block-heading\">Hello</h1>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>World.</p>\n<!-- /wp:paragraph -->\n\n", $ada['id'] )
);

$pulled = pull( 'notes' );
eq( 'pull returns the record as pushed, digest matching the push', array( $pulled[ $noteUid ]['record'], $pulled[ $noteUid ]['digest'] ), array( $record, $created['digest'] ) );
eq( 'digest is sha256 of the canonical record', $created['digest'], Canon::digest( $record ) );
check( 'pull includes drafts', 'draft' === $pulled[ $noteUid ]['record']['fields']['status'] );

eq(
	'same record again is unchanged',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => $record,
			'expect' => $created['digest'],
		)
	)[1]['status'],
	'unchanged'
);
isProblem(
	'expect absent on an existing uid is stale',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => $record,
			'expect' => 'absent',
		)
	),
	409,
	'sync_stale'
);
// `fields: {}` is an empty field set, not a type error.
[$s, $empty] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => array(
			'uid'    => 'zr_0e0e0e0e0e0e0e0e0e0e',
			'fields' => new stdClass(),
			'body'   => null,
		),
		'expect' => 'absent',
	)
);
check( 'a push with fields: {} is accepted as an object (then the required title is what is missing)', 422 === $s && ( $empty['pointer'] ?? null ) === '/title', $empty );
$stale = req(
	'POST',
	'/sync/notes',
	array(
		'record' => array( 'fields' => array( 'title' => 'Later' ) ) + $record,
		'expect' => 'sha256:' . str_repeat( '0', 64 ),
	)
);
isProblem( 'wrong expected digest is stale', $stale, 409, 'sync_stale' );
eq( 'stale carries the current record and digest', array( $stale[1]['current']['digest'], $stale[1]['current']['record'] ), array( $created['digest'], $record ) );
eq( 'stale wrote nothing', $db->findFirst( 'notes', array( 'where' => array( 'uid' => $noteUid ) ) )['title'], 'SpacePress' );

$spaced           = array(
	'uid'    => 'zr_cccccccccccccccccccc',
	'fields' => array(
		'title' => '  Spaced  ',
		'slug'  => 'spaced',
	),
	'body'   => null,
);
[$s, $normalized] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $spaced,
		'expect' => 'absent',
	)
);
eq(
	'a hook that reshapes the write reports normalized with the stored record',
	array( $s, $normalized['status'], $normalized['record']['fields']['title'] ),
	array( 201, 'normalized', 'Spaced' )
);
eq( 'normalized digest is the stored record', $normalized['digest'], Canon::digest( $normalized['record'] ) );


// `{}` and `[]` are different JSON, and a json() value keeps the difference through storage, so the
// write is applied as sent and the digest a client holds is one a pull reproduces.
$shapes     = array(
	'uid'    => 'zr_ffffffffffffffffffff',
	'fields' => array(
		'title'       => 'Shapes',
		'slug'        => 'shapes',
		'meta'        => array(
			'nested' => new stdClass(),
			'list'   => array(),
		),
		'authorId'    => null,
		'status'      => 'draft',
		'publishedAt' => null,
	),
	'body'   => null,
);
[, $shaped] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $shapes,
		'expect' => 'absent',
	)
);
[, , $raw]  = $wp->handle(
	'GET',
	'/sync/notes',
	'',
	'ed',
	array(),
	array(
		'after' => '0',
		'first' => '100',
	)
);
eq(
	'{} and [] in a json() value are kept apart: applied as sent, pulled back apart',
	array( $shaped['status'], str_contains( $raw, '"meta":{"list":[],"nested":{}}' ) || str_contains( $raw, '"meta":{"nested":{},"list":[]}' ) ),
	array( 'applied', true )
);
eq( 'an answer digest is the digest a pull returns', $shaped['digest'], pull( 'notes' )['zr_ffffffffffffffffffff']['digest'] );
// Re-push the pulled record as the wire carried it (decoding it to PHP arrays would turn {} into []).
$pulled    = array_values( array_filter( json_decode( $raw, false )->data->records, static fn ( $r ) => ( $r->uid ?? $r->record->uid ) === 'zr_ffffffffffffffffffff' ) )[0];
[, , $out] = $wp->handle(
	'POST',
	'/sync/notes',
	json_encode(
		array(
			'record' => $pulled->record,
			'expect' => $shaped['digest'],
		)
	),
	'ed'
);
eq( 'and pushing the pulled record is a no-op', json_decode( $out, true )['data']['status'] ?? $out, 'unchanged' );

// A read transform (lane B's field access) hides `meta` from the viewer: the answer to a write is what
// that viewer pulls, never the trusted row.
\SpacePress\Extensions::onRead(
	static fn ( array $rows, string $c, ?\SpacePress\Viewer $v ) => 'notes' === $c && null !== $v && ( $v->user['name'] ?? null ) === 'ed'
	? array_map( static fn ( array $r ) => ( $r['title'] ?? null ) === 'Hidden' ? array_diff_key( $r, array( 'meta' => true ) ) : $r, $rows ) : $rows,
	constraintSafe: true
);
$hidden     = array(
	'uid'    => 'zr_eeeeeeeeeeeeeeeeeeee',
	'fields' => array(
		'title' => ' Hidden ',
		'slug'  => 'hidden',
		'meta'  => array( 'secret' => 1 ),
	),
	'body'   => null,
);
[, $answer] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $hidden,
		'expect' => 'absent',
	)
);
check( 'a normalized answer carries only what the viewer reads', ! array_key_exists( 'meta', $answer['record']['fields'] ), $answer['record'] );
eq( 'and the digest a pull by that viewer returns', $answer['digest'], pull( 'notes' )['zr_eeeeeeeeeeeeeeeeeeee']['digest'] );

// ================================================================ references and validation

// A reference to a non-id key the viewer can't read refuses the same way whether its row exists or not.
$badged = $db->insert(
	'people',
	array(
		'name'  => 'Badged',
		'badge' => 4242,
	),
	true
)[0];
foreach ( array( $badged['uid'], 'zr_dddddddddddddddddddd' ) as $uid ) {
	problem(
		'a sync reference through a hidden key discloses nothing',
		fn () => $db->current(
			static fn () => \SpacePress\Sync\Wire::decode(
				'badges',
				array(
					'uid'    => 'zr_cccccccccccccccccccc',
					'fields' => array( 'badgeId' => $uid ),
					'body'   => null,
				),
				viewer: new \SpacePress\Viewer(
					array(
						'id'   => 9,
						'name' => 'au',
						'role' => 'author',
					)
				)
			)
		),
		409,
		'reference_violation',
		'/badgeId'
	);
}
eq(
	'a reader of the key resolves the reference to it',
	$db->current(
		static fn () => \SpacePress\Sync\Wire::decode(
			'badges',
			array(
				'uid'    => 'zr_cccccccccccccccccccc',
				'fields' => array( 'badgeId' => $badged['uid'] ),
				'body'   => null,
			),
			viewer: new \SpacePress\Viewer(
				array(
					'id'   => 8,
					'name' => 'ed',
					'role' => 'editor',
				)
			)
		)
	)['badgeId'],
	4242
);
$orphan = array(
	'uid'    => 'zr_bbbbbbbbbbbbbbbbbbbb',
	'fields' => array(
		'title'    => 'Orphan',
		'authorId' => 'zr_ffffffffffffffffffff',
	),
	'body'   => null,
);
isProblem(
	'unknown reference uid',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => $orphan,
			'expect' => 'absent',
		)
	),
	409,
	'reference_violation',
	'/authorId'
);
isProblem(
	'references are not resolved for a caller who may not write',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => $orphan,
			'expect' => 'absent',
		),
		as: null
	),
	401,
	'unauthenticated'
);
isProblem(
	'generated columns are not writable',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => array( 'fields' => array( 'updatedAt' => '2000-01-01T00:00:00Z' ) ) + $orphan,
			'expect' => 'absent',
		)
	),
	422,
	'invalid_input',
	'/fields/updatedAt'
);
isProblem(
	'validation runs through the pipeline',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => array(
				'fields' => array(
					'status' => 'bogus',
					'title'  => 'x',
				),
			) + $orphan,
			'expect' => 'absent',
		)
	),
	422,
	'invalid_input',
	'/status'
);

$unsynced = $db->insert( 'people', array( 'name' => 'Legacy' ), true )[0];
$wp->exec( 'UPDATE {prefix}sp_people SET `uid` = NULL WHERE `id` = ?', array( $unsynced['id'] ) );
$db->update( 'notes', array( 'authorId' => $unsynced['id'] ), array( 'uid' => $noteUid ) );
$legacyUid = pull( 'notes' )[ $noteUid ]['record']['fields']['authorId'];
eq( 'a referenced row without a uid gets one on pull', $legacyUid, $db->findFirst( 'people', array( 'where' => array( 'id' => $unsynced['id'] ) ) )['uid'] );

// ================================================================ access

isProblem( 'anonymous cannot pull', req( 'GET', '/sync/notes', as: null ), 401, 'unauthenticated' );
isProblem( 'a filtered update rule is not enough to pull', req( 'GET', '/sync/notes', as: 'au' ), 403, 'forbidden' );
isProblem(
	'nor to convert',
	req(
		'POST',
		'/sync/notes/convert',
		array(
			'direction' => 'toBlocks',
			'text'      => 'x',
		),
		as: 'au'
	),
	403,
	'forbidden'
);
isProblem( 'collections without sync have no sync route', req( 'GET', '/sync/people' ), 404, 'not_found' );

// Writes are authorized row by row through the pipeline: an editor may create and authors update rows
// their filter matches, but a stale write discloses nothing to a caller who can't pull.
$au = $db->insert( 'people', array( 'name' => 'au' ), true )[0];
// A create rule reading defaulted values sees them on sync as on an ordinary create, and reads the
// write's one instant: the clock moves a millisecond on every read (SP_NOW_STEP), so sync's preview
// and the rule evaluation must not read it separately.
$GLOBALS['firstCreateNeedsPublished'] = true;
putenv( 'SP_NOW=2026-01-01T00:00:00.000Z' );
putenv( 'SP_NOW_STEP=1' );
$plain = req(
	'POST',
	'/notes',
	array(
		'title' => 'Plain',
		'slug'  => 'plain-create',
	),
	as: 'ed'
);
[$s]   = req(
	'POST',
	'/sync/notes',
	array(
		'record' => array(
			'uid'    => 'zr_12121212121212121212',
			'fields' => array(
				'title' => 'Synced',
				'slug'  => 'synced-create',
			),
			'body'   => null,
		),
		'expect' => 'absent',
	),
	as: 'ed'
);
eq( 'a create rule sees defaults on sync as on an ordinary create', array( $plain[0], $s ), array( 201, 201 ) );
putenv( 'SP_NOW_STEP' );
putenv( 'SP_NOW' );
unset( $GLOBALS['firstCreateNeedsPublished'] );
$own        = array(
	'uid'    => 'zr_dddddddddddddddddddd',
	'fields' => array(
		'title'       => 'Mine',
		'slug'        => 'mine',
		'meta'        => null,
		'authorId'    => $au['uid'],
		'status'      => 'draft',
		'publishedAt' => null,
	),
	'body'   => null,
);
[$s, $mine] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $own,
		'expect' => 'absent',
	),
	as: 'ed'
);
eq( 'the create rule authorizes a new uid', array( $s, $mine['status'] ), array( 201, 'applied' ) );
foreach ( array( 'mine', 'free-slug' ) as $slug ) {
	$probe = array(
		'uid'    => 'zr_13131313131313131313',
		'fields' => array(
			'title' => 'Probe',
			'slug'  => $slug,
		),
		'body'   => null,
	);
	isProblem(
		'a writer who cannot read drafts cannot probe unique slugs',
		req(
			'POST',
			'/sync/notes',
			array(
				'record' => $probe,
				'expect' => 'absent',
			),
			as: 'au'
		),
		403,
		'forbidden',
		'/slug'
	);
}
$ownPatch = $own;
unset( $ownPatch['fields']['slug'] );
eq(
	'a filtered update rule authorizes rows it matches',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => array( 'body' => "Edited.\n" ) + $ownPatch,
			'expect' => $mine['digest'],
		),
		as: 'au'
	)[1]['status'],
	'normalized'
);
eq( 'the authorized body edit was saved', $db->findFirst( 'notes', array( 'where' => array( 'uid' => $own['uid'] ) ) )['body'], \SpacePress\Sync\Markdown::toBlocks( "Edited.\n" ) );
$theirs = pull( 'notes' )['zr_cccccccccccccccccccc'];
isProblem(
	'and masks rows it does not, as item routes do',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => array( 'body' => 'Mine now' ) + $theirs['record'],
			'expect' => $theirs['digest'],
		),
		as: 'au'
	),
	404,
	'not_found'
);
isProblem(
	'authorization comes before staleness, so a probe learns nothing',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => $theirs['record'],
			'expect' => 'absent',
		),
		as: 'au'
	),
	404,
	'not_found'
);
isProblem(
	'nor does an anonymous no-op push',
	req(
		'POST',
		'/sync/notes',
		array(
			'record' => $theirs['record'],
			'expect' => $theirs['digest'],
		),
		as: null
	),
	401,
	'unauthenticated'
);
$leak = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $own,
		'expect' => 'absent',
	),
	as: 'au'
);
isProblem( 'a stale write on a row the caller may update', $leak, 409, 'sync_stale' );
check( 'carries no current record for a caller who cannot pull', ! array_key_exists( 'current', $leak[1] ), $leak[1] );
isProblem(
	'trash needs the delete rule',
	req(
		'POST',
		'/sync/notes/trash',
		array(
			'uid'    => $own['uid'],
			'expect' => $mine['digest'],
		),
		as: 'au'
	),
	403,
	'forbidden'
);

$nulRow                  = $db->insert(
	'notes',
	array(
		'title' => 'NUL JSON',
		'meta'  => \SpacePress\Js::decodeJson( '{"\\u0000":1}' ),
	),
	true
)[0];
$nul                     = pull( 'notes' )[ $nulRow['uid'] ];
[$nulStatus, $nulResult] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $nul['record'],
		'expect' => $nul['digest'],
	)
);
eq( 'a NUL-key JSON record keeps its sent digest when echoed', array( $nulStatus, $nulResult['status'] ?? null ), array( 200, 'unchanged' ) );

// Sync authorizes post-backed trash through the same schema-aware JSON filter as Db.
$object                           = $db->insert(
	'notes',
	array(
		'title' => 'Object filter',
		'meta'  => \SpacePress\Js::decodeJson( '{}' ),
	),
	true
)[0];
$list                             = $db->insert(
	'notes',
	array(
		'title' => 'List filter',
		'meta'  => \SpacePress\Js::decodeJson( '[]' ),
	),
	true
)[0];
$filterRows                       = pull( 'notes' );
$GLOBALS['firstJsonDeleteFilter'] = true;
try {
	$objectTrash = req(
		'POST',
		'/sync/notes/trash',
		array(
			'uid'    => $object['uid'],
			'expect' => $filterRows[ $object['uid'] ]['digest'],
		)
	);
	$listTrash   = req(
		'POST',
		'/sync/notes/trash',
		array(
			'uid'    => $list['uid'],
			'expect' => $filterRows[ $list['uid'] ]['digest'],
		)
	);
	eq( 'a compiled JSON object filter authorizes {} and masks [] on Sync trash', array( $objectTrash[0], $objectTrash[1]['status'] ?? null, $listTrash[0] ), array( 200, 'applied', 404 ) );
} finally {
	unset( $GLOBALS['firstJsonDeleteFilter'] );
	wp_delete_post( $object['id'], true );
	wp_delete_post( $list['id'], true );
}

// ================================================================ paging and trash

$guest         = $db->insert( 'guestPosts', array( 'title' => 'Guest post with a hidden reference' ), true )[0];
$public        = $db->insert( 'guestPosts', array( 'title' => 'Guest post with a readable reference' ), true )[0];
$hiddenRef     = $db->insert(
	'guestReferences',
	array(
		'postId'  => $guest['id'],
		'visible' => false,
	),
	true
)[0]['id'];
$publicRef     = $db->insert(
	'guestReferences',
	array(
		'postId'  => $public['id'],
		'visible' => true,
	),
	true
)[0]['id'];
$guestRecords  = pull( 'guestPosts' );
$guestTrash    = static fn ( array $post ): array => req(
	'POST',
	'/sync/guestPosts/trash',
	array(
		'uid'    => $post['uid'],
		'expect' => $guestRecords[ $post['uid'] ]['digest'],
	),
	as: null
);
$directRefusal = problem(
	'an anonymous delete refuses a hidden reference',
	fn () => $db->delete( 'guestPosts', array( 'id' => $guest['id'] ), viewer: new \SpacePress\Viewer( null ) ),
	409,
	'reference_violation'
);
if ( null !== $directRefusal ) {
	eq( 'anonymous sync trash returns the same refusal as direct delete', $guestTrash( $guest ), array( 409, \SpacePress\App::problem( $directRefusal ) ) );
}
eq(
	'refused sync trash leaves the post published and referenced',
	array(
		get_post_status( $guest['id'] ),
		$db->findFirst( 'guestReferences', array( 'where' => array( 'id' => $hiddenRef ) ) )['postId'],
	),
	array( 'publish', $guest['id'] )
);
eq(
	'anonymous sync trash succeeds with a readable reference and preserves it',
	array(
		$guestTrash( $public ),
		get_post_status( $public['id'] ),
		$db->findFirst( 'guestReferences', array( 'where' => array( 'id' => $publicRef ) ) )['postId'],
	),
	array(
		array(
			200,
			array(
				'uid'    => $public['uid'],
				'status' => 'applied',
			),
		),
		'trash',
		$public['id'],
	)
);

foreach ( range( 1, 4 ) as $i ) {
	$db->insert( 'notes', array( 'title' => "Page $i" ) );
}
$all = pull( 'notes' );
eq( 'paging walks every record once', count( pull( 'notes', 2 ) ), count( $all ) );
check( 'rows created outside sync get uids on read', count( array_filter( array_keys( $all ), static fn ( $u ) => preg_match( '/^zr_[0-9a-f]{20}$/D', $u ) === 1 ) ) === count( $all ) );

$current = pull( 'notes' )[ $noteUid ];
isProblem(
	'trash with a stale digest',
	req(
		'POST',
		'/sync/notes/trash',
		array(
			'uid'    => $noteUid,
			'expect' => 'sha256:' . str_repeat( '1', 64 ),
		)
	),
	409,
	'sync_stale'
);
eq(
	'trash applies',
	req(
		'POST',
		'/sync/notes/trash',
		array(
			'uid'    => $noteUid,
			'expect' => $current['digest'],
		)
	)[1]['status'],
	'applied'
);
$trashedId = (int) $wp->scalar( 'SELECT `ID` FROM {prefix}posts WHERE `post_status` = ? AND `post_type` = ?', array( 'trash', 'sp_notes' ) );
check(
	'trash moves the post to the WordPress trash: outside every read, listed by pull as trashed',
	$db->findFirst( 'notes', array( 'where' => array( 'uid' => $noteUid ) ) ) === null
	&& $trashedId > 0 && ( pull( 'notes' )[ $noteUid ]['trashed'] ?? null ) === true,
	pull( 'notes' )[ $noteUid ] ?? null
);
eq(
	'trash of a trashed uid is unchanged',
	req(
		'POST',
		'/sync/notes/trash',
		array(
			'uid'    => $noteUid,
			'expect' => $current['digest'],
		)
	)[1]['status'],
	'unchanged'
);
// A push of the trashed uid with `expect: absent` restores the post in place (same id), under the delete-and-update rules.
[$s, $restored] = req(
	'POST',
	'/sync/notes',
	array(
		'record' => $current['record'],
		'expect' => 'absent',
	)
);
eq( 'pushing a trashed uid restores the post', array( $s, $restored['status'] ?? null, $db->findFirst( 'notes', array( 'where' => array( 'uid' => $noteUid ) ) )['id'] ?? null ), array( 200, 'applied', $trashedId ) );

// ================================================================ convert (fixtures) and merge

$fixtures = dirname( __DIR__ ) . '/fixtures/sync';
$convert  = static fn ( string $direction, string $text ) => req(
	'POST',
	'/sync/notes/convert',
	array(
		'direction' => $direction,
		'text'      => $text,
	)
);
$markdown = file_get_contents( "$fixtures/document.md" );
$blocks   = $convert( 'toBlocks', $markdown )[1]['text'];
eq( 'Markdown is a fixed point through blocks', $convert( 'toMarkdown', $blocks )[1]['text'], $markdown );
// The fence language becomes a className attribute; core escapes its backslash as \.
$fenced = $convert( 'toBlocks', "```a\\b\nx\n```\n" )[1]['text'];
eq(
	'block attributes are spelled as WordPress serializes them',
	array( $fenced, serialize_blocks( parse_blocks( $fenced ) ) ),
	array_fill( 0, 2, "<!-- wp:code {\"className\":\"language-a\\u005cb\"} -->\n<pre class=\"wp-block-code language-a\\b\"><code>x<br></code></pre>\n<!-- /wp:code -->\n\n" )
);
eq( 'editor-saved blocks pull as Markdown', $convert( 'toMarkdown', file_get_contents( "$fixtures/editor.blocks" ) )[1]['text'], file_get_contents( "$fixtures/editor.md" ) );
foreach ( array(
	'table'   => 'core/table',
	'aligned' => 'core/paragraph',
	'widget'  => 'acme/widget',
) as $name => $block ) {
	$r = $convert( 'toMarkdown', file_get_contents( "$fixtures/$name.blocks" ) );
	isProblem( "$name is not Markdown", $r, 422, 'not_representable' );
	check( "$name refusal names $block", str_contains( $r[1]['detail'] ?? '', $block ), $r[1] );
}
eq( 'static blocks pull as HTML without delimiters', $convert( 'toHtml', file_get_contents( "$fixtures/static.blocks" ) )[1]['text'], file_get_contents( "$fixtures/static.html" ) );
isProblem( 'dynamic blocks are not HTML', $convert( 'toHtml', file_get_contents( "$fixtures/dynamic.blocks" ) ), 422, 'not_representable' );
[, $batch] = req(
	'POST',
	'/sync/notes/convert',
	array(
		'records' => array(
			array(
				'direction' => 'toMarkdown',
				'text'      => file_get_contents( "$fixtures/table.blocks" ),
			),
			array(
				'direction' => 'toBlocks',
				'text'      => 'Hi',
			),
		),
	)
);
eq( 'batched convert refuses per item', array( $batch['records'][0]['refused'], $batch['records'][1]['text'] ), array( 'not_representable', "<!-- wp:paragraph -->\n<p>Hi</p>\n<!-- /wp:paragraph -->\n\n" ) );

$merge = static fn ( string $base, string $ours, string $theirs ) => req(
	'POST',
	'/sync/notes/merge',
	array(
		'base'   => $base,
		'ours'   => $ours,
		'theirs' => $theirs,
	)
)[1];
eq(
	'independent line edits merge',
	$merge( "a\n\nb\n\nc\n", "A\n\nb\n\nc\n", "a\n\nb\n\nC\n" ),
	array(
		'merged'    => "A\n\nb\n\nC\n",
		'conflicts' => array(),
	)
);
eq(
	'the same line edited twice conflicts',
	$merge( "a\n\nb\n", "a\n\nX\n", "a\n\nY\n" ),
	array(
		'merged'    => null,
		'conflicts' => array(
			array(
				'ours'   => "X\n",
				'theirs' => "Y\n",
				'line'   => 3,
			),
		),
	)
);

$seedDir = sys_get_temp_dir() . '/sp-cycle-seed-' . bin2hex( random_bytes( 4 ) );
mkdir( $seedDir );
file_put_contents( $seedDir . '/.ignored.json', 'not seed input' );
file_put_contents( $seedDir . '/README.txt', 'not seed input' );
$writeSeed = static function ( string $name, array $records ) use ( $seedDir ): void {
	file_put_contents(
		$seedDir . '/' . $name . '.json',
		wp_json_encode(
			array(
				'collection' => $name,
				'format'     => 'json',
				'records'    => $records,
			)
		)
	);
};
foreach ( array( 'seedAuthors', 'seedArticles' ) as $name ) {
	$writeSeed( $name, array() ); }
$empty = \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir );
eq( 'empty seeds do not depend on schema reference cycles', array_sum( array_column( $empty, 'created' ) ), 0 );
$authorUid  = \SpacePress\Sync\Uid::mint();
$articleUid = \SpacePress\Sync\Uid::mint();
$writeSeed(
	'seedAuthors',
	array(
		array(
			'uid'    => $authorUid,
			'fields' => array(
				'name' => 'Author',
				'peer' => null,
			),
		),
	)
);
$writeSeed(
	'seedArticles',
	array(
		array(
			'uid'    => $articleUid,
			'fields' => array( 'name' => 'Article' ),
		),
	)
);
$created = \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir );
eq( 'nullable or omitted references can seed cyclic schemas', array_sum( array_column( $created, 'created' ) ), 2 );
$writeSeed(
	'seedAuthors',
	array(
		array(
			'uid'    => $authorUid,
			'fields' => array(
				'name' => 'Author',
				'peer' => $articleUid,
			),
		),
	)
);
$writeSeed(
	'seedArticles',
	array(
		array(
			'uid'    => $articleUid,
			'fields' => array(
				'name' => 'Article',
				'peer' => $authorUid,
			),
		),
	)
);
$existing = \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir );
eq( 'already-existing targets resolve when seed schemas form a cycle', array( array_sum( array_column( $existing, 'created' ) ), array_sum( array_column( $existing, 'updated' ) ) ), array( 0, 2 ) );
$seedAuthor  = $db->findFirst( 'seedAuthors', array( 'where' => array( 'uid' => $authorUid ) ) );
$seedArticle = $db->findFirst( 'seedArticles', array( 'where' => array( 'uid' => $articleUid ) ) );
eq( 'cyclic references are stored as their actual target identities', array( $seedAuthor['peer'], $seedArticle['peer'] ), array( $seedArticle['id'], $seedAuthor['id'] ) );
$writeSeed(
	'seedAuthors',
	array(
		array(
			'uid'    => \SpacePress\Sync\Uid::mint(),
			'fields' => array(
				'name' => 'Missing target',
				'peer' => \SpacePress\Sync\Uid::mint(),
			),
		),
	)
);
$writeSeed( 'seedArticles', array() );
problem( 'an actual missing seed reference is still refused', fn () => \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir ), 422, 'sync_missing_reference', '/fields/peer' );
$itemUid      = \SpacePress\Sync\Uid::mint();
$newAuthorUid = \SpacePress\Sync\Uid::mint();
$item         = $db->insert(
	'aSeedItems',
	array(
		'uid'  => $itemUid,
		'name' => 'Existing item',
	),
	true
)[0];
$writeSeed(
	'aSeedItems',
	array(
		array(
			'uid'    => $itemUid,
			'fields' => array(
				'name' => 'Existing item',
				'peer' => $newAuthorUid,
			),
		),
	)
);
$writeSeed(
	'seedAuthors',
	array(
		array(
			'uid'    => $newAuthorUid,
			'fields' => array( 'name' => 'New author' ),
		),
	)
);
$outside = \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir );
eq( 'a dependency cycle is seeded before an outside collection that references it', array( $outside['seedAuthors']['created'], $outside['aSeedItems']['updated'] ), array( 1, 1 ) );
eq( 'the outside record resolves the new target inside the schema cycle', $db->findFirst( 'aSeedItems', array( 'where' => array( 'id' => $item['id'] ) ) )['peer'], $db->findFirst( 'seedAuthors', array( 'where' => array( 'uid' => $newAuthorUid ) ) )['id'] );
$nodes = $db->insert( 'seedNodes', array( array( 'name' => 'A' ), array( 'name' => 'B' ) ), true );
$writeSeed(
	'seedNodes',
	array(
		array(
			'uid'    => $nodes[0]['uid'],
			'fields' => array(
				'name'   => 'A',
				'parent' => $nodes[0]['uid'],
			),
		),
	)
);
$selfReference = \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir );
eq( 'an ordinary parent reference can seed an existing self-reference', $selfReference['seedNodes']['updated'], 1 );
$writeSeed(
	'seedNodes',
	array(
		array(
			'uid'    => $nodes[0]['uid'],
			'fields' => array(
				'name'   => 'A',
				'parent' => $nodes[1]['uid'],
			),
		),
		array(
			'uid'    => $nodes[1]['uid'],
			'fields' => array(
				'name'   => 'B',
				'parent' => $nodes[0]['uid'],
			),
		),
	)
);
$parentCycle = \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir );
eq( 'ordinary parent reference cycles resolve existing targets', $parentCycle['seedNodes']['updated'], 2 );
eq( 'ordinary parent reference cycles store both target identities', array( $db->findFirst( 'seedNodes', array( 'where' => array( 'id' => $nodes[0]['id'] ) ) )['parent'], $db->findFirst( 'seedNodes', array( 'where' => array( 'id' => $nodes[1]['id'] ) ) )['parent'] ), array( $nodes[1]['id'], $nodes[0]['id'] ) );
eq( 'repeating an ordinary parent cycle seed is unchanged', \SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir )['seedNodes']['unchanged'], 2 );
// ---------------------------------------------------------------- per-collection seed receipts
// A build's seed (remember: true) skips a collection whose file, schema, referenced seed files and
// runtime match what this database last seeded, without reading the file or looking up a record.
$receiptDir    = sys_get_temp_dir() . '/sp-seed-receipts-' . bin2hex( random_bytes( 4 ) );
$receiptOption = 'sp_notes_seed_collections';
mkdir( $receiptDir );
delete_option( $receiptOption );
$writeReceiptSeed = static function ( string $name, array $records ) use ( $receiptDir ): void {
	file_put_contents(
		$receiptDir . '/' . $name . '.json',
		wp_json_encode(
			array(
				'collection' => $name,
				'format'     => 'json',
				'records'    => $records,
			)
		)
	);
};
$rAuthor  = \SpacePress\Sync\Uid::mint();
$rArticle = \SpacePress\Sync\Uid::mint();
$rNode    = \SpacePress\Sync\Uid::mint();
$writeReceiptSeed(
	'seedAuthors',
	array(
		array(
			'uid'    => $rAuthor,
			'fields' => array(
				'name' => 'Receipt author',
				'peer' => $rArticle,
			),
		),
	)
);
$writeReceiptSeed(
	'seedArticles',
	array(
		array(
			'uid'    => $rArticle,
			'fields' => array( 'name' => 'Receipt article' ),
		),
	)
);
// A compiled PHP seed file that counts how often it is read.
file_put_contents(
	$receiptDir . '/seedNodes.php',
	'<?php $GLOBALS[\'spSeedNodeReads\'] = ( $GLOBALS[\'spSeedNodeReads\'] ?? 0 ) + 1; return ' . var_export(
		array(
			'collection' => 'seedNodes',
			'format'     => 'json',
			'records'    => array(
				array(
					'uid'    => $rNode,
					'fields' => array( 'name' => 'Receipt node' ),
				),
			),
		),
		true
	) . ';'
);
$nodeReads  = static fn (): int => $GLOBALS['spSeedNodeReads'] ?? 0;
$remembered = static fn () => \SpacePress\Sync\Seed::run( $wp->plugin(), $receiptDir, remember: true );
$names      = static fn ( string $collection, string $uid ) => $db->findFirst( $collection, array( 'where' => array( 'uid' => $uid ) ) )['name'] ?? null;
$tamper     = static fn ( string $collection, string $uid ) => $db->update( $collection, array( 'name' => 'Edited on the site' ), array( 'uid' => $uid ) );
$counts     = static fn ( array $receipt, string $collection ) => array_filter( $receipt[ $collection ] ?? array() );
$lockChecks = array();
$probeLock  = static function ( string $option ) use ( $wp, $receiptOption, &$lockChecks ): void {
	if ( $option !== $receiptOption ) {
		return;
	}
	try {
		\SpacePress\Wp\Migrator::locked( $wp->plugin()->connection(), 'seed', static fn () => null, 0 );
		$lockChecks[] = false;
	} catch ( \SpacePress\Wp\LockBusy ) {
		$lockChecks[] = true;
	}
};
add_action( 'added_option', $probeLock );
$firstRun   = $remembered();
remove_action( 'added_option', $probeLock );
eq( 'a remembered seed saves its receipt under the seed lock', $lockChecks, array( true ) );
eq( 'a remembered seed creates every collection', array( $counts( $firstRun, 'seedAuthors' ), $counts( $firstRun, 'seedArticles' ), $counts( $firstRun, 'seedNodes' ) ), array( array( 'created' => 1 ), array( 'created' => 1 ), array( 'created' => 1 ) ) );
eq( 'and keeps one receipt per committed collection', array_keys( get_option( $receiptOption )['collections'] ?? array() ), array( 'seedArticles', 'seedAuthors', 'seedNodes' ) );
// A row edited on the site would be put back by a record-by-record run of these non-editor
// collections; an unchanged collection is skipped instead, so the edit stays.
$tamper( 'seedAuthors', $rAuthor );
$tamper( 'seedNodes', $rNode );
$readsBefore = $nodeReads();
$repeat      = $remembered();
eq(
	'an unchanged repeat reports the collection unchanged in the receipt shape',
	$repeat['seedAuthors'],
	array(
		'created'          => 0,
		'unchanged'        => 1,
		'skipped_existing' => 0,
		'updated'          => 0,
		'trashed_skipped'  => 0,
	)
);
eq( 'without reading the unchanged seed file', $nodeReads(), $readsBefore );
eq( 'or looking up a single record', array( $names( 'seedAuthors', $rAuthor ), $names( 'seedNodes', $rNode ) ), array( 'Edited on the site', 'Edited on the site' ) );
// An explicit `wp spacepress seed --records` run keeps comparing every record.
$explicit = \SpacePress\Sync\Seed::run( $wp->plugin(), $receiptDir );
eq( 'a seed run without receipts still compares every record', array( $counts( $explicit, 'seedAuthors' ), $counts( $explicit, 'seedNodes' ) ), array( array( 'updated' => 1 ), array( 'updated' => 1 ) ) );
eq( 'and restores the seeded values', array( $names( 'seedAuthors', $rAuthor ), $names( 'seedNodes', $rNode ) ), array( 'Receipt author', 'Receipt node' ) );
// A changed managed runtime reprocesses byte-identical seed files.
$tamper( 'seedNodes', $rNode );
$readsBefore = $nodeReads();
$newRuntime  = \SpacePress\Sync\Seed::run( $wp->plugin(), $receiptDir, remember: true, runtime: 'next-runtime' );
eq( 'a different runtime reapplies the same seed', array( $counts( $newRuntime, 'seedNodes' ), $nodeReads(), $names( 'seedNodes', $rNode ) ), array( array( 'updated' => 1 ), $readsBefore + 1, 'Receipt node' ) );
$remembered();
// A changed collection runs record by record again, and so does every collection that references
// it (their references resolve to its records); an unrelated collection stays skipped.
$tamper( 'seedAuthors', $rAuthor );
$tamper( 'seedNodes', $rNode );
$writeReceiptSeed(
	'seedArticles',
	array(
		array(
			'uid'    => $rArticle,
			'fields' => array( 'name' => 'Receipt article, renamed' ),
		),
	)
);
$changed = $remembered();
eq( 'a changed collection keeps the per-record comparison', $counts( $changed, 'seedArticles' ), array( 'updated' => 1 ) );
eq( 'a collection referencing it runs again', array( $counts( $changed, 'seedAuthors' ), $names( 'seedAuthors', $rAuthor ) ), array( array( 'updated' => 1 ), 'Receipt author' ) );
eq( 'an unrelated unchanged collection is still skipped', array( $counts( $changed, 'seedNodes' ), $names( 'seedNodes', $rNode ) ), array( array( 'unchanged' => 1 ), 'Edited on the site' ) );
// A copied options table can retain the database name and table prefix while moving to a new file.
$keptReceipt     = get_option( $receiptOption );
$copied          = $keptReceipt;
$prefix          = $wp->plugin()->connection()->prefix();
$copied['scope'] = hash( 'sha256', implode( "\0", array( 'sqlite', DB_PATH . '.copy', DB_NAME, $prefix ) ) );
eq( 'the receipt scope includes this SQLite database file', $keptReceipt['scope'], hash( 'sha256', implode( "\0", array( 'sqlite', DB_PATH, DB_NAME, $prefix ) ) ) );
update_option( $receiptOption, $copied, false );
$otherScope = $remembered();
eq( 'a receipt from another database scope is not reused', array( $counts( $otherScope, 'seedNodes' ), $names( 'seedNodes', $rNode ) ), array( array( 'updated' => 1 ), 'Receipt node' ) );
eq( 'and this database writes its own scope', get_option( $receiptOption )['scope'] ?? null, $keptReceipt['scope'] );
// A dry run neither skips nor remembers.
delete_option( $receiptOption );
$dryRun = \SpacePress\Sync\Seed::run( $wp->plugin(), $receiptDir, true, remember: true );
eq( 'a dry run compares every record', $counts( $dryRun, 'seedNodes' ), array( 'unchanged' => 1 ) );
eq( 'a dry run records no receipt', get_option( $receiptOption ), false );
$remembered();
// A collection that fails rolls back and keeps the receipt it had.
$before = get_option( $receiptOption )['collections'];
$writeReceiptSeed(
	'seedArticles',
	array(
		array(
			'uid'    => $rArticle,
			'fields' => array(
				'name' => 'Receipt article',
				'peer' => \SpacePress\Sync\Uid::mint(),
			),
		),
	)
);
problem( 'a remembered seed still refuses a missing reference', $remembered, 422, 'sync_missing_reference', '/fields/peer' );
eq( 'a failed collection records no receipt for itself', get_option( $receiptOption )['collections'], $before );
eq( 'and writes nothing', $names( 'seedArticles', $rArticle ), 'Receipt article, renamed' );
// A second file for a remembered collection is refused when read, never replayed.
$writeReceiptSeed(
	'seedArticles',
	array(
		array(
			'uid'    => $rArticle,
			'fields' => array( 'name' => 'Receipt article, renamed' ),
		),
	)
);
$remembered();
$writeReceiptSeed( 'seedNodes', array() );
$readsBefore = $nodeReads();
problem( 'two files for one remembered collection are refused', $remembered, 422, 'invalid_input', '/collection' );
eq( 'after reading them rather than replaying a receipt', $nodeReads(), $readsBefore + 1 );
unlink( $receiptDir . '/seedNodes.json' );
// Records imported by hand may differ from the build's seed: the next build compares them all.
$remembered();
if ( ! class_exists( 'WP_CLI' ) ) {
	$wp->wpCli( array( 'help' ) ); // Defines the recording WP_CLI stand-in.
}
add_action( 'deleted_option', $probeLock );
$cliExit = \SpacePress\Sync\Seed::wpCli( $wp->plugin(), array( 'seed' ), array( 'records' => $receiptDir ) );
remove_action( 'deleted_option', $probeLock );
eq( 'a manual import clears receipts under the same seed lock', $lockChecks, array( true, true ) );
eq( 'an explicit seed import forgets the receipts', array( $cliExit, get_option( $receiptOption ) ), array( 0, false ) );
$remembered();
$articleFile = $receiptDir . '/seedArticles.json';
$nodeFile    = $receiptDir . '/seedNodes.php';
$articleSeed = file_get_contents( $articleFile );
$nodeSeed    = file_get_contents( $nodeFile );
$writeReceiptSeed( 'seedArticles', array( array( 'uid' => $rArticle, 'fields' => array( 'name' => 'Manual import' ) ) ) );
file_put_contents( $nodeFile, '<?php return array();' );
$cliExit = \SpacePress\Sync\Seed::wpCli( $wp->plugin(), array( 'seed' ), array( 'records' => $receiptDir ) );
eq( 'a later failure leaves the earlier manual import committed without a stale receipt', array( $cliExit, $names( 'seedArticles', $rArticle ), get_option( $receiptOption ) ), array( 1, 'Manual import', false ) );
file_put_contents( $articleFile, $articleSeed );
file_put_contents( $nodeFile, $nodeSeed );
$remembered();
eq( 'the unchanged compiled seed restores a record changed by a partial manual import', $names( 'seedArticles', $rArticle ), 'Receipt article, renamed' );
// Activating the plugin again forgets the receipts with the refusal.
\SpacePress\Sync\Seed::retry( $wp->plugin() );
eq( 'activation forgets the seed receipts', get_option( $receiptOption ), false );
unlink( $receiptDir . '/seedAuthors.json' );
unlink( $receiptDir . '/seedArticles.json' );
unlink( $receiptDir . '/seedNodes.php' );
rmdir( $receiptDir );
chmod( $seedDir, 0000 );
clearstatcache( true, $seedDir );
try {
	// A root test runner can still read mode-000 directories; exercise real permission errors elsewhere.
	if ( ! is_readable( $seedDir ) ) {
		$listingFailed = false;
		try {
			\SpacePress\Sync\Seed::run( $wp->plugin(), $seedDir ); } catch ( RuntimeException $e ) {
			$listingFailed = $e->getMessage() === 'Cannot list seed records'; }
			check( 'unreadable seed contents throw instead of acknowledging an empty seed', $listingFailed );
	}
} finally {
	chmod( $seedDir, 0700 ); }
// ---------------------------------------------------------------- the plugin's own seed (`seed: true`)
// A record the seed refuses names the file it was compiled from, and the refusal is kept for the
// build: later requests report it without the lock and without running the records again.
$own        = $wp->plugin();
$ownDir     = $own->dir . '/sp/app/seed';
$ownVersion = $own->dir . '/sp/app/seed-version.php';
mkdir( $ownDir );
$ownUid   = \SpacePress\Sync\Uid::mint();
$writeOwn = static function ( string $body ) use ( $ownDir, $ownVersion, $ownUid ): array {
	$php = '<?php $GLOBALS[\'spOwnSeedReads\'] = ( $GLOBALS[\'spOwnSeedReads\'] ?? 0 ) + 1; return ' . var_export(
		array(
			'collection' => 'notes',
			'format'     => 'md',
			'records'    => array(
				array(
					'uid'    => $ownUid,
					'fields' => array( 'title' => 'Seeded from a file' ),
					'body'   => $body,
					'path'   => 'content/notes/embed.md',
				),
			),
		),
		true
	) . ';';
	file_put_contents( $ownDir . '/notes.php', $php );
	$version = array( 'notes.php' => hash( 'sha256', $php ) );
	file_put_contents( $ownVersion, '<?php return ' . var_export( $version, true ) . ';' );
	if ( function_exists( 'opcache_invalidate' ) ) {
		opcache_invalidate( $ownDir . '/notes.php', true );
		opcache_invalidate( $ownVersion, true ); }

	return $version;
};
$writeOwn( "Hello\n\n<iframe src=\"https://example.com\"></iframe>\n" );
$seedLock = static fn ( callable $fn ) => \SpacePress\Wp\Migrator::locked( $own->connection(), 'seed', $fn );
$first    = clone $own;
$first->installSeed();
$refusal = (string) $first->unavailable();
check( 'a refused seed record names the file it came from', str_starts_with( $refusal, 'Seed refused: content/notes/embed.md: core/html can\'t be written as Markdown' ), $refusal );
eq( 'a refused seed leaves no receipt', get_option( 'sp_notes_seed' ), false );
eq( 'a refused seed is kept with its message', get_option( 'sp_notes_seed_refused' )['problem'] ?? null, $refusal );
// While this process holds the seed lock, a request that ran the seed again would wait for it.
$started = microtime( true );
$again   = $seedLock(
	static function () use ( $own ): string {
		$second = clone $own;
		$second->installSeed();

		return (string) $second->unavailable();
	}
);
eq( 'the next request reports the kept refusal', $again, $refusal );
check( 'and reports it without waiting for the seed lock', microtime( true ) - $started < 5, microtime( true ) - $started );
// A seed another request is still importing says so, in its own words.
$kept = get_option( 'sp_notes_seed_refused' );
delete_option( 'sp_notes_seed_refused' );
$busy = $seedLock(
	static function () use ( $own, $ownVersion ): string {
		try {
			\SpacePress\Sync\Seed::install( $own, $ownVersion, 1 );
		} catch ( \SpacePress\Wp\LockBusy $e ) {
			return $e->getMessage();
		}

		return 'not refused';
	}
);
eq( 'a held seed lock is reported as a seed, not as migrations', $busy, 'another request is still importing the seed content; try again shortly' );
eq( 'a busy seed lock is not kept as a refusal', get_option( 'sp_notes_seed_refused' ), false );
update_option( 'sp_notes_seed_refused', $kept, false );
// A new build (another seed version) runs the seed again, and its receipt clears the refusal.
$fixedVersion = $writeOwn( "Hello\n\nNo embed here.\n" );
$fixed        = clone $own;
$fixed->installSeed();
$installed = get_option( 'sp_notes_seed' );
eq( 'a changed seed version runs the seed again', array( $fixed->unavailable(), $installed['version'] ?? null ), array( null, $fixedVersion ) );
eq( 'and its receipt clears the kept refusal', get_option( 'sp_notes_seed_refused' ), false );
eq( 'the fixed record is seeded', $db->findFirst( 'notes', array( 'where' => array( 'uid' => $ownUid ) ) )['title'] ?? null, 'Seeded from a file' );
$prior            = $installed;
$prior['runtime'] = 'earlier-runtime';
\SpacePress\Sync\Seed::run( $own, $ownDir, remember: true, runtime: $prior['runtime'] );
update_option( 'sp_notes_seed', $prior, false );
$readsBefore = $GLOBALS['spOwnSeedReads'];
$fixed->installSeed();
eq( 'a standalone runtime change compares the same compiled seed again', array( $GLOBALS['spOwnSeedReads'], get_option( 'sp_notes_seed' ) ), array( $readsBefore + 1, $installed ) );
$prior           = $installed;
$prior['schema'] = 'earlier-schema';
update_option( 'sp_notes_seed', $prior, false );
$fixed->installSeed();
eq( 'a standalone schema change checks the collections and refreshes the installed marker', get_option( 'sp_notes_seed' ), $installed );
$readsBefore = $GLOBALS['spOwnSeedReads'];
\SpacePress\Sync\Seed::retry( $own );
$fixed->installSeed();
eq( 'activation processes the seed again on the same compiled version', array( $GLOBALS['spOwnSeedReads'], get_option( 'sp_notes_seed' ) ), array( $readsBefore + 1, $installed ) );
// An error the app's own hook throws for a record is a refusal too, with the record's file.
$writeOwn( "Hello\n" );
$hookSeed               = require $ownDir . '/notes.php';
$hookSeed['records'][0] = array(
	'uid'    => \SpacePress\Sync\Uid::mint(),
	'fields' => array( 'title' => 'forbidden title' ),
	'path'   => 'content/notes/forbidden.md',
);
$hookPhp                = '<?php return ' . var_export( $hookSeed, true ) . ';';
file_put_contents( $ownDir . '/notes.php', $hookPhp );
file_put_contents( $ownVersion, '<?php return ' . var_export( array( 'notes.php' => hash( 'sha256', $hookPhp ) ), true ) . ';' );
if ( function_exists( 'opcache_invalidate' ) ) {
	opcache_invalidate( $ownDir . '/notes.php', true );
	opcache_invalidate( $ownVersion, true ); }
$hooked = clone $own;
$hooked->installSeed();
check(
	'an error a hook throws for a seed record names its file and is kept',
	str_starts_with( (string) $hooked->unavailable(), 'Seed refused: content/notes/forbidden.md: this title is not allowed' )
	&& ( get_option( 'sp_notes_seed_refused' )['problem'] ?? null ) === $hooked->unavailable(),
	$hooked->unavailable()
);
// Activating the plugin again retries a kept refusal.
update_option( 'sp_notes_seed_refused', $kept, false );
\SpacePress\Sync\Seed::retry( $own );
eq( 'activation forgets a kept seed refusal', get_option( 'sp_notes_seed_refused' ), false );
unlink( $ownDir . '/notes.php' );
rmdir( $ownDir );
unlink( $ownVersion );
delete_option( 'sp_notes_seed' );
foreach ( array( 'seedAuthors', 'seedArticles', 'aSeedItems', 'seedNodes' ) as $name ) {
	unlink( $seedDir . '/' . $name . '.json' ); }
unlink( $seedDir . '/.ignored.json' );
unlink( $seedDir . '/README.txt' );
rmdir( $seedDir );
finish( 'sync' );
