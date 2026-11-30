<?php

declare(strict_types=1);

/*
 * Component blocks without WordPress (runtime/SpacePress/Content/Blocks.php): a Markdown tag's
 * attributes, lists and objects as JSON included; the check of a value against a prop's schema; a
 * stored list or object as the JavaScript value the component reads; and the marks the editor's
 * preview carries, whose spelling runtime/SpacePress/Content/client/inline.js reads
 * (tests/content-blocks/inline.test.mjs checks the same vector).
 */

require __DIR__ . '/../../runtime/SpacePress/bootstrap.php';
require __DIR__ . '/harness.php';

use SpacePress\Content\Blocks;
use SpacePress\JsArray;
use SpacePress\JsObject;

$call = static fn ( string $method, mixed ...$args ): mixed => ( new ReflectionMethod( Blocks::class, $method ) )->invoke( null, ...$args );
$tag  = static function ( string $line ) use ( $call ): mixed {
	$open = $call( 'open_tag', $line );
	return null === $open ? null : $open->getArrayCopy();
};

eq( 'a tag with text, a switch, a number and a boolean', $tag( '<Badge label="New &amp; hot" live count={3} wide={false} />' ), array( 'Badge', array( 'label' => 'New & hot', 'live' => true, 'count' => 3, 'wide' => false ), true ) );
eq( 'an opening tag', $tag( '<Callout type="warning">' ), array( 'Callout', array( 'type' => 'warning' ), false ) );
eq(
	'a list of objects as JSON, with braces and quotes inside its strings',
	$tag( '<Pricing heading="Plans" tiers={[{"name":"Pro {beta}","price":9,"features":["a \\"b\\" }"]}]} />' ),
	array(
		'Pricing',
		array(
			'heading' => 'Plans',
			'tiers'   => array(
				array(
					'name'     => 'Pro {beta}',
					'price'    => 9,
					'features' => array( 'a "b" }' ),
				),
			),
		),
		true,
	)
);
eq( 'an object as JSON', $tag( '<Hero cta={{"label":"Go","href":"/start"}}>' ), array( 'Hero', array( 'cta' => array( 'label' => 'Go', 'href' => '/start' ) ), false ) );
eq( 'not a tag: text after it', $tag( '<Callout type="note"> and more' ), null );
eq( 'not a tag: an unclosed expression', $tag( '<Pricing tiers={[{"name":"Pro"}] />' ), null );
eq( 'not a tag: lowercase', $tag( '<div class="x">' ), null );
try {
	$tag( '<Badge count={two} />' );
	check( 'an expression that is no value is refused', false );
} catch ( \SpacePress\HttpError $e ) {
	eq( 'an expression that is no value is refused', $e->getMessage(), 'count={two} isn\'t a value a block holds: use "text", {true}, {false}, a number, or a list or object as JSON' );
}

$tiers = array(
	'type'  => 'array',
	'items' => array(
		'type'       => 'object',
		'properties' => array(
			'name'     => array( 'type' => 'string' ),
			'price'    => array( 'type' => 'number' ),
			'features' => array(
				'type'  => 'array',
				'items' => array( 'type' => 'string' ),
			),
		),
	),
);
eq( 'a list that fits', $call( 'fits', array( array( 'name' => 'Pro', 'price' => 9, 'features' => array( 'a' ) ), array( 'name' => 'Free' ) ), $tiers ), true );
eq( 'an empty list fits', $call( 'fits', array(), $tiers ), true );
eq( 'an item with a field the prop has not', $call( 'fits', array( array( 'colour' => 'red' ) ), $tiers ), false );
eq( 'an item with a wrong type', $call( 'fits', array( array( 'price' => '9' ) ), $tiers ), false );
eq( 'an object where a list goes', $call( 'fits', array( 'name' => 'Pro' ), $tiers ), false );
eq(
	'a choice',
	array(
		$call(
			'fits',
			'note',
			array(
				'type' => 'string',
				'enum' => array( 'note', 'warning' ),
			)
		),
		$call(
			'fits',
			'tip',
			array(
				'type' => 'string',
				'enum' => array( 'note', 'warning' ),
			)
		),
	),
	array( true, false )
);
eq( 'what a list takes', $call( 'takes', $tiers ), 'a list of an object with name, price, features' );

$js = $call( 'js', array( array( 'name' => 'Pro', 'features' => array( 'a', 'b' ) ) ), $tiers );
check( 'a stored list is a JavaScript array of objects', $js instanceof JsArray && $js->a[0] instanceof JsObject && $js->a[0]->p['features'] instanceof JsArray && array( 'a', 'b' ) === $js->a[0]->p['features']->a, $js );
$object = $call(
	'js',
	array(),
	array(
		'type'       => 'object',
		'properties' => array(),
	)
);
check( 'an empty stored object is an object', $object instanceof JsObject );

// The shared vector: `title` → U+2063, two bits per byte in U+200B/U+200C/U+200D/U+2060, U+2062, the
// text, U+2064; a URL is followed by its mark.
$fields = array(
	'kind'   => 'object',
	'fields' => array(),
);
eq( 'a text prop is wrapped in its mark', bin2hex( $call( 'mark', 'Hi', array( 'kind' => 'text' ), 't' ) ), bin2hex( "\u{2063}\u{200C}\u{2060}\u{200C}\u{200B}\u{2062}Hi\u{2064}" ) );
eq( 'a URL is followed by its mark', bin2hex( $call( 'mark', '/a', array( 'kind' => 'url' ), 't' ) ), bin2hex( "/a\u{2063}\u{200C}\u{2060}\u{200C}\u{200B}\u{2064}" ) );
eq( 'a number, a choice and an empty text are not marked', array( $call( 'mark', 3, array( 'kind' => 'number' ), 'n' ), $call( 'mark', 'a', array( 'kind' => 'choice' ), 'c' ), $call( 'mark', '', array( 'kind' => 'text' ), 'e' ) ), array( 3, 'a', '' ) );
$marked = $call(
	'mark',
	array(
		array(
			'name'     => 'Pro',
			'price'    => 9,
			'features' => array( 'Fast' ),
		),
	),
	array(
		'kind' => 'list',
		'item' => array(
			'kind'   => 'object',
			'fields' => array(
				'name'     => array( 'kind' => 'text' ),
				'price'    => array( 'kind' => 'number' ),
				'features' => array(
					'kind' => 'list',
					'item' => array( 'kind' => 'text' ),
				),
			),
		),
	),
	'tiers'
);
$path = static function ( string $marked ): string {
	preg_match( "/\u{2063}([\u{200B}\u{200C}\u{200D}\u{2060}]*)/u", $marked, $m );
	$digits = array_map( static fn ( string $c ): int => array_search( $c, array( "\u{200B}", "\u{200C}", "\u{200D}", "\u{2060}" ), true ), mb_str_split( $m[1] ) );
	$out    = '';
	foreach ( array_chunk( $digits, 4 ) as $byte ) {
		$out .= chr( ( $byte[0] << 6 ) | ( $byte[1] << 4 ) | ( $byte[2] << 2 ) | $byte[3] );
	}
	return $out;
};
eq( 'each item field is marked with its path', array( $path( $marked[0]['name'] ), $marked[0]['price'], $path( $marked[0]['features'][0] ) ), array( 'tiers.0.name', 9, 'tiers.0.features.0' ) );

eq( 'a non-ASCII path is marked as its UTF-8 bytes, as inline.js decodes them', $path( $call( 'mark', 'x', array( 'kind' => 'text' ), 'başlık' ) ), 'başlık' );

// An object's `required` fields (Rust content_blocks: the members that aren't optional) must be there.
$tier = array(
	'type'       => 'object',
	'properties' => array(
		'name'  => array( 'type' => 'string' ),
		'price' => array( 'type' => 'number' ),
		'plan'  => array( 'type' => 'string' ),
	),
	'required'   => array( 'name', 'price' ),
);
eq( 'an object with its required fields fits', $call( 'fits', array( 'name' => 'Pro', 'price' => 9 ), $tier ), true );
eq( 'cleared required fields keep their empty values and fit', $call( 'fits', array( 'name' => '', 'price' => 0 ), $tier ), true );
eq( 'an object missing a required field does not fit', $call( 'fits', array( 'name' => 'Pro' ), $tier ), false );
eq( 'nor one whose required field is null', $call( 'fits', array( 'name' => 'Pro', 'price' => null ), $tier ), false );
eq( 'a list item missing a required field does not fit', $call( 'fits', array( array( 'name' => 'Pro' ) ), array( 'type' => 'array', 'items' => $tier ) ), false );
eq( 'what the object takes names its required fields', $call( 'takes', $tier ), 'an object with name, price, plan (name, price required)' );

finish( "content blocks" );
