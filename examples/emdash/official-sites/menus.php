<?php
// Register the menu locations declared by the pinned seed on this disposable WordPress site.
add_action(
	'after_setup_theme',
	static function () {
		register_nav_menus( get_option( 'sp_official_menu_locations', array( 'primary' => 'Primary navigation' ) ) );
	}
);
