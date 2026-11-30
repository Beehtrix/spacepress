# Import a published static Astro build

Run the build command from the original Astro project. Pass its publish directory to the importer. This lets Astro evaluate frontmatter, render components, expand `getStaticPaths()`, and bundle client islands with the project's own dependencies.

```sh
spacepress-migrate --from astro dist ./dist --out ../site --dry-run
spacepress-migrate --from astro dist ./dist --out ../site
spacepress build ../site
```

Both migration commands check the generated routes with the SpacePress compiler. The dry run prints the JSON report. A successful write creates a new SpacePress project outside the input directory.

| Built file | WordPress URL | HTTP status |
| --- | --- | --- |
| `index.html` | `/`, `/index.html` | 200 |
| `stories/sea/index.html` | `/stories/sea/`, `/stories/sea/index.html` | 200 |
| `stories/sea/index.html` | `/stories/sea` | 308 to `/stories/sea/` so relative assets resolve within the directory |
| `about.html` | `/about`, `/about/`, `/about.html` | 200 |
| `404.html`, `500.html` | `/404`, `/404.html`, `/500`, `/500.html` | 404 or 500, respectively |
| `_astro/Counter.abc.js` | `/_astro/Counter.abc.js` | 200 |

The generated GET handlers read whole UTF-8 documents from `sp/astro-dist/`. WordPress sends the original doctype, head, styles, and island markup. Other assets go in `public/` at their build paths. Keep the same URL base and any external asset origins. Serving root assets with SpacePress's public-file links requires a writable WordPress document root on a single-site installation. WordPress handles requests for missing URLs with its own 404 template.

Supply only files intended for public access. The importer refuses conflicting URLs, HTML routes SpacePress cannot represent, WordPress-reserved paths such as `wp-admin/` and `robots.txt`, hidden files, symlinks, server-build artifacts, and unsupported file types. Static images, fonts, media, scripts, stylesheets, JSON, XML and common downloads are supported. Hosting redirects, header rules, Astro actions, and server-rendered pages require their original server behavior.
