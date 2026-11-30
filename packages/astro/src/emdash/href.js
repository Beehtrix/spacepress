// Public template URL validation from the pinned EmDash source (see portable/LICENSE).
const SAFE_ABSOLUTE_URL_RE = /^(https?:|mailto:|tel:)/i;
const SITE_RELATIVE_HREF_RE = /^(\/(?![/\\])|#)/;
const URL_BASE = new URL("https://emdash.invalid/");

function containsHrefControl(value) {
	for (const character of value) {
		const codePoint = character.codePointAt(0);
		if (codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f)) return true;
	}
	return false;
}

function resolvesOnSite(value) {
	try {
		return new URL(value, URL_BASE).origin === URL_BASE.origin;
	} catch {
		return false;
	}
}

/**
 * Returns the URL unchanged if it uses a safe scheme, otherwise returns "#".
 *
 * Use this at the render layer as the primary defense against XSS via
 * dangerous URL schemes like `javascript:`, `data:`, or `vbscript:`.
 *
 * @example
 * ```ts
 * sanitizeHref("https://example.com")        // "https://example.com"
 * sanitizeHref("/about")                      // "/about"
 * sanitizeHref("#section")                    // "#section"
 * sanitizeHref("mailto:a@b.com")              // "mailto:a@b.com"
 * sanitizeHref("javascript:alert(1)")         // "#"
 * sanitizeHref("data:text/html,<script>")     // "#"
 * sanitizeHref("")                            // "#"
 * ```
 */
export function sanitizeHref(url) {
	if (!url) return "#";
	return isSafeHref(url) ? url : "#";
}

/**
 * Returns true if the URL uses a safe scheme for rendering in href attributes.
 */
export function isSafeHref(url) {
	if (containsHrefControl(url)) return false;
	if (SAFE_ABSOLUTE_URL_RE.test(url)) return URL.canParse(url);
	return SITE_RELATIVE_HREF_RE.test(url) && resolvesOnSite(url);
}
