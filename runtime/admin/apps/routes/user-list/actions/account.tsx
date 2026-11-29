import apiFetch from '@wordpress/api-fetch';
import type { Action } from '@spacepress-admin/dataviews';
import type { User } from '@wordpress/core-data';
import { store as coreStore } from '@wordpress/core-data';
import { useDispatch, useSelect } from '@wordpress/data';
import { useMemo } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { store as noticesStore } from '@wordpress/notices';
import type { ExtendedUser } from '../../user/types';
import { isSpaceMember, isSuspended } from '../../user/utils';

type AccountAction = 'suspend' | 'restore' | 'sign-out' | 'password-reset';

/** `POST /spacepress-admin/v1/users/<id>/<action>` (lib/users.php). */
export function runAccountAction( id: number, action: AccountAction ) {
	return apiFetch( {
		path: `/spacepress-admin/v1/users/${ id }/${ action }`,
		method: 'POST',
	} );
}

/**
 * Suspend, restore, sign out and password reset for app users. Space members
 * are managed by their host, so none of these apply to them.
 */
export const useAccountActions = (): Action< User >[] => {
	const currentUser = useSelect(
		( select ) => select( coreStore ).getCurrentUser(),
		[]
	);
	const { invalidateResolutionForStoreSelector } = useDispatch( coreStore );
	const { createSuccessNotice, createErrorNotice } =
		useDispatch( noticesStore );

	return useMemo( () => {
		const run = async (
			items: User[],
			action: AccountAction,
			done: string
		) => {
			try {
				for ( const item of items ) {
					await runAccountAction( item.id, action );
				}
				void invalidateResolutionForStoreSelector( 'getEntityRecords' );
				void invalidateResolutionForStoreSelector( 'getEntityRecord' );
				void createSuccessNotice( done, { type: 'snackbar' } );
			} catch ( error: unknown ) {
				const message =
					error &&
					typeof error === 'object' &&
					'message' in error &&
					typeof error.message === 'string'
						? error.message
						: __( 'The action failed.', 'spacepress-admin' );
				void createErrorNotice( message, { type: 'snackbar' } );
			}
		};
		const appUser = ( item: User ) =>
			! isSpaceMember( item as ExtendedUser ) &&
			item.id !== currentUser?.id;
		// A status means SpacePress Identity is active, which suspension and sign-out need.
		const tracked = ( item: User ) =>
			appUser( item ) &&
			typeof ( item as ExtendedUser ).sp_account?.status === 'string';
		return [
			{
				id: 'suspend-user',
				label: __( 'Suspend', 'spacepress-admin' ),
				isDestructive: true,
				supportsBulk: true,
				isEligible: ( item: User ) =>
					tracked( item ) &&
					[ 'active', 'none' ].includes(
						String( ( item as ExtendedUser ).sp_account?.status )
					),
				callback: ( items: User[] ) =>
					void run(
						items,
						'suspend',
						__( 'Suspended and signed out.', 'spacepress-admin' )
					),
			},
			{
				id: 'restore-user',
				label: __( 'Unsuspend', 'spacepress-admin' ),
				supportsBulk: true,
				isEligible: ( item: User ) =>
					tracked( item ) && isSuspended( item as ExtendedUser ),
				callback: ( items: User[] ) =>
					void run(
						items,
						'restore',
						__( 'Account restored.', 'spacepress-admin' )
					),
			},
			{
				id: 'sign-out-user',
				label: __( 'Sign out everywhere', 'spacepress-admin' ),
				supportsBulk: true,
				isEligible: tracked,
				callback: ( items: User[] ) =>
					void run(
						items,
						'sign-out',
						__( 'Every session was signed out.', 'spacepress-admin' )
					),
			},
			{
				id: 'password-reset-user',
				label: __( 'Send password reset', 'spacepress-admin' ),
				supportsBulk: false,
				isEligible: ( item: User ) =>
					! isSpaceMember( item as ExtendedUser ),
				callback: ( items: User[] ) =>
					void run(
						items,
						'password-reset',
						__( 'Password reset email sent.', 'spacepress-admin' )
					),
			},
		];
	}, [
		currentUser,
		invalidateResolutionForStoreSelector,
		createSuccessNotice,
		createErrorNotice,
	] );
};
