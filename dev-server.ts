// Server lokal untuk adakamar: SQLite + migrasi drizzle + endpoint /actions + client.
// Jalankan: bun --hot dev-server.ts
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import * as schema from "./server/src/schema";
import index from "./client/index.html";

// Modul platform "@space/privileged" diarahkan ke server/src/privileged.ts.
// Harus didaftarkan SEBELUM actions.ts dimuat, makanya memakai import dinamis.
Bun.plugin({
  name: "space-privileged-alias",
  setup(build) {
    build.onResolve({ filter: /^@space\/privileged$/ }, () => ({
      path: resolve("server/src/privileged.ts"),
    }));
  },
});
const { Actions } = await import("./server/src/actions");
const { privileged, privilegedHandlers } = await import("./server/src/privileged");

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

// --- blobs: simpan gambar ke folder uploads-lokal
const BLOB_DIR = resolve("uploads-lokal");
function blobPath(key: string) {
  const p = resolve(BLOB_DIR, key);
  if (!p.startsWith(BLOB_DIR + "\\") && !p.startsWith(BLOB_DIR + "/")) {
    throw new Error("Kunci blob tidak valid");
  }
  return p;
}
const blobs = {
  async put(key: string, bytes: Uint8Array, _opts?: { contentType?: string }) {
    const p = blobPath(key);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, bytes);
  },
  async getUrl(key: string) {
    if (!existsSync(blobPath(key))) throw new Error("Blob tidak ditemukan");
    return `/blob/${key}`;
  },
};
const tool = (...args: unknown[]) => {
  console.warn("[ctx.tool] dilewati di lokal:", ...args);
  return Promise.resolve(undefined);
};

// --- fungsi privileged (hash kata sandi): cari handler lewat kontraknya
const executePrivileged = async (contract: any, args: unknown) => {
  const keys = Object.keys(privileged);
  const key =
    keys.find((k) => (privileged as any)[k] === contract) ??
    keys.find(
      (k) =>
        JSON.stringify((privileged as any)[k].capabilities) ===
        JSON.stringify(contract.capabilities),
    );
  if (!key) throw new Error("Kontrak privileged tidak dikenal");
  const parsed = contract.request.parse(args);
  const out = await (privilegedHandlers as any)[key](parsed);
  return contract.response.parse(out);
};

// --- ctx: fitur platform yang ditiru; yang lain memberi pesan jelas
const base: Record<string, unknown> = {
  db: () => db,
  blobs,
  tool,
  executePrivileged,
  invalidateQueries: (..._a: unknown[]) => {},
};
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
    "/blob/*": (req: Request) => {
      try {
        const key = decodeURIComponent(new URL(req.url).pathname.slice("/blob/".length));
        const p = blobPath(key);
        if (!existsSync(p)) return new Response("Tidak ditemukan", { status: 404 });
        return new Response(Bun.file(p));
      } catch {
        return new Response("Permintaan salah", { status: 400 });
      }
    },
    "/*": index,
  },
});
console.log(`adakamar jalan di ${server.url}`);