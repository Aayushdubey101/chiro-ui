/** The CSRF token is the readable half of the session pair; state-changing requests must echo it in X-CSRF-Token. */
export function csrfHeaders(): Record<string, string> {
  const match = document.cookie.split("; ").find((part) => part.startsWith("chiro_csrf="));
  return match ? { "X-CSRF-Token": decodeURIComponent(match.slice("chiro_csrf=".length)) } : {};
}
