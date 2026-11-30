<?php
declare(strict_types=1);

// WXR remaps WordPress's featured image automatically. The publication cover is an SCF
// field, so resolve its source attachment ID after the importer has seen the entire file.
final class Zp_Import_Covers {
	private array $attachments = array();
	private array $covers = array();

	public function collect( array $meta, int $target_id, array $source ): array {
		if ( 'attachment' === $source['post_type'] ) {
			$this->attachments[ (int) $source['post_id'] ] = $target_id;
		} elseif ( 'sp_posts' === $source['post_type'] ) {
			foreach ( $meta as $index => $field ) {
				if ( 'sp_cover' === $field['key'] ) {
					$this->covers[ $target_id ] = (int) $field['value'];
					// A source ID must never select an unrelated image on this site.
					unset( $meta[ $index ] );
				}
			}
		}
		return $meta;
	}

	public function finish(): void {
		foreach ( $this->covers as $target_id => $source_id ) {
			if ( isset( $this->attachments[ $source_id ] ) ) {
				update_post_meta( $target_id, 'sp_cover', $this->attachments[ $source_id ] );
			}
		}
		remove_filter( 'wp_import_post_meta', array( $this, 'collect' ) );
		remove_action( 'import_end', array( $this, 'finish' ) );
	}
}
add_action(
	'import_start',
	static function (): void {
		$covers = new Zp_Import_Covers();
		add_filter( 'wp_import_post_meta', array( $covers, 'collect' ), 10, 3 );
		add_action( 'import_end', array( $covers, 'finish' ) );
	}
);
