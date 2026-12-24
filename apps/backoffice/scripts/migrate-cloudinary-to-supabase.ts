// Move every image the database still links to on Cloudinary into Supabase
// Storage, then point the database at the copies. Nothing on Cloudinary is
// changed or deleted.
//
//   cd apps/backoffice && set -a && . ./.env.local && set +a
//   npx tsx scripts/migrate-cloudinary-to-supabase.ts copy     # upload copies; safe to re-run
//   npx tsx scripts/migrate-cloudinary-to-supabase.ts switch   # dry run: checks copies, counts rows
//   npx tsx scripts/migrate-cloudinary-to-supabase.ts switch --commit
//   npx tsx scripts/migrate-cloudinary-to-supabase.ts undo --commit
//
// Run `switch` only after the code that understands the new links is live.
// The old→new list is kept in ~/cloudinary-migration-map.json. Keep that file:
// `undo` needs it.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { encodeImage, storePosterImage, storeProductImage } from "../src/lib/image-storage";
import { TELEGRAM_PHOTO_PREFIX, uploadToStorage } from "../src/lib/inventory/pdf-splitter";
import { prisma } from "../src/lib/prisma";

const MAP_FILE = join(homedir(), "cloudinary-migration-map.json");
const HOST = "res.cloudinary.com";

// Found by scanning every text, array and JSON column on 24 Dec 2026.
const COLUMNS = [
  { table: "products", column: "image_url", type: "text" },
  { table: "splash_posters", column: "image_url", type: "text" },
  { table: "splash_posters", column: "original_bg_url", type: "text" },
  { table: "splash_posters", column: "composer_state", type: "jsonb" },
  { table: "Order", column: "photos", type: "array" },
  { table: "Invoice", column: "photos", type: "array" },
  { table: "ShortLink", column: "url", type: "text" },
] as const;

type UrlMap = Record<string, string>;
const loadMap = (): UrlMap =>
  existsSync(MAP_FILE) ? (JSON.parse(readFileSync(MAP_FILE, "utf8")) as UrlMap) : {};

async function linkedUrls(): Promise<string[]> {
  const urls = new Set<string>();
  for (const { table, column, type } of COLUMNS) {
    const source =
      type === "array"
        ? `SELECT unnest("${column}") AS v FROM "${table}"`
        : `SELECT "${column}"::text AS v FROM "${table}"`;
    const rows = await prisma.$queryRawUnsafe<{ v: string }[]>(
      `SELECT v FROM (${source}) s WHERE v LIKE '%${HOST}%'`,
    );
    for (const { v } of rows) {
      if (type === "jsonb") {
        for (const m of v.matchAll(/https?:\/\/res\.cloudinary\.com\/[^"\\]+/g)) urls.add(m[0]);
      } else {
        urls.add(v);
      }
    }
  }
  return [...urls].sort();
}

async function copyOne(url: string): Promise<string> {
  const sb = createClient(
    process.env.NEXT_PUBLIC_LOYALTY_SUPABASE_URL!,
    process.env.LOYALTY_SUPABASE_SERVICE_ROLE_KEY!,
  );
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const leaf = decodeURIComponent(new URL(url).pathname.split("/").pop()!).replace(/\.[^.]+$/, "");

  if (url.includes("/celsius-coffee/products/")) return storeProductImage(sb, buf, leaf);
  if (url.includes("/celsius-coffee/posters/")) return storePosterImage(sb, buf);

  // Receipts and invoices are evidence: store the exact bytes.
  // Pages of one PDF differ only by /pg_N/, so the page is part of the name.
  const page = url.match(/\/(pg_\d+)\//)?.[1];
  const name = `${TELEGRAM_PHOTO_PREFIX}${leaf.replace(/[^a-zA-Z0-9_-]/g, "_")}${page ? `-${page}` : ""}`;
  if (buf.subarray(0, 4).toString("latin1") === "%PDF") {
    return uploadToStorage(buf, `${name}.pdf`, "application/pdf");
  }
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const isPng = buf.subarray(1, 4).toString("latin1") === "PNG";
  if (isJpeg) return uploadToStorage(buf, `${name}.jpg`, "image/jpeg");
  if (isPng) return uploadToStorage(buf, `${name}.png`, "image/png");
  const img = await encodeImage(buf, 2560);
  return uploadToStorage(img.data, `${name}.${img.ext}`, img.contentType);
}

async function copy() {
  const map = loadMap();
  const todo = (await linkedUrls()).filter((u) => !map[u]);
  console.log(`${todo.length} to copy, ${Object.keys(map).length} already copied`);
  const failed: string[] = [];
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(
      todo.slice(i, i + 6).map(async (url) => {
        try {
          map[url] = await copyOne(url);
        } catch (err) {
          failed.push(`${url}  ${err instanceof Error ? err.message : err}`);
        }
      }),
    );
    writeFileSync(MAP_FILE, JSON.stringify(map, null, 2));
  }
  console.log(`copied ${todo.length - failed.length}, failed ${failed.length}`);
  failed.forEach((f) => console.log("  FAILED", f));
  if (failed.length) process.exitCode = 1;
}

async function assertReachable(urls: string[]) {
  const bad: string[] = [];
  for (let i = 0; i < urls.length; i += 10) {
    await Promise.all(
      urls.slice(i, i + 10).map(async (u) => {
        const r = await fetch(u, { method: "HEAD" });
        if (!r.ok) bad.push(`${r.status} ${u}`);
      }),
    );
  }
  if (bad.length) throw new Error(`Copies not publicly readable:\n${bad.join("\n")}`);
}

/**
 * Replace exact links in one transaction. Without --commit it rolls back.
 * One statement per column: a query per link outran the transaction timeout.
 */
async function replaceLinks(pairs: [string, string][], commit: boolean) {
  const rollback = new Error("dry run");
  const from = pairs.map(([a]) => a);
  const to = pairs.map(([, b]) => b);
  try {
    await prisma.$transaction(
      async (tx) => {
        for (const { table, column, type } of COLUMNS) {
          const c = `"${column}"`;
          let rows = 0;
          if (type === "text") {
            rows = await tx.$executeRawUnsafe(
              `UPDATE "${table}" t SET ${c} = m.new
               FROM unnest($1::text[], $2::text[]) AS m(old, new) WHERE t.${c} = m.old`,
              from,
              to,
            );
          } else if (type === "array") {
            rows = await tx.$executeRawUnsafe(
              `UPDATE "${table}" t SET ${c} = (
                 SELECT array_agg(coalesce(m.new, u.x) ORDER BY u.ord)
                 FROM unnest(t.${c}) WITH ORDINALITY AS u(x, ord)
                 LEFT JOIN unnest($1::text[], $2::text[]) AS m(old, new) ON m.old = u.x
               ) WHERE t.${c}::text[] && $1::text[]`,
              from,
              to,
            );
          } else {
            const docs = await tx.$queryRawUnsafe<{ v: string }[]>(
              `SELECT ${c}::text AS v FROM "${table}" WHERE ${c} IS NOT NULL`,
            );
            for (const [a, b] of pairs) {
              if (!docs.some((d) => d.v.includes(`"${a}"`))) continue;
              rows += await tx.$executeRawUnsafe(
                `UPDATE "${table}" SET ${c} = replace(${c}::text, '"' || $1 || '"', '"' || $2 || '"')::jsonb
                 WHERE position('"' || $1 || '"' in ${c}::text) > 0`,
                a,
                b,
              );
            }
          }
          const [{ left }] = await tx.$queryRawUnsafe<{ left: number }[]>(
            `SELECT count(*)::int AS left FROM "${table}" WHERE ${c}::text LIKE '%${HOST}%'`,
          );
          console.log(`${table}.${column}: ${rows} rows updated, ${left} still on Cloudinary`);
        }
        if (!commit) throw rollback;
      },
      { timeout: 120_000, maxWait: 20_000 },
    );
    console.log("Saved.");
  } catch (err) {
    if (err !== rollback) throw err;
    console.log("Dry run only: rolled back. Add --commit to save.");
  }
}

async function main() {
  const [mode, ...flags] = process.argv.slice(2);
  const commit = flags.includes("--commit");
  if (mode === "copy") return copy();

  const map = loadMap();
  if (mode === "switch") {
    const missing = (await linkedUrls()).filter((u) => !map[u]);
    // A link Cloudinary itself answers with 404 is already broken, so there is
    // nothing to copy: leave it as it is. Anything else without a copy blocks.
    const uncopied: string[] = [];
    for (const url of missing) {
      const { status } = await fetch(url);
      if (status === 404) console.log("already dead (404), left as is:", url);
      else uncopied.push(`${status} ${url}`);
    }
    if (uncopied.length) {
      throw new Error(`${uncopied.length} links have no copy yet; run "copy" first:\n${uncopied.join("\n")}`);
    }
    const copies = Object.values(map);
    await assertReachable([
      ...copies,
      ...copies.filter((u) => u.includes("/catalog/")).map((u) => u.replace(/\/full\./, "/thumb.")),
    ]);
    await replaceLinks(Object.entries(map), commit);
    console.log(`Cloudinary links left in the database: ${(await linkedUrls()).length}`);
    return;
  }
  if (mode === "undo") {
    return replaceLinks(Object.entries(map).map(([from, to]) => [to, from]), commit);
  }
  throw new Error("Use: copy | switch [--commit] | undo [--commit]");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
