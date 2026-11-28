// Server lokal untuk adakamar: SQLite + migrasi drizzle + endpoint /actions + client.
// Jalankan: bun --hot dev-server.ts
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as schema from "./server/src/schema";
import { Actions } from "./server/src/actions";
import index from "./client/index.html";

const sqlite = new Database("adakamar.db", { create: true });
sqlite.exec("PRAGMA journal_mode = WAL;");

// --- migrasi: jalankan file drizzle/*.sql berurutan, sekali saja
sqlite.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY)");
const done = new Set(
  (sqlite.query("SELECT name FROM _migrations").all() as { name: string }[]).map((r) => r.name),
);
for (const f of readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(f)) continue;
  console.log("[migrasi]", f);
  sqlite.exec("BEGIN");
  try {
    sqlite.exec(readFileSync(join("drizzle", f), "utf8"));
    sqlite.query("INSERT INTO _migrations (name) VALUES (?)").run(f);
    sqlite.exec("COMMIT");
  } catch (e) {
    sqlite.exec("ROLLBACK");
    console.error(`[migrasi] GAGAL di ${f}`);
    throw e;
  }
}

// --- db + batch() ala D1 (dipakai actions.ts)
const db: any = drizzle(sqlite, { schema });
db.batch = async (items: any[]) => {
  const out: any[] = [];
  sqlite.exec("BEGIN");
  try {
    for (const it of items) out.push(await it);
    sqlite.exec("COMMIT");
  } catch (e) {
    sqlite.exec("ROLLBACK");
    throw e;
  }
  return out;
};

// --- ctx: hanya db() yang ditiru; yang lain memberi pesan jelas
const base: Record<string, unknown> = { db: () => db };
const ctx: any = new Proxy(base, {
  get(t, p) {
    if (p in t) return t[p as string];
    if (typeof p === "symbol" || p === "then") return undefined;
    throw new Error(`ctx.${p} belum ditiru di dev-server.ts`);
  },
});

async function handleAction(req: Request) {
  try {
    const { action, args } = (await req.json()) as { action: string; args?: unknown };
    const def = (Actions as any)[action];
    if (!def) return Response.json({ error: `Action tidak ditemukan: ${action}` }, { status: 404 });
    const parsed = def.request.parse(args ?? {});
    const result = await def.handler(ctx, parsed);
    return Response.json(result ?? null);
  } catch (e: any) {
    if (Array.isArray(e?.issues)) {
      const msg = e.issues.map((i: any) => `${(i.path ?? []).join(".")}: ${i.message}`).join("; ");
      return Response.json({ error: msg }, { status: 400 });
    }
    console.error(e);
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

const server = Bun.serve({
  port: 3000,
  development: true,
  routes: {
    "/actions": { POST: handleAction },
    "/*": index,
  },
});
console.log(`adakamar jalan di ${server.url}`);
