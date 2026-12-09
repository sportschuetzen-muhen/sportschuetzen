/**
 * Cloudflare Pages Root Middleware
 * Leitet ausschliesslich www.sportschuetzen-muhen.ch per 301-Redirect (inkl. Pfad & Query)
 * auf sportschuetzen-muhen.ch weiter. Alle anderen Hosts bleiben unberührt.
 */
export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname.toLowerCase() === "www.sportschuetzen-muhen.ch") {
    url.hostname = "sportschuetzen-muhen.ch";
    url.protocol = "https:";
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
