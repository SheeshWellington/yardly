// Structural-only validation — no live HTTP check.
// Making a request to Facebook from a server IP triggers anti-bot blocks regardless
// of whether the cookie is valid. The scraper will detect actual expiry at scrape time.
export function validateFacebookCookie(cookie: string): 'valid' | 'invalid' {
  return cookie.includes('c_user=') ? 'valid' : 'invalid';
}
