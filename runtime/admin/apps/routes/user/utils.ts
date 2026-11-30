import { __, sprintf } from '@wordpress/i18n';
import type { ExtendedUser, UserAccount, UserViewConfigData } from './types';

/**
 * Check if a user or user ID represents an invite user.
 *
 * Invite users are identified by:
 * - Negative user IDs (by convention)
 * - The is_invite flag set to true
 *
 * @param userOrId - User object, user ID, or undefined
 * @return True if this represents an invite user
 *
 * @example
 * // Check by ID
 * isInviteUser( -12345 ) // true
 * isInviteUser( 123 )    // false
 *
 * // Check by user object
 * isInviteUser( { id: -12345, is_invite: true, ... } ) // true
 * isInviteUser( { id: 123, ... } )                     // false
 */
export function isInviteUser(
	userOrId: ExtendedUser | number | undefined
): boolean {
	if ( userOrId === undefined || userOrId === null ) {
		return false;
	}

	// If it's a number (user ID), check if it's negative
	if ( typeof userOrId === 'number' ) {
		return userOrId < 0;
	}

	// If it's a user object, check both the flag and the ID
	return userOrId.is_invite === true || userOrId.id < 0;
}

/**
 * Check if a user is a pending invite.
 *
 * A pending invite is an invite user that has not yet been accepted.
 *
 * @param {ExtendedUser} user - The user object to check.
 * @return True if this is a pending invite
 *
 * @example
 * isPendingInvite( { id: -12345, is_invite: true, is_pending: true, ... } ) // true
 * isPendingInvite( { id: -12345, is_invite: true, is_pending: false, ... } ) // false
 * isPendingInvite( { id: 123, ... } ) // false
 */
export function isPendingInvite( user: ExtendedUser ): boolean {
	return isInviteUser( user ) && user.is_pending === true;
}

/**
 * Check if a user is the store owner.
 *
 * Uses the is_store_owner property from the REST API which is determined
 * by the backend based on the Jetpack connection owner.
 *
 * @param user - User object
 * @return True if this is the store owner
 */
export function isStoreOwner( user: ExtendedUser ): boolean {
	return Boolean( user.is_store_owner );
}

/**
 * Get user display name for notifications.
 * Prioritizes email over name to ensure consistency with the user list display.
 *
 * @param user       - User object with optional name and email
 * @param user.name
 * @param user.email
 * @return Display name (email preferred, name as fallback)
 */
export function getUserDisplayName( user: {
	name?: string;
	email?: string;
} ): string {
	return user.email || ( user.name !== '–' && user.name ) || '';
}

/**
 * Check if site is in invite mode (CIAB).
 * @param viewConfig
 */
export function isInInviteMode(
	viewConfig?: UserViewConfigData | null
): boolean {
	return viewConfig?.is_invite_mode ?? false;
}

/** Whether a user is a Space member the host manages (its credentials, role and membership are the host's). */
export function isSpaceMember( user: ExtendedUser | undefined ): boolean {
	return user?.sp_account?.type === 'member';
}

/** A member's badge: "Managed by <host>", or "Managed by the host" when the host has no name. */
export function managedByText( account: UserAccount | null | undefined ): string {
	return account?.managed_by
		? sprintf(
				/* translators: %s: the host that keeps the Space's members. */
				__( 'Managed by %s', 'spacepress-admin' ),
				account.managed_by
		  )
		: __( 'Managed by the host', 'spacepress-admin' );
}

/** The link to where the host manages a member. */
export function manageInText( account: UserAccount | null | undefined ): string {
	return account?.managed_by
		? sprintf(
				/* translators: %s: the host that keeps the Space's members. */
				__( 'Manage in %s', 'spacepress-admin' ),
				account.managed_by
		  )
		: __( 'Manage with the host', 'spacepress-admin' );
}

/** Whether a user's account is suspended. */
export function isSuspended( user: ExtendedUser | undefined ): boolean {
	return user?.sp_account?.status === 'suspended';
}
