import { NextResponse } from "next/server";
import { kv } from "@vercel/kv";

const CACHE_TTL_MS = 5_000;
const NEGATIVE_TTL_MS = 15_000;
const decodedCache = new Map();

function normalizeSlug(input) {
  let s = String(input || "").trim();
  s = s.replace(/^\/+|\/+$/g, "");
  s = s.replace(/\s+/g, "-");
  return s.toLowerCase();
}

function decodeStoredValue(raw) {
  if (!raw) return null;
  const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (obj?.type === "random" && Array.isArray(obj.targets)) {
    return { type: "random", targets: obj.targets, groupKey: obj.groupKey || "", catKey: obj.catKey || "" };
  }
  if (obj?.type === "single" && obj.target) {
    return { type: "single", target: obj.target, groupKey: obj.groupKey || "", catKey: obj.catKey || "" };
  }
  if (typeof raw === "string" && raw.startsWith("http")) {
    return { type: "single", target: raw };
  }
  return null;
}

async function getDecodedForSlug(slug) {
  const now = Date.now();
  const hit = decodedCache.get(slug);
  if (hit) {
    const age = now - hit.at;
    const ttl = hit.decoded ? CACHE_TTL_MS : NEGATIVE_TTL_MS;
    if (age < ttl) return hit.decoded;
  }
  const raw = await kv.get("redir:" + slug);
  const decoded = raw ? decodeStoredValue(raw) : null;
  decodedCache.set(slug, { at: now, decoded });
  return decoded;
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;

  // Skip admin, api, static
  if (
    pathname === "/" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/__admin") ||
    pathname.startsWith("/_next/") ||
    /\.[a-zA-Z0-9]+$/.test(pathname.split("/").pop())
  ) {
    return NextResponse.next();
  }

  // Hanya handle path satu level: /menu, /abc, dst
  if (/^\/[^/]+$/.test(pathname)) {
    const slug = normalizeSlug(pathname);
    if (slug === "__admin") return NextResponse.next();

    const decoded = await getDecodedForSlug(slug);
    if (decoded) {
      let target = null;
      if (decoded.type === "random") {
        const list = decoded.targets || [];
        if (list.length > 0) target = list[Math.floor(Math.random() * list.length)];
      } else {
        target = decoded.target;
      }
      if (target) {
        return NextResponse.redirect(target, {
          status: 302,
          headers: { "Cache-Control": "no-store" },
        });
      }
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next|favicon.ico).*)"],
};