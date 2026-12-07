// Tells IndexNow search engines (Bing and others, not Google) which pages changed.
//
// Compares the live sitemap with the snapshot from the previous run and sends only
// pages that are new, removed, or have a newer last-modified date. With no
// snapshot yet it records one and sends nothing, because IndexNow asks sites not
// to resubmit old changes.
//
//   node scripts/indexnow.mjs [snapshot.json] [--dry-run]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const HOST = "harboriq.co";
const KEY = "769db3126d0d250b8c0f854154874764"; // Public by design: public/<key>.txt proves we own the host.
const SITEMAP = process.env.SITEMAP_URL ?? `https://${HOST}/sitemap.xml`;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const file = args.find((a) => !a.startsWith("--")) ?? ".indexnow/snapshot.json";

const res = await fetch(SITEMAP, { cache: "no-store" });
if (!res.ok) throw new Error(`Sitemap returned ${res.status}`);

const current = Object.fromEntries(
  [...(await res.text()).matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, entry]) => [
    entry.match(/<loc>(.*?)<\/loc>/)[1],
    entry.match(/<lastmod>(.*?)<\/lastmod>/)?.[1] ?? "",
  ]),
);
// An empty read would look like every page was deleted.
if (Object.keys(current).length === 0) throw new Error("Sitemap has no URLs");

const previous = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
const urlList = previous
  ? [
      ...Object.keys(current).filter((url) => previous[url] !== current[url]),
      ...Object.keys(previous).filter((url) => !(url in current)),
    ]
  : [];

console.log(previous ? `${urlList.length} changed URL(s)` : "No snapshot yet: recording one, sending nothing");
for (const url of urlList) console.log(`  ${url}`);
if (dryRun) process.exit(0);

if (urlList.length > 0) {
  const reply = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: HOST, key: KEY, urlList }),
  });
  // 200 is accepted; 202 is accepted while the key is still being checked.
  if (reply.status !== 200 && reply.status !== 202) {
    throw new Error(`IndexNow returned ${reply.status}: ${await reply.text()}`);
  }
  console.log(`Sent (${reply.status})`);
}

// Written only after a successful send, so a failed run is retried next time.
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(current, null, 2));
