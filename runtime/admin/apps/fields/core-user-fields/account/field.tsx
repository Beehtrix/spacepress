import { __, sprintf } from '@wordpress/i18n';
import { ExternalLink } from '@wordpress/components';
import type { User } from '@wordpress/core-data';
import type { Field } from '@spacepress-admin/dataviews';
import type { ExtendedUser } from '../../../routes/user/types';
import {
	manageInText,
	managedByText,
} from '../../../routes/user/utils';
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
					{ managedByText( account ) }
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
	const host = account.managed_by;
	let notice: string;
	if ( account.role && host ) {
		notice = sprintf(
			/* translators: 1: the member's Space role, 2: the host that keeps the Space's members. */
			__(
				'Space role: %1$s. Membership, role and sign-in are managed in %2$s.',
				'spacepress-admin'
			),
			account.role,
			host
		);
	} else if ( account.role ) {
		notice = sprintf(
			/* translators: %s: the member's Space role. */
			__(
				'Space role: %s. Membership, role and sign-in are managed by the host.',
				'spacepress-admin'
			),
			account.role
		);
	} else if ( host ) {
		notice = sprintf(
			/* translators: %s: the host that keeps the Space's members. */
			__(
				'Membership, role and sign-in are managed in %s.',
				'spacepress-admin'
			),
			host
		);
	} else {
		notice = __(
			'Membership, role and sign-in are managed by the host.',
			'spacepress-admin'
		);
	}
	return (
		<p className="core-user-account__notice">
			{ notice }{ ' ' }
			{ account.manage_url && (
				<ExternalLink href={ account.manage_url }>
					{ manageInText( account ) }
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
