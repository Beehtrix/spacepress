import { render } from '@testing-library/react';
import UnsavedChangesWarning from '../index';

let mockDirtyRecords: unknown[] = [];
let mockEntityValidity: {
	isEntityValid: boolean;
	documentChanges?: { dirty?: boolean; valid?: boolean };
} = { isEntityValid: true };
const mockAnnounceDirty = jest.fn();

jest.mock( '@wordpress/data', () => ( {
	useSelect: ( selector: ( select: () => unknown ) => unknown ) =>
		selector( () => ( {
			__experimentalGetDirtyEntityRecords: () => mockDirtyRecords,
		} ) ),
} ) );

jest.mock( '@wordpress/core-data', () => ( {
	store: 'core',
} ) );

jest.mock( '@spacepress-admin/admin-toolkit', () => ( {
	useEntityValidity: () => mockEntityValidity,
} ) );

jest.mock( '../../../embed', () => ( {
	announceDirty: ( dirty: boolean ) => mockAnnounceDirty( dirty ),
} ) );

describe( 'UnsavedChangesWarning', () => {
	beforeEach( () => {
		mockDirtyRecords = [];
		mockEntityValidity = { isEntityValid: true };
		mockAnnounceDirty.mockClear();
	} );

	it( 'tells the embedding host when unsaved changes appear and clear', () => {
		const { rerender } = render( <UnsavedChangesWarning /> );
		mockDirtyRecords = [ { key: 'post:1' } ];
		rerender( <UnsavedChangesWarning /> );
		mockDirtyRecords = [];
		rerender( <UnsavedChangesWarning /> );
		expect( mockAnnounceDirty.mock.calls.map( ( [ dirty ] ) => dirty ) ).toEqual( [
			false,
			true,
			false,
		] );
	} );

	it( 'warns before unload while there are unsaved changes', () => {
		mockDirtyRecords = [ { key: 'post:1' } ];
		render( <UnsavedChangesWarning /> );
		const event = new Event( 'beforeunload', { cancelable: true } );
		window.dispatchEvent( event );
		expect( event.defaultPrevented ).toBe( true );
	} );
} );
