---
uid: zr_626d1bb925432e521de2
title: SpacePress Admin
description: Native content editing and experimental Gutenberg collaboration.
order: 6
status: published
publishedAt: 2026-11-22T00:00:00.000Z
---

## Content editing

SpacePress Admin uses the WordPress block editor, typed native REST fields, and SpacePress's existing authorization for native content collections. Taxonomy assignments use native REST taxonomy properties. Classic wp-admin continues to use Secure Custom Fields.

If a plugin hides a collection's taxonomy from core REST, SpacePress uses its own form and API to preserve the assignments.

## Enable experimental collaborative editing

SpacePress Admin integrates Gutenberg 24.4.1's experimental collaborative editing on WordPress 7.1. Eligible editors can work on a document's title, blocks, and typed fields in the **Fields** panel together. Gutenberg supplies Yjs, cursors, presence, and HTTP sync. SpacePress handles saves, access checks, hooks, staged versions, and revisions.

<Steps>
<Step title="Pin Gutenberg">
Add `gutenberg: "24.4.1"` to `plugins` in `spacepress.config.ts`.
</Step>

<Step title="Build and install">
Build and install the artifact. Activate Gutenberg alongside the other plugins in the manifest.
</Step>

<Step title="Turn on the experiment">
In Gutenberg's **Experiments** settings, enable **Real-time collaboration**.
</Step>

<Step title="Try it">
Save a document, then open its SpacePress Admin editor in two separate WordPress user sessions.
</Step>
</Steps>

## Eligibility and save behavior

Each participant needs an ordinary WordPress session, the `unfiltered_html` capability, and permission to read and update the document. Scoped agent credentials cannot join sessions or read stored sync documents. Only the author can join an auto-draft before its first save. Users with create permission only use ordinary editing.

Collections need static read and update rules, a content column, and the default `wp/v2` REST namespace. WordPress posts extended with `wp.posts.extend()` use ordinary editing because publishing permissions can differ between participants. Password-protected posts use ordinary editing. Field access rules at any depth and reference, media, file, or reference-list fields also disable collaboration.

The server enforces these restrictions on sync endpoints and stored documents. The relay carries opaque Yjs updates, which SpacePress cannot redact or authorize field by field. Hooks run as the user who saves. Participants see each other's WordPress profile name, avatar, and presence. Use ordinary editing if each participant's changes need separate save attribution.

A schema change starts a new sync history and hides the previous documents, which remain stored. Reload open editors after changing the schema. The classic editor retains ordinary edit locks for its Secure Custom Fields meta boxes, so a classic editing session can block a collaborative save. External API and MCP writes do not automatically appear in open collaborative editors.

To test collaboration on a disposable local WordPress site, run `tests/wp/coediting/run.sh`. Run `tests/php/run.sh coediting` to test the server access checks.

## Users

`/wp-admin/new/users` lists every account on the site's `wp_users` table. Once the host has added a Space member, two tabs split the list:

- **App users** (`/wp-admin/new/users/list/app`): the app's own accounts, whatever way they signed in (password, email code, passkey, an OpenID provider, Sign in with Spacefast). Administrators edit them, change their role, send a password reset, and with SpacePress Identity suspend, unsuspend and sign them out everywhere.
- **Space members** (`/wp-admin/new/users/list/members`): the rows a host keeps for the people of its Space, marked with the `_spacefast_principal_kind` user meta. They show their name and avatar, a "Managed by <host>" badge (the `SP_HOST_LABEL` constant or the `sp_host_label` filter; "Managed by the host" without one), their Space role, and a link to where the host manages them. Their email, password, role and existence are the host's: the admin refuses to change or delete them locally.

A member and an app user with the same email address stay two accounts. Nothing merges them.

Sign-in providers come from the app's variables: `SP_IDENTITY_GOOGLE_CLIENT_ID` and `SP_IDENTITY_GOOGLE_CLIENT_SECRET` for Google, and `SP_IDENTITY_OIDC_ISSUER`, `SP_IDENTITY_OIDC_CLIENT_ID`, `SP_IDENTITY_OIDC_CLIENT_SECRET` and `SP_IDENTITY_OIDC_NAME` for another OpenID Connect provider with discovery and a UserInfo endpoint. Identity & Auth → Authentication shows each provider's redirect URI on the site's own domain, to register with the provider.

## Embedding the admin

Any admin route renders without its sidebar for a page that frames it:

```
https://<site>/wp-admin/new/users?embed=1&theme=dark
```

`theme` is `light` or `dark`. The admin keeps both parameters on every URL it navigates to. The framing page changes the theme by posting to the frame:

```js
frame.contentWindow.postMessage({ type: "spacepress:theme", theme: "light" }, "https://<site>");
```

The admin reads messages only from the window that frames it. It posts `{ type: "spacepress:ready", route }` to its parent once it listens, and `{ type: "spacepress:route", route }` after each navigation.

The admin page sends `Content-Security-Policy: frame-ancestors 'self'` and never `X-Frame-Options`. Add the framing page's origin with the `sp_admin_frame_ancestors` filter. On a build a host mounts, the default list is empty and the host's own policy applies.

Embed from a page on the same site as the admin (for example `my.example.com` framing `space.example.com`). WordPress's sign-in cookies are `SameSite=Lax`, so a frame from another site is never signed in, and its sign-in screen sends `X-Frame-Options: SAMEORIGIN`.
