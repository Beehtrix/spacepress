import { __, sprintf } from '@wordpress/i18n';
import { ExternalLink } from '@wordpress/components';
import type { User } from '@wordpress/core-data';
import type { Field } from '@spacepress-admin/dataviews';
import type { ExtendedUser } from '../../../routes/user/types';
import './style.scss';

/** The account badges: who manages it, and whether it is suspended. */
export function AccountBadges( { user }: { user: ExtendedUser } ) {
	const account = user.sp_account;
	if ( ! account ) {
		return null;
	}
	return (
		<span className="core-user-account">
			{ account.type === 'member' ? (
				<span className="core-user-account__badge is-managed">
					{ sprintf(
						/* translators: %s: the host that manages Space members, e.g. Spacefast. */
						__( 'Managed by %s', 'spacepress-admin' ),
						account.managed_by ?? 'Spacefast'
					) }
				</span>
			) : (
				<span className="core-user-account__badge">
					{ __( 'App user', 'spacepress-admin' ) }
				</span>
			) }
			{ account.status === 'suspended' && (
				<span className="core-user-account__badge is-suspended">
					{ __( 'Suspended', 'spacepress-admin' ) }
				</span>
			) }
		</span>
	);
}

/** A Space member's line: its Space role and where the host manages it. */
export function MemberNotice( { user }: { user: ExtendedUser } ) {
	const account = user.sp_account;
	if ( account?.type !== 'member' ) {
		return null;
	}
	const host = account.managed_by ?? 'Spacefast';
	return (
		<p className="core-user-account__notice">
			{ account.role
				? sprintf(
						/* translators: 1: the member's Space role, 2: the host, e.g. Spacefast. */
						__(
							'Space role: %1$s. Membership, role and sign-in are managed in %2$s.',
							'spacepress-admin'
						),
						account.role,
						host
				  )
				: sprintf(
						/* translators: %s: the host, e.g. Spacefast. */
						__(
							'Membership, role and sign-in are managed in %s.',
							'spacepress-admin'
						),
						host
				  ) }{ ' ' }
			{ account.manage_url && (
				<ExternalLink href={ account.manage_url }>
					{ sprintf(
						/* translators: %s: the host, e.g. Spacefast. */
						__( 'Manage in %s', 'spacepress-admin' ),
						host
					) }
				</ExternalLink>
			) }
		</p>
	);
}

export const fieldExtensions: Partial< Field< User > > = {
	getValue: ( { item } ) =>
		( item as ExtendedUser ).sp_account?.type ?? 'app',
	render: ( { item } ) => <AccountBadges user={ item as ExtendedUser } />,
	Edit: ( { data } ) => (
		<div>
			<AccountBadges user={ data as ExtendedUser } />
			<MemberNotice user={ data as ExtendedUser } />
		</div>
	),
};
