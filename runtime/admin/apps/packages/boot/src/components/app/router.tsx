/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access -- TanStack Router private APIs via unlock() are untyped */
import {
	type AnyRoute,
	privateApis as routePrivateApis,
} from '@wordpress/route';
import { useContext } from 'react';
// eslint-disable-next-line @spacepress-admin/design-system/use-new-components
import { Stack } from '@spacepress-admin/design-system';
import { ThemeProvider } from '@wordpress/theme';
import { Page, useColorPreference, unlock } from '@spacepress-admin/admin-toolkit';
import clsx from 'clsx';
import { __ } from '@wordpress/i18n';
const {
	createRootRoute,
	createRoute,
	createRouter,
	createLazyRoute,
	createBrowserHistory,
	useLoaderData,
	parseHref,
} = unlock( routePrivateApis );
import { resolveSelect } from '@wordpress/data';
import { store as coreStore } from '@wordpress/core-data';
import type { RouteCanvas, Route } from '../../store/types';
import Root, { OutletContext } from '../root';
import { ErrorBoundary } from '../error-boundary';
import { canvasLoader } from './canvas-loader';
import { historyKind } from './history-kind';
import { siteConfig } from '../../site';
import {
	embedQuery,
	isEmbedded,
	withEmbedQuery,
	withoutEmbedQuery,
} from '../../embed';
import {
	returnPath,
	withReturnPathState,
	withoutReturnQuery,
} from '../../return-link';

/** Load a registered script module by its id (the import map resolves it). */
export const loadAdminModule = ( name: string ): Promise< any > => import( /* webpackIgnore: true */ name );

function ThemedSurface( {
	children,
	wrapperClassname,
}: {
	children: React.ReactNode;
	wrapperClassname?: string;
} ) {
	const { themeColorSettings } = useColorPreference();

	return (
		<ThemeProvider color={ themeColorSettings.app }>
			<div
				className={ clsx(
					'spacepress-admin-layout__surface',
					wrapperClassname
				) }
			>
				<ErrorBoundary>{ children }</ErrorBoundary>
			</div>
		</ThemeProvider>
	);
}

function NotFoundComponent() {
	const outlet = useContext( OutletContext );

	// If there is no route match, render the root so the sidebar appears.
	if ( ! outlet ) {
		return <Root />;
	}
	// If we're in Root, only render inside the stage surface.
	if ( outlet !== 'stage' ) {
		return;
	}
	return (
		<ThemedSurface wrapperClassname="is-stage">
			<Page>
				<Stack
					direction="column"
					align="center"
					justify="center"
					style={ { height: '100%', width: '100%' } }
					gap={ 2 }
				>
					<h1>{ __( 'Route not found', 'spacepress-admin' ) }</h1>
				</Stack>
			</Page>
		</ThemedSurface>
	);
}

type RouteLoaderData = {
	canvas?: RouteCanvas;
	canvasLoaded?: Promise< void >;
	inspector?: boolean;
	title?: string;
};

const rootRoute = createRootRoute( {
	component: Root,
	loader: async () => {
		await Promise.all( [
			// Needed for the site hub logo and title, which is present on all
			// pages.
			resolveSelect( coreStore ).getEntityRecord(
				'root',
				'__unstableBase'
			),
			// Needed for the user menu, which is present on all pages.
			resolveSelect( coreStore ).getCurrentUser(),
		] );
	},
} ) as AnyRoute & {
	addChildren: ( routes: AnyRoute[] ) => AnyRoute;
};

// Build the loader function wrapper used by both static and deferred routes.
function buildRouteLoader( _route: Route ) {
	return async ( {
		params,
		deps,
	}: {
		params: Record< string, string >;
		deps: { search: Record< string, unknown > };
	} ) => {
		const promises = [];
		if ( _route.loader ) {
			promises.push( _route.loader( { params, search: deps.search } ) );
		}

		// Start title resolution in parallel with loader/canvas/inspector.
		// title() often fetches the same entity as loader() via resolveSelect,
		// sharing core-data's in-flight promise cache — no duplicate HTTP requests.
		let titlePromise: Promise< string | undefined > | undefined;
		if ( _route.title ) {
			titlePromise = Promise.resolve(
				_route.title( { params, search: deps.search } )
			);
			// Prevent unhandled rejection for orphaned intent preloads.
			titlePromise.catch( () => {} );
		}

		let canvas: RouteCanvas;
		let canvasLoaded: Promise< void > | undefined;
		if ( _route.canvas ) {
			canvas = await _route.canvas( {
				params,
				search: deps.search,
			} );
			// Start canvas data preloading as soon as the canvas
			// config resolves, so it can overlap with any remaining
			// route loader and inspector work. The promise is passed
			// through loader data so the Canvas component can await
			// the same work instead of starting a duplicate call.
			if ( canvas ) {
				canvasLoaded = canvasLoader( canvas );
				// Prevent unhandled rejection for orphaned preloads
				// (e.g., intent-based preloads where the user navigates
				// away). The rejection is preserved for downstream
				// consumers that await canvasLoaded.
				canvasLoaded.catch( () => {} );
			}
		}

		let inspector = true;
		if ( _route.inspector ) {
			inspector = await _route.inspector( {
				params,
				search: deps.search,
			} );
		}

		await Promise.all( promises );

		let title: string | undefined;
		if ( titlePromise ) {
			try {
				title = await titlePromise;
			} catch {
				// Title resolution failed — fall back to menu-based title.
			}
		}

		return {
			canvas,
			canvasLoaded,
			inspector,
			title,
		};
	};
}

// Build the lazy component that renders stage/inspector surfaces from a content module.
function buildContentComponent(
	routePath: string,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	module: Record< string, any >
) {
	return function Component() {
		const { inspector } = ( useLoaderData( {
			from: routePath,
		} ) ?? {} ) as RouteLoaderData;

		const outlet = useContext( OutletContext );
		switch ( outlet ) {
			case 'inspector':
				if ( module.inspector && inspector ) {
					return (
						<ThemedSurface wrapperClassname="is-inspector">
							<module.inspector />
						</ThemedSurface>
					);
				}
				return null;
			case 'stage':
				if ( module.stage ) {
					return (
						<ThemedSurface wrapperClassname="is-stage">
							<module.stage />
						</ThemedSurface>
					);
				}
				return null;
		}
		return null;
	};
}

const createRouteTree = ( routes: Route[] = [] ) => {
	const tanstackRoutes: AnyRoute[] = routes.map( ( _route ) => {
		// Deferred routes: route module not yet imported, lazy-load everything on navigation.
		const isDeferred =
			_route.route_module && ! _route.beforeLoad && ! _route.loader;

		let tanstackRoute: AnyRoute;

		if ( isDeferred ) {
			const routeModuleName = _route.route_module;
			const contentModuleName = _route.content_module;

			// Provide loader on the non-lazy definition so TanStack Router
			// executes it at the right time. The wrapper lazily imports the
			// route module and delegates to the real loader.
			tanstackRoute = createRoute( {
				getParentRoute: () => rootRoute,
				loaderDeps: ( {
					search,
				}: {
					search: Record< string, unknown >;
				} ) => ( { search } ),
				path: _route.path,
				staticData: _route.static_data ?? _route.staticData,
				gcTime: _route.gc_time,
				beforeLoad: async (context: { params: Record<string, string>; search: Record<string, unknown> }) => {
					const config = routeModuleName ? await loadAdminModule(routeModuleName) : undefined;
					if (config?.route?.beforeLoad) await config.route.beforeLoad(context);
				},
				loader: async ( context: {
					params: Record< string, string >;
					deps: { search: Record< string, unknown > };
				} ) => {
					const routeConfig = routeModuleName
						? await loadAdminModule( routeModuleName ).then(
								( m ) => m.route
						  )
						: null;
					if ( routeConfig ) {
						// eslint-disable-next-line @typescript-eslint/no-unsafe-argument -- dynamic import
						return buildRouteLoader( {
							..._route,
							...routeConfig,
						} )( context );
					}
				},
			} ) as AnyRoute;

			// Lazy-load only the content module (component).
			// Route module import is cached by JS runtime, so no double-loading.
			if ( contentModuleName ) {
				tanstackRoute = (
					tanstackRoute as {
						lazy: ( fn: () => Promise< unknown > ) => AnyRoute;
					}
				 ).lazy( () =>
					loadAdminModule( contentModuleName ).then( ( contentModule ) =>
						createLazyRoute( _route.path )( {
							component: buildContentComponent(
								_route.path,
								// eslint-disable-next-line @typescript-eslint/no-unsafe-argument -- dynamic import
								contentModule
							),
						} )
					)
				);
			}
		} else {
			// Static routes: route module already imported at boot.
			tanstackRoute = createRoute( {
				getParentRoute: () => rootRoute,
				loaderDeps: ( {
					search,
				}: {
					search: Record< string, unknown >;
				} ) => ( { search } ),
				path: _route.path,
				loader: buildRouteLoader( _route ),
				beforeLoad: _route.beforeLoad,
				staticData: _route.static_data ?? _route.staticData,
				onLeave: _route.onLeave,
				gcTime: _route.gc_time,
			} ) as AnyRoute;

			const moduleName = _route.content_module;
			if ( moduleName ) {
				tanstackRoute = (
					tanstackRoute as {
						lazy: ( fn: () => Promise< unknown > ) => AnyRoute;
					}
				 ).lazy( () =>
					loadAdminModule( moduleName ).then( ( module ) =>
						createLazyRoute( _route.path )( {
							component: buildContentComponent(
								_route.path,
								// eslint-disable-next-line @typescript-eslint/no-unsafe-argument -- dynamic import
								module
							),
						} )
					)
				);
			}
		}

		return tanstackRoute;
	} );
	return rootRoute.addChildren( tanstackRoutes );
};

// Off the mount (the wp-admin redirect page) the route travels in a `p` query parameter.
// In embed mode `embed` and `theme` stay on the page URL, outside the route.
function createPathHistory( mountPath: string ) {
	return createBrowserHistory( {
		parseLocation: () => {
			const url = new URL( window.location.href );
			const path = withoutReturnQuery(
				withoutEmbedQuery( url.searchParams.get( 'p' ) || '/' )
			);
			const pathWithPrefix =
				path === mountPath || path.startsWith( `${ mountPath }/` )
					? path
					: `${ mountPath }${ path }`;
			const pathHref = `${ pathWithPrefix }${ url.hash }`;
			return parseHref( pathHref, window.history.state );
		},
		createHref: ( href: string ) => {
			const path = href.startsWith( mountPath ) ? href.slice( mountPath.length ) : href;
			const searchParams = new URLSearchParams( window.location.search );
			searchParams.set( 'p', path || '/' );
			for ( const [ key, value ] of embedQuery() ) {
				searchParams.set( key, value );
			}
			return `${ window.location.pathname }?${ searchParams }`;
		},
	} );
}

// Under the mount, embed mode keeps `embed` and `theme` on every URL and out of the route.
function createMountHistory() {
	const embedded = isEmbedded();
	return createBrowserHistory( {
		parseLocation: () => {
			const raw = `${ window.location.pathname }${ window.location.search }${ window.location.hash }`;
			const cleaned = withoutReturnQuery(
				embedded ? withoutEmbedQuery( raw ) : raw
			);
			return parseHref( cleaned, window.history.state );
		},
		...( embedded ? { createHref: withEmbedQuery } : {} ),
	} );
}

// Attach the active return path to every pushed/replaced history entry
// atomically so reloading even while a route loader is still pending keeps it.
function withReturnHistory(
	history: ReturnType< typeof createBrowserHistory >
) {
	if ( isEmbedded() || ! returnPath() ) {
		return history;
	}
	const push = history.push.bind( history );
	const replace = history.replace.bind( history );
	history.push = ( path: string, state?: unknown, navigateOpts?: unknown ) =>
		push( path, withReturnPathState( state ), navigateOpts );
	history.replace = ( path: string, state?: unknown, navigateOpts?: unknown ) =>
		replace( path, withReturnPathState( state ), navigateOpts );
	return history;
}

export const getRouter = ( routes: Route[] = [] ) => {
	const routeTree = createRouteTree( routes );
	const { mountPath } = siteConfig();
	const rawHistory =
		historyKind( window.location.pathname, mountPath ) === 'browser'
			? createMountHistory()
			: createPathHistory( mountPath );
	const history = withReturnHistory( rawHistory );
	return createRouter( {
		history,
		routeTree,
		defaultPreload: 'intent',
		basepath: mountPath,
		defaultNotFoundComponent: NotFoundComponent,
		defaultViewTransition: {
			types: () =>
				'activeViewTransition' in document && document.activeViewTransition
					? false
					: [],
		},
	} );
};
/* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access */
