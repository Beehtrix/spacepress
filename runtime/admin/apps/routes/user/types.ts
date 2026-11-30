import type { User } from '@wordpress/core-data';

/**
 * `sp_account` on `/wp/v2/users`: an app user, or a Space member the host keeps
 * (`_spacefast_principal_kind` user meta), with its SpacePress Identity status.
 */
export interface UserAccount {
	type: 'app' | 'member';
	status: 'active' | 'suspended' | 'deletion_requested' | 'deleted' | 'none' | null;
	/** The name of the host that manages a member (`SP_HOST_LABEL`), or null when it has none. */
	managed_by: string | null;
	/** A member's role in its Space, as the host names it. */
	role: string | null;
	/** Where the host manages the Space's members. */
	manage_url: string | null;
}

/**
 * Extended User type that includes invite-specific properties.
 * Use this type when working with users that may have invite-related data.
 */
export interface ExtendedUser extends User {
	/**
	 * Whether this is an invite user (not a registered user yet).
	 */
	is_invite?: boolean;

	/**
	 * The invite key for invite users.
	 */
	invite_key?: string;

	/**
	 * Whether the invite is pending (not yet accepted).
	 */
	is_pending?: boolean;

	/**
	 * The date the invite was created.
	 */
	invite_date?: string;

	/**
	 * Optional message to include with the invite.
	 */
	invite_message?: string;

	/**
	 * Whether this user is the store owner.
	 */
	is_store_owner?: boolean;

	/** App user or Space member (lib/users.php). */
	sp_account?: UserAccount;
}

/**
 * Extended view config data that includes user-specific configuration.
 */
export interface UserViewConfigData {
	/**
	 * Fields that should be readonly in different forms.
	 */
	readonly_fields?: {
		edit_form?: string[];
	};

	/**
	 * Whether the site is in invite mode (CIAB).
	 */
	is_invite_mode?: boolean;
}
