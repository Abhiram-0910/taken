/**
 * src/lib/links.ts — Pure URL builder functions for all external links.
 *
 * A3 test results (2026-11-10 against name="stripe"):
 *   ICANN lookup           200  ✓ direct
 *   GitHub profile         200  ✓ direct
 *   X profile              200  ✓ direct
 *   Instagram profile      200  ✓ direct
 *   App Store search       404  ✗ → fallback to landing page
 *   Play Store search      200  ✓ direct
 *   USPTO                  200  ✓ direct
 *   EUIPO eSearch          000  ✗ (connection refused) → fallback to landing page
 *   WIPO Global Brand DB   200  ✓ direct
 *   IP India               404  ✗ → fallback to landing page
 */

/** ICANN WHOIS lookup for a full domain (e.g. "stripe.com") */
export function icannLookupUrl(domain: string): string {
  return `https://lookup.icann.org/en/lookup?name=${encodeURIComponent(domain)}`;
}

/** GitHub user/org profile URL */
export function githubProfileUrl(name: string): string {
  return `https://github.com/${encodeURIComponent(name)}`;
}

/** GitHub repository URL */
export function githubRepoUrl(fullName: string): string {
  return `https://github.com/${fullName}`;
}

/** X (Twitter) profile URL */
export function xProfileUrl(name: string): string {
  return `https://x.com/${encodeURIComponent(name)}`;
}

/** Instagram profile URL */
export function instagramProfileUrl(name: string): string {
  return `https://www.instagram.com/${encodeURIComponent(name)}/`;
}

/**
 * App Store search URL.
 * NOTE: https://apps.apple.com/search?term=... returns 404.
 * Fallback: App Store landing page.
 */
export function appStoreSearchUrl(name: string): string {
  // Direct search URL doesn't work reliably; use iTunes search page as UX fallback
  return `https://www.apple.com/search/${encodeURIComponent(name)}?src=itunes_serp`;
}

/** App Store direct listing URL (from iTunes API trackViewUrl) */
export function appStoreListingUrl(url: string): string {
  return url;
}

/** Play Store search URL */
export function playStoreSearchUrl(name: string): string {
  return `https://play.google.com/store/search?q=${encodeURIComponent(name)}&c=apps`;
}

/** Play Store direct listing URL */
export function playStoreListingUrl(bundleId: string): string {
  return `https://play.google.com/store/apps/details?id=${encodeURIComponent(bundleId)}`;
}

/** USPTO trademark search URL */
export function usptoSearchUrl(name: string): string {
  return `https://tmsearch.uspto.gov/search/search-results?keyword=${encodeURIComponent(name)}`;
}

/**
 * EUIPO eSearch URL.
 * NOTE: https://euipo.europa.eu/eSearch/#basic/... returns 000 (connection refused).
 * Fallback: EUIPO landing page.
 */
export function euipoSearchUrl(name?: string): string {
  void name;
  return `https://euipo.europa.eu/eSearch/`;
}

/** WIPO Global Brand Database search URL */
export function wipoSearchUrl(name: string): string {
  return `https://branddb.wipo.int/en/quicksearch?query=${encodeURIComponent(name)}`;
}

/**
 * IP India trademark search URL.
 * NOTE: The direct search URL returns 404.
 * Fallback: IP India trademark portal landing page.
 */
export function ipIndiaSearchUrl(name?: string): string {
  void name;
  return `https://ipindiaservices.gov.in/tmrpublicsearch/`;
}
