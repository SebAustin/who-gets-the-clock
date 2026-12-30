import { LIVE_WORDS_ORIGIN } from "../convex/lib/voice";

/**
 * Tells browsers what the page may load, so that injected code could neither run nor send
 * anything away. It is a tag in the page because Convex static hosting sets no such header; a
 * tag cannot stop other sites from framing the page.
 */
export function contentSecurityPolicy(convexUrl: string | undefined): string {
  if (!convexUrl) throw new Error("VITE_CONVEX_URL is not set");
  const { origin } = new URL(convexUrl);
  const rules = {
    "default-src": "'none'",
    "script-src": "'self'",
    "style-src": "'self'",
    "font-src": "'self'",
    // Photos are fetched with the private link, then shown from memory. `data:` is for our own.
    "img-src": "blob: data:",
    "connect-src": `'self' ${origin} ${origin.replace(/^http/, "ws")} ${LIVE_WORDS_ORIGIN}`,
    "media-src": "blob:",
    "base-uri": "'none'",
    "form-action": "'none'",
  };
  return Object.entries(rules)
    .map(([name, sources]) => `${name} ${sources}`)
    .join("; ");
}

export function withPolicy(html: string, convexUrl: string | undefined): string {
  const tag = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(convexUrl)}" />`;
  return html.replace("<head>", `<head>\n    ${tag}`);
}
