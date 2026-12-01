// Publishing a project on its own subdomain (my-shop.<root domain>). The root domain comes from
// NEXT_PUBLIC_ROOT_DOMAIN (e.g. "nocodetool.app", or "localhost:3000" while developing).
// middleware.ts turns a request for <name>.<root> into /sites/<name>.

export const RESERVED = new Set([
  "www", "app", "api", "admin", "mail", "email", "smtp", "ftp", "ns1", "ns2", "dashboard", "login", "signup",
  "static", "assets", "cdn", "blog", "help", "support", "status", "docs", "dev", "staging", "test", "demo",
  "billing", "account", "auth", "s", "sites", "project", "projects",
]);

/** 3-40 characters: lowercase letters, digits and single hyphens inside. */
export const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export function validSubdomain(s: string): boolean {
  return SUBDOMAIN_RE.test(s) && !s.includes("--") && !RESERVED.has(s);
}

/** Why a name can't be used, or "" when it is fine. */
export function subdomainProblem(s: string): string {
  if (s.length < 3) return "Use at least 3 characters.";
  if (s.length > 40) return "Use at most 40 characters.";
  if (!/^[a-z0-9-]+$/.test(s)) return "Only lowercase letters, numbers and hyphens.";
  if (s.startsWith("-") || s.endsWith("-")) return "Can't start or end with a hyphen.";
  if (s.includes("--")) return "Can't contain two hyphens in a row.";
  if (RESERVED.has(s)) return "That name is reserved.";
  return "";
}

/** Turns a project name into a suggested subdomain ("Harbor Coffee!" -> "harbor-coffee"). */
export function slugifyName(name: string): string {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return s.length >= 3 ? s : "";
}

/** "my-shop" + "nocodetool.app" -> "my-shop.nocodetool.app". */
export const siteHost = (sub: string, root: string) => `${sub}.${root.replace(/^\./, "")}`;

const isLocal = (root: string) => /^(localhost|127\.0\.0\.1)(:|$)/.test(root);

/** The public address of a published site; localhost stays on http. */
export const siteUrl = (sub: string, root: string) => `${isLocal(root) ? "http" : "https"}://${siteHost(sub, root)}`;

/** The main app's address (what a visitor of a published site gets from "Made with No Code Tool"). */
export const rootUrl = (root: string) => `${isLocal(root) ? "http" : "https"}://${root.replace(/^\./, "")}`;

/**
 * The subdomain a request is for, or null when it is for the main app (the bare root domain,
 * "www", another domain, or something that is not a valid name). `host` may include a port.
 */
export function parseSubdomain(host: string | null | undefined, root: string | null | undefined): string | null {
  if (!host || !root) return null;
  const h = host.toLowerCase();
  const r = root.toLowerCase().replace(/^\./, "");
  if (!h.endsWith("." + r)) return null;
  const sub = h.slice(0, -(r.length + 1));
  return validSubdomain(sub) ? sub : null;
}
