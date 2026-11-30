import { renderHook } from '@testing-library/react';
import type { User } from '@wordpress/core-data';
import { useAccountActions } from '../account';

jest.mock( '@wordpress/api-fetch', () => jest.fn( () => Promise.resolve( {} ) ) );

jest.mock( '@wordpress/data', () => ( {
	useSelect: () => ( { id: 1 } ),
	useDispatch: () => ( {
		invalidateResolutionForStoreSelector: jest.fn(),
		createSuccessNotice: jest.fn(),
		createErrorNotice: jest.fn(),
	} ),
} ) );

jest.mock( '@wordpress/core-data', () => ( { store: 'core' } ) );
jest.mock( '@wordpress/notices', () => ( { store: 'core/notices' } ) );

const user = ( id: number, account: Record< string, unknown > ) =>
	( { id, sp_account: account } ) as unknown as User;

function eligible( item: User ): string[] {
	const { result } = renderHook( () => useAccountActions() );
	return result.current
		.filter( ( action ) => action.isEligible?.( item ) ?? true )
		.map( ( action ) => action.id );
}

describe( 'account actions', () => {
	it( 'offers suspend, sign-out and password reset for an active app user', () => {
		expect(
			eligible( user( 2, { type: 'app', status: 'active' } ) )
		).toEqual( [ 'suspend-user', 'sign-out-user', 'password-reset-user' ] );
	} );

	it( 'offers unsuspend for a suspended app user', () => {
		expect(
			eligible( user( 2, { type: 'app', status: 'suspended' } ) )
		).toEqual( [ 'restore-user', 'sign-out-user', 'password-reset-user' ] );
	} );

	it( 'offers only password reset without SpacePress Identity', () => {
		expect( eligible( user( 2, { type: 'app', status: null } ) ) ).toEqual(
			[ 'password-reset-user' ]
		);
	} );

	it( 'offers nothing for a Space member, which its host manages', () => {
		expect(
			eligible(
				user( 3, {
					type: 'member',
					status: 'active',
					managed_by: 'Acme Cloud',
				} )
			)
		).toEqual( [] );
	} );

	it( 'never offers suspension of your own account', () => {
		expect(
			eligible( user( 1, { type: 'app', status: 'active' } ) )
		).toEqual( [ 'password-reset-user' ] );
	} );
} );
