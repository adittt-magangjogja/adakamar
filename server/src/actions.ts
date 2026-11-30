// Actions adakamar.id — implementasi PRD v1.1 (Bab 7–14).
// Satu file, satu map `Actions`. Autentikasi memakai token sesi server
// (pola yang sama seperti artifact Muse lain): klien menyimpan token
// di localStorage dan mengirimnya sebagai `sessionToken`; peran selalu
// diturunkan di server dari sesi, tidak pernah dari klaim klien.

import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { and, asc, desc, eq, gt, inArray, ne, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";
import { WILAYAH_INDONESIA } from "./wilayah-indonesia";
import { privileged } from "@space/privileged";

type Db = ReturnType<Ctx["db"]>;

// ------------------------------------------------------------ kata sandi
// Hash/verifikasi Argon2id berjalan di fungsi privileged (Bun.password di
// server/src/privileged.ts) karena kode aksi tidak boleh menyentuh global
// Bun; format hash-nya identik dengan versi repo ("$argon2id$...").

async function hashPassword(ctx: Ctx, plain: string): Promise<string> {
  const { hash } = await ctx.executePrivileged(privileged.hashPasswordArgon2, {
    plain,
  });
  return hash;
}

async function legacySha256(plain: string): Promise<string> {
  // Skema hash LAMA aplikasi sebelum penggabungan (SHA-256 dengan garam
  // tetap "adakamar-v1:"). Hanya dipakai untuk memverifikasi kata sandi
  // akun yang dibuat sebelum migrasi ke Argon2id — tidak pernah dipakai
  // untuk menyimpan kata sandi baru.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`adakamar-v1:${plain}`),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}

function isLegacyHash(stored: string): boolean {
  // Hash Argon2id dari Bun diawali "$argon2". Apa pun selain itu adalah
  // format lama: "sha256:..." atau plaintext warisan paling awal.
  return !stored.startsWith("$argon2");
}

async function passwordMatches(
  ctx: Ctx,
  stored: string,
  given: string,
): Promise<boolean> {
  if (stored.startsWith("$argon2")) {
    const { ok } = await ctx.executePrivileged(
      privileged.verifyPasswordArgon2,
      { plain: given, stored },
    );
    return ok;
  }
  // Jalur migrasi transparan: akun lama diverifikasi dengan skema lamanya
  // (SHA-256 atau plaintext warisan), lalu hash-nya langsung diganti
  // Argon2id oleh pemanggil (login) setelah verifikasi berhasil — lihat
  // upgradeLegacyHash. Akun lama TIDAK perlu reset kata sandi.
  if (stored.startsWith("sha256:")) {
    return (await legacySha256(given)) === stored;
  }
  return stored === given;
}

async function upgradeLegacyHash(
  ctx: Ctx,
  db: Db,
  userId: number,
  stored: string,
  plain: string,
): Promise<void> {
  // Dipanggil setelah login berhasil: bila hash tersimpan masih format
  // lama, simpan ulang kata sandi yang barusan terbukti benar sebagai
  // Argon2id. Setelah ini akun tersebut sepenuhnya memakai skema baru.
  if (!isLegacyHash(stored)) return;
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(ctx, plain) })
    .where(eq(schema.users.id, userId));
}

// ------------------------------------------------------------ sesi & peran

type Role =
  | "member"
  | "pemilik"
  | "penjual"
  | "admin"
  | "superadmin";

interface SessionUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  status: "aktif" | "nonaktif";
  verified: boolean;
  roles: Role[];
  ownerTier: "biasa" | "pro" | null;
  whatsapp: string;
  bio: string;
  shopName: string;
}

async function rolesOf(db: Db, userId: number): Promise<Role[]> {
  const rows = await db
    .select()
    .from(schema.userRoles)
    .where(eq(schema.userRoles.userId, userId));
  return rows.map((r) => r.role);
}

async function toSessionUser(
  db: Db,
  user: typeof schema.users.$inferSelect,
): Promise<SessionUser> {
  const [roles, profileRows, ownerRows] = await Promise.all([
    rolesOf(db, user.id),
    db
      .select()
      .from(schema.userProfiles)
      .where(eq(schema.userProfiles.userId, user.id)),
    db
      .select()
      .from(schema.ownerProfiles)
      .where(eq(schema.ownerProfiles.userId, user.id)),
  ]);
  const profile = profileRows[0];
  const owner = ownerRows[0];
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    status: user.status,
    verified: user.verified,
    roles,
    ownerTier: owner ? owner.tier : null,
    whatsapp: profile?.whatsapp ?? "",
    bio: profile?.bio ?? "",
    shopName: profile?.shopName ?? "",
  };
}

async function resolveSessionUser(
  db: Db,
  token: string | undefined,
): Promise<SessionUser | null> {
  if (!token) return null;
  const sessionRows = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.token, token));
  const session = sessionRows[0];
  if (!session) return null;
  // Sesi kedaluwarsa (migrasi 0013): tolak dan bersihkan. Sesi lama
  // dengan expiresAt NULL tetap berlaku (lihat schema.sessions).
  if (
    session.expiresAt != null &&
    session.expiresAt.getTime() <= Date.now()
  ) {
    await db.delete(schema.sessions).where(eq(schema.sessions.token, token));
    return null;
  }
  const userRows = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, session.userId));
  const user = userRows[0];
  if (!user || user.status !== "aktif") return null;
  return toSessionUser(db, user);
}

async function requireUser(db: Db, token: string | undefined): Promise<SessionUser> {
  const user = await resolveSessionUser(db, token);
  if (!user) throw new Error("Sesi tidak ditemukan. Silakan masuk kembali.");
  return user;
}

function requireRole(user: SessionUser, ...roles: Role[]): void {
  if (!roles.some((r) => user.roles.includes(r))) {
    throw new Error("Anda tidak memiliki akses untuk tindakan ini.");
  }
}

// Masa berlaku sesi: 30 hari sejak dibuat.
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function createSession(db: Db, userId: number): Promise<string> {
  const token = crypto.randomUUID();
  await db.insert(schema.sessions).values({
    token,
    userId,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  return token;
}

// ------------------------------------------------------------ pembatasan laju

// Batas percobaan gagal login/daftar per email dalam 15 menit.
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
// Batas unggah foto per pengguna per hari.
const UPLOAD_MAX_PER_DAY = 20;
const UPLOAD_WINDOW_MS = 24 * 60 * 60 * 1000;

function isUniqueViolation(e: unknown): boolean {
  // Di runtime artifact (libsql), pesan SQLite asli ada di rantai `cause`
  // error Drizzle ("Failed query: ..."), bukan di message terluar seperti
  // di bun:sqlite — jadi periksa seluruh rantai dan kode constraint-nya.
  let cur: unknown = e;
  for (let i = 0; i < 5 && cur instanceof Error; i++) {
    if (
      cur.message.includes("UNIQUE constraint failed") ||
      cur.message.includes("SQLITE_CONSTRAINT_UNIQUE") ||
      cur.message.includes("SQLITE_CONSTRAINT_PRIMARYKEY")
    ) {
      return true;
    }
    cur = cur.cause;
  }
  return false;
}

async function checkRateLimit(
  db: Db,
  key: string,
  maxAttempts: number,
  windowMs: number,
): Promise<void> {
  const rows = await db
    .select()
    .from(schema.authAttempts)
    .where(eq(schema.authAttempts.key, key));
  const row = rows[0];
  if (!row) return;
  if (row.windowStart.getTime() + windowMs <= Date.now()) return;
  if (row.attempts >= maxAttempts) {
    throw new Error("Terlalu banyak percobaan. Coba lagi nanti.");
  }
}

// Mencatat satu percobaan untuk kunci rate limit. Jendela yang sudah
// kedaluwarsa direset; balapan insert (dua percobaan bersamaan) ditangani
// lewat constraint unik pada kunci. Kegagalan pencatatan TIDAK PERNAH
// menggagalkan tindakan utamanya (login/daftar/unggah): error apa pun di
// sini ditelan agar pesan error tindakan utama yang sampai ke pengguna.
async function recordAttempt(
  db: Db,
  key: string,
  windowMs: number,
): Promise<void> {
  try {
    await recordAttemptInner(db, key, windowMs);
  } catch {
    // Sengaja ditelan — lihat komentar di atas.
  }
}

async function recordAttemptInner(
  db: Db,
  key: string,
  windowMs: number,
): Promise<void> {
  const now = new Date();
  try {
    await db.insert(schema.authAttempts).values({
      key,
      attempts: 1,
      windowStart: now,
      updatedAt: now,
    });
    return;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
  }
  const rows = await db
    .select()
    .from(schema.authAttempts)
    .where(eq(schema.authAttempts.key, key));
  const row = rows[0];
  if (!row) return;
  if (row.windowStart.getTime() + windowMs <= now.getTime()) {
    await db
      .update(schema.authAttempts)
      .set({ attempts: 1, windowStart: now, updatedAt: now })
      .where(eq(schema.authAttempts.key, key));
  } else {
    await db
      .update(schema.authAttempts)
      .set({ attempts: row.attempts + 1, updatedAt: now })
      .where(eq(schema.authAttempts.key, key));
  }
}

async function clearRateLimit(db: Db, key: string): Promise<void> {
  await db.delete(schema.authAttempts).where(eq(schema.authAttempts.key, key));
}

async function addRole(db: Db, userId: number, role: Role): Promise<void> {
  const existing = await db
    .select()
    .from(schema.userRoles)
    .where(
      and(eq(schema.userRoles.userId, userId), eq(schema.userRoles.role, role)),
    );
  if (existing.length === 0) {
    // Balapan cek-lalu-tulis: constraint unik user_roles (migrasi 0013)
    // membuat insert kedua gagal — abaikan, peran sudah ada.
    try {
      await db.insert(schema.userRoles).values({ userId, role });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
}

// ------------------------------------------------------------ pengaturan

const SETTING_DEFAULTS: Record<string, number> = {
  harga_highlight_7: 25000,
  harga_highlight_30: 75000,
  harga_premium_30: 150000,
  harga_homepage_kos_7: 100000,
  harga_boost_7: 10000,
  harga_boost_30: 25000,
  harga_homepage_barang: 50000,
  harga_paket_10_boost: 150000,
  bagi_hasil_persen: 10,
  batas_listing_gratis: 5,
  batas_posting_barang_gratis: 10,
  harga_slot_barang: 5000,
  maks_foto_kos: 10,
  maks_foto_barang: 8,
};

async function getSettings(db: Db): Promise<Record<string, number>> {
  const rows = await db.select().from(schema.settings);
  const out: Record<string, number> = { ...SETTING_DEFAULTS };
  for (const row of rows) {
    // Hanya kunci yang dikenal yang diteruskan: baris lama dari skema
    // terdahulu (mis. bagi_hasil_agen_persen, dihapus di PRD v1.2) tidak
    // boleh bocor ke respons bootstrap.
    if (!(row.key in SETTING_DEFAULTS)) continue;
    const n = Number(row.value);
    if (Number.isFinite(n)) out[row.key] = n;
  }
  return out;
}

// ------------------------------------------------- logo aplikasi & QRIS resmi
// Logo aplikasi dan gambar QRIS resmi pembayaran disimpan sebagai baris
// STRING di tabel settings (kunci di luar SETTING_DEFAULTS yang khusus
// angka, jadi tidak bocor ke `settings` numerik bootstrap). Nilai kosong
// ("") berarti belum diatur: logo tidak tampil, dan halaman pembayaran
// berjalan manual seperti sebelumnya (transfer + bukti + verifikasi
// Superadmin). Kunci blob menunjuk berkas hasil aksi uploadImage.

const BRANDING_KEYS = {
  logo: "logo_blob_key",
  qris: "qris_blob_key",
  qrisName: "qris_nama_pemilik",
} as const;

type Branding = {
  logoBlobKey: string;
  qrisBlobKey: string;
  qrisAccountName: string;
};

async function getBranding(db: Db): Promise<Branding> {
  const rows = await db
    .select()
    .from(schema.settings)
    .where(
      inArray(schema.settings.key, [
        BRANDING_KEYS.logo,
        BRANDING_KEYS.qris,
        BRANDING_KEYS.qrisName,
      ]),
    );
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    logoBlobKey: map.get(BRANDING_KEYS.logo) ?? "",
    qrisBlobKey: map.get(BRANDING_KEYS.qris) ?? "",
    qrisAccountName: map.get(BRANDING_KEYS.qrisName) ?? "",
  };
}

async function setSettingString(db: Db, key: string, value: string): Promise<void> {
  const existing = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, key));
  if (existing.length > 0) {
    await db
      .update(schema.settings)
      .set({ value })
      .where(eq(schema.settings.key, key));
  } else {
    await db.insert(schema.settings).values({ key, value });
  }
}

// ------------------------------------------------------------ utilitas

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Harga bulanan efektif untuk filter (PRD Bab 17 No. 15 — usulan konversi:
// harian × 30, tahunan ÷ 12, ditandai sebagai konversi di klien).
function effectiveMonthly(p: {
  monthlyPrice: number | null;
  dailyPrice: number | null;
  yearlyPrice: number | null;
}): { value: number | null; converted: boolean } {
  if (p.monthlyPrice != null) return { value: p.monthlyPrice, converted: false };
  if (p.dailyPrice != null) return { value: p.dailyPrice * 30, converted: true };
  if (p.yearlyPrice != null)
    return { value: Math.round(p.yearlyPrice / 12), converted: true };
  return { value: null, converted: false };
}

async function notify(
  db: Db,
  userId: number,
  title: string,
  body: string,
  kind = "info",
): Promise<void> {
  await db.insert(schema.notifications).values({ userId, title, body, kind });
}

async function audit(
  db: Db,
  actorId: number | null,
  action: string,
  detail: string,
): Promise<void> {
  await db.insert(schema.auditLogs).values({ actorId, action, detail });
}

// Akun tim platform untuk kos Pro (dikelola admin): akun superadmin aktif
// pertama menjadi lawan bicara chat "Tim adakamar".
async function platformTeamUserId(db: Db): Promise<number | null> {
  const roleRows = await db
    .select()
    .from(schema.userRoles)
    .where(eq(schema.userRoles.role, "superadmin"));
  const ids = roleRows.map((r) => r.userId).sort((a, b) => a - b);
  for (const id of ids) {
    const userRows = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, id));
    if (userRows[0] && userRows[0].status === "aktif") return id;
  }
  return null;
}

// Notifikasi ke semua akun superadmin (tugas keuangan kini di Superadmin:
// verifikasi pembayaran, bagi hasil, laporan pendapatan).
async function notifySuperadmins(
  db: Db,
  title: string,
  body: string,
  kind = "info",
): Promise<void> {
  const roleRows = await db
    .select()
    .from(schema.userRoles)
    .where(eq(schema.userRoles.role, "superadmin"));
  for (const r of roleRows) {
    await notify(db, r.userId, title, body, kind);
  }
}

// Notifikasi ke semua staf pengelola platform (admin + superadmin) —
// dipakai untuk pesanan jasa, karena sejak PRD v1.3 laundry & cleaning
// dikelola langsung oleh Admin/Superadmin, bukan mitra pihak ketiga.
async function notifyStaff(
  db: Db,
  title: string,
  body: string,
  kind = "info",
): Promise<void> {
  const roleRows = await db
    .select()
    .from(schema.userRoles)
    .where(inArray(schema.userRoles.role, ["admin", "superadmin"]));
  const seen = new Set<number>();
  for (const r of roleRows) {
    if (seen.has(r.userId)) continue;
    seen.add(r.userId);
    await notify(db, r.userId, title, body, kind);
  }
}

// Mengenali format gambar dari magic bytes isi file, bukan dari string
// mimeType yang dikirim klien (mudah dipalsukan).
function detectImageType(bytes: Uint8Array): "jpeg" | "png" | "webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return "webp";
  }
  return null;
}

async function photoUrls(
  ctx: Ctx,
  keys: string[],
): Promise<(string | null)[]> {
  return Promise.all(
    keys.map(async (k) => {
      try {
        return await ctx.blobs.getUrl(k);
      } catch {
        return null;
      }
    }),
  );
}

// Promosi aktif untuk satu target: peta kind -> tanggal berakhir.
async function activePromotions(
  db: Db,
  targetType: "kos" | "barang" | "jasa",
  targetId: number,
): Promise<Record<string, string>> {
  const many = await activePromotionsMany(db, targetType, [targetId]);
  return many.get(targetId) ?? {};
}

// Versi batch: satu query untuk banyak target sekaligus, dipakai
// propertyCards agar 60 properti tidak lagi menimbulkan ~60 query promosi.
async function activePromotionsMany(
  db: Db,
  targetType: "kos" | "barang" | "jasa",
  targetIds: number[],
): Promise<Map<number, Record<string, string>>> {
  const out = new Map<number, Record<string, string>>();
  if (targetIds.length === 0) return out;
  const now = new Date();
  const rows = await db
    .select()
    .from(schema.promotions)
    .where(
      and(
        eq(schema.promotions.targetType, targetType),
        inArray(schema.promotions.targetId, targetIds),
      ),
    );
  for (const r of rows) {
    if (r.endsAt.getTime() <= now.getTime()) continue;
    let perTarget = out.get(r.targetId);
    if (!perTarget) {
      perTarget = {};
      out.set(r.targetId, perTarget);
    }
    const prev = perTarget[r.kind];
    if (!prev || new Date(prev).getTime() < r.endsAt.getTime()) {
      perTarget[r.kind] = r.endsAt.toISOString();
    }
  }
  return out;
}

async function cityDistrictNames(
  db: Db,
): Promise<{ cities: Map<number, string>; districts: Map<number, string> }> {
  const [cityRows, districtRows] = await Promise.all([
    db.select().from(schema.cities),
    db.select().from(schema.districts),
  ]);
  return {
    cities: new Map(cityRows.map((c) => [c.id, c.name])),
    districts: new Map(districtRows.map((d) => [d.id, d.name])),
  };
}

const sessionUserShape = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  status: z.string(),
  verified: z.boolean(),
  roles: z.array(z.string()),
  ownerTier: z.string().nullable(),
  whatsapp: z.string(),
  bio: z.string(),
  shopName: z.string(),
});

const tokenArg = z.string().max(200).optional();

const authActions = {
  // ---------------------------------------------------------- bootstrap
  bootstrap: defineAction({
    description:
      "Memuat data awal aplikasi: status penyiapan superadmin, pengguna sesi saat ini, data master (kota, kecamatan, kata kunci tempat, kategori barang), pengaturan harga, dan jumlah notifikasi belum dibaca.",
    request: z.object({ sessionToken: tokenArg }),
    response: z.object({
      needsSetup: z.boolean(),
      me: sessionUserShape.nullable(),
      cities: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          // Kode Kemendagri 4 digit (2 digit pertama = provinsi); null untuk
          // kota manual panel Admin yang belum berkode. Dipakai Beranda
          // untuk mengurutkan chip kota terdekat (satu provinsi) saat
          // lokasi pengguna aktif.
          code: z.string().nullable(),
          districts: z.array(z.object({ id: z.number(), name: z.string() })),
        }),
      ),
      keywords: z.array(
        z.object({ id: z.number(), keyword: z.string(), cityId: z.number().nullable() }),
      ),
      itemCategories: z.array(z.object({ id: z.number(), name: z.string() })),
      settings: z.record(z.string(), z.number()),
      // Logo aplikasi + QRIS resmi (diatur Superadmin): URL null bila
      // belum diunggah; nama pemilik rekening kosong bila belum diisi.
      branding: z.object({
        logoUrl: z.string().nullable(),
        qrisUrl: z.string().nullable(),
        qrisAccountName: z.string(),
      }),
      unreadNotifications: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const superRows = await db
        .select()
        .from(schema.userRoles)
        .where(eq(schema.userRoles.role, "superadmin"));
      const me = await resolveSessionUser(db, args.sessionToken);
      // Seed satu kali: baris harga_slot_barang harus benar-benar ada di
      // tabel settings (bukan hanya tertutup default kode Rp5.000) agar
      // database konsisten. Ditulis lewat jalur yang sama seperti aksi
      // updateSettings (upsert + catatan audit log) saat Superadmin yang
      // masuk membuka aplikasi dan barisnya belum ada.
      if (me?.roles.includes("superadmin")) {
        const slotRows = await db
          .select()
          .from(schema.settings)
          .where(eq(schema.settings.key, "harga_slot_barang"));
        if (slotRows.length === 0) {
          await db.insert(schema.settings).values({
            key: "harga_slot_barang",
            value: String(SETTING_DEFAULTS["harga_slot_barang"]),
          });
          await audit(
            db,
            me.id,
            "pengaturan_ubah",
            `harga_slot_barang=${SETTING_DEFAULTS["harga_slot_barang"]} (ditanam otomatis: baris pengaturan belum ada di database)`,
          );
        }
      }
      const [cityRows, districtRows, keywordRows, categoryRows, settings, branding] =
        await Promise.all([
          db.select().from(schema.cities).orderBy(asc(schema.cities.name)),
          db.select().from(schema.districts).orderBy(asc(schema.districts.name)),
          db.select().from(schema.placeKeywords).orderBy(asc(schema.placeKeywords.keyword)),
          db.select().from(schema.itemCategories).orderBy(asc(schema.itemCategories.sortOrder)),
          getSettings(db),
          getBranding(db),
        ]);
      const [logoUrls, qrisUrls] = await Promise.all([
        branding.logoBlobKey ? photoUrls(ctx, [branding.logoBlobKey]) : Promise.resolve([] as (string | null)[]),
        branding.qrisBlobKey ? photoUrls(ctx, [branding.qrisBlobKey]) : Promise.resolve([] as (string | null)[]),
      ]);
      let unread = 0;
      if (me) {
        const rows = await db
          .select()
          .from(schema.notifications)
          .where(eq(schema.notifications.userId, me.id));
        unread = rows.filter((n) => n.readAt == null).length;
      }
      return {
        needsSetup: superRows.length === 0,
        me: me
          ? { ...me, roles: [...me.roles], ownerTier: me.ownerTier }
          : null,
        cities: cityRows.map((c) => ({
          id: c.id,
          name: c.name,
          code: c.code,
          districts: districtRows
            .filter((d) => d.cityId === c.id)
            .map((d) => ({ id: d.id, name: d.name })),
        })),
        keywords: keywordRows.map((k) => ({
          id: k.id,
          keyword: k.keyword,
          cityId: k.cityId,
        })),
        itemCategories: categoryRows.map((c) => ({ id: c.id, name: c.name })),
        settings,
        branding: {
          logoUrl: logoUrls[0] ?? null,
          qrisUrl: qrisUrls[0] ?? null,
          qrisAccountName: branding.qrisAccountName,
        },
        unreadNotifications: unread,
      };
    },
  }),

  setupSuperadmin: defineAction({
    privileged: [privileged.hashPasswordArgon2],
    description:
      "Membuat akun superadmin pertama saat aplikasi pertama kali dibuka (hanya berhasil bila belum ada superadmin).",
    request: z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().trim().email().max(120),
      phone: z.string().trim().max(25).default(""),
      password: z.string().min(8).max(100),
    }),
    response: z.object({ token: z.string(), me: sessionUserShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // Batasi percobaan penyiapan agar tidak bisa di-spam.
      await checkRateLimit(db, "setup-superadmin", LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);
      await recordAttempt(db, "setup-superadmin", LOGIN_WINDOW_MS);
      const existing = await db
        .select()
        .from(schema.userRoles)
        .where(eq(schema.userRoles.role, "superadmin"));
      if (existing.length > 0) {
        throw new Error("Akun superadmin sudah ada. Silakan masuk.");
      }
      const emailTaken = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, args.email.toLowerCase()));
      if (emailTaken.length > 0) throw new Error("Email sudah terdaftar.");
      const inserted = await db
        .insert(schema.users)
        .values({
          name: args.name,
          email: args.email.toLowerCase(),
          phone: args.phone,
          passwordHash: await hashPassword(ctx, args.password),
        })
        .returning({ id: schema.users.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal membuat akun.");
      await db.insert(schema.userProfiles).values({ userId: row.id });
      try {
        // Tanpa transaksi, dua penyiapan bersamaan bisa lolos cek di atas;
        // constraint unik user_roles (migrasi 0013) membuat insert kedua
        // gagal — bersihkan akun yang baru dibuat lalu laporkan.
        await db.insert(schema.userRoles).values([
          { userId: row.id, role: "member" as const },
          { userId: row.id, role: "superadmin" as const },
        ]);
      } catch (e) {
        await db
          .delete(schema.userProfiles)
          .where(eq(schema.userProfiles.userId, row.id));
        await db.delete(schema.users).where(eq(schema.users.id, row.id));
        if (isUniqueViolation(e)) {
          throw new Error("Akun superadmin sudah ada. Silakan masuk.");
        }
        throw e;
      }
      await clearRateLimit(db, "setup-superadmin");
      await audit(db, row.id, "setup_superadmin", args.email);
      const token = await createSession(db, row.id);
      const userRows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, row.id));
      const me = await toSessionUser(db, userRows[0]!);
      return { token, me: { ...me, roles: [...me.roles] } };
    },
  }),

  register: defineAction({
    privileged: [privileged.hashPasswordArgon2],
    description:
      "Mendaftarkan akun Member baru dengan nama, email, nomor HP, dan kata sandi; mengembalikan token sesi.",
    request: z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().trim().email().max(120),
      phone: z.string().trim().min(6).max(25),
      password: z.string().min(8).max(100),
    }),
    response: z.object({ token: z.string(), me: sessionUserShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const email = args.email.toLowerCase();
      const rateKey = `register:${email}`;
      await checkRateLimit(db, rateKey, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);
      await recordAttempt(db, rateKey, LOGIN_WINDOW_MS);
      const taken = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, email));
      if (taken.length > 0) {
        throw new Error("Email sudah terdaftar. Silakan masuk.");
      }
      const inserted = await db
        .insert(schema.users)
        .values({
          name: args.name,
          email,
          phone: args.phone,
          passwordHash: await hashPassword(ctx, args.password),
        })
        .returning({ id: schema.users.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal mendaftar.");
      await db.insert(schema.userProfiles).values({
        userId: row.id,
        whatsapp: args.phone,
      });
      await db.insert(schema.userRoles).values({
        userId: row.id,
        role: "member" as const,
      });
      await clearRateLimit(db, rateKey);
      const token = await createSession(db, row.id);
      const userRows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, row.id));
      const me = await toSessionUser(db, userRows[0]!);
      ctx.invalidateQueries();
      return { token, me: { ...me, roles: [...me.roles] } };
    },
  }),

  login: defineAction({
    privileged: [privileged.hashPasswordArgon2, privileged.verifyPasswordArgon2],
    description:
      "Masuk dengan email dan kata sandi; mengembalikan token sesi dan profil pengguna beserta semua perannya.",
    request: z.object({
      email: z.string().trim().email().max(120),
      password: z.string().min(1).max(100),
    }),
    response: z.object({ token: z.string(), me: sessionUserShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const email = args.email.toLowerCase();
      const rateKey = `login:${email}`;
      await checkRateLimit(db, rateKey, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, email));
      const user = rows[0];
      if (!user || !(await passwordMatches(ctx, user.passwordHash, args.password))) {
        await recordAttempt(db, rateKey, LOGIN_WINDOW_MS);
        throw new Error("Email atau kata sandi salah.");
      }
      if (user.status !== "aktif") {
        throw new Error("Akun ini sedang nonaktif. Hubungi admin adakamar.id.");
      }
      // Migrasi transparan: hash lama (SHA-256/plaintext) yang barusan
      // terbukti cocok langsung disimpan ulang sebagai Argon2id.
      await upgradeLegacyHash(ctx, db, user.id, user.passwordHash, args.password);
      await clearRateLimit(db, rateKey);
      const token = await createSession(db, user.id);
      const me = await toSessionUser(db, user);
      return { token, me: { ...me, roles: [...me.roles] } };
    },
  }),

  logout: defineAction({
    description: "Mengakhiri sesi masuk saat ini.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.token, args.sessionToken));
      return { ok: true };
    },
  }),

  updateProfile: defineAction({
    description:
      "Memperbarui profil pengguna yang masuk: nama, nomor HP, nomor WhatsApp, bio, dan nama toko penjual.",
    request: z.object({
      sessionToken: z.string().max(200),
      name: z.string().trim().min(2).max(80),
      phone: z.string().trim().max(25),
      whatsapp: z.string().trim().max(25),
      bio: z.string().trim().max(500).default(""),
      shopName: z.string().trim().max(80).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      await db
        .update(schema.users)
        .set({ name: args.name, phone: args.phone })
        .where(eq(schema.users.id, me.id));
      await db
        .update(schema.userProfiles)
        .set({
          whatsapp: args.whatsapp,
          bio: args.bio,
          shopName: args.shopName,
        })
        .where(eq(schema.userProfiles.userId, me.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  changePassword: defineAction({
    privileged: [privileged.hashPasswordArgon2, privileged.verifyPasswordArgon2],
    description: "Mengganti kata sandi pengguna yang masuk.",
    request: z.object({
      sessionToken: z.string().max(200),
      oldPassword: z.string().min(1).max(100),
      newPassword: z.string().min(8).max(100),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, me.id));
      const user = rows[0];
      if (!user || !(await passwordMatches(ctx, user.passwordHash, args.oldPassword))) {
        throw new Error("Kata sandi lama salah.");
      }
      await db
        .update(schema.users)
        .set({ passwordHash: await hashPassword(ctx, args.newPassword) })
        .where(eq(schema.users.id, me.id));
      // Sesi lain milik pengguna dicabut: sesi yang dicuri tetap hidup
      // bila hanya kata sandi yang diganti. Sesi saat ini dipertahankan.
      await db
        .delete(schema.sessions)
        .where(
          and(
            eq(schema.sessions.userId, me.id),
            ne(schema.sessions.token, args.sessionToken),
          ),
        );
      return { ok: true };
    },
  }),

  uploadImage: defineAction({
    description:
      "Mengunggah satu foto (JPEG/PNG/WebP, base64) ke penyimpanan aplikasi dan mengembalikan kunci blob-nya untuk dipakai pada listing, bukti pembayaran, atau dokumen verifikasi.",
    request: z.object({
      sessionToken: z.string().max(200),
      dataBase64: z.string().min(10).max(9_000_000),
      mimeType: z.string().max(60),
    }),
    response: z.object({ blobKey: z.string(), url: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      // Kuota: maks. 20 unggahan per pengguna per hari.
      const uploadKey = `upload:${me.id}`;
      await checkRateLimit(db, uploadKey, UPLOAD_MAX_PER_DAY, UPLOAD_WINDOW_MS);
      await recordAttempt(db, uploadKey, UPLOAD_WINDOW_MS);
      const bytes = Uint8Array.from(atob(args.dataBase64), (c) =>
        c.charCodeAt(0),
      );
      // Batas ukuran isi file: 6,75 MB (9.000.000 karakter base64).
      if (bytes.length === 0 || bytes.length > 6_750_000) {
        throw new Error("Ukuran foto maksimal 6,75 MB.");
      }
      // Jangan percaya string mimeType dari klien: kenali format dari
      // magic bytes isi file.
      const detected = detectImageType(bytes);
      if (!detected) {
        throw new Error("Format foto harus JPEG, PNG, atau WebP.");
      }
      const ext = detected === "png" ? "png" : detected === "webp" ? "webp" : "jpg";
      const mimeType =
        detected === "png"
          ? "image/png"
          : detected === "webp"
            ? "image/webp"
            : "image/jpeg";
      const key = `uploads/${me.id}/${crypto.randomUUID()}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: mimeType });
      let url: string | null = null;
      try {
        url = await ctx.blobs.getUrl(key);
      } catch {
        url = null;
      }
      return { blobKey: key, url };
    },
  }),
};

// ------------------------------------------------------------ katalog

const nearbyPlaceShape = z.object({
  category: z.string(),
  name: z.string(),
  distanceMeters: z.number(),
});

const propertyCardShape = z.object({
  id: z.number(),
  title: z.string(),
  slug: z.string(),
  propertyType: z.string(),
  genderType: z.string(),
  tier: z.string(),
  cityName: z.string().nullable(),
  districtName: z.string().nullable(),
  monthlyPrice: z.number().nullable(),
  dailyPrice: z.number().nullable(),
  yearlyPrice: z.number().nullable(),
  effectiveMonthly: z.number().nullable(),
  priceConverted: z.boolean(),
  availableRooms: z.number(),
  totalRooms: z.number(),
  photoUrl: z.string().nullable(),
  promotions: z.record(z.string(), z.string()),
  ownerVerified: z.boolean(),
  distanceKm: z.number().nullable(),
  views: z.number(),
});

type PropertyRow = typeof schema.properties.$inferSelect;

async function propertyCards(
  ctx: Ctx,
  db: Db,
  rows: PropertyRow[],
  userLat?: number | null,
  userLng?: number | null,
): Promise<z.infer<typeof propertyCardShape>[]> {
  const names = await cityDistrictNames(db);
  const ownerIds = [...new Set(rows.map((r) => r.ownerId))];
  const owners =
    ownerIds.length > 0
      ? await db
          .select()
          .from(schema.users)
          .where(inArray(schema.users.id, ownerIds))
      : [];
  const ownerMap = new Map(owners.map((o) => [o.id, o]));
  // Batch: satu query foto pertama untuk semua properti dan satu query
  // promosi untuk semua properti — sebelumnya ~2 query per properti
  // (homeFeed 60 properti ≈ 120 query).
  const propertyIds = rows.map((r) => r.id);
  const [allPhotos, promosByProperty] = await Promise.all([
    propertyIds.length > 0
      ? db
          .select()
          .from(schema.propertyPhotos)
          .where(inArray(schema.propertyPhotos.propertyId, propertyIds))
          .orderBy(
            asc(schema.propertyPhotos.sortOrder),
            asc(schema.propertyPhotos.id),
          )
      : Promise.resolve([]),
    activePromotionsMany(db, "kos", propertyIds),
  ]);
  const firstPhotoKey = new Map<number, string>();
  for (const ph of allPhotos) {
    if (!firstPhotoKey.has(ph.propertyId)) {
      firstPhotoKey.set(ph.propertyId, ph.blobKey);
    }
  }
  const firstKeys = [...firstPhotoKey.values()];
  const firstUrls = await photoUrls(ctx, firstKeys);
  const urlByKey = new Map(firstKeys.map((k, i) => [k, firstUrls[i] ?? null]));
  const cards: z.infer<typeof propertyCardShape>[] = [];
  for (const p of rows) {
    const firstKey = firstPhotoKey.get(p.id);
    const promos = promosByProperty.get(p.id) ?? {};
    const eff = effectiveMonthly(p);
    cards.push({
      id: p.id,
      title: p.title,
      slug: p.slug,
      propertyType: p.propertyType,
      genderType: p.genderType,
      tier: p.tier,
      cityName: p.cityId != null ? (names.cities.get(p.cityId) ?? null) : null,
      districtName:
        p.districtId != null ? (names.districts.get(p.districtId) ?? null) : null,
      monthlyPrice: p.monthlyPrice,
      dailyPrice: p.dailyPrice,
      yearlyPrice: p.yearlyPrice,
      effectiveMonthly: eff.value,
      priceConverted: eff.converted,
      availableRooms: p.availableRooms,
      totalRooms: p.totalRooms,
      photoUrl: firstKey ? (urlByKey.get(firstKey) ?? null) : null,
      promotions: promos,
      ownerVerified: ownerMap.get(p.ownerId)?.verified ?? false,
      distanceKm:
        userLat != null && userLng != null && p.latitude != null && p.longitude != null
          ? Math.round(haversineKm(userLat, userLng, p.latitude, p.longitude) * 10) / 10
          : null,
      views: p.views,
    });
  }
  return cards;
}

function promoScore(promos: Record<string, string>): number {
  let s = 0;
  if (promos["homepage"]) s += 4;
  if (promos["premium"]) s += 3;
  if (promos["highlight"]) s += 2;
  return s;
}

const catalogActions = {
  homeFeed: defineAction({
    description:
      "Memuat Beranda: kos unggulan/rekomendasi, kos terbaru, barang terbaru, dan layanan jasa pilihan.",
    request: z.object({
      userLat: z.number().min(-90).max(90).optional(),
      userLng: z.number().min(-180).max(180).optional(),
    }),
    response: z.object({
      featuredKos: z.array(propertyCardShape),
      newestKos: z.array(propertyCardShape),
      newestItems: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          price: z.number(),
          condition: z.string(),
          cityName: z.string().nullable(),
          photoUrl: z.string().nullable(),
          promoted: z.boolean(),
        }),
      ),
      providers: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          kind: z.string(),
          cityName: z.string().nullable(),
          photoUrl: z.string().nullable(),
          rating: z.number().nullable(),
          reviewCount: z.number(),
          startingPrice: z.number().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const active = await db
        .select()
        .from(schema.properties)
        .where(eq(schema.properties.status, "aktif"))
        .orderBy(desc(schema.properties.views))
        .limit(60);
      const cards = await propertyCards(ctx, db, active, args.userLat, args.userLng);
      // Bila koordinat pengguna ada (tombol "Gunakan lokasi saya untuk kos
      // terdekat"), bagian unggulan diurutkan murni dari jarak terdekat —
      // sesuai janji tombolnya; tanpa koordinat, urutan rekomendasi biasa.
      const hasCoords = args.userLat != null && args.userLng != null;
      const featured = [...cards]
        .sort((a, b) =>
          hasCoords
            ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) ||
              promoScore(b.promotions) - promoScore(a.promotions) ||
              b.views - a.views
            : promoScore(b.promotions) - promoScore(a.promotions) ||
              (b.tier === "pro" ? 1 : 0) - (a.tier === "pro" ? 1 : 0) ||
              b.views - a.views,
        )
        .slice(0, 10);
      const newest = [...cards]
        .sort((a, b) => b.id - a.id)
        .slice(0, 10);
      const itemRows = await db
        .select()
        .from(schema.items)
        .where(eq(schema.items.status, "aktif"))
        .orderBy(desc(schema.items.id))
        .limit(10);
      const names = await cityDistrictNames(db);
      // Batch: satu query foto pertama + satu query promosi untuk semua
      // barang — pola yang sama seperti propertyCards (sebelumnya ~2 query
      // per barang).
      const itemIds = itemRows.map((it) => it.id);
      const [allItemPhotos, itemPromos] = await Promise.all([
        itemIds.length > 0
          ? db
              .select()
              .from(schema.itemPhotos)
              .where(inArray(schema.itemPhotos.itemId, itemIds))
              .orderBy(asc(schema.itemPhotos.sortOrder), asc(schema.itemPhotos.id))
          : Promise.resolve([]),
        activePromotionsMany(db, "barang", itemIds),
      ]);
      const firstItemPhotoKey = new Map<number, string>();
      for (const ph of allItemPhotos) {
        if (!firstItemPhotoKey.has(ph.itemId)) firstItemPhotoKey.set(ph.itemId, ph.blobKey);
      }
      const itemFirstKeys = [...firstItemPhotoKey.values()];
      const itemFirstUrls = await photoUrls(ctx, itemFirstKeys);
      const itemUrlByKey = new Map(itemFirstKeys.map((k, i) => [k, itemFirstUrls[i] ?? null]));
      const newestItems = itemRows.map((it) => {
        const firstKey = firstItemPhotoKey.get(it.id);
        const promos = itemPromos.get(it.id) ?? {};
        return {
          id: it.id,
          title: it.title,
          price: it.price,
          condition: it.condition,
          cityName: it.cityId != null ? (names.cities.get(it.cityId) ?? null) : null,
          photoUrl: firstKey ? (itemUrlByKey.get(firstKey) ?? null) : null,
          promoted: Object.keys(promos).length > 0,
        };
      });
      const providerRows = await db
        .select()
        .from(schema.serviceProviders)
        .where(eq(schema.serviceProviders.status, "aktif"))
        .orderBy(desc(schema.serviceProviders.id))
        .limit(10);
      // Batch: satu query foto + satu query review + satu query layanan
      // untuk semua penyedia — sebelumnya ~3 query per penyedia.
      const providerIds = providerRows.map((pv) => pv.id);
      const [allProviderPhotos, allReviews, allServices] = await Promise.all([
        providerIds.length > 0
          ? db
              .select()
              .from(schema.providerPhotos)
              .where(inArray(schema.providerPhotos.providerId, providerIds))
              .orderBy(asc(schema.providerPhotos.sortOrder), asc(schema.providerPhotos.id))
          : Promise.resolve([]),
        providerIds.length > 0
          ? db.select().from(schema.reviews).where(inArray(schema.reviews.providerId, providerIds))
          : Promise.resolve([]),
        providerIds.length > 0
          ? db
              .select()
              .from(schema.services)
              .where(
                and(
                  inArray(schema.services.providerId, providerIds),
                  eq(schema.services.active, true),
                ),
              )
          : Promise.resolve([]),
      ]);
      const firstProviderPhotoKey = new Map<number, string>();
      for (const ph of allProviderPhotos) {
        if (!firstProviderPhotoKey.has(ph.providerId)) {
          firstProviderPhotoKey.set(ph.providerId, ph.blobKey);
        }
      }
      const providerFirstKeys = [...firstProviderPhotoKey.values()];
      const providerFirstUrls = await photoUrls(ctx, providerFirstKeys);
      const providerUrlByKey = new Map(providerFirstKeys.map((k, i) => [k, providerFirstUrls[i] ?? null]));
      const reviewAgg = new Map<number, { sum: number; count: number }>();
      for (const r of allReviews) {
        const acc = reviewAgg.get(r.providerId) ?? { sum: 0, count: 0 };
        acc.sum += r.rating;
        acc.count += 1;
        reviewAgg.set(r.providerId, acc);
      }
      const minPriceByProvider = new Map<number, number>();
      for (const s of allServices) {
        const prev = minPriceByProvider.get(s.providerId);
        if (prev == null || s.price < prev) minPriceByProvider.set(s.providerId, s.price);
      }
      const providers = providerRows.map((pv) => {
        const firstKey = firstProviderPhotoKey.get(pv.id);
        const agg = reviewAgg.get(pv.id);
        const minPrice = minPriceByProvider.get(pv.id);
        return {
          id: pv.id,
          name: pv.name,
          kind: pv.kind,
          cityName: pv.cityId != null ? (names.cities.get(pv.cityId) ?? null) : null,
          photoUrl: firstKey ? (providerUrlByKey.get(firstKey) ?? null) : null,
          rating:
            agg && agg.count > 0
              ? Math.round((agg.sum / agg.count) * 10) / 10
              : null,
          reviewCount: agg?.count ?? 0,
          startingPrice: minPrice ?? null,
        };
      });
      return { featuredKos: featured, newestKos: newest, newestItems, providers };
    },
  }),

  searchProperties: defineAction({
    description:
      "Mencari kos aktif dengan kata kunci (judul/kota/kecamatan/kampus), filter harga, tipe penghuni, kamar mandi, fasilitas, periode sewa, dan urutan (rekomendasi/harga/jarak).",
    request: z.object({
      query: z.string().trim().max(120).default(""),
      cityId: z.number().int().positive().optional(),
      minPrice: z.number().int().min(0).optional(),
      maxPrice: z.number().int().min(0).optional(),
      genderType: z.enum(["putra", "putri", "campur"]).optional(),
      bathroom: z.enum(["dalam", "luar"]).optional(),
      facilities: z.array(z.string().max(40)).max(12).default([]),
      period: z.enum(["bulanan", "tahunan", "harian"]).optional(),
      userLat: z.number().min(-90).max(90).optional(),
      userLng: z.number().min(-180).max(180).optional(),
      sort: z
        .enum(["rekomendasi", "termurah", "termahal", "terdekat", "terbaru"])
        .default("rekomendasi"),
      limit: z.number().int().positive().max(100).default(50),
    }),
    response: z.object({ properties: z.array(propertyCardShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const names = await cityDistrictNames(db);
      let rows = await db
        .select()
        .from(schema.properties)
        .where(eq(schema.properties.status, "aktif"));
      // kata kunci tempat -> kota
      let keywordCityId: number | null = null;
      if (args.query) {
        const kws = await db.select().from(schema.placeKeywords);
        const hit = kws.find(
          (k) => k.keyword.toLowerCase() === args.query.toLowerCase(),
        );
        if (hit?.cityId != null) keywordCityId = hit.cityId;
      }
      const q = args.query.toLowerCase();
      rows = rows.filter((p) => {
        if (args.cityId != null && p.cityId !== args.cityId) return false;
        if (keywordCityId != null && p.cityId !== keywordCityId) return false;
        if (args.genderType && p.genderType !== args.genderType) return false;
        if (args.period === "bulanan" && p.monthlyPrice == null && p.dailyPrice == null && p.yearlyPrice == null) return false;
        if (args.period === "tahunan" && p.yearlyPrice == null) return false;
        if (args.period === "harian" && p.dailyPrice == null) return false;
        const eff = effectiveMonthly(p);
        if (args.minPrice != null && (eff.value == null || eff.value < args.minPrice)) return false;
        if (args.maxPrice != null && (eff.value == null || eff.value > args.maxPrice)) return false;
        if (q) {
          const hay = [
            p.title,
            p.description,
            names.cities.get(p.cityId ?? -1) ?? "",
            names.districts.get(p.districtId ?? -1) ?? "",
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q) && keywordCityId == null) return false;
        }
        return true;
      });
      // filter fasilitas & kamar mandi: kos harus memiliki SEMUA yang dipilih
      const wanted = [...args.facilities];
      if (args.bathroom === "dalam") wanted.push("Kamar mandi dalam");
      if (args.bathroom === "luar") wanted.push("Kamar mandi luar");
      if (wanted.length > 0) {
        const facRows = await db.select().from(schema.propertyFacilities);
        const byProp = new Map<number, Set<string>>();
        for (const f of facRows) {
          const set = byProp.get(f.propertyId) ?? new Set<string>();
          set.add(f.facility);
          byProp.set(f.propertyId, set);
        }
        rows = rows.filter((p) => {
          const set = byProp.get(p.id) ?? new Set<string>();
          return wanted.every((w) => set.has(w));
        });
      }
      let cards = await propertyCards(ctx, db, rows, args.userLat, args.userLng);
      cards = cards.sort((a, b) => {
        const promoDiff = promoScore(b.promotions) - promoScore(a.promotions);
        const tierDiff = (b.tier === "pro" ? 1 : 0) - (a.tier === "pro" ? 1 : 0);
        switch (args.sort) {
          case "termurah":
            return (a.effectiveMonthly ?? Infinity) - (b.effectiveMonthly ?? Infinity) || promoDiff;
          case "termahal":
            return (b.effectiveMonthly ?? -1) - (a.effectiveMonthly ?? -1) || promoDiff;
          case "terdekat":
            return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || promoDiff;
          case "terbaru":
            return b.id - a.id;
          default:
            return promoDiff || tierDiff || b.views - a.views;
        }
      });
      return { properties: cards.slice(0, args.limit) };
    },
  }),

  getProperty: defineAction({
    description:
      "Memuat detail satu kos: galeri foto, fasilitas, harga semua periode, biaya tambahan, lokasi, dan kontak (WhatsApp pemilik untuk tingkat Biasa; chat tim untuk tingkat Pro). Menambah jumlah kunjungan.",
    request: z.object({
      id: z.number().int().positive(),
      sessionToken: tokenArg,
    }),
    response: z.object({
      property: z.object({
        id: z.number(),
        title: z.string(),
        slug: z.string(),
        propertyType: z.string(),
        genderType: z.string(),
        tier: z.string(),
        status: z.string(),
        address: z.string(),
        cityName: z.string().nullable(),
        districtName: z.string().nullable(),
        latitude: z.number().nullable(),
        longitude: z.number().nullable(),
        monthlyPrice: z.number().nullable(),
        dailyPrice: z.number().nullable(),
        yearlyPrice: z.number().nullable(),
        totalRooms: z.number(),
        availableRooms: z.number(),
        description: z.string(),
        extraFees: z.string(),
        facilities: z.array(z.string()),
        photoUrls: z.array(z.string().nullable()),
        promotions: z.record(z.string(), z.string()),
        views: z.number(),
        ownerId: z.number(),
        ownerName: z.string(),
        ownerVerified: z.boolean(),
        // Sejak kapan akun pemilik terdaftar + jumlah pengajuan sewa
        // pemilik ini yang selesai (diterima/selesai) untuk kartu pemilik.
        ownerSince: z.string(),
        ownerTransactions: z.number(),
        nearbyPlaces: z.array(nearbyPlaceShape),
        recommendations: z.array(propertyCardShape),
        chatTargetUserId: z.number(),
        chatTargetLabel: z.string(),
        whatsapp: z.string().nullable(),
        isMine: z.boolean(),
        createdAt: z.string(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.properties)
        .where(eq(schema.properties.id, args.id));
      const p = rows[0];
      if (!p) throw new Error("Kos tidak ditemukan.");
      const me = await resolveSessionUser(db, args.sessionToken);
      const isMine = me != null && me.id === p.ownerId;
      if (p.status !== "aktif" && p.status !== "penuh" && !isMine && !(me?.roles.includes("admin") || me?.roles.includes("superadmin"))) {
        throw new Error("Kos ini belum tampil untuk publik.");
      }
      if (!isMine) {
        await db
          .update(schema.properties)
          .set({ views: p.views + 1 })
          .where(eq(schema.properties.id, p.id));
      }
      const names = await cityDistrictNames(db);
      const [photoRows, facRows, ownerRows, nearbyRows] = await Promise.all([
        db
          .select()
          .from(schema.propertyPhotos)
          .where(eq(schema.propertyPhotos.propertyId, p.id))
          .orderBy(asc(schema.propertyPhotos.sortOrder)),
        db
          .select()
          .from(schema.propertyFacilities)
          .where(eq(schema.propertyFacilities.propertyId, p.id)),
        db.select().from(schema.users).where(eq(schema.users.id, p.ownerId)),
        db
          .select()
          .from(schema.propertyNearbyPlaces)
          .where(eq(schema.propertyNearbyPlaces.propertyId, p.id))
          .orderBy(asc(schema.propertyNearbyPlaces.sortOrder), asc(schema.propertyNearbyPlaces.id)),
      ]);
      const owner = ownerRows[0];
      // Transaksi berhasil pemilik: pengajuan sewa pada semua listing
      // pemilik ini yang berstatus diterima atau selesai.
      const ownerPropertyRows = await db
        .select({ id: schema.properties.id })
        .from(schema.properties)
        .where(eq(schema.properties.ownerId, p.ownerId));
      const ownerPropertyIds = ownerPropertyRows.map((r) => r.id);
      const ownerBookings =
        ownerPropertyIds.length > 0
          ? await db
              .select({ status: schema.bookings.status })
              .from(schema.bookings)
              .where(inArray(schema.bookings.propertyId, ownerPropertyIds))
          : [];
      const ownerTransactions = ownerBookings.filter(
        (b) => b.status === "diterima" || b.status === "selesai",
      ).length;
      // Rekomendasi "Kamu mungkin menyukainya": kos aktif lain, kota yang
      // sama lebih dulu, lalu yang paling banyak dilihat.
      const otherRows = await db
        .select()
        .from(schema.properties)
        .where(eq(schema.properties.status, "aktif"));
      const recRows = otherRows
        .filter((r) => r.id !== p.id)
        .sort((a, b) => {
          const sameCity =
            (b.cityId != null && b.cityId === p.cityId ? 1 : 0) -
            (a.cityId != null && a.cityId === p.cityId ? 1 : 0);
          return sameCity || b.views - a.views;
        })
        .slice(0, 4);
      const recommendations = await propertyCards(ctx, db, recRows);
      const promos = await activePromotions(db, "kos", p.id);
      // Kos Pro: chat ditangani tim adakamar (akun superadmin) lebih dulu.
      const chatTargetUserId =
        p.tier === "pro" ? ((await platformTeamUserId(db)) ?? p.ownerId) : p.ownerId;
      return {
        property: {
          id: p.id,
          title: p.title,
          slug: p.slug,
          propertyType: p.propertyType,
          genderType: p.genderType,
          tier: p.tier,
          status: p.status,
          address: p.address,
          cityName: p.cityId != null ? (names.cities.get(p.cityId) ?? null) : null,
          districtName: p.districtId != null ? (names.districts.get(p.districtId) ?? null) : null,
          latitude: p.latitude,
          longitude: p.longitude,
          monthlyPrice: p.monthlyPrice,
          dailyPrice: p.dailyPrice,
          yearlyPrice: p.yearlyPrice,
          totalRooms: p.totalRooms,
          availableRooms: p.availableRooms,
          description: p.description,
          extraFees: p.extraFees,
          facilities: facRows.map((f) => f.facility),
          photoUrls: await photoUrls(ctx, photoRows.map((f) => f.blobKey)),
          promotions: promos,
          views: p.views + (isMine ? 0 : 1),
          ownerId: p.ownerId,
          ownerName: owner?.name ?? "Pemilik",
          ownerVerified: owner?.verified ?? false,
          ownerSince: (owner?.createdAt ?? p.createdAt).toISOString(),
          ownerTransactions,
          nearbyPlaces: nearbyRows.map((n) => ({
            category: n.category,
            name: n.name,
            distanceMeters: n.distanceMeters,
          })),
          recommendations,
          chatTargetUserId,
          chatTargetLabel:
            p.tier === "pro" ? "Tim adakamar" : (owner?.name ?? "Pemilik"),
          whatsapp: p.tier === "biasa" ? p.whatsapp || null : null,
          isMine,
          createdAt: p.createdAt.toISOString(),
        },
      };
    },
  }),

  searchItems: defineAction({
    description:
      "Mencari barang kos aktif berdasarkan kata kunci, kategori, rentang harga, kota, dan urutan (relevansi/harga/terbaru); barang dengan boost aktif tampil lebih atas.",
    request: z.object({
      query: z.string().trim().max(120).default(""),
      categoryId: z.number().int().positive().optional(),
      cityId: z.number().int().positive().optional(),
      minPrice: z.number().int().min(0).optional(),
      maxPrice: z.number().int().min(0).optional(),
      sort: z.enum(["rekomendasi", "termurah", "termahal", "terbaru"]).default("rekomendasi"),
      limit: z.number().int().positive().max(100).default(50),
    }),
    response: z.object({
      items: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          price: z.number(),
          condition: z.string(),
          categoryName: z.string().nullable(),
          cityName: z.string().nullable(),
          districtName: z.string().nullable(),
          photoUrl: z.string().nullable(),
          promoted: z.boolean(),
          sellerName: z.string(),
          shopName: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const names = await cityDistrictNames(db);
      const cats = await db.select().from(schema.itemCategories);
      const catMap = new Map(cats.map((c) => [c.id, c.name]));
      let rows = await db
        .select()
        .from(schema.items)
        .where(eq(schema.items.status, "aktif"));
      const q = args.query.toLowerCase();
      rows = rows.filter((it) => {
        if (args.categoryId != null && it.categoryId !== args.categoryId) return false;
        if (args.cityId != null && it.cityId !== args.cityId) return false;
        if (args.minPrice != null && it.price < args.minPrice) return false;
        if (args.maxPrice != null && it.price > args.maxPrice) return false;
        if (q) {
          const hay = [it.title, it.description, catMap.get(it.categoryId ?? -1) ?? ""]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const sellerIds = [...new Set(rows.map((r) => r.sellerId))];
      const sellers =
        sellerIds.length > 0
          ? await db.select().from(schema.users).where(inArray(schema.users.id, sellerIds))
          : [];
      const profiles =
        sellerIds.length > 0
          ? await db
              .select()
              .from(schema.userProfiles)
              .where(inArray(schema.userProfiles.userId, sellerIds))
          : [];
      const sellerMap = new Map(sellers.map((s) => [s.id, s]));
      const profileMap = new Map(profiles.map((p) => [p.userId, p]));
      const out = [];
      for (const it of rows) {
        const photos = await db
          .select()
          .from(schema.itemPhotos)
          .where(eq(schema.itemPhotos.itemId, it.id))
          .orderBy(asc(schema.itemPhotos.sortOrder))
          .limit(1);
        const first = photos[0];
        const urls = first ? await photoUrls(ctx, [first.blobKey]) : [];
        const promos = await activePromotions(db, "barang", it.id);
        out.push({
          id: it.id,
          title: it.title,
          price: it.price,
          condition: it.condition,
          categoryName: it.categoryId != null ? (catMap.get(it.categoryId) ?? null) : null,
          cityName: it.cityId != null ? (names.cities.get(it.cityId) ?? null) : null,
          districtName: it.districtId != null ? (names.districts.get(it.districtId) ?? null) : null,
          photoUrl: urls[0] ?? null,
          promoted: Object.keys(promos).length > 0,
          sellerName: sellerMap.get(it.sellerId)?.name ?? "Penjual",
          shopName: profileMap.get(it.sellerId)?.shopName ?? "",
          _promos: promos,
        });
      }
      out.sort((a, b) => {
        const pa = Object.keys(a._promos).length > 0 ? 1 : 0;
        const pb = Object.keys(b._promos).length > 0 ? 1 : 0;
        switch (args.sort) {
          case "termurah":
            return a.price - b.price || pb - pa;
          case "termahal":
            return b.price - a.price || pb - pa;
          case "terbaru":
            return b.id - a.id;
          default:
            return pb - pa || b.id - a.id;
        }
      });
      return {
        items: out.slice(0, args.limit).map(({ _promos, ...rest }) => rest),
      };
    },
  }),

  getItem: defineAction({
    description:
      "Memuat detail satu barang: galeri foto, kondisi, lokasi, dan profil toko penjual. Menambah jumlah kunjungan.",
    request: z.object({ id: z.number().int().positive(), sessionToken: tokenArg }),
    response: z.object({
      item: z.object({
        id: z.number(),
        title: z.string(),
        price: z.number(),
        condition: z.string(),
        status: z.string(),
        categoryName: z.string().nullable(),
        cityName: z.string().nullable(),
        districtName: z.string().nullable(),
        description: z.string(),
        photoUrls: z.array(z.string().nullable()),
        sellerId: z.number(),
        sellerName: z.string(),
        shopName: z.string(),
        sellerVerified: z.boolean(),
        sellerSince: z.string(),
        sellerActiveItems: z.number(),
        whatsapp: z.string().nullable(),
        isMine: z.boolean(),
        createdAt: z.string(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.items)
        .where(eq(schema.items.id, args.id));
      const it = rows[0];
      if (!it) throw new Error("Barang tidak ditemukan.");
      const me = await resolveSessionUser(db, args.sessionToken);
      const isMine = me != null && me.id === it.sellerId;
      if (it.status !== "aktif" && it.status !== "terjual" && !isMine && !(me?.roles.includes("admin") || me?.roles.includes("superadmin"))) {
        throw new Error("Barang ini belum tampil untuk publik.");
      }
      if (!isMine) {
        await db
          .update(schema.items)
          .set({ views: it.views + 1 })
          .where(eq(schema.items.id, it.id));
      }
      const names = await cityDistrictNames(db);
      const cats = await db.select().from(schema.itemCategories);
      const catMap = new Map(cats.map((c) => [c.id, c.name]));
      const [photoRows, sellerRows, profileRows, sellerItems] = await Promise.all([
        db
          .select()
          .from(schema.itemPhotos)
          .where(eq(schema.itemPhotos.itemId, it.id))
          .orderBy(asc(schema.itemPhotos.sortOrder)),
        db.select().from(schema.users).where(eq(schema.users.id, it.sellerId)),
        db
          .select()
          .from(schema.userProfiles)
          .where(eq(schema.userProfiles.userId, it.sellerId)),
        db
          .select()
          .from(schema.items)
          .where(
            and(
              eq(schema.items.sellerId, it.sellerId),
              eq(schema.items.status, "aktif"),
            ),
          ),
      ]);
      const seller = sellerRows[0];
      return {
        item: {
          id: it.id,
          title: it.title,
          price: it.price,
          condition: it.condition,
          status: it.status,
          categoryName: it.categoryId != null ? (catMap.get(it.categoryId) ?? null) : null,
          cityName: it.cityId != null ? (names.cities.get(it.cityId) ?? null) : null,
          districtName: it.districtId != null ? (names.districts.get(it.districtId) ?? null) : null,
          description: it.description,
          photoUrls: await photoUrls(ctx, photoRows.map((f) => f.blobKey)),
          sellerId: it.sellerId,
          sellerName: seller?.name ?? "Penjual",
          shopName: profileRows[0]?.shopName ?? "",
          sellerVerified: seller?.verified ?? false,
          sellerSince: seller ? seller.createdAt.toISOString() : it.createdAt.toISOString(),
          sellerActiveItems: sellerItems.length,
          whatsapp: it.whatsapp || null,
          isMine,
          createdAt: it.createdAt.toISOString(),
        },
      };
    },
  }),

  listProviders: defineAction({
    description:
      "Mendaftar layanan jasa platform aktif (laundry/cleaning yang dikelola Admin/Superadmin) dengan filter jenis, kota, dan kata kunci; lengkap dengan rating dan harga mulai.",
    request: z.object({
      kind: z.enum(["laundry", "cleaning"]).optional(),
      cityId: z.number().int().positive().optional(),
      query: z.string().trim().max(120).default(""),
    }),
    response: z.object({
      providers: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          kind: z.string(),
          description: z.string(),
          cityName: z.string().nullable(),
          districtName: z.string().nullable(),
          serviceArea: z.string(),
          hours: z.string(),
          photoUrl: z.string().nullable(),
          rating: z.number().nullable(),
          reviewCount: z.number(),
          startingPrice: z.number().nullable(),
          promoted: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const names = await cityDistrictNames(db);
      let rows = await db
        .select()
        .from(schema.serviceProviders)
        .where(eq(schema.serviceProviders.status, "aktif"));
      const q = args.query.toLowerCase();
      rows = rows.filter((pv) => {
        if (args.kind && pv.kind !== args.kind) return false;
        if (args.cityId != null && pv.cityId !== args.cityId) return false;
        if (q && !`${pv.name} ${pv.description} ${pv.serviceArea}`.toLowerCase().includes(q)) return false;
        return true;
      });
      const out = [];
      for (const pv of rows) {
        const photos = await db
          .select()
          .from(schema.providerPhotos)
          .where(eq(schema.providerPhotos.providerId, pv.id))
          .orderBy(asc(schema.providerPhotos.sortOrder))
          .limit(1);
        const first = photos[0];
        const urls = first ? await photoUrls(ctx, [first.blobKey]) : [];
        const revs = await db
          .select()
          .from(schema.reviews)
          .where(eq(schema.reviews.providerId, pv.id));
        const svcs = await db
          .select()
          .from(schema.services)
          .where(and(eq(schema.services.providerId, pv.id), eq(schema.services.active, true)));
        const promos = await activePromotions(db, "jasa", pv.id);
        out.push({
          id: pv.id,
          name: pv.name,
          kind: pv.kind,
          description: pv.description,
          cityName: pv.cityId != null ? (names.cities.get(pv.cityId) ?? null) : null,
          districtName: pv.districtId != null ? (names.districts.get(pv.districtId) ?? null) : null,
          serviceArea: pv.serviceArea,
          hours: pv.hours,
          photoUrl: urls[0] ?? null,
          rating:
            revs.length > 0
              ? Math.round((revs.reduce((s, r) => s + r.rating, 0) / revs.length) * 10) / 10
              : null,
          reviewCount: revs.length,
          startingPrice: svcs.length > 0 ? Math.min(...svcs.map((s) => s.price)) : null,
          promoted: Object.keys(promos).length > 0,
        });
      }
      out.sort((a, b) => Number(b.promoted) - Number(a.promoted) || (b.rating ?? 0) - (a.rating ?? 0));
      return { providers: out };
    },
  }),

  getProvider: defineAction({
    description:
      "Memuat profil lengkap layanan jasa platform: daftar layanan dan harga, foto hasil kerja, jam operasional, wilayah layanan, rating, dan ulasan pelanggan.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      provider: z.object({
        id: z.number(),
        name: z.string(),
        kind: z.string(),
        description: z.string(),
        cityName: z.string().nullable(),
        districtName: z.string().nullable(),
        serviceArea: z.string(),
        hours: z.string(),
        whatsapp: z.string().nullable(),
        ownerId: z.number(),
        ownerVerified: z.boolean(),
        photoUrls: z.array(z.string().nullable()),
        rating: z.number().nullable(),
        reviewCount: z.number(),
        services: z.array(
          z.object({
            id: z.number(),
            name: z.string(),
            price: z.number(),
            unit: z.string(),
          }),
        ),
        reviews: z.array(
          z.object({
            id: z.number(),
            userName: z.string(),
            rating: z.number(),
            comment: z.string(),
            createdAt: z.string(),
          }),
        ),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.serviceProviders)
        .where(eq(schema.serviceProviders.id, args.id));
      const pv = rows[0];
      if (!pv) throw new Error("Layanan jasa tidak ditemukan.");
      const names = await cityDistrictNames(db);
      const [photoRows, svcRows, revRows, ownerRows] = await Promise.all([
        db
          .select()
          .from(schema.providerPhotos)
          .where(eq(schema.providerPhotos.providerId, pv.id))
          .orderBy(asc(schema.providerPhotos.sortOrder)),
        db
          .select()
          .from(schema.services)
          .where(and(eq(schema.services.providerId, pv.id), eq(schema.services.active, true))),
        db
          .select()
          .from(schema.reviews)
          .where(eq(schema.reviews.providerId, pv.id))
          .orderBy(desc(schema.reviews.id)),
        db.select().from(schema.users).where(eq(schema.users.id, pv.userId)),
      ]);
      const reviewerIds = [...new Set(revRows.map((r) => r.userId))];
      const reviewers =
        reviewerIds.length > 0
          ? await db.select().from(schema.users).where(inArray(schema.users.id, reviewerIds))
          : [];
      const reviewerMap = new Map(reviewers.map((u) => [u.id, u.name]));
      return {
        provider: {
          id: pv.id,
          name: pv.name,
          kind: pv.kind,
          description: pv.description,
          cityName: pv.cityId != null ? (names.cities.get(pv.cityId) ?? null) : null,
          districtName: pv.districtId != null ? (names.districts.get(pv.districtId) ?? null) : null,
          serviceArea: pv.serviceArea,
          hours: pv.hours,
          whatsapp: pv.whatsapp || null,
          ownerId: pv.userId,
          ownerVerified: ownerRows[0]?.verified ?? false,
          photoUrls: await photoUrls(ctx, photoRows.map((f) => f.blobKey)),
          rating:
            revRows.length > 0
              ? Math.round((revRows.reduce((s, r) => s + r.rating, 0) / revRows.length) * 10) / 10
              : null,
          reviewCount: revRows.length,
          services: svcRows.map((s) => ({
            id: s.id,
            name: s.name,
            price: s.price,
            unit: s.unit,
          })),
          reviews: revRows.map((r) => ({
            id: r.id,
            userName: reviewerMap.get(r.userId) ?? "Pengguna",
            rating: r.rating,
            comment: r.comment,
            createdAt: r.createdAt.toISOString(),
          })),
        },
      };
    },
  }),
};

// ------------------------------------------------------------ interaksi

const interactionActions = {
  listFavorites: defineAction({
    description:
      "Memuat favorit pengguna yang masuk (kos dan barang), dipisah per jenis, termasuk penanda bila barang sudah terjual.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      kos: z.array(propertyCardShape),
      barang: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          price: z.number(),
          condition: z.string(),
          status: z.string(),
          cityName: z.string().nullable(),
          photoUrl: z.string().nullable(),
        }),
      ),
      favoriteKeys: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const favs = await db
        .select()
        .from(schema.favorites)
        .where(eq(schema.favorites.userId, me.id))
        .orderBy(desc(schema.favorites.id));
      const kosIds = favs.filter((f) => f.targetType === "kos").map((f) => f.targetId);
      const itemIds = favs.filter((f) => f.targetType === "barang").map((f) => f.targetId);
      const kosRows =
        kosIds.length > 0
          ? await db.select().from(schema.properties).where(inArray(schema.properties.id, kosIds))
          : [];
      const kos = await propertyCards(ctx, db, kosRows);
      const names = await cityDistrictNames(db);
      const itemRows =
        itemIds.length > 0
          ? await db.select().from(schema.items).where(inArray(schema.items.id, itemIds))
          : [];
      const barang = [];
      for (const it of itemRows) {
        const photos = await db
          .select()
          .from(schema.itemPhotos)
          .where(eq(schema.itemPhotos.itemId, it.id))
          .orderBy(asc(schema.itemPhotos.sortOrder))
          .limit(1);
        const first = photos[0];
        const urls = first ? await photoUrls(ctx, [first.blobKey]) : [];
        barang.push({
          id: it.id,
          title: it.title,
          price: it.price,
          condition: it.condition,
          status: it.status,
          cityName: it.cityId != null ? (names.cities.get(it.cityId) ?? null) : null,
          photoUrl: urls[0] ?? null,
        });
      }
      return {
        kos,
        barang,
        favoriteKeys: favs.map((f) => `${f.targetType}:${f.targetId}`),
      };
    },
  }),

  toggleFavorite: defineAction({
    description: "Menyimpan atau menghapus satu kos/barang dari favorit pengguna yang masuk.",
    request: z.object({
      sessionToken: z.string().max(200),
      targetType: z.enum(["kos", "barang"]),
      targetId: z.number().int().positive(),
    }),
    response: z.object({ favorited: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const existing = await db
        .select()
        .from(schema.favorites)
        .where(
          and(
            eq(schema.favorites.userId, me.id),
            eq(schema.favorites.targetType, args.targetType),
            eq(schema.favorites.targetId, args.targetId),
          ),
        );
      if (existing.length > 0) {
        await db
          .delete(schema.favorites)
          .where(eq(schema.favorites.id, existing[0]!.id));
        ctx.invalidateQueries();
        return { favorited: false };
      }
      // Validasi target benar-benar ada — tanpa ini, favorit untuk id
      // karangan tersimpan sebagai baris yatim yang tidak pernah tampil.
      if (args.targetType === "kos") {
        const rows = await db
          .select({ id: schema.properties.id })
          .from(schema.properties)
          .where(eq(schema.properties.id, args.targetId));
        if (rows.length === 0) throw new Error("Listing tidak ditemukan.");
      } else {
        const rows = await db
          .select({ id: schema.items.id })
          .from(schema.items)
          .where(eq(schema.items.id, args.targetId));
        if (rows.length === 0) throw new Error("Listing tidak ditemukan.");
      }
      await db.insert(schema.favorites).values({
        userId: me.id,
        targetType: args.targetType,
        targetId: args.targetId,
      });
      ctx.invalidateQueries();
      return { favorited: true };
    },
  }),

  recordWhatsappClick: defineAction({
    description:
      "Mencatat klik tombol WhatsApp pada listing sebagai lead untuk pemilik/penjual/tim platform (Guest tercatat tanpa identitas) dan mengembalikan nomor WhatsApp tujuan.",
    request: z.object({
      sessionToken: tokenArg,
      targetType: z.enum(["kos", "barang", "jasa"]),
      targetId: z.number().int().positive(),
    }),
    response: z.object({ whatsapp: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await resolveSessionUser(db, args.sessionToken);
      let ownerUserId: number | null = null;
      let whatsapp: string | null = null;
      if (args.targetType === "kos") {
        const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.targetId));
        const p = rows[0];
        if (!p) throw new Error("Listing tidak ditemukan.");
        ownerUserId = p.ownerId;
        whatsapp = p.tier === "biasa" ? p.whatsapp || null : null;
      } else if (args.targetType === "barang") {
        const rows = await db.select().from(schema.items).where(eq(schema.items.id, args.targetId));
        const it = rows[0];
        if (!it) throw new Error("Barang tidak ditemukan.");
        ownerUserId = it.sellerId;
        whatsapp = it.whatsapp || null;
      } else {
        const rows = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, args.targetId));
        const pv = rows[0];
        if (!pv) throw new Error("Layanan jasa tidak ditemukan.");
        // Jasa dikelola platform: lead tercatat untuk akun tim platform.
        ownerUserId = (await platformTeamUserId(db)) ?? pv.userId;
        whatsapp = pv.whatsapp || null;
      }
      if (ownerUserId != null && ownerUserId !== me?.id) {
        await db.insert(schema.leads).values({
          targetType: args.targetType,
          targetId: args.targetId,
          ownerUserId,
          clickerUserId: me?.id ?? null,
          channel: "whatsapp",
        });
      }
      return { whatsapp };
    },
  }),

  startConversation: defineAction({
    description:
      "Membuka (atau melanjutkan) percakapan chat dalam aplikasi tentang satu listing dengan pemilik/penjual — untuk kos Pro dan untuk jasa platform, lawan bicara adalah tim adakamar (admin/superadmin) — dan mencatatnya sebagai lead kanal chat.",
    request: z.object({
      sessionToken: z.string().max(200),
      targetType: z.enum(["kos", "barang", "jasa"]),
      targetId: z.number().int().positive(),
    }),
    response: z.object({ conversationId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      let otherId: number | null = null;
      let label = "";
      if (args.targetType === "kos") {
        const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.targetId));
        const p = rows[0];
        if (!p) throw new Error("Kos tidak ditemukan.");
        otherId =
          p.tier === "pro" ? ((await platformTeamUserId(db)) ?? p.ownerId) : p.ownerId;
        label = p.title;
        if (otherId !== me.id) {
          await db.insert(schema.leads).values({
            targetType: "kos",
            targetId: p.id,
            ownerUserId: p.ownerId,
            clickerUserId: me.id,
            channel: "chat",
          });
        }
      } else if (args.targetType === "barang") {
        const rows = await db.select().from(schema.items).where(eq(schema.items.id, args.targetId));
        const it = rows[0];
        if (!it) throw new Error("Barang tidak ditemukan.");
        otherId = it.sellerId;
        label = it.title;
        if (otherId !== me.id) {
          await db.insert(schema.leads).values({
            targetType: "barang",
            targetId: it.id,
            ownerUserId: it.sellerId,
            clickerUserId: me.id,
            channel: "chat",
          });
        }
      } else {
        const rows = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, args.targetId));
        const pv = rows[0];
        if (!pv) throw new Error("Layanan jasa tidak ditemukan.");
        // Jasa dikelola platform: lawan bicara adalah tim adakamar.
        otherId = (await platformTeamUserId(db)) ?? pv.userId;
        label = pv.name;
        if (otherId !== me.id) {
          await db.insert(schema.leads).values({
            targetType: "jasa",
            targetId: pv.id,
            ownerUserId: otherId,
            clickerUserId: me.id,
            channel: "chat",
          });
        }
      }
      if (otherId == null) throw new Error("Lawan bicara tidak ditemukan.");
      if (otherId === me.id) throw new Error("Ini listing Anda sendiri.");
      const existing = await db
        .select()
        .from(schema.conversations)
        .where(
          and(
            eq(schema.conversations.contextType, args.targetType),
            eq(schema.conversations.contextId, args.targetId),
          ),
        );
      const found = existing.find(
        (c) =>
          (c.userAId === me.id && c.userBId === otherId) ||
          (c.userAId === otherId && c.userBId === me.id),
      );
      if (found) return { conversationId: found.id };
      const inserted = await db
        .insert(schema.conversations)
        .values({
          userAId: me.id,
          userBId: otherId,
          contextType: args.targetType,
          contextId: args.targetId,
          contextLabel: label,
        })
        .returning({ id: schema.conversations.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal membuka percakapan.");
      ctx.invalidateQueries();
      return { conversationId: row.id };
    },
  }),

  listConversations: defineAction({
    description: "Mendaftar semua percakapan chat pengguna yang masuk beserta pesan terakhirnya.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      conversations: z.array(
        z.object({
          id: z.number(),
          otherName: z.string(),
          contextType: z.string(),
          contextId: z.number(),
          contextLabel: z.string(),
          lastMessage: z.string(),
          lastAt: z.string().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const all = await db.select().from(schema.conversations);
      const mine = all.filter((c) => c.userAId === me.id || c.userBId === me.id);
      const otherIds = [...new Set(mine.map((c) => (c.userAId === me.id ? c.userBId : c.userAId)))];
      const others =
        otherIds.length > 0
          ? await db.select().from(schema.users).where(inArray(schema.users.id, otherIds))
          : [];
      const otherMap = new Map(others.map((u) => [u.id, u.name]));
      const out = [];
      for (const c of mine) {
        const msgs = await db
          .select()
          .from(schema.messages)
          .where(eq(schema.messages.conversationId, c.id))
          .orderBy(desc(schema.messages.id))
          .limit(1);
        const last = msgs[0];
        out.push({
          id: c.id,
          otherName: otherMap.get(c.userAId === me.id ? c.userBId : c.userAId) ?? "Pengguna",
          contextType: c.contextType,
          contextId: c.contextId,
          contextLabel: c.contextLabel,
          lastMessage: last?.body ?? "",
          lastAt: last ? last.createdAt.toISOString() : null,
          _sort: last?.id ?? 0,
        });
      }
      out.sort((a, b) => b._sort - a._sort);
      return { conversations: out.map(({ _sort, ...rest }) => rest) };
    },
  }),

  listMessages: defineAction({
    description: "Memuat isi pesan satu percakapan milik pengguna yang masuk.",
    request: z.object({
      sessionToken: z.string().max(200),
      conversationId: z.number().int().positive(),
    }),
    response: z.object({
      messages: z.array(
        z.object({
          id: z.number(),
          senderId: z.number(),
          body: z.string(),
          createdAt: z.string(),
        }),
      ),
      otherName: z.string(),
      contextLabel: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.conversations)
        .where(eq(schema.conversations.id, args.conversationId));
      const conv = rows[0];
      if (!conv || (conv.userAId !== me.id && conv.userBId !== me.id)) {
        throw new Error("Percakapan tidak ditemukan.");
      }
      const otherId = conv.userAId === me.id ? conv.userBId : conv.userAId;
      const otherRows = await db.select().from(schema.users).where(eq(schema.users.id, otherId));
      const msgs = await db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.conversationId, conv.id))
        .orderBy(asc(schema.messages.id));
      return {
        messages: msgs.map((m) => ({
          id: m.id,
          senderId: m.senderId,
          body: m.body,
          createdAt: m.createdAt.toISOString(),
        })),
        otherName: otherRows[0]?.name ?? "Pengguna",
        contextLabel: conv.contextLabel,
      };
    },
  }),

  sendMessage: defineAction({
    description: "Mengirim pesan chat dalam aplikasi pada satu percakapan.",
    request: z.object({
      sessionToken: z.string().max(200),
      conversationId: z.number().int().positive(),
      body: z.string().trim().min(1).max(2000),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.conversations)
        .where(eq(schema.conversations.id, args.conversationId));
      const conv = rows[0];
      if (!conv || (conv.userAId !== me.id && conv.userBId !== me.id)) {
        throw new Error("Percakapan tidak ditemukan.");
      }
      await db.insert(schema.messages).values({
        conversationId: conv.id,
        senderId: me.id,
        body: args.body,
      });
      const otherId = conv.userAId === me.id ? conv.userBId : conv.userAId;
      await notify(db, otherId, "Pesan baru", `${me.name}: ${args.body.slice(0, 80)}`, "chat");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createReport: defineAction({
    description:
      "Mengirim laporan pengguna tentang kos/barang/layanan jasa (informasi tidak sesuai, penipuan, nomor tidak bisa dihubungi) ke antrean Admin.",
    request: z.object({
      sessionToken: tokenArg,
      targetType: z.enum(["kos", "barang", "jasa"]),
      targetId: z.number().int().positive(),
      reason: z.string().trim().min(3).max(120),
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await resolveSessionUser(db, args.sessionToken);
      await db.insert(schema.reports).values({
        reporterId: me?.id ?? null,
        targetType: args.targetType,
        targetId: args.targetId,
        reason: args.reason,
        note: args.note,
      });
      if (me) {
        await notify(db, me.id, "Laporan diterima", "Terima kasih, laporan Anda sudah masuk ke antrean Admin.", "laporan");
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listNotifications: defineAction({
    description: "Memuat inbox notifikasi pengguna yang masuk, terbaru dulu.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      notifications: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          body: z.string(),
          kind: z.string(),
          read: z.boolean(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.notifications)
        .where(eq(schema.notifications.userId, me.id))
        .orderBy(desc(schema.notifications.id))
        .limit(100);
      return {
        notifications: rows.map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          kind: n.kind,
          read: n.readAt != null,
          createdAt: n.createdAt.toISOString(),
        })),
      };
    },
  }),

  markNotificationsRead: defineAction({
    description: "Menandai semua notifikasi pengguna yang masuk sebagai sudah dibaca.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      await db
        .update(schema.notifications)
        .set({ readAt: new Date() })
        .where(eq(schema.notifications.userId, me.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------------------------------------------------------- pengajuan sewa
  createBooking: defineAction({
    description:
      "Mengajukan sewa/booking kos: tanggal masuk, lama sewa (bulan), dan pesan untuk pemilik. Pemilik menerima notifikasi; untuk kos Pro, tim pengelola (admin & superadmin) juga menerimanya.",
    request: z.object({
      sessionToken: z.string().max(200),
      propertyId: z.number().int().positive(),
      checkInDate: z.string().trim().max(20).default(""),
      months: z.number().int().min(1).max(36).default(1),
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.propertyId));
      const p = rows[0];
      if (!p) throw new Error("Kos tidak ditemukan.");
      if (p.status !== "aktif") throw new Error("Kos ini sedang tidak menerima pengajuan.");
      if (p.ownerId === me.id) throw new Error("Anda tidak bisa mengajukan sewa di kos sendiri.");
      // Tanggal masuk wajib format YYYY-MM-DD yang valid dan tidak di masa lalu.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(args.checkInDate)) {
        throw new Error("Tanggal masuk wajib diisi dengan format YYYY-MM-DD.");
      }
      const ciParts = args.checkInDate.split("-").map(Number);
      const ciY = ciParts[0] ?? 0;
      const ciM = ciParts[1] ?? 0;
      const ciD = ciParts[2] ?? 0;
      const parsed = new Date(ciY, ciM - 1, ciD);
      if (parsed.getFullYear() !== ciY || parsed.getMonth() !== ciM - 1 || parsed.getDate() !== ciD) {
        throw new Error("Tanggal masuk tidak valid.");
      }
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      if (args.checkInDate < todayStr) {
        throw new Error("Tanggal masuk tidak boleh di masa lalu.");
      }
      // Satu pengguna tidak boleh punya dua pengajuan menunggu untuk kos yang sama.
      const pending = await db
        .select({ id: schema.bookings.id })
        .from(schema.bookings)
        .where(
          and(
            eq(schema.bookings.userId, me.id),
            eq(schema.bookings.propertyId, p.id),
            eq(schema.bookings.status, "menunggu"),
          ),
        );
      if (pending.length > 0) {
        throw new Error("Anda sudah punya pengajuan sewa yang masih menunggu untuk kos ini.");
      }
      const inserted = await db
        .insert(schema.bookings)
        .values({
          propertyId: p.id,
          userId: me.id,
          checkInDate: args.checkInDate,
          months: args.months,
          note: args.note,
        })
        .returning({ id: schema.bookings.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal membuat pengajuan.");
      await notify(db, p.ownerId, "Pengajuan sewa baru", `${me.name} mengajukan sewa di ${p.title}.`, "booking");
      if (p.tier === "pro") {
        // Kos Pro dikelola tim platform: admin & superadmin ikut menerima pengajuan.
        const staffRows = await db
          .select()
          .from(schema.userRoles)
          .where(inArray(schema.userRoles.role, ["admin", "superadmin"]));
        const seen = new Set<number>();
        for (const s of staffRows) {
          if (s.userId === p.ownerId || seen.has(s.userId)) continue;
          seen.add(s.userId);
          await notify(db, s.userId, "Pengajuan sewa baru (kos Pro)", `${me.name} mengajukan sewa di ${p.title} — kos Pro yang dikelola tim.`, "booking");
        }
      }
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  listMyBookings: defineAction({
    description: "Mendaftar pengajuan sewa yang dibuat pengguna yang masuk, beserta statusnya.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      bookings: z.array(
        z.object({
          id: z.number(),
          propertyId: z.number(),
          propertyTitle: z.string(),
          checkInDate: z.string(),
          months: z.number(),
          note: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.bookings)
        .where(eq(schema.bookings.userId, me.id))
        .orderBy(desc(schema.bookings.id));
      const out = [];
      for (const b of rows) {
        const props = await db.select().from(schema.properties).where(eq(schema.properties.id, b.propertyId));
        out.push({
          id: b.id,
          propertyId: b.propertyId,
          propertyTitle: props[0]?.title ?? "Kos",
          checkInDate: b.checkInDate,
          months: b.months,
          note: b.note,
          status: b.status,
          createdAt: b.createdAt.toISOString(),
        });
      }
      return { bookings: out };
    },
  }),

  cancelBooking: defineAction({
    description: "Membatalkan pengajuan sewa milik pengguna yang masuk yang masih menunggu.",
    request: z.object({
      sessionToken: z.string().max(200),
      bookingId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.bookings).where(eq(schema.bookings.id, args.bookingId));
      const b = rows[0];
      if (!b || b.userId !== me.id) throw new Error("Pengajuan tidak ditemukan.");
      if (b.status !== "menunggu") throw new Error("Pengajuan ini sudah diputuskan.");
      await db.update(schema.bookings).set({ status: "dibatalkan" }).where(eq(schema.bookings.id, b.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------------------------------------------------------- pesanan jasa
  createServiceOrder: defineAction({
    description:
      "Membuat pesanan jasa online (Fase 3): pilih layanan jasa platform, jumlah, jadwal, dan alamat; total dihitung server. Jasa dikelola Admin/Superadmin sehingga tidak ada komisi mitra — seluruh total pesanan selesai adalah pendapatan jasa platform.",
    request: z.object({
      sessionToken: z.string().max(200),
      providerId: z.number().int().positive(),
      serviceId: z.number().int().positive(),
      qty: z.number().int().min(1).max(1000).default(1),
      scheduleDate: z.string().trim().max(20).default(""),
      address: z.string().trim().max(300).default(""),
      note: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: z.number(), total: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const svcRows = await db.select().from(schema.services).where(eq(schema.services.id, args.serviceId));
      const svc = svcRows[0];
      if (!svc || svc.providerId !== args.providerId || !svc.active) {
        throw new Error("Layanan tidak tersedia.");
      }
      const provRows = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, args.providerId));
      const prov = provRows[0];
      if (!prov || prov.status !== "aktif") throw new Error("Layanan jasa tidak aktif.");
      const total = svc.price * args.qty;
      const commission = 0;
      const inserted = await db
        .insert(schema.serviceOrders)
        .values({
          customerId: me.id,
          providerId: prov.id,
          serviceId: svc.id,
          serviceName: svc.name,
          qty: args.qty,
          unitPrice: svc.price,
          total,
          commission,
          scheduleDate: args.scheduleDate,
          address: args.address,
          note: args.note,
        })
        .returning({ id: schema.serviceOrders.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal membuat pesanan.");
      await notifyStaff(db, "Pesanan jasa baru", `${me.name} memesan ${svc.name} di ${prov.name}.`, "pesanan");
      ctx.invalidateQueries();
      return { id: row.id, total };
    },
  }),

  listMyServiceOrders: defineAction({
    description: "Mendaftar pesanan jasa yang dibuat pengguna yang masuk, beserta status dan layanan jasa tujuannya.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      orders: z.array(
        z.object({
          id: z.number(),
          providerId: z.number(),
          providerName: z.string(),
          serviceName: z.string(),
          qty: z.number(),
          total: z.number(),
          scheduleDate: z.string(),
          status: z.string(),
          hasReview: z.boolean(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.serviceOrders)
        .where(eq(schema.serviceOrders.customerId, me.id))
        .orderBy(desc(schema.serviceOrders.id));
      const out = [];
      for (const o of rows) {
        const provs = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, o.providerId));
        const revs = await db
          .select()
          .from(schema.reviews)
          .where(eq(schema.reviews.orderId, o.id));
        out.push({
          id: o.id,
          providerId: o.providerId,
          providerName: provs[0]?.name ?? "Layanan jasa",
          serviceName: o.serviceName,
          qty: o.qty,
          total: o.total,
          scheduleDate: o.scheduleDate,
          status: o.status,
          hasReview: revs.length > 0,
          createdAt: o.createdAt.toISOString(),
        });
      }
      return { orders: out };
    },
  }),

  cancelServiceOrder: defineAction({
    description: "Membatalkan pesanan jasa milik pengguna yang masuk yang belum dikerjakan.",
    request: z.object({
      sessionToken: z.string().max(200),
      orderId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.serviceOrders).where(eq(schema.serviceOrders.id, args.orderId));
      const o = rows[0];
      if (!o || o.customerId !== me.id) throw new Error("Pesanan tidak ditemukan.");
      if (o.status !== "menunggu" && o.status !== "dikonfirmasi") {
        throw new Error("Pesanan yang sudah dikerjakan/selesai tidak bisa dibatalkan.");
      }
      await db.update(schema.serviceOrders).set({ status: "dibatalkan" }).where(eq(schema.serviceOrders.id, o.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createReview: defineAction({
    description:
      "Memberi rating dan ulasan untuk layanan jasa platform dari pesanan yang sudah selesai (satu ulasan per pesanan).",
    request: z.object({
      sessionToken: z.string().max(200),
      orderId: z.number().int().positive(),
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.serviceOrders).where(eq(schema.serviceOrders.id, args.orderId));
      const o = rows[0];
      if (!o || o.customerId !== me.id) throw new Error("Pesanan tidak ditemukan.");
      if (o.status !== "selesai") throw new Error("Ulasan hanya bisa diberikan setelah pesanan selesai.");
      const existing = await db.select().from(schema.reviews).where(eq(schema.reviews.orderId, o.id));
      if (existing.length > 0) throw new Error("Pesanan ini sudah diulas.");
      await db.insert(schema.reviews).values({
        providerId: o.providerId,
        userId: me.id,
        orderId: o.id,
        rating: args.rating,
        comment: args.comment,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
};

// ------------------------------------------------------------ pengelolaan

const myPropertyShape = z.object({
  id: z.number(),
  title: z.string(),
  propertyType: z.string(),
  genderType: z.string(),
  tier: z.string(),
  status: z.string(),
  moderationNote: z.string(),
  cityName: z.string().nullable(),
  monthlyPrice: z.number().nullable(),
  totalRooms: z.number(),
  availableRooms: z.number(),
  views: z.number(),
  leads: z.number(),
  photoUrl: z.string().nullable(),
  promotions: z.record(z.string(), z.string()),
  ownerId: z.number(),
  ownerName: z.string(),
});

const propertyInput = z.object({
  title: z.string().trim().min(4).max(120),
  propertyType: z.enum(["kos", "kontrakan", "guest_house", "villa"]),
  genderType: z.enum(["putra", "putri", "campur"]),
  address: z.string().trim().max(300).default(""),
  cityId: z.number().int().positive().nullable().default(null),
  districtId: z.number().int().positive().nullable().default(null),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  monthlyPrice: z.number().int().min(0).max(2_000_000_000).nullable().default(null),
  dailyPrice: z.number().int().min(0).max(2_000_000_000).nullable().default(null),
  yearlyPrice: z.number().int().min(0).max(2_000_000_000).nullable().default(null),
  totalRooms: z.number().int().min(0).max(10000).default(0),
  availableRooms: z.number().int().min(0).max(10000).default(0),
  description: z.string().trim().max(5000).default(""),
  extraFees: z.string().trim().max(1000).default(""),
  whatsapp: z.string().trim().max(25).default(""),
  facilities: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  photoKeys: z.array(z.string().max(300)).max(15).default([]),
  // Tempat terdekat yang diisi manual pemilik/admin (menggantikan peta di
  // halaman detail): kategori + nama tempat + jarak dalam meter.
  nearbyPlaces: z
    .array(
      z.object({
        category: z.enum([
          "makan",
          "minimarket",
          "ibadah",
          "kampus",
          "rumah_sakit",
          "belanja",
          "transportasi",
          "lainnya",
        ]),
        name: z.string().trim().min(1).max(120),
        distanceMeters: z.number().int().min(0).max(1_000_000),
      }),
    )
    .max(30)
    .default([]),
});

async function canManageProperty(
  me: SessionUser,
  p: PropertyRow,
): Promise<boolean> {
  // Kos Pro dikelola tim platform: admin & superadmin dapat mengelola
  // semua listing; pemilik mengelola listingnya sendiri.
  if (me.roles.includes("admin") || me.roles.includes("superadmin")) return true;
  if (p.ownerId === me.id) return true;
  return false;
}

async function myPropertyRows(
  ctx: Ctx,
  db: Db,
  rows: PropertyRow[],
): Promise<z.infer<typeof myPropertyShape>[]> {
  const names = await cityDistrictNames(db);
  const out: z.infer<typeof myPropertyShape>[] = [];
  for (const p of rows) {
    const photos = await db
      .select()
      .from(schema.propertyPhotos)
      .where(eq(schema.propertyPhotos.propertyId, p.id))
      .orderBy(asc(schema.propertyPhotos.sortOrder))
      .limit(1);
    const first = photos[0];
    const urls = first ? await photoUrls(ctx, [first.blobKey]) : [];
    const leadRows = await db
      .select()
      .from(schema.leads)
      .where(
        and(eq(schema.leads.targetType, "kos"), eq(schema.leads.targetId, p.id)),
      );
    const ownerRows = await db.select().from(schema.users).where(eq(schema.users.id, p.ownerId));
    out.push({
      id: p.id,
      title: p.title,
      propertyType: p.propertyType,
      genderType: p.genderType,
      tier: p.tier,
      status: p.status,
      moderationNote: p.moderationNote,
      cityName: p.cityId != null ? (names.cities.get(p.cityId) ?? null) : null,
      monthlyPrice: p.monthlyPrice,
      totalRooms: p.totalRooms,
      availableRooms: p.availableRooms,
      views: p.views,
      leads: leadRows.length,
      photoUrl: urls[0] ?? null,
      promotions: await activePromotions(db, "kos", p.id),
      ownerId: p.ownerId,
      ownerName: ownerRows[0]?.name ?? "Pemilik",
    });
  }
  return out;
}

const manageActions = {
  setOwnerTier: defineAction({
    description:
      "Mengaktifkan peran Pemilik kos dan memilih tingkatnya: Biasa (gratis, kelola sendiri) atau Pro (bagi hasil, dikelola penuh tim adakamar/admin). Perubahan tingkat hanya boleh dilakukan Admin/Superadmin — pemilik tidak bisa menurunkan sendiri tingkat Pro ke Biasa untuk menghindari bagi hasil 10%. Pengecualian: aktivasi pertama sebagai Biasa boleh dilakukan sendiri.",
    request: z.object({
      sessionToken: z.string().max(200),
      tier: z.enum(["biasa", "pro"]),
      // Diisi Admin/Superadmin bila mengubah tingkat pemilik lain.
      userId: z.number().int().positive().optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      let targetId = me.id;
      if (args.userId != null && args.userId !== me.id) {
        requireRole(me, "admin", "superadmin");
        targetId = args.userId;
      }
      const existing = await db
        .select()
        .from(schema.ownerProfiles)
        .where(eq(schema.ownerProfiles.userId, targetId));
      if (existing.length > 0) {
        // Sudah punya tingkat: perubahan apa pun hanya oleh staf.
        requireRole(me, "admin", "superadmin");
      } else if (args.tier === "pro") {
        // Aktivasi pertama langsung sebagai Pro juga lewat staf, karena
        // Pro berarti kos dikelola platform dan bagi hasil mulai berlaku.
        requireRole(me, "admin", "superadmin");
      }
      await addRole(db, targetId, "pemilik");
      if (existing.length > 0) {
        await db
          .update(schema.ownerProfiles)
          .set({ tier: args.tier })
          .where(eq(schema.ownerProfiles.userId, targetId));
      } else {
        await db.insert(schema.ownerProfiles).values({
          userId: targetId,
          tier: args.tier,
        });
      }
      // Listing yang sudah ada mengikuti tingkat pemilik yang baru.
      await db
        .update(schema.properties)
        .set({ tier: args.tier })
        .where(eq(schema.properties.ownerId, targetId));
      await audit(
        db,
        me.id,
        "tier_pemilik_ubah",
        `user#${targetId} -> ${args.tier}`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createProperty: defineAction({
    description:
      "Memasang listing kos baru (status Menunggu Moderasi). Pemilik Biasa dibatasi jumlah listing aktif sesuai pengaturan; foto dan fasilitas disimpan bersama listing.",
    request: z.object({
      sessionToken: z.string().max(200),
      property: propertyInput,
      // Diisi admin/superadmin bila membuatkan listing untuk pemilik lain (model pemilik pasif via WhatsApp).
      ownerUserId: z.number().int().positive().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const settings = await getSettings(db);
      let ownerId = me.id;
      if (args.ownerUserId != null && args.ownerUserId !== me.id) {
        const allowed =
          me.roles.includes("admin") ||
          me.roles.includes("superadmin");
        if (!allowed) throw new Error("Anda tidak bisa membuat listing untuk orang lain.");
        ownerId = args.ownerUserId;
      }
      const ownerProfileRows = await db
        .select()
        .from(schema.ownerProfiles)
        .where(eq(schema.ownerProfiles.userId, ownerId));
      const ownerProfile = ownerProfileRows[0];
      const tier = ownerProfile?.tier ?? "biasa";
      if (tier === "biasa" && ownerId === me.id) {
        const mine = await db
          .select()
          .from(schema.properties)
          .where(eq(schema.properties.ownerId, ownerId));
        const activeCount = mine.filter((p) => p.status !== "nonaktif").length;
        if (activeCount >= (settings["batas_listing_gratis"] ?? 5)) {
          throw new Error(
            `Batas listing gratis tercapai (${settings["batas_listing_gratis"]} listing). Nonaktifkan listing lama atau naik ke Pemilik Pro.`,
          );
        }
      }
      const input = args.property;
      if (input.photoKeys.length > (settings["maks_foto_kos"] ?? 10)) {
        throw new Error(`Maksimal ${settings["maks_foto_kos"]} foto per listing kos.`);
      }
      const inserted = await db
        .insert(schema.properties)
        .values({
          ownerId,
          title: input.title,
          slug: `${slugify(input.title)}-${Date.now().toString(36)}`,
          propertyType: input.propertyType,
          genderType: input.genderType,
          address: input.address,
          cityId: input.cityId,
          districtId: input.districtId,
          latitude: input.latitude,
          longitude: input.longitude,
          monthlyPrice: input.monthlyPrice,
          dailyPrice: input.dailyPrice,
          yearlyPrice: input.yearlyPrice,
          totalRooms: input.totalRooms,
          availableRooms: Math.min(input.availableRooms, input.totalRooms),
          description: input.description,
          extraFees: input.extraFees,
          whatsapp: input.whatsapp,
          tier,
          status: "menunggu",
        })
        .returning({ id: schema.properties.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menyimpan listing.");
      await db
        .update(schema.properties)
        .set({ slug: `${slugify(input.title)}-${row.id}` })
        .where(eq(schema.properties.id, row.id));
      const stmts: BatchItem<"sqlite">[] = [];
      input.facilities.forEach((f) => {
        stmts.push(
          db.insert(schema.propertyFacilities).values({ propertyId: row.id, facility: f }),
        );
      });
      input.photoKeys.forEach((k, i) => {
        stmts.push(
          db.insert(schema.propertyPhotos).values({ propertyId: row.id, blobKey: k, sortOrder: i }),
        );
      });
      input.nearbyPlaces.forEach((np, i) => {
        stmts.push(
          db.insert(schema.propertyNearbyPlaces).values({
            propertyId: row.id,
            category: np.category,
            name: np.name,
            distanceMeters: np.distanceMeters,
            sortOrder: i,
          }),
        );
      });
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      if (ownerId === me.id) await addRole(db, me.id, "pemilik");
      if (ownerId !== me.id) {
        await notify(db, ownerId, "Listing dibuatkan untuk Anda", `Listing "${input.title}" dibuatkan oleh pengelola dan menunggu moderasi admin.`, "listing");
      }
      const admins = await db
        .select()
        .from(schema.userRoles)
        .where(eq(schema.userRoles.role, "admin"));
      for (const a of admins) {
        await notify(db, a.userId, "Listing menunggu moderasi", `Listing kos baru: ${input.title}`, "moderasi");
      }
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateProperty: defineAction({
    description:
      "Mengubah listing kos milik sendiri (atau yang dikelola sebagai admin): harga, kamar, fasilitas, foto, dan deskripsi.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      property: propertyInput,
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.id));
      const p = rows[0];
      if (!p) throw new Error("Listing tidak ditemukan.");
      if (!(await canManageProperty(me, p))) throw new Error("Anda tidak mengelola listing ini.");
      const input = args.property;
      const settings = await getSettings(db);
      if (input.photoKeys.length > (settings["maks_foto_kos"] ?? 10)) {
        throw new Error(`Maksimal ${settings["maks_foto_kos"]} foto per listing kos.`);
      }
      await db
        .update(schema.properties)
        .set({
          title: input.title,
          propertyType: input.propertyType,
          genderType: input.genderType,
          address: input.address,
          cityId: input.cityId,
          districtId: input.districtId,
          latitude: input.latitude,
          longitude: input.longitude,
          monthlyPrice: input.monthlyPrice,
          dailyPrice: input.dailyPrice,
          yearlyPrice: input.yearlyPrice,
          totalRooms: input.totalRooms,
          availableRooms: Math.min(input.availableRooms, input.totalRooms),
          description: input.description,
          extraFees: input.extraFees,
          whatsapp: input.whatsapp,
          updatedAt: new Date(),
          status:
            p.status === "penuh" && input.availableRooms > 0
              ? "aktif"
              : p.status === "aktif" && input.availableRooms === 0 && input.totalRooms > 0
                ? "penuh"
                : p.status,
        })
        .where(eq(schema.properties.id, p.id));
      await db.delete(schema.propertyFacilities).where(eq(schema.propertyFacilities.propertyId, p.id));
      await db.delete(schema.propertyPhotos).where(eq(schema.propertyPhotos.propertyId, p.id));
      await db.delete(schema.propertyNearbyPlaces).where(eq(schema.propertyNearbyPlaces.propertyId, p.id));
      const stmts: BatchItem<"sqlite">[] = [];
      input.facilities.forEach((f) => {
        stmts.push(db.insert(schema.propertyFacilities).values({ propertyId: p.id, facility: f }));
      });
      input.photoKeys.forEach((k, i) => {
        stmts.push(db.insert(schema.propertyPhotos).values({ propertyId: p.id, blobKey: k, sortOrder: i }));
      });
      input.nearbyPlaces.forEach((np, i) => {
        stmts.push(
          db.insert(schema.propertyNearbyPlaces).values({
            propertyId: p.id,
            category: np.category,
            name: np.name,
            distanceMeters: np.distanceMeters,
            sortOrder: i,
          }),
        );
      });
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setPropertyStatus: defineAction({
    description:
      "Mengubah status listing oleh pengelolanya: aktif, penuh (semua kamar terisi), atau nonaktif; listing ditolak bisa diajukan ulang ke moderasi.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      status: z.enum(["aktif", "penuh", "nonaktif", "menunggu"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.id));
      const p = rows[0];
      if (!p) throw new Error("Listing tidak ditemukan.");
      if (!(await canManageProperty(me, p))) throw new Error("Anda tidak mengelola listing ini.");
      if (args.status === "aktif" && p.status !== "nonaktif" && p.status !== "penuh") {
        throw new Error("Status listing tidak bisa diubah ke aktif dari status saat ini. Listing yang menunggu moderasi atau ditolak harus disetujui Admin/Superadmin.");
      }
      if (args.status === "menunggu" && p.status !== "ditolak" && p.status !== "nonaktif") {
        throw new Error("Hanya listing ditolak/nonaktif yang bisa diajukan ulang.");
      }
      await db
        .update(schema.properties)
        .set({ status: args.status, updatedAt: new Date() })
        .where(eq(schema.properties.id, p.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getPropertyForEdit: defineAction({
    description: "Memuat data lengkap satu listing kos untuk formulir edit pengelolanya, termasuk kunci blob foto saat ini.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
    }),
    response: z.object({
      property: z.object({
        id: z.number(),
        title: z.string(),
        propertyType: z.string(),
        genderType: z.string(),
        address: z.string(),
        cityId: z.number().nullable(),
        districtId: z.number().nullable(),
        latitude: z.number().nullable(),
        longitude: z.number().nullable(),
        monthlyPrice: z.number().nullable(),
        dailyPrice: z.number().nullable(),
        yearlyPrice: z.number().nullable(),
        totalRooms: z.number(),
        availableRooms: z.number(),
        description: z.string(),
        extraFees: z.string(),
        whatsapp: z.string(),
        facilities: z.array(z.string()),
        photoKeys: z.array(z.string()),
        photoUrls: z.array(z.string().nullable()),
        nearbyPlaces: z.array(nearbyPlaceShape),
        status: z.string(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.id));
      const p = rows[0];
      if (!p) throw new Error("Listing tidak ditemukan.");
      if (!(await canManageProperty(me, p))) throw new Error("Anda tidak mengelola listing ini.");
      const [facRows, photoRows, nearbyRows] = await Promise.all([
        db.select().from(schema.propertyFacilities).where(eq(schema.propertyFacilities.propertyId, p.id)),
        db
          .select()
          .from(schema.propertyPhotos)
          .where(eq(schema.propertyPhotos.propertyId, p.id))
          .orderBy(asc(schema.propertyPhotos.sortOrder)),
        db
          .select()
          .from(schema.propertyNearbyPlaces)
          .where(eq(schema.propertyNearbyPlaces.propertyId, p.id))
          .orderBy(asc(schema.propertyNearbyPlaces.sortOrder), asc(schema.propertyNearbyPlaces.id)),
      ]);
      return {
        property: {
          id: p.id,
          title: p.title,
          propertyType: p.propertyType,
          genderType: p.genderType,
          address: p.address,
          cityId: p.cityId,
          districtId: p.districtId,
          latitude: p.latitude,
          longitude: p.longitude,
          monthlyPrice: p.monthlyPrice,
          dailyPrice: p.dailyPrice,
          yearlyPrice: p.yearlyPrice,
          totalRooms: p.totalRooms,
          availableRooms: p.availableRooms,
          description: p.description,
          extraFees: p.extraFees,
          whatsapp: p.whatsapp,
          facilities: facRows.map((f) => f.facility),
          photoKeys: photoRows.map((f) => f.blobKey),
          photoUrls: await photoUrls(ctx, photoRows.map((f) => f.blobKey)),
          nearbyPlaces: nearbyRows.map((n) => ({
            category: n.category,
            name: n.name,
            distanceMeters: n.distanceMeters,
          })),
          status: p.status,
        },
      };
    },
  }),

  myProperties: defineAction({
    description:
      "Memuat dashboard pemilik: listing milik sendiri lengkap dengan statistik kunjungan, leads, pengajuan sewa masuk, bagi hasil, dan promosi aktif.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      own: z.array(myPropertyShape),
      incomingBookings: z.array(
        z.object({
          id: z.number(),
          propertyId: z.number(),
          propertyTitle: z.string(),
          tenantName: z.string(),
          checkInDate: z.string(),
          months: z.number(),
          note: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
      leads: z.array(
        z.object({
          id: z.number(),
          targetType: z.string(),
          targetLabel: z.string(),
          channel: z.string(),
          clickerName: z.string(),
          createdAt: z.string(),
        }),
      ),
      revenueShares: z.array(
        z.object({
          id: z.number(),
          propertyTitle: z.string(),
          rentAmount: z.number(),
          platformPercent: z.number(),
          platformAmount: z.number(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const ownRows = await db
        .select()
        .from(schema.properties)
        .where(eq(schema.properties.ownerId, me.id))
        .orderBy(desc(schema.properties.id));
      const myPropIds = ownRows.map((p) => p.id);
      const bookingRows =
        myPropIds.length > 0
          ? await db
              .select()
              .from(schema.bookings)
              .where(inArray(schema.bookings.propertyId, myPropIds))
              .orderBy(desc(schema.bookings.id))
          : [];
      const incomingBookings = [];
      for (const b of bookingRows) {
        const prop = ownRows.find((p) => p.id === b.propertyId);
        const tenantRows = await db.select().from(schema.users).where(eq(schema.users.id, b.userId));
        incomingBookings.push({
          id: b.id,
          propertyId: b.propertyId,
          propertyTitle: prop?.title ?? "Kos",
          tenantName: tenantRows[0]?.name ?? "Penyewa",
          checkInDate: b.checkInDate,
          months: b.months,
          note: b.note,
          status: b.status,
          createdAt: b.createdAt.toISOString(),
        });
      }
      const leadRows = await db
        .select()
        .from(schema.leads)
        .where(eq(schema.leads.ownerUserId, me.id))
        .orderBy(desc(schema.leads.id))
        .limit(100);
      const leads = [];
      for (const l of leadRows.slice(0, 100)) {
        let label = "";
        if (l.targetType === "kos") {
          const pr = await db.select().from(schema.properties).where(eq(schema.properties.id, l.targetId));
          label = pr[0]?.title ?? "Kos";
        } else if (l.targetType === "barang") {
          const ir = await db.select().from(schema.items).where(eq(schema.items.id, l.targetId));
          label = ir[0]?.title ?? "Barang";
        } else {
          const pr = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, l.targetId));
          label = pr[0]?.name ?? "Jasa";
        }
        const clickerRows = l.clickerUserId
          ? await db.select().from(schema.users).where(eq(schema.users.id, l.clickerUserId))
          : [];
        leads.push({
          id: l.id,
          targetType: l.targetType,
          targetLabel: label,
          channel: l.channel,
          clickerName: clickerRows[0]?.name ?? "Pengunjung (tanpa akun)",
          createdAt: l.createdAt.toISOString(),
        });
      }
      const shareRows = await db
        .select()
        .from(schema.revenueShares)
        .orderBy(desc(schema.revenueShares.id))
        .limit(100);
      const myShares = shareRows.filter(
        (s) => s.ownerId === me.id || myPropIds.includes(s.propertyId),
      );
      const revenueShares = [];
      for (const s of myShares) {
        const pr = await db.select().from(schema.properties).where(eq(schema.properties.id, s.propertyId));
        revenueShares.push({
          id: s.id,
          propertyTitle: pr[0]?.title ?? "Kos",
          rentAmount: s.rentAmount,
          platformPercent: s.platformPercent,
          platformAmount: s.platformAmount,
          status: s.status,
          createdAt: s.createdAt.toISOString(),
        });
      }
      return {
        own: await myPropertyRows(ctx, db, ownRows),
        incomingBookings,
        leads,
        revenueShares,
      };
    },
  }),

  respondBooking: defineAction({
    description:
      "Menjawab pengajuan sewa (terima/tolak). Bila diterima: kamar tersedia berkurang, dan untuk kos Pro otomatis tercatat bagi hasil dari sewa bulan pertama.",
    request: z.object({
      sessionToken: z.string().max(200),
      bookingId: z.number().int().positive(),
      accept: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true), revenueShareCreated: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; revenueShareCreated: boolean }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const bRows = await db.select().from(schema.bookings).where(eq(schema.bookings.id, args.bookingId));
      const b = bRows[0];
      if (!b) throw new Error("Pengajuan tidak ditemukan.");
      const pRows = await db.select().from(schema.properties).where(eq(schema.properties.id, b.propertyId));
      const p = pRows[0];
      if (!p) throw new Error("Kos tidak ditemukan.");
      if (!(await canManageProperty(me, p))) throw new Error("Anda tidak mengelola kos ini.");
      if (b.status !== "menunggu") throw new Error("Pengajuan ini sudah dijawab.");
      if (!args.accept) {
        await db.update(schema.bookings).set({ status: "ditolak" }).where(eq(schema.bookings.id, b.id));
        await notify(db, b.userId, "Pengajuan sewa ditolak", `Pengajuan Anda untuk ${p.title} ditolak pemilik.`, "booking");
        ctx.invalidateQueries();
        return { ok: true, revenueShareCreated: false };
      }
      if (p.availableRooms <= 0) {
        throw new Error("Kamar sudah penuh.");
      }
      // Tanpa transaksi (tipe SpaceDb SDK tidak menyediakan db.transaction),
      // balapan dicegah dengan pembaruan bersyarat (compare-and-set).
      // Urutan penting: kurangi stok DULU secara atomik — bila stok sudah
      // habis (diambil jawaban "terima" lain yang bersamaan), pengajuan
      // ini tidak jadi diterima. Setelah stok berkurang, kunci pengajuan
      // dengan syarat status masih "menunggu" agar satu pengajuan tidak
      // bisa diterima dua kali.
      const decremented = await db
        .update(schema.properties)
        .set({
          availableRooms: sql`${schema.properties.availableRooms} - 1`,
          status: sql`CASE WHEN ${schema.properties.availableRooms} - 1 <= 0 AND ${schema.properties.totalRooms} > 0 THEN 'penuh' ELSE ${schema.properties.status} END`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.properties.id, p.id),
            gt(schema.properties.availableRooms, 0),
          ),
        )
        .returning({ id: schema.properties.id });
      if (decremented.length === 0) {
        throw new Error("Kamar sudah penuh.");
      }
      const accepted = await db
        .update(schema.bookings)
        .set({ status: "diterima" })
        .where(
          and(
            eq(schema.bookings.id, b.id),
            eq(schema.bookings.status, "menunggu"),
          ),
        )
        .returning({ id: schema.bookings.id });
      if (accepted.length === 0) {
        throw new Error("Pengajuan ini sudah dijawab.");
      }
      await notify(db, b.userId, "Pengajuan sewa diterima", `Selamat, pengajuan Anda untuk ${p.title} diterima. Silakan lanjutkan komunikasi dengan pemilik.`, "booking");
      let shareCreated = false;
      if (p.tier === "pro") {
        const settings = await getSettings(db);
        const eff = effectiveMonthly(p);
        const rent = eff.value ?? 0;
        const platformPercent = settings["bagi_hasil_persen"] ?? 10;
        await db.insert(schema.revenueShares).values({
          propertyId: p.id,
          ownerId: p.ownerId,
          bookingId: b.id,
          rentAmount: rent,
          platformPercent,
          platformAmount: Math.round((rent * platformPercent) / 100),
          status: "tercatat",
          note: "Otomatis dari pengajuan sewa yang diterima",
        });
        shareCreated = true;
        await notify(db, p.ownerId, "Kamar Pro terisi lewat platform", `Bagi hasil untuk ${p.title} tercatat. Ringkasan tersedia di Keuangan pemilik.`, "bagi_hasil");
        await notifySuperadmins(db, "Bagi hasil Pro tercatat", `${p.title}: kamar terisi lewat platform.`, "bagi_hasil");
      }
      ctx.invalidateQueries();
      return { ok: true, revenueShareCreated: shareCreated };
    },
  }),

  recordFilledRoom: defineAction({
    description:
      "Mencatat kamar kos Pro yang terisi lewat platform secara manual (mis. dari laporan WhatsApp pemilik pasif) sehingga bagi hasilnya terhitung untuk Superadmin.",
    request: z.object({
      sessionToken: z.string().max(200),
      propertyId: z.number().int().positive(),
      rentAmount: z.number().int().min(0).max(2_000_000_000),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.propertyId));
      const p = rows[0];
      if (!p) throw new Error("Kos tidak ditemukan.");
      if (!(await canManageProperty(me, p))) throw new Error("Anda tidak mengelola kos ini.");
      if (p.tier !== "pro") throw new Error("Bagi hasil hanya berlaku untuk kos Pro.");
      // Kurangi stok secara atomik (compare-and-set) sebelum mencatat bagi
      // hasil, supaya dua pencatatan bersamaan tidak mengurangi stok dari
      // nilai yang sama. Bila stok sudah 0, bagi hasil tetap tercatat
      // (perilaku lama) tapi tanpa pengurangan stok.
      if (p.availableRooms > 0) {
        await db
          .update(schema.properties)
          .set({
            availableRooms: sql`${schema.properties.availableRooms} - 1`,
            status: sql`CASE WHEN ${schema.properties.availableRooms} - 1 <= 0 AND ${schema.properties.totalRooms} > 0 THEN 'penuh' ELSE ${schema.properties.status} END`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.properties.id, p.id),
              gt(schema.properties.availableRooms, 0),
            ),
          );
      }
      const settings = await getSettings(db);
      const platformPercent = settings["bagi_hasil_persen"] ?? 10;
      const inserted = await db
        .insert(schema.revenueShares)
        .values({
          propertyId: p.id,
          ownerId: p.ownerId,
          rentAmount: args.rentAmount,
          platformPercent,
          platformAmount: Math.round((args.rentAmount * platformPercent) / 100),
          status: "tercatat",
          note: args.note,
        })
        .returning({ id: schema.revenueShares.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal mencatat bagi hasil.");
      await notify(db, p.ownerId, "Kamar Pro terisi lewat platform", `Bagi hasil untuk ${p.title} tercatat sebesar Rp${Math.round((args.rentAmount * platformPercent) / 100).toLocaleString("id-ID")}.`, "bagi_hasil");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),
};

// ------------------------------------------------------------ barang & jasa

const itemInput = z.object({
  title: z.string().trim().min(3).max(120),
  categoryId: z.number().int().positive().nullable().default(null),
  price: z.number().int().min(0).max(2_000_000_000),
  condition: z.enum(["baru", "bekas", "seperti_baru"]),
  cityId: z.number().int().positive().nullable().default(null),
  districtId: z.number().int().positive().nullable().default(null),
  description: z.string().trim().max(3000).default(""),
  whatsapp: z.string().trim().max(25).default(""),
  photoKeys: z.array(z.string().max(300)).max(12).default([]),
});

const shopActions = {
  createItem: defineAction({
    description:
      "Memposting barang kos untuk dijual (status Menunggu Moderasi); peran Penjual aktif otomatis. Batas posting gratis dari pengaturan berlaku; melewati batas memakai satu slot posting berbayar yang sudah dibeli penjual (PRD v1.4), dan bila tidak punya slot, penjual diarahkan membeli slot tambahan.",
    request: z.object({
      sessionToken: z.string().max(200),
      item: itemInput,
    }),
    response: z.object({ id: z.number(), usedPaidSlot: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const settings = await getSettings(db);
      if (args.item.photoKeys.length > (settings["maks_foto_barang"] ?? 8)) {
        throw new Error(`Maksimal ${settings["maks_foto_barang"]} foto per barang.`);
      }
      const mine = await db.select().from(schema.items).where(eq(schema.items.sellerId, me.id));
      const activeCount = mine.filter((i) => i.status !== "nonaktif").length;
      // PRD v1.4 (keputusan No. 6): lewat batas gratis tidak lagi ditolak
      // mentah-mentah — pakai slot posting berbayar yang sudah dimiliki;
      // bila tidak ada, lempar penanda SLOT_HABIS agar klien menawari beli.
      let slotToUse: typeof schema.postingSlots.$inferSelect | null = null;
      if (activeCount >= (settings["batas_posting_barang_gratis"] ?? 10)) {
        const slots = await db
          .select()
          .from(schema.postingSlots)
          .where(eq(schema.postingSlots.userId, me.id))
          .orderBy(asc(schema.postingSlots.id));
        slotToUse = slots.find((s) => s.usedAt == null) ?? null;
        if (!slotToUse) {
          throw new Error(
            `SLOT_HABIS: Batas posting barang gratis tercapai (${settings["batas_posting_barang_gratis"]} barang). Beli slot posting tambahan seharga Rp${(settings["harga_slot_barang"] ?? 0).toLocaleString("id-ID")} per barang untuk posting lagi.`,
          );
        }
      }
      const inserted = await db
        .insert(schema.items)
        .values({
          sellerId: me.id,
          title: args.item.title,
          categoryId: args.item.categoryId,
          price: args.item.price,
          condition: args.item.condition,
          cityId: args.item.cityId,
          districtId: args.item.districtId,
          description: args.item.description,
          whatsapp: args.item.whatsapp || me.whatsapp || me.phone,
          status: "menunggu",
        })
        .returning({ id: schema.items.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal memposting barang.");
      if (slotToUse) {
        await db
          .update(schema.postingSlots)
          .set({ usedItemId: row.id, usedAt: new Date() })
          .where(eq(schema.postingSlots.id, slotToUse.id));
      }
      const stmts: BatchItem<"sqlite">[] = args.item.photoKeys.map((k, i) =>
        db.insert(schema.itemPhotos).values({ itemId: row.id, blobKey: k, sortOrder: i }),
      );
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      await addRole(db, me.id, "penjual");
      const admins = await db.select().from(schema.userRoles).where(eq(schema.userRoles.role, "admin"));
      for (const a of admins) {
        await notify(db, a.userId, "Barang menunggu moderasi", `Barang baru: ${args.item.title}`, "moderasi");
      }
      ctx.invalidateQueries();
      return { id: row.id, usedPaidSlot: slotToUse != null };
    },
  }),

  updateItem: defineAction({
    description: "Mengubah barang milik sendiri: judul, harga, kondisi, lokasi, deskripsi, dan foto.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      item: itemInput,
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.items).where(eq(schema.items.id, args.id));
      const it = rows[0];
      if (!it || it.sellerId !== me.id) throw new Error("Barang tidak ditemukan.");
      const settings = await getSettings(db);
      if (args.item.photoKeys.length > (settings["maks_foto_barang"] ?? 8)) {
        throw new Error(`Maksimal ${settings["maks_foto_barang"]} foto per barang.`);
      }
      await db
        .update(schema.items)
        .set({
          title: args.item.title,
          categoryId: args.item.categoryId,
          price: args.item.price,
          condition: args.item.condition,
          cityId: args.item.cityId,
          districtId: args.item.districtId,
          description: args.item.description,
          whatsapp: args.item.whatsapp,
        })
        .where(eq(schema.items.id, it.id));
      await db.delete(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, it.id));
      const stmts: BatchItem<"sqlite">[] = args.item.photoKeys.map((k, i) =>
        db.insert(schema.itemPhotos).values({ itemId: it.id, blobKey: k, sortOrder: i }),
      );
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setItemStatus: defineAction({
    description:
      "Mengubah status barang milik sendiri: terjual, nonaktif, aktif kembali, atau ajukan ulang (menunggu) setelah ditolak.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      status: z.enum(["terjual", "nonaktif", "aktif", "menunggu"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.items).where(eq(schema.items.id, args.id));
      const it = rows[0];
      if (!it || it.sellerId !== me.id) throw new Error("Barang tidak ditemukan.");
      if (args.status === "aktif" && it.status !== "nonaktif" && it.status !== "terjual") {
        throw new Error("Status barang tidak bisa diubah ke aktif dari status saat ini.");
      }
      if (args.status === "menunggu" && it.status !== "ditolak" && it.status !== "nonaktif") {
        throw new Error("Hanya barang ditolak/nonaktif yang bisa diajukan ulang.");
      }
      await db.update(schema.items).set({ status: args.status }).where(eq(schema.items.id, it.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  myItems: defineAction({
    description: "Mendaftar semua barang milik penjual yang masuk beserta status, kunjungan, leads, dan promosi aktifnya, plus info kuota posting: batas gratis, jumlah terpakai, harga slot tambahan, slot berbayar yang tersedia, dan pembelian slot yang menunggu verifikasi (PRD v1.4).",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      posting: z.object({
        freeLimit: z.number(),
        usedCount: z.number(),
        slotPrice: z.number(),
        unusedSlots: z.number(),
        pendingSlotPayments: z.number(),
      }),
      items: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          price: z.number(),
          condition: z.string(),
          status: z.string(),
          moderationNote: z.string(),
          views: z.number(),
          leads: z.number(),
          photoUrl: z.string().nullable(),
          promotions: z.record(z.string(), z.string()),
          photoKeys: z.array(z.string()),
          categoryId: z.number().nullable(),
          cityId: z.number().nullable(),
          districtId: z.number().nullable(),
          description: z.string(),
          whatsapp: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const settings = await getSettings(db);
      const rows = await db
        .select()
        .from(schema.items)
        .where(eq(schema.items.sellerId, me.id))
        .orderBy(desc(schema.items.id));
      const slotRows = await db
        .select()
        .from(schema.postingSlots)
        .where(eq(schema.postingSlots.userId, me.id));
      const myTxs = await db
        .select()
        .from(schema.paymentTransactions)
        .where(eq(schema.paymentTransactions.userId, me.id));
      const posting = {
        freeLimit: settings["batas_posting_barang_gratis"] ?? 10,
        usedCount: rows.filter((i) => i.status !== "nonaktif").length,
        slotPrice: settings["harga_slot_barang"] ?? 0,
        unusedSlots: slotRows.filter((s) => s.usedAt == null).length,
        pendingSlotPayments: myTxs.filter((t) => t.kind === "slot_barang" && t.status === "menunggu").length,
      };
      const out = [];
      for (const it of rows) {
        const photos = await db
          .select()
          .from(schema.itemPhotos)
          .where(eq(schema.itemPhotos.itemId, it.id))
          .orderBy(asc(schema.itemPhotos.sortOrder));
        const urls = photos.length > 0 ? await photoUrls(ctx, [photos[0]!.blobKey]) : [];
        const leadRows = await db
          .select()
          .from(schema.leads)
          .where(and(eq(schema.leads.targetType, "barang"), eq(schema.leads.targetId, it.id)));
        out.push({
          id: it.id,
          title: it.title,
          price: it.price,
          condition: it.condition,
          status: it.status,
          moderationNote: it.moderationNote,
          views: it.views,
          leads: leadRows.length,
          photoUrl: urls[0] ?? null,
          promotions: await activePromotions(db, "barang", it.id),
          photoKeys: photos.map((p) => p.blobKey),
          categoryId: it.categoryId,
          cityId: it.cityId,
          districtId: it.districtId,
          description: it.description,
          whatsapp: it.whatsapp,
        });
      }
      return { posting, items: out };
    },
  }),

  getSellerShop: defineAction({
    description: "Membuka halaman toko penjual: profil toko dan semua barang aktifnya.",
    request: z.object({ sellerId: z.number().int().positive() }),
    response: z.object({
      shop: z.object({
        sellerId: z.number(),
        sellerName: z.string(),
        shopName: z.string(),
        verified: z.boolean(),
        since: z.string(),
        items: z.array(
          z.object({
            id: z.number(),
            title: z.string(),
            price: z.number(),
            condition: z.string(),
            photoUrl: z.string().nullable(),
          }),
        ),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const sellerRows = await db.select().from(schema.users).where(eq(schema.users.id, args.sellerId));
      const seller = sellerRows[0];
      if (!seller) throw new Error("Penjual tidak ditemukan.");
      const profileRows = await db
        .select()
        .from(schema.userProfiles)
        .where(eq(schema.userProfiles.userId, seller.id));
      const itemRows = await db
        .select()
        .from(schema.items)
        .where(and(eq(schema.items.sellerId, seller.id), eq(schema.items.status, "aktif")))
        .orderBy(desc(schema.items.id));
      const items = [];
      for (const it of itemRows) {
        const photos = await db
          .select()
          .from(schema.itemPhotos)
          .where(eq(schema.itemPhotos.itemId, it.id))
          .orderBy(asc(schema.itemPhotos.sortOrder))
          .limit(1);
        const first = photos[0];
        const urls = first ? await photoUrls(ctx, [first.blobKey]) : [];
        items.push({
          id: it.id,
          title: it.title,
          price: it.price,
          condition: it.condition,
          photoUrl: urls[0] ?? null,
        });
      }
      return {
        shop: {
          sellerId: seller.id,
          sellerName: seller.name,
          shopName: profileRows[0]?.shopName ?? "",
          verified: seller.verified,
          since: seller.createdAt.toISOString(),
          items,
        },
      };
    },
  }),

  // ------------------------------------------- jasa platform (staf)
  saveProvider: defineAction({
    description:
      "Admin/Superadmin membuat atau memperbarui profil layanan jasa platform (laundry/cleaning) — sejak PRD v1.3 jasa dikelola langsung platform, tidak ada pendaftaran mitra mandiri. Bila providerId diisi, profil itu yang diubah; bila kosong, profil baru dibuat. Termasuk foto hasil kerja.",
    request: z.object({
      sessionToken: z.string().max(200),
      providerId: z.number().int().positive().optional(),
      provider: z.object({
        name: z.string().trim().min(3).max(100),
        kind: z.enum(["laundry", "cleaning"]),
        description: z.string().trim().max(3000).default(""),
        cityId: z.number().int().positive().nullable().default(null),
        districtId: z.number().int().positive().nullable().default(null),
        serviceArea: z.string().trim().max(300).default(""),
        hours: z.string().trim().max(120).default(""),
        whatsapp: z.string().trim().max(25).default(""),
        photoKeys: z.array(z.string().max(300)).max(10).default([]),
      }),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const input = args.provider;
      let providerId: number;
      if (args.providerId != null) {
        const existing = await db
          .select()
          .from(schema.serviceProviders)
          .where(eq(schema.serviceProviders.id, args.providerId));
        const target = existing[0];
        if (!target) throw new Error("Profil layanan jasa tidak ditemukan.");
        providerId = target.id;
        await db
          .update(schema.serviceProviders)
          .set({
            name: input.name,
            kind: input.kind,
            description: input.description,
            cityId: input.cityId,
            districtId: input.districtId,
            serviceArea: input.serviceArea,
            hours: input.hours,
            whatsapp: input.whatsapp || me.whatsapp || me.phone,
          })
          .where(eq(schema.serviceProviders.id, target.id));
        await db.delete(schema.providerPhotos).where(eq(schema.providerPhotos.providerId, target.id));
      } else {
        const inserted = await db
          .insert(schema.serviceProviders)
          .values({
            userId: me.id,
            name: input.name,
            kind: input.kind,
            description: input.description,
            cityId: input.cityId,
            districtId: input.districtId,
            serviceArea: input.serviceArea,
            hours: input.hours,
            whatsapp: input.whatsapp || me.whatsapp || me.phone,
          })
          .returning({ id: schema.serviceProviders.id });
        const row = inserted[0];
        if (!row) throw new Error("Gagal menyimpan profil layanan jasa.");
        providerId = row.id;
      }
      const stmts: BatchItem<"sqlite">[] = input.photoKeys.map((k, i) =>
        db.insert(schema.providerPhotos).values({ providerId, blobKey: k, sortOrder: i }),
      );
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      await audit(db, me.id, "jasa_profil_simpan", `${input.name} (#${providerId})`);
      ctx.invalidateQueries();
      return { id: providerId };
    },
  }),

  saveService: defineAction({
    description: "Admin/Superadmin menambah atau mengubah satu layanan pada profil jasa platform (nama, harga, satuan, status aktif).",
    request: z.object({
      sessionToken: z.string().max(200),
      providerId: z.number().int().positive(),
      serviceId: z.number().int().positive().optional(),
      name: z.string().trim().min(2).max(100),
      price: z.number().int().min(0).max(2_000_000_000),
      unit: z.string().trim().max(40).default(""),
      active: z.boolean().default(true),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const provRows = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, args.providerId));
      const prov = provRows[0];
      if (!prov) throw new Error("Profil layanan jasa tidak ditemukan.");
      if (args.serviceId != null) {
        await db
          .update(schema.services)
          .set({ name: args.name, price: args.price, unit: args.unit, active: args.active })
          .where(eq(schema.services.id, args.serviceId));
        ctx.invalidateQueries();
        return { id: args.serviceId };
      }
      const inserted = await db
        .insert(schema.services)
        .values({
          providerId: prov.id,
          name: args.name,
          price: args.price,
          unit: args.unit,
          active: args.active,
        })
        .returning({ id: schema.services.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menyimpan layanan.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteService: defineAction({
    description: "Admin/Superadmin menghapus satu layanan dari profil jasa platform.",
    request: z.object({
      sessionToken: z.string().max(200),
      serviceId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const svcRows = await db.select().from(schema.services).where(eq(schema.services.id, args.serviceId));
      const svc = svcRows[0];
      if (!svc) throw new Error("Layanan tidak ditemukan.");
      await db.delete(schema.services).where(eq(schema.services.id, svc.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminServicePanel: defineAction({
    description:
      "Memuat panel Kelola Jasa untuk Admin/Superadmin: semua profil jasa platform beserta layanannya, semua pesanan jasa masuk, total pendapatan jasa dari pesanan selesai (tanpa komisi — jasa dikelola platform), data pekerja lapangan/vendor beserta gaji bulanannya, dan riwayat pembayaran gaji sebagai biaya operasional (PRD v1.4).",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      providers: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          kind: z.string(),
          description: z.string(),
          cityId: z.number().nullable(),
          districtId: z.number().nullable(),
          serviceArea: z.string(),
          hours: z.string(),
          whatsapp: z.string(),
          status: z.string(),
          photoKeys: z.array(z.string()),
          photoUrls: z.array(z.string().nullable()),
          rating: z.number().nullable(),
          reviewCount: z.number(),
          services: z.array(
            z.object({
              id: z.number(),
              name: z.string(),
              price: z.number(),
              unit: z.string(),
              active: z.boolean(),
            }),
          ),
        }),
      ),
      orders: z.array(
        z.object({
          id: z.number(),
          customerName: z.string(),
          providerId: z.number(),
          providerName: z.string(),
          serviceName: z.string(),
          qty: z.number(),
          total: z.number(),
          scheduleDate: z.string(),
          address: z.string(),
          note: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
      totalRevenue: z.number(),
      workers: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          phone: z.string(),
          kind: z.string(),
          area: z.string(),
          monthlySalary: z.number(),
          status: z.string(),
          note: z.string(),
          paidPeriods: z.array(z.string()),
          totalPaid: z.number(),
        }),
      ),
      salaryPayments: z.array(
        z.object({
          id: z.number(),
          workerId: z.number(),
          workerName: z.string(),
          period: z.string(),
          amount: z.number(),
          note: z.string(),
          createdAt: z.string(),
        }),
      ),
      totalSalaryPaid: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const provRows = await db
        .select()
        .from(schema.serviceProviders)
        .orderBy(asc(schema.serviceProviders.id));
      const providers = [];
      for (const prov of provRows) {
        const [photoRows, svcRows, revRows] = await Promise.all([
          db
            .select()
            .from(schema.providerPhotos)
            .where(eq(schema.providerPhotos.providerId, prov.id))
            .orderBy(asc(schema.providerPhotos.sortOrder)),
          db.select().from(schema.services).where(eq(schema.services.providerId, prov.id)),
          db.select().from(schema.reviews).where(eq(schema.reviews.providerId, prov.id)),
        ]);
        providers.push({
          id: prov.id,
          name: prov.name,
          kind: prov.kind,
          description: prov.description,
          cityId: prov.cityId,
          districtId: prov.districtId,
          serviceArea: prov.serviceArea,
          hours: prov.hours,
          whatsapp: prov.whatsapp,
          status: prov.status,
          photoKeys: photoRows.map((p) => p.blobKey),
          photoUrls: await photoUrls(ctx, photoRows.map((p) => p.blobKey)),
          rating:
            revRows.length > 0
              ? Math.round((revRows.reduce((s, r) => s + r.rating, 0) / revRows.length) * 10) / 10
              : null,
          reviewCount: revRows.length,
          services: svcRows.map((s) => ({
            id: s.id,
            name: s.name,
            price: s.price,
            unit: s.unit,
            active: s.active,
          })),
        });
      }
      const orderRows = await db
        .select()
        .from(schema.serviceOrders)
        .orderBy(desc(schema.serviceOrders.id))
        .limit(200);
      const orders = [];
      let totalRevenue = 0;
      for (const o of orderRows) {
        const custRows = await db.select().from(schema.users).where(eq(schema.users.id, o.customerId));
        if (o.status === "selesai") totalRevenue += o.total;
        orders.push({
          id: o.id,
          customerName: custRows[0]?.name ?? "Pelanggan",
          providerId: o.providerId,
          providerName: provRows.find((p) => p.id === o.providerId)?.name ?? "Layanan jasa",
          serviceName: o.serviceName,
          qty: o.qty,
          total: o.total,
          scheduleDate: o.scheduleDate,
          address: o.address,
          note: o.note,
          status: o.status,
          createdAt: o.createdAt.toISOString(),
        });
      }
      // Pekerja lapangan (vendor) + pembayaran gaji bulanan (biaya operasional).
      const workerRows = await db
        .select()
        .from(schema.fieldWorkers)
        .orderBy(asc(schema.fieldWorkers.id));
      const payRows = await db
        .select()
        .from(schema.salaryPayments)
        .orderBy(desc(schema.salaryPayments.id))
        .limit(200);
      const workers = workerRows.map((w) => {
        const mine = payRows.filter((p) => p.workerId === w.id);
        return {
          id: w.id,
          name: w.name,
          phone: w.phone,
          kind: w.kind,
          area: w.area,
          monthlySalary: w.monthlySalary,
          status: w.status,
          note: w.note,
          paidPeriods: mine.map((p) => p.period),
          totalPaid: mine.reduce((s, p) => s + p.amount, 0),
        };
      });
      const salaryPayments = payRows.map((p) => ({
        id: p.id,
        workerId: p.workerId,
        workerName: workerRows.find((w) => w.id === p.workerId)?.name ?? "Pekerja",
        period: p.period,
        amount: p.amount,
        note: p.note,
        createdAt: p.createdAt.toISOString(),
      }));
      const totalSalaryPaid = payRows.reduce((s, p) => s + p.amount, 0);
      return { providers, orders, totalRevenue, workers, salaryPayments, totalSalaryPaid };
    },
  }),

  updateServiceOrderStatus: defineAction({
    description:
      "Admin/Superadmin mengubah status pesanan jasa platform: konfirmasi, kerjakan, selesai, atau batalkan (dengan notifikasi ke pelanggan).",
    request: z.object({
      sessionToken: z.string().max(200),
      orderId: z.number().int().positive(),
      status: z.enum(["dikonfirmasi", "dikerjakan", "selesai", "dibatalkan"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.serviceOrders).where(eq(schema.serviceOrders.id, args.orderId));
      const o = rows[0];
      if (!o) throw new Error("Pesanan tidak ditemukan.");
      const allowed: Record<string, string[]> = {
        menunggu: ["dikonfirmasi", "dibatalkan"],
        dikonfirmasi: ["dikerjakan", "dibatalkan"],
        dikerjakan: ["selesai"],
        selesai: [],
        dibatalkan: [],
      };
      if (!(allowed[o.status] ?? []).includes(args.status)) {
        throw new Error(`Status tidak bisa diubah dari ${o.status} ke ${args.status}.`);
      }
      await db
        .update(schema.serviceOrders)
        .set({
          status: args.status,
          // Tanggal kejadian selesai dicatat agar laporan keuangan bisa
          // mengelompokkan pendapatan jasa berdasarkan tanggal selesai,
          // bukan tanggal pesanan dibuat.
          ...(args.status === "selesai" ? { completedAt: new Date() } : {}),
        })
        .where(eq(schema.serviceOrders.id, o.id));
      const label: Record<string, string> = {
        dikonfirmasi: "dikonfirmasi tim adakamar",
        dikerjakan: "sedang dikerjakan tim adakamar",
        selesai: "selesai — silakan beri ulasan",
        dibatalkan: "dibatalkan tim adakamar",
      };
      await notify(db, o.customerId, "Status pesanan jasa berubah", `${o.serviceName}: ${label[args.status] ?? args.status}.`, "pesanan");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveFieldWorker: defineAction({
    description:
      "Admin/Superadmin menambah atau mengubah data pekerja lapangan jasa (vendor): nama, kontak, jenis pekerjaan (laundry/cleaning/umum), wilayah tugas, gaji bulanan, status, dan catatan. Pekerja digaji bulanan, bukan per pesanan (PRD v1.4, keputusan No. 29).",
    request: z.object({
      sessionToken: z.string().max(200),
      workerId: z.number().int().positive().optional(),
      worker: z.object({
        name: z.string().trim().min(2).max(100),
        phone: z.string().trim().max(25).default(""),
        kind: z.enum(["laundry", "cleaning", "umum"]),
        area: z.string().trim().max(200).default(""),
        monthlySalary: z.number().int().min(0).max(2_000_000_000),
        status: z.enum(["aktif", "nonaktif"]).default("aktif"),
        note: z.string().trim().max(500).default(""),
      }),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const w = args.worker;
      if (args.workerId != null) {
        const rows = await db.select().from(schema.fieldWorkers).where(eq(schema.fieldWorkers.id, args.workerId));
        const target = rows[0];
        if (!target) throw new Error("Data pekerja tidak ditemukan.");
        await db
          .update(schema.fieldWorkers)
          .set({
            name: w.name,
            phone: w.phone,
            kind: w.kind,
            area: w.area,
            monthlySalary: w.monthlySalary,
            status: w.status,
            note: w.note,
          })
          .where(eq(schema.fieldWorkers.id, target.id));
        await audit(db, me.id, "pekerja_ubah", `${w.name} (#${target.id})`);
        ctx.invalidateQueries();
        return { id: target.id };
      }
      const inserted = await db
        .insert(schema.fieldWorkers)
        .values({
          name: w.name,
          phone: w.phone,
          kind: w.kind,
          area: w.area,
          monthlySalary: w.monthlySalary,
          status: w.status,
          note: w.note,
        })
        .returning({ id: schema.fieldWorkers.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menyimpan data pekerja.");
      await audit(db, me.id, "pekerja_tambah", `${w.name} (#${row.id})`);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteFieldWorker: defineAction({
    description:
      "Admin/Superadmin menghapus data pekerja lapangan. Bila pekerja punya riwayat pembayaran gaji, data TIDAK dihapus permanen: statusnya diubah menjadi nonaktif agar riwayat gaji tetap tersimpan sebagai biaya operasional; mode hasil memberitahu klien mana yang terjadi. Pekerja tanpa riwayat gaji dihapus permanen.",
    request: z.object({
      sessionToken: z.string().max(200),
      workerId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true), mode: z.enum(["dihapus", "dinonaktifkan"]) }),
    async handler(ctx, args): Promise<{ ok: true; mode: "dihapus" | "dinonaktifkan" }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.fieldWorkers).where(eq(schema.fieldWorkers.id, args.workerId));
      const w = rows[0];
      if (!w) throw new Error("Data pekerja tidak ditemukan.");
      const pays = await db
        .select()
        .from(schema.salaryPayments)
        .where(eq(schema.salaryPayments.workerId, w.id));
      if (pays.length > 0) {
        // Riwayat gaji adalah catatan keuangan: jangan ikut terhapus.
        // Hapus di sini berarti menonaktifkan pekerja saja.
        await db
          .update(schema.fieldWorkers)
          .set({ status: "nonaktif" })
          .where(eq(schema.fieldWorkers.id, w.id));
        await audit(db, me.id, "pekerja_nonaktif", `${w.name} (#${w.id}) — punya ${pays.length} riwayat gaji, tidak dihapus permanen`);
        ctx.invalidateQueries();
        return { ok: true, mode: "dinonaktifkan" };
      }
      await db.delete(schema.fieldWorkers).where(eq(schema.fieldWorkers.id, w.id));
      await audit(db, me.id, "pekerja_hapus", `${w.name} (#${w.id})`);
      ctx.invalidateQueries();
      return { ok: true, mode: "dihapus" };
    },
  }),

  recordSalaryPayment: defineAction({
    description:
      "Admin/Superadmin mencatat pembayaran gaji bulanan satu pekerja lapangan untuk satu periode bulan (format YYYY-MM); tercatat sebagai biaya operasional platform. Satu pekerja hanya bisa dicatat satu kali per periode.",
    request: z.object({
      sessionToken: z.string().max(200),
      workerId: z.number().int().positive(),
      period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Periode harus format YYYY-MM."),
      amount: z.number().int().min(1).max(2_000_000_000),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.fieldWorkers).where(eq(schema.fieldWorkers.id, args.workerId));
      const w = rows[0];
      if (!w) throw new Error("Data pekerja tidak ditemukan.");
      const existing = await db
        .select()
        .from(schema.salaryPayments)
        .where(
          and(
            eq(schema.salaryPayments.workerId, w.id),
            eq(schema.salaryPayments.period, args.period),
          ),
        );
      if (existing.length > 0) {
        throw new Error(`Gaji ${w.name} untuk periode ${args.period} sudah tercatat.`);
      }
      const inserted = await db
        .insert(schema.salaryPayments)
        .values({ workerId: w.id, period: args.period, amount: args.amount, note: args.note })
        .returning({ id: schema.salaryPayments.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal mencatat pembayaran gaji.");
      await audit(db, me.id, "gaji_catat", `${w.name} ${args.period} Rp${args.amount}`);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  // ---------------------------------------------------------- verifikasi
  submitVerification: defineAction({
    description:
      "Mengajukan verifikasi identitas (dokumen + selfie yang sudah diunggah) ke antrean Admin; status akun menjadi Menunggu Verifikasi.",
    request: z.object({
      sessionToken: z.string().max(200),
      docType: z.string().trim().max(40).default("KTP"),
      docBlobKey: z.string().min(3).max(300),
      selfieBlobKey: z.string().max(300).nullable().default(null),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const pending = await db
        .select()
        .from(schema.verificationRequests)
        .where(
          and(
            eq(schema.verificationRequests.userId, me.id),
            eq(schema.verificationRequests.status, "menunggu"),
          ),
        );
      if (pending.length > 0) throw new Error("Pengajuan verifikasi Anda masih menunggu pemeriksaan.");
      await db.insert(schema.verificationRequests).values({
        userId: me.id,
        docType: args.docType,
        docBlobKey: args.docBlobKey,
        selfieBlobKey: args.selfieBlobKey,
      });
      const admins = await db.select().from(schema.userRoles).where(eq(schema.userRoles.role, "admin"));
      for (const a of admins) {
        await notify(db, a.userId, "Pengajuan verifikasi baru", `${me.name} mengajukan verifikasi identitas.`, "verifikasi");
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  myVerificationStatus: defineAction({
    description: "Memuat status verifikasi identitas pengguna yang masuk dan pengajuan terakhirnya.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      verified: z.boolean(),
      latest: z
        .object({
          status: z.string(),
          note: z.string(),
          createdAt: z.string(),
        })
        .nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.verificationRequests)
        .where(eq(schema.verificationRequests.userId, me.id))
        .orderBy(desc(schema.verificationRequests.id))
        .limit(1);
      const latest = rows[0];
      return {
        verified: me.verified,
        latest: latest
          ? { status: latest.status, note: latest.note, createdAt: latest.createdAt.toISOString() }
          : null,
      };
    },
  }),

  // ---------------------------------------------------------- promosi & pembayaran
  buyPromotion: defineAction({
    description:
      "Membeli paket promosi (iklan kos unggulan/premium/halaman utama, boost barang, atau paket 10 boost) dengan pembayaran manual transfer/QRIS; membuat transaksi berstatus Menunggu Pembayaran yang diverifikasi Superadmin sebelum promosi aktif. Kode voucher aktif memberi potongan. Jasa platform tidak menjual paket promosi sejak dikelola Admin/Superadmin (PRD v1.3).",
    request: z.object({
      sessionToken: z.string().max(200),
      packageKey: z.enum([
        "highlight_7",
        "highlight_30",
        "premium_30",
        "homepage_kos_7",
        "boost_7",
        "boost_30",
        "homepage_barang",
        "paket_10_boost",
      ]),
      targetType: z.enum(["kos", "barang", "jasa"]),
      targetId: z.number().int().positive(),
      method: z.string().trim().max(40).default("transfer"),
      proofBlobKey: z.string().max(300).nullable().default(null),
      couponCode: z.string().trim().max(40).default(""),
    }),
    response: z.object({ transactionId: z.number(), code: z.string(), amount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const settings = await getSettings(db);
      const pkgDef: Record<
        string,
        { priceKey: string; name: string; kind: "iklan_kos" | "boost_barang" | "promo_jasa" }
      > = {
        highlight_7: { priceKey: "harga_highlight_7", name: "Kos Highlight 7 hari", kind: "iklan_kos" },
        highlight_30: { priceKey: "harga_highlight_30", name: "Kos Highlight 30 hari", kind: "iklan_kos" },
        premium_30: { priceKey: "harga_premium_30", name: "Kos Premium 30 hari", kind: "iklan_kos" },
        homepage_kos_7: { priceKey: "harga_homepage_kos_7", name: "Kos di Halaman Utama 7 hari", kind: "iklan_kos" },
        boost_7: { priceKey: "harga_boost_7", name: "Boost Barang 7 hari", kind: "boost_barang" },
        boost_30: { priceKey: "harga_boost_30", name: "Boost Barang 30 hari", kind: "boost_barang" },
        homepage_barang: { priceKey: "harga_homepage_barang", name: "Barang di Halaman Utama", kind: "boost_barang" },
        paket_10_boost: { priceKey: "harga_paket_10_boost", name: "Paket 10 Iklan Unggulan Barang", kind: "boost_barang" },
      };
      const def = pkgDef[args.packageKey];
      if (!def) throw new Error("Paket tidak dikenal.");
      const expectedTarget = def.kind === "iklan_kos" ? "kos" : def.kind === "boost_barang" ? "barang" : "jasa";
      if (args.targetType !== expectedTarget) throw new Error("Paket tidak cocok dengan target promosi.");
      // Kepemilikan target
      if (args.targetType === "kos") {
        const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.targetId));
        const p = rows[0];
        if (!p || !(await canManageProperty(me, p))) throw new Error("Kos tidak ditemukan atau bukan milik Anda.");
      } else if (args.targetType === "barang") {
        const rows = await db.select().from(schema.items).where(eq(schema.items.id, args.targetId));
        const it = rows[0];
        if (!it || it.sellerId !== me.id) throw new Error("Barang tidak ditemukan atau bukan milik Anda.");
      } else {
        // Target jasa tidak lagi bisa dibeli paketnya (jasa dikelola
        // platform); cabang ini hanya pengaman bila targetType=jasa.
        throw new Error("Paket promosi untuk jasa tidak lagi dijual — jasa dikelola langsung oleh tim adakamar.");
      }
      let amount = settings[def.priceKey] ?? 0;
      if (amount <= 0) {
        throw new Error("Harga paket ini belum diatur Superadmin, jadi belum bisa dibeli.");
      }
      // Satu voucher hanya sekali per pengguna (migrasi 0014): cek
      // pemakaian sebelumnya sebelum potongan dihitung.
      let usedCoupon: typeof schema.coupons.$inferSelect | null = null;
      if (args.couponCode) {
        const coupons = await db
          .select()
          .from(schema.coupons)
          .where(eq(schema.coupons.code, args.couponCode.toUpperCase()));
        const c = coupons[0];
        if (!c || !c.active) throw new Error("Kode voucher tidak valid atau sudah tidak aktif.");
        const used = await db
          .select({ id: schema.couponRedemptions.id })
          .from(schema.couponRedemptions)
          .where(
            and(
              eq(schema.couponRedemptions.couponId, c.id),
              eq(schema.couponRedemptions.userId, me.id),
            ),
          );
        if (used.length > 0) throw new Error("Kode voucher ini sudah pernah Anda pakai.");
        usedCoupon = c;
        amount = Math.round(amount * (1 - c.discountPercent / 100));
      }
      const code = `AKM-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
      const inserted = await db
        .insert(schema.paymentTransactions)
        .values({
          code,
          userId: me.id,
          kind: def.kind,
          packageKey: args.packageKey,
          packageName: def.name,
          targetType: args.targetType,
          targetId: args.targetId,
          amount,
          method: args.method,
          status: "menunggu",
          proofBlobKey: args.proofBlobKey,
        })
        .returning({ id: schema.paymentTransactions.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal membuat transaksi.");
      if (usedCoupon) {
        await db.insert(schema.couponRedemptions).values({
          couponId: usedCoupon.id,
          userId: me.id,
          transactionId: row.id,
        });
      }
      await notifySuperadmins(db, "Pembayaran menunggu verifikasi", `${def.name} — ${code}.`, "pembayaran");
      ctx.invalidateQueries();
      return { transactionId: row.id, code, amount };
    },
  }),

  buyPostingSlot: defineAction({
    description:
      "Membeli satu slot posting barang tambahan (PRD v1.4, keputusan No. 6) dengan pembayaran manual transfer/QRIS seharga pengaturan harga_slot_barang; membuat transaksi Slot Posting Barang Tambahan berstatus Menunggu Pembayaran. Slot aktif setelah Superadmin memverifikasi pembayaran, lalu terpakai otomatis pada posting barang berikutnya yang melewati batas gratis.",
    request: z.object({
      sessionToken: z.string().max(200),
      method: z.string().trim().max(40).default("transfer"),
      proofBlobKey: z.string().max(300).nullable().default(null),
    }),
    response: z.object({ transactionId: z.number(), code: z.string(), amount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const settings = await getSettings(db);
      const amount = settings["harga_slot_barang"] ?? 0;
      if (amount <= 0) {
        throw new Error("Harga slot posting tambahan belum diatur Superadmin, jadi belum bisa dibeli.");
      }
      const code = `AKM-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
      const inserted = await db
        .insert(schema.paymentTransactions)
        .values({
          code,
          userId: me.id,
          kind: "slot_barang",
          packageKey: "slot_barang",
          packageName: "Slot Posting Barang Tambahan",
          targetType: "barang",
          targetId: 0,
          amount,
          method: args.method,
          status: "menunggu",
          proofBlobKey: args.proofBlobKey,
        })
        .returning({ id: schema.paymentTransactions.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal membuat transaksi slot posting.");
      await notifySuperadmins(db, "Pembayaran menunggu verifikasi", `Slot Posting Barang Tambahan — ${code}.`, "pembayaran");
      ctx.invalidateQueries();
      return { transactionId: row.id, code, amount };
    },
  }),

  attachPaymentProof: defineAction({
    description: "Mengunggah/menempelkan bukti pembayaran (kunci blob foto) ke transaksi yang masih menunggu verifikasi.",
    request: z.object({
      sessionToken: z.string().max(200),
      transactionId: z.number().int().positive(),
      proofBlobKey: z.string().min(3).max(300),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db.select().from(schema.paymentTransactions).where(eq(schema.paymentTransactions.id, args.transactionId));
      const tx = rows[0];
      if (!tx || tx.userId !== me.id) throw new Error("Transaksi tidak ditemukan.");
      if (tx.status !== "menunggu") throw new Error("Transaksi ini sudah diproses.");
      await db
        .update(schema.paymentTransactions)
        .set({ proofBlobKey: args.proofBlobKey })
        .where(eq(schema.paymentTransactions.id, tx.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  myTransactions: defineAction({
    description: "Mendaftar transaksi pembelian paket promosi milik pengguna yang masuk beserta status verifikasinya, dan kredit promosi yang belum terpakai.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      transactions: z.array(
        z.object({
          id: z.number(),
          code: z.string(),
          packageName: z.string(),
          kind: z.string(),
          targetType: z.string(),
          targetId: z.number(),
          amount: z.number(),
          status: z.string(),
          hasProof: z.boolean(),
          createdAt: z.string(),
        }),
      ),
      credits: z.array(
        z.object({
          id: z.number(),
          targetType: z.string(),
          kind: z.string(),
          days: z.number(),
          used: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const rows = await db
        .select()
        .from(schema.paymentTransactions)
        .where(eq(schema.paymentTransactions.userId, me.id))
        .orderBy(desc(schema.paymentTransactions.id));
      const creditRows = await db
        .select()
        .from(schema.promoCredits)
        .where(eq(schema.promoCredits.userId, me.id))
        .orderBy(desc(schema.promoCredits.id));
      return {
        transactions: rows.map((t) => ({
          id: t.id,
          code: t.code,
          packageName: t.packageName,
          kind: t.kind,
          targetType: t.targetType,
          targetId: t.targetId,
          amount: t.amount,
          status: t.status,
          hasProof: t.proofBlobKey != null,
          createdAt: t.createdAt.toISOString(),
        })),
        credits: creditRows.map((c) => ({
          id: c.id,
          targetType: c.targetType,
          kind: c.kind,
          days: c.days,
          used: c.usedAt != null,
        })),
      };
    },
  }),

  applyPromoCredit: defineAction({
    description: "Memakai satu kredit promosi (dari Paket 10) ke barang milik sendiri; boost langsung aktif tanpa pembayaran baru.",
    request: z.object({
      sessionToken: z.string().max(200),
      creditId: z.number().int().positive(),
      targetId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      const creditRows = await db.select().from(schema.promoCredits).where(eq(schema.promoCredits.id, args.creditId));
      const credit = creditRows[0];
      if (!credit || credit.userId !== me.id) throw new Error("Kredit tidak ditemukan.");
      if (credit.usedAt != null) throw new Error("Kredit ini sudah terpakai.");
      const itemRows = await db.select().from(schema.items).where(eq(schema.items.id, args.targetId));
      const item = itemRows[0];
      if (!item || item.sellerId !== me.id) throw new Error("Barang bukan milik Anda.");
      const now = new Date();
      const ends = new Date(now.getTime() + credit.days * 24 * 3600 * 1000);
      await db.insert(schema.promotions).values({
        transactionId: credit.transactionId,
        targetType: credit.targetType,
        targetId: args.targetId,
        kind: credit.kind,
        startsAt: now,
        endsAt: ends,
      });
      await db
        .update(schema.promoCredits)
        .set({ usedTargetId: args.targetId, usedAt: now })
        .where(eq(schema.promoCredits.id, credit.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
};

// ------------------------------------------------------------ staf

const PROMO_ACTIVATION: Record<
  string,
  { kind: "highlight" | "premium" | "homepage" | "boost"; days: number } | { credits: number; kind: "boost"; days: number }
> = {
  highlight_7: { kind: "highlight", days: 7 },
  highlight_30: { kind: "highlight", days: 30 },
  premium_30: { kind: "premium", days: 30 },
  homepage_kos_7: { kind: "homepage", days: 7 },
  boost_7: { kind: "boost", days: 7 },
  boost_30: { kind: "boost", days: 30 },
  homepage_barang: { kind: "homepage", days: 7 },
  // Transaksi promo jasa lama (sebelum PRD v1.3) yang masih menunggu tetap
  // bisa diverifikasi dan diaktifkan; paketnya sendiri sudah tidak dijual.
  promo_jasa_30: { kind: "boost", days: 30 },
  paket_10_boost: { credits: 10, kind: "boost", days: 7 },
};

const staffActions = {
  staffOverview: defineAction({
    description:
      "Ringkasan panel staf: jumlah pengguna, kos aktif, kamar tersedia, barang aktif, layanan jasa, antrean moderasi/verifikasi/laporan, dan transaksi menunggu (sesuai peran staf yang masuk).",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      users: z.number(),
      propertiesActive: z.number(),
      roomsAvailable: z.number(),
      itemsActive: z.number(),
      providers: z.number(),
      pendingProperties: z.number(),
      pendingItems: z.number(),
      pendingVerifications: z.number(),
      newReports: z.number(),
      pendingPayments: z.number(),
      verifiedRevenueTotal: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const [users, props, items, providers, verifs, reports, txs] = await Promise.all([
        db.select().from(schema.users),
        db.select().from(schema.properties),
        db.select().from(schema.items),
        db.select().from(schema.serviceProviders),
        db.select().from(schema.verificationRequests),
        db.select().from(schema.reports),
        db.select().from(schema.paymentTransactions),
      ]);
      return {
        users: users.length,
        propertiesActive: props.filter((p) => p.status === "aktif").length,
        roomsAvailable: props
          .filter((p) => p.status === "aktif")
          .reduce((s, p) => s + p.availableRooms, 0),
        itemsActive: items.filter((i) => i.status === "aktif").length,
        providers: providers.filter((p) => p.status === "aktif").length,
        pendingProperties: props.filter((p) => p.status === "menunggu").length,
        pendingItems: items.filter((i) => i.status === "menunggu").length,
        pendingVerifications: verifs.filter((v) => v.status === "menunggu").length,
        newReports: reports.filter((r) => r.status === "baru").length,
        pendingPayments: txs.filter((t) => t.status === "menunggu").length,
        verifiedRevenueTotal: txs
          .filter((t) => t.status === "terverifikasi")
          .reduce((s, t) => s + t.amount, 0),
      };
    },
  }),

  adminPropertyStats: defineAction({
    description:
      "Statistik kos seluruh platform untuk Dashboard Admin: jumlah listing per status, total kamar, kamar kosong dan terisi, tingkat hunian, rincian per kota dan per tingkat pemilik (Biasa/Pro), ringkasan pengajuan sewa, serta daftar semua listing kos beserta rincian kamarnya.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      listingsTotal: z.number(),
      listingsByStatus: z.object({
        menunggu: z.number(),
        aktif: z.number(),
        ditolak: z.number(),
        penuh: z.number(),
        nonaktif: z.number(),
      }),
      ownersTotal: z.number(),
      roomsTotal: z.number(),
      roomsAvailable: z.number(),
      roomsOccupied: z.number(),
      occupancyPercent: z.number(),
      viewsTotal: z.number(),
      bookings: z.object({
        total: z.number(),
        menunggu: z.number(),
        diterima: z.number(),
        selesai: z.number(),
      }),
      byTier: z.array(
        z.object({
          tier: z.string(),
          listings: z.number(),
          roomsTotal: z.number(),
          roomsAvailable: z.number(),
          roomsOccupied: z.number(),
        }),
      ),
      byCity: z.array(
        z.object({
          cityName: z.string(),
          listings: z.number(),
          roomsTotal: z.number(),
          roomsAvailable: z.number(),
          roomsOccupied: z.number(),
        }),
      ),
      properties: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          ownerName: z.string(),
          tier: z.string(),
          status: z.string(),
          propertyType: z.string(),
          cityName: z.string().nullable(),
          districtName: z.string().nullable(),
          totalRooms: z.number(),
          availableRooms: z.number(),
          occupiedRooms: z.number(),
          monthlyPrice: z.number().nullable(),
          views: z.number(),
          bookingsPending: z.number(),
          photoUrl: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const names = await cityDistrictNames(db);
      const [props, userRows, bookingRows, photoRows] = await Promise.all([
        db.select().from(schema.properties),
        db.select().from(schema.users),
        db.select().from(schema.bookings),
        db.select().from(schema.propertyPhotos).orderBy(asc(schema.propertyPhotos.sortOrder)),
      ]);
      const userName = new Map(userRows.map((u) => [u.id, u.name]));
      const firstPhoto = new Map<number, string>();
      for (const ph of photoRows) {
        if (!firstPhoto.has(ph.propertyId)) firstPhoto.set(ph.propertyId, ph.blobKey);
      }
      const pendingByProperty = new Map<number, number>();
      for (const b of bookingRows) {
        if (b.status === "menunggu") {
          pendingByProperty.set(b.propertyId, (pendingByProperty.get(b.propertyId) ?? 0) + 1);
        }
      }
      const occupiedOf = (p: (typeof props)[number]) =>
        Math.max(0, p.totalRooms - p.availableRooms);
      // Inventaris kamar yang tampil ke publik: listing Aktif dan Penuh.
      const live = props.filter((p) => p.status === "aktif" || p.status === "penuh");
      const roomsTotal = live.reduce((s, p) => s + p.totalRooms, 0);
      const roomsAvailable = live.reduce((s, p) => s + p.availableRooms, 0);
      const roomsOccupied = live.reduce((s, p) => s + occupiedOf(p), 0);
      const agg = (list: typeof props) => ({
        listings: list.length,
        roomsTotal: list.reduce((s, p) => s + p.totalRooms, 0),
        roomsAvailable: list.reduce((s, p) => s + p.availableRooms, 0),
        roomsOccupied: list.reduce((s, p) => s + occupiedOf(p), 0),
      });
      const byTier = (["biasa", "pro"] as const).map((tier) => ({
        tier,
        ...agg(live.filter((p) => p.tier === tier)),
      }));
      const cityGroups = new Map<string, typeof props>();
      for (const p of live) {
        const key = p.cityId != null ? (names.cities.get(p.cityId) ?? "Kota tidak diketahui") : "Belum diatur";
        const arr = cityGroups.get(key) ?? [];
        arr.push(p);
        cityGroups.set(key, arr);
      }
      const byCity = [...cityGroups.entries()]
        .map(([cityName, list]) => ({ cityName, ...agg(list) }))
        .sort((a, b) => b.roomsTotal - a.roomsTotal);
      const sorted = [...props].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const properties = [];
      for (const p of sorted) {
        const key = firstPhoto.get(p.id);
        const urls = key ? await photoUrls(ctx, [key]) : [];
        properties.push({
          id: p.id,
          title: p.title,
          ownerName: userName.get(p.ownerId) ?? "Pemilik",
          tier: p.tier,
          status: p.status,
          propertyType: p.propertyType,
          cityName: p.cityId != null ? (names.cities.get(p.cityId) ?? null) : null,
          districtName: p.districtId != null ? (names.districts.get(p.districtId) ?? null) : null,
          totalRooms: p.totalRooms,
          availableRooms: p.availableRooms,
          occupiedRooms: occupiedOf(p),
          monthlyPrice: p.monthlyPrice,
          views: p.views,
          bookingsPending: pendingByProperty.get(p.id) ?? 0,
          photoUrl: urls[0] ?? null,
          createdAt: p.createdAt.toISOString(),
        });
      }
      return {
        listingsTotal: props.length,
        listingsByStatus: {
          menunggu: props.filter((p) => p.status === "menunggu").length,
          aktif: props.filter((p) => p.status === "aktif").length,
          ditolak: props.filter((p) => p.status === "ditolak").length,
          penuh: props.filter((p) => p.status === "penuh").length,
          nonaktif: props.filter((p) => p.status === "nonaktif").length,
        },
        ownersTotal: new Set(props.map((p) => p.ownerId)).size,
        roomsTotal,
        roomsAvailable,
        roomsOccupied,
        occupancyPercent: roomsTotal > 0 ? Math.round((roomsOccupied / roomsTotal) * 1000) / 10 : 0,
        viewsTotal: props.reduce((s, p) => s + p.views, 0),
        bookings: {
          total: bookingRows.length,
          menunggu: bookingRows.filter((b) => b.status === "menunggu").length,
          diterima: bookingRows.filter((b) => b.status === "diterima").length,
          selesai: bookingRows.filter((b) => b.status === "selesai").length,
        },
        byTier,
        byCity,
        properties,
      };
    },
  }),

  moderationQueue: defineAction({
    description: "Antrean moderasi Admin: listing kos dan barang berstatus Menunggu Moderasi, tertua dulu, dengan foto utama.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      properties: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          ownerName: z.string(),
          tier: z.string(),
          cityName: z.string().nullable(),
          monthlyPrice: z.number().nullable(),
          photoUrl: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
      items: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          sellerName: z.string(),
          price: z.number(),
          photoUrl: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const names = await cityDistrictNames(db);
      const propRows = await db
        .select()
        .from(schema.properties)
        .where(eq(schema.properties.status, "menunggu"))
        .orderBy(asc(schema.properties.id));
      const properties = [];
      for (const p of propRows) {
        const photos = await db
          .select()
          .from(schema.propertyPhotos)
          .where(eq(schema.propertyPhotos.propertyId, p.id))
          .orderBy(asc(schema.propertyPhotos.sortOrder))
          .limit(1);
        const first = photos[0];
        const urls = first ? await photoUrls(ctx, [first.blobKey]) : [];
        const ownerRows = await db.select().from(schema.users).where(eq(schema.users.id, p.ownerId));
        properties.push({
          id: p.id,
          title: p.title,
          ownerName: ownerRows[0]?.name ?? "Pemilik",
          tier: p.tier,
          cityName: p.cityId != null ? (names.cities.get(p.cityId) ?? null) : null,
          monthlyPrice: p.monthlyPrice,
          photoUrl: urls[0] ?? null,
          createdAt: p.createdAt.toISOString(),
        });
      }
      const itemRows = await db
        .select()
        .from(schema.items)
        .where(eq(schema.items.status, "menunggu"))
        .orderBy(asc(schema.items.id));
      const items = [];
      for (const it of itemRows) {
        const photos = await db
          .select()
          .from(schema.itemPhotos)
          .where(eq(schema.itemPhotos.itemId, it.id))
          .orderBy(asc(schema.itemPhotos.sortOrder))
          .limit(1);
        const first = photos[0];
        const urls = first ? await photoUrls(ctx, [first.blobKey]) : [];
        const sellerRows = await db.select().from(schema.users).where(eq(schema.users.id, it.sellerId));
        items.push({
          id: it.id,
          title: it.title,
          sellerName: sellerRows[0]?.name ?? "Penjual",
          price: it.price,
          photoUrl: urls[0] ?? null,
          createdAt: it.createdAt.toISOString(),
        });
      }
      return { properties, items };
    },
  }),

  moderateProperty: defineAction({
    description:
      "Admin menyetujui (listing aktif) atau menolak (wajib alasan) listing kos di antrean moderasi; pemilik menerima notifikasi dan keputusan tercatat di audit log.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      approve: z.boolean(),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.properties).where(eq(schema.properties.id, args.id));
      const p = rows[0];
      if (!p) throw new Error("Listing tidak ditemukan.");
      if (p.status !== "menunggu") throw new Error("Listing ini tidak sedang menunggu moderasi.");
      if (!args.approve && !args.note) throw new Error("Penolakan wajib disertai alasan.");
      await db
        .update(schema.properties)
        .set({
          status: args.approve ? "aktif" : "ditolak",
          moderationNote: args.note,
          updatedAt: new Date(),
        })
        .where(eq(schema.properties.id, p.id));
      await notify(
        db,
        p.ownerId,
        args.approve ? "Listing kos disetujui" : "Listing kos ditolak",
        args.approve
          ? `${p.title} sekarang tampil di pencarian.`
          : `${p.title} ditolak: ${args.note}. Perbaiki lalu ajukan ulang.`,
        "moderasi",
      );
      await audit(db, me.id, args.approve ? "moderasi_kos_setuju" : "moderasi_kos_tolak", `${p.title} (#${p.id}) ${args.note}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moderateItem: defineAction({
    description: "Admin menyetujui atau menolak (wajib alasan) barang di antrean moderasi; penjual menerima notifikasi.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      approve: z.boolean(),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.items).where(eq(schema.items.id, args.id));
      const it = rows[0];
      if (!it) throw new Error("Barang tidak ditemukan.");
      if (it.status !== "menunggu") throw new Error("Barang ini tidak sedang menunggu moderasi.");
      if (!args.approve && !args.note) throw new Error("Penolakan wajib disertai alasan.");
      await db
        .update(schema.items)
        .set({ status: args.approve ? "aktif" : "ditolak", moderationNote: args.note })
        .where(eq(schema.items.id, it.id));
      await notify(
        db,
        it.sellerId,
        args.approve ? "Barang disetujui" : "Barang ditolak",
        args.approve ? `${it.title} sekarang tampil di marketplace.` : `${it.title} ditolak: ${args.note}.`,
        "moderasi",
      );
      await audit(db, me.id, args.approve ? "moderasi_barang_setuju" : "moderasi_barang_tolak", `${it.title} (#${it.id}) ${args.note}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setListingActiveByAdmin: defineAction({
    description:
      "Admin mengaktifkan/menonaktifkan paksa listing kos, barang, atau profil layanan jasa (penindakan pelanggaran) di luar antrean moderasi.",
    request: z.object({
      sessionToken: z.string().max(200),
      targetType: z.enum(["kos", "barang", "jasa"]),
      targetId: z.number().int().positive(),
      active: z.boolean(),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      if (args.targetType === "kos") {
        await db
          .update(schema.properties)
          .set({ status: args.active ? "aktif" : "nonaktif", updatedAt: new Date() })
          .where(eq(schema.properties.id, args.targetId));
      } else if (args.targetType === "barang") {
        await db
          .update(schema.items)
          .set({ status: args.active ? "aktif" : "nonaktif" })
          .where(eq(schema.items.id, args.targetId));
      } else {
        await db
          .update(schema.serviceProviders)
          .set({ status: args.active ? "aktif" : "nonaktif" })
          .where(eq(schema.serviceProviders.id, args.targetId));
      }
      await audit(db, me.id, args.active ? "listing_aktifkan" : "listing_nonaktifkan", `${args.targetType} #${args.targetId} ${args.note}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listReportsAdmin: defineAction({
    description: "Mendaftar laporan pengguna untuk Admin beserta label target yang dilaporkan dan status penanganannya.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      reports: z.array(
        z.object({
          id: z.number(),
          targetType: z.string(),
          targetId: z.number(),
          targetLabel: z.string(),
          reporterName: z.string(),
          reason: z.string(),
          note: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.reports).orderBy(desc(schema.reports.id)).limit(200);
      const out = [];
      for (const r of rows) {
        let label = "";
        if (r.targetType === "kos") {
          const pr = await db.select().from(schema.properties).where(eq(schema.properties.id, r.targetId));
          label = pr[0]?.title ?? `Kos #${r.targetId}`;
        } else if (r.targetType === "barang") {
          const ir = await db.select().from(schema.items).where(eq(schema.items.id, r.targetId));
          label = ir[0]?.title ?? `Barang #${r.targetId}`;
        } else {
          const pr = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, r.targetId));
          label = pr[0]?.name ?? `Layanan jasa #${r.targetId}`;
        }
        const reporterRows = r.reporterId
          ? await db.select().from(schema.users).where(eq(schema.users.id, r.reporterId))
          : [];
        out.push({
          id: r.id,
          targetType: r.targetType,
          targetId: r.targetId,
          targetLabel: label,
          reporterName: reporterRows[0]?.name ?? "Pengunjung (tanpa akun)",
          reason: r.reason,
          note: r.note,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        });
      }
      return { reports: out };
    },
  }),

  resolveReport: defineAction({
    description:
      "Admin menindaklanjuti laporan: ditutup, perlu perbaikan, atau ditindak (target otomatis dinonaktifkan); pelapor menerima notifikasi hasil.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      status: z.enum(["ditutup", "perlu_perbaikan", "ditindak"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.reports).where(eq(schema.reports.id, args.id));
      const r = rows[0];
      if (!r) throw new Error("Laporan tidak ditemukan.");
      await db.update(schema.reports).set({ status: args.status }).where(eq(schema.reports.id, r.id));
      if (args.status === "ditindak") {
        if (r.targetType === "kos") {
          await db.update(schema.properties).set({ status: "nonaktif", updatedAt: new Date() }).where(eq(schema.properties.id, r.targetId));
        } else if (r.targetType === "barang") {
          await db.update(schema.items).set({ status: "nonaktif" }).where(eq(schema.items.id, r.targetId));
        } else {
          await db.update(schema.serviceProviders).set({ status: "nonaktif" }).where(eq(schema.serviceProviders.id, r.targetId));
        }
      }
      if (r.reporterId) {
        await notify(db, r.reporterId, "Laporan Anda ditindaklanjuti", `Laporan tentang ${r.reason} berstatus: ${args.status.replace("_", " ")}.`, "laporan");
      }
      await audit(db, me.id, "laporan_selesai", `Laporan #${r.id} -> ${args.status}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listVerifications: defineAction({
    description: "Mendaftar pengajuan verifikasi identitas untuk Admin, dengan tautan foto dokumen dan selfie (hanya staf berwenang).",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      verifications: z.array(
        z.object({
          id: z.number(),
          userId: z.number(),
          userName: z.string(),
          userEmail: z.string(),
          docType: z.string(),
          docUrl: z.string().nullable(),
          selfieUrl: z.string().nullable(),
          status: z.string(),
          note: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db
        .select()
        .from(schema.verificationRequests)
        .orderBy(desc(schema.verificationRequests.id))
        .limit(100);
      const out = [];
      for (const v of rows) {
        const userRows = await db.select().from(schema.users).where(eq(schema.users.id, v.userId));
        const docUrls = await photoUrls(ctx, [v.docBlobKey]);
        const selfieUrls = v.selfieBlobKey ? await photoUrls(ctx, [v.selfieBlobKey]) : [];
        out.push({
          id: v.id,
          userId: v.userId,
          userName: userRows[0]?.name ?? "Pengguna",
          userEmail: userRows[0]?.email ?? "",
          docType: v.docType,
          docUrl: docUrls[0] ?? null,
          selfieUrl: selfieUrls[0] ?? null,
          status: v.status,
          note: v.note,
          createdAt: v.createdAt.toISOString(),
        });
      }
      return { verifications: out };
    },
  }),

  resolveVerification: defineAction({
    description:
      "Admin menyetujui (akun menjadi Terverifikasi) atau menolak (wajib alasan) pengajuan verifikasi identitas.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      approve: z.boolean(),
      note: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.verificationRequests).where(eq(schema.verificationRequests.id, args.id));
      const v = rows[0];
      if (!v) throw new Error("Pengajuan tidak ditemukan.");
      if (v.status !== "menunggu") throw new Error("Pengajuan verifikasi ini sudah diselesaikan.");
      if (!args.approve && !args.note) throw new Error("Penolakan wajib disertai alasan.");
      await db
        .update(schema.verificationRequests)
        .set({ status: args.approve ? "terverifikasi" : "ditolak", note: args.note })
        .where(eq(schema.verificationRequests.id, v.id));
      if (args.approve) {
        await db.update(schema.users).set({ verified: true }).where(eq(schema.users.id, v.userId));
      }
      await notify(
        db,
        v.userId,
        args.approve ? "Identitas terverifikasi" : "Verifikasi ditolak",
        args.approve
          ? "Akun Anda kini berpenanda Terverifikasi pada listing."
          : `Pengajuan verifikasi ditolak: ${args.note}`,
        "verifikasi",
      );
      await audit(db, me.id, args.approve ? "verifikasi_setuju" : "verifikasi_tolak", `User #${v.userId} ${args.note}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------------------------------------------------------- data master
  saveCity: defineAction({
    description: "Admin menambah atau mengubah nama kota pada data master wilayah.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(2).max(80),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      // Cek duplikat dulu (tanpa membedakan huruf besar/kecil) supaya
      // penolakan berbunyi ramah, bukan pesan SQL mentah dari constraint
      // unik nama kota.
      const allCities = await db
        .select({ id: schema.cities.id, name: schema.cities.name })
        .from(schema.cities);
      const clash = allCities.find(
        (c) =>
          c.name.trim().toLowerCase() === args.name.trim().toLowerCase() &&
          c.id !== args.id,
      );
      if (clash) throw new Error("Kota dengan nama itu sudah ada.");
      try {
        if (args.id != null) {
          await db.update(schema.cities).set({ name: args.name }).where(eq(schema.cities.id, args.id));
          await audit(db, me.id, "kota_ubah", args.name);
          ctx.invalidateQueries();
          return { id: args.id };
        }
        const inserted = await db.insert(schema.cities).values({ name: args.name }).returning({ id: schema.cities.id });
        const row = inserted[0];
        if (!row) throw new Error("Gagal menyimpan kota.");
        await audit(db, me.id, "kota_tambah", args.name);
        ctx.invalidateQueries();
        return { id: row.id };
      } catch (e) {
        // Jaring pengaman balapan dua permintaan bersamaan.
        if (isUniqueViolation(e)) throw new Error("Kota dengan nama itu sudah ada.");
        throw e;
      }
    },
  }),

  deleteCity: defineAction({
    description: "Admin menghapus kota dari data master (kecamatan di dalamnya ikut terhapus).",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      // Tolak penghapusan bila kota masih dipakai — kalau tidak, kos/barang/
      // jasa/kata kunci yang merujuk kota ini jadi yatim (cityId menunjuk
      // baris yang sudah tidak ada). Referensi lewat districtId ikut
      // dihitung: properti/barang/jasa dengan cityId null tapi districtId
      // di kecamatan kota ini juga menghalangi penghapusan, kalau tidak
      // districtId-nya jadi yatim saat kecamatan ikut terhapus.
      const districtRows = await db
        .select({ id: schema.districts.id })
        .from(schema.districts)
        .where(eq(schema.districts.cityId, args.id));
      const districtIds = districtRows.map((d) => d.id);
      const cityOrDistrict = (cityCol: any, districtCol: any) =>
        districtIds.length > 0
          ? or(eq(cityCol, args.id), inArray(districtCol, districtIds))
          : eq(cityCol, args.id);
      const [props, items, providers, keywords] = await Promise.all([
        db
          .select({ id: schema.properties.id })
          .from(schema.properties)
          .where(cityOrDistrict(schema.properties.cityId, schema.properties.districtId)),
        db
          .select({ id: schema.items.id })
          .from(schema.items)
          .where(cityOrDistrict(schema.items.cityId, schema.items.districtId)),
        db
          .select({ id: schema.serviceProviders.id })
          .from(schema.serviceProviders)
          .where(cityOrDistrict(schema.serviceProviders.cityId, schema.serviceProviders.districtId)),
        db
          .select({ id: schema.placeKeywords.id })
          .from(schema.placeKeywords)
          .where(eq(schema.placeKeywords.cityId, args.id)),
      ]);
      const parts: string[] = [];
      if (props.length > 0) parts.push(`${props.length} kos`);
      if (items.length > 0) parts.push(`${items.length} barang`);
      if (providers.length > 0) parts.push(`${providers.length} penyedia jasa`);
      if (keywords.length > 0) parts.push(`${keywords.length} kata kunci`);
      if (parts.length > 0) {
        throw new Error(
          `Kota ini masih dipakai oleh ${parts.join(", ")}. Hapus atau pindahkan dulu sebelum menghapus kota.`,
        );
      }
      await db.delete(schema.districts).where(eq(schema.districts.cityId, args.id));
      await db.delete(schema.cities).where(eq(schema.cities.id, args.id));
      await audit(db, me.id, "kota_hapus", `#${args.id}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveDistrict: defineAction({
    description: "Admin menambah atau mengubah kecamatan pada satu kota.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive().optional(),
      cityId: z.number().int().positive(),
      name: z.string().trim().min(2).max(80),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      if (args.id != null) {
        await db
          .update(schema.districts)
          .set({ name: args.name, cityId: args.cityId })
          .where(eq(schema.districts.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const inserted = await db
        .insert(schema.districts)
        .values({ cityId: args.cityId, name: args.name })
        .returning({ id: schema.districts.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menyimpan kecamatan.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteDistrict: defineAction({
    description: "Admin menghapus satu kecamatan dari data master.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      // Tolak penghapusan bila kecamatan masih dipakai kos/barang/jasa.
      const [props, items, providers] = await Promise.all([
        db
          .select({ id: schema.properties.id })
          .from(schema.properties)
          .where(eq(schema.properties.districtId, args.id)),
        db
          .select({ id: schema.items.id })
          .from(schema.items)
          .where(eq(schema.items.districtId, args.id)),
        db
          .select({ id: schema.serviceProviders.id })
          .from(schema.serviceProviders)
          .where(eq(schema.serviceProviders.districtId, args.id)),
      ]);
      const parts: string[] = [];
      if (props.length > 0) parts.push(`${props.length} kos`);
      if (items.length > 0) parts.push(`${items.length} barang`);
      if (providers.length > 0) parts.push(`${providers.length} penyedia jasa`);
      if (parts.length > 0) {
        throw new Error(
          `Kecamatan ini masih dipakai oleh ${parts.join(", ")}. Hapus atau pindahkan dulu sebelum menghapus kecamatan.`,
        );
      }
      await db.delete(schema.districts).where(eq(schema.districts.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveKeyword: defineAction({
    description: "Admin menambah/mengubah kata kunci tempat (nama kampus/kantor) yang memetakan pencarian ke satu kota.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive().optional(),
      keyword: z.string().trim().min(2).max(100),
      cityId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      if (args.id != null) {
        await db
          .update(schema.placeKeywords)
          .set({ keyword: args.keyword, cityId: args.cityId })
          .where(eq(schema.placeKeywords.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const inserted = await db
        .insert(schema.placeKeywords)
        .values({ keyword: args.keyword, cityId: args.cityId })
        .returning({ id: schema.placeKeywords.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menyimpan kata kunci.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteKeyword: defineAction({
    description: "Admin menghapus satu kata kunci tempat.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      await db.delete(schema.placeKeywords).where(eq(schema.placeKeywords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveItemCategory: defineAction({
    description: "Admin menambah atau mengubah kategori barang kos.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(2).max(80),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      if (args.id != null) {
        await db.update(schema.itemCategories).set({ name: args.name }).where(eq(schema.itemCategories.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const all = await db.select().from(schema.itemCategories);
      const inserted = await db
        .insert(schema.itemCategories)
        .values({ name: args.name, sortOrder: all.length + 1 })
        .returning({ id: schema.itemCategories.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menyimpan kategori.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteItemCategory: defineAction({
    description: "Admin menghapus satu kategori barang.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      // Tolak penghapusan bila kategori masih dipakai barang.
      const used = await db
        .select({ id: schema.items.id })
        .from(schema.items)
        .where(eq(schema.items.categoryId, args.id));
      if (used.length > 0) {
        throw new Error(
          `Kategori ini masih dipakai oleh ${used.length} barang. Hapus atau pindahkan dulu sebelum menghapus kategori.`,
        );
      }
      await db.delete(schema.itemCategories).where(eq(schema.itemCategories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveCoupon: defineAction({
    description: "Admin membuat atau mengubah voucher/kode promo (kode + persen potongan + status aktif).",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive().optional(),
      code: z.string().trim().min(3).max(40),
      discountPercent: z.number().int().min(1).max(90),
      active: z.boolean().default(true),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      // Cek kode duplikat dulu supaya penolakannya ramah, bukan pesan SQL
      // mentah dari constraint unik kode voucher.
      const code = args.code.toUpperCase();
      const allCoupons = await db
        .select({ id: schema.coupons.id, code: schema.coupons.code })
        .from(schema.coupons);
      const clash = allCoupons.find(
        (c) => c.code.toUpperCase() === code && c.id !== args.id,
      );
      if (clash) throw new Error("Kode voucher itu sudah dipakai voucher lain.");
      try {
        if (args.id != null) {
          await db
            .update(schema.coupons)
            .set({ code, discountPercent: args.discountPercent, active: args.active })
            .where(eq(schema.coupons.id, args.id));
          await audit(db, me.id, "voucher_ubah", args.code);
          ctx.invalidateQueries();
          return { id: args.id };
        }
        const inserted = await db
          .insert(schema.coupons)
          .values({ code, discountPercent: args.discountPercent, active: args.active })
          .returning({ id: schema.coupons.id });
        const row = inserted[0];
        if (!row) throw new Error("Gagal menyimpan voucher.");
        await audit(db, me.id, "voucher_tambah", args.code);
        ctx.invalidateQueries();
        return { id: row.id };
      } catch (e) {
        // Jaring pengaman balapan dua permintaan bersamaan.
        if (isUniqueViolation(e)) throw new Error("Kode voucher itu sudah dipakai voucher lain.");
        throw e;
      }
    },
  }),

  listCoupons: defineAction({
    description: "Mendaftar semua voucher untuk panel Admin.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      coupons: z.array(
        z.object({
          id: z.number(),
          code: z.string(),
          discountPercent: z.number(),
          active: z.boolean(),
          // Jumlah pemakaian tercatat di coupon_redemptions; kupon yang
          // sudah pernah dipakai tidak bisa dihapus (UI menonaktifkan
          // tombol hapusnya).
          usedCount: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db.select().from(schema.coupons).orderBy(desc(schema.coupons.id));
      const redemptions = await db
        .select({ couponId: schema.couponRedemptions.couponId })
        .from(schema.couponRedemptions);
      const counts = new Map<number, number>();
      for (const r of redemptions) {
        counts.set(r.couponId, (counts.get(r.couponId) ?? 0) + 1);
      }
      return {
        coupons: rows.map((c) => ({
          id: c.id,
          code: c.code,
          discountPercent: c.discountPercent,
          active: c.active,
          usedCount: counts.get(c.id) ?? 0,
        })),
      };
    },
  }),

  deleteCoupon: defineAction({
    description: "Admin menghapus satu voucher.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      // Kupon yang sudah pernah dipakai tercatat di coupon_redemptions
      // (foreign key) — penghapusannya memang harus ditolak, tetapi
      // dengan pesan ramah, bukan pesan SQL mentah.
      const used = await db
        .select({ id: schema.couponRedemptions.id })
        .from(schema.couponRedemptions)
        .where(eq(schema.couponRedemptions.couponId, args.id));
      if (used.length > 0) {
        throw new Error(
          "Kupon sudah pernah dipakai, tidak bisa dihapus. Nonaktifkan saja kuponnya bila tidak ingin dipakai lagi.",
        );
      }
      await db.delete(schema.coupons).where(eq(schema.coupons.id, args.id));
      await audit(db, me.id, "voucher_hapus", `#${args.id}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  sendAnnouncement: defineAction({
    description: "Admin/Superadmin mengirim pengumuman platform ke inbox notifikasi semua pengguna aktif.",
    request: z.object({
      sessionToken: z.string().max(200),
      title: z.string().trim().min(3).max(120),
      body: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ ok: z.literal(true), recipients: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; recipients: number }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const users = await db.select().from(schema.users).where(eq(schema.users.status, "aktif"));
      const stmts: BatchItem<"sqlite">[] = users.map((u) =>
        db.insert(schema.notifications).values({
          userId: u.id,
          title: args.title,
          body: args.body,
          kind: "pengumuman",
        }),
      );
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      await audit(db, me.id, "pengumuman", args.title);
      ctx.invalidateQueries();
      return { ok: true, recipients: users.length };
    },
  }),

  // ---------------------------------------------------------- pengguna & staf
  listUsersAdmin: defineAction({
    description: "Mendaftar akun pengguna untuk Admin/Superadmin dengan peran, status, dan status verifikasi masing-masing; bisa dicari berdasarkan nama/email.",
    request: z.object({
      sessionToken: z.string().max(200),
      query: z.string().trim().max(120).default(""),
    }),
    response: z.object({
      users: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          email: z.string(),
          phone: z.string(),
          roles: z.array(z.string()),
          ownerTier: z.string().nullable(),
          status: z.string(),
          verified: z.boolean(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      let rows = await db.select().from(schema.users).orderBy(desc(schema.users.id)).limit(300);
      const q = args.query.toLowerCase();
      if (q) {
        rows = rows.filter(
          (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
        );
      }
      const out = [];
      for (const u of rows) {
        const [roles, ownerRows] = await Promise.all([
          rolesOf(db, u.id),
          db.select().from(schema.ownerProfiles).where(eq(schema.ownerProfiles.userId, u.id)),
        ]);
        out.push({
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone,
          roles: [...roles],
          ownerTier: ownerRows[0]?.tier ?? null,
          status: u.status,
          verified: u.verified,
          createdAt: u.createdAt.toISOString(),
        });
      }
      return { users: out };
    },
  }),

  setUserStatusAdmin: defineAction({
    description: "Admin/Superadmin menonaktifkan atau mengaktifkan kembali akun pengguna yang melanggar aturan.",
    request: z.object({
      sessionToken: z.string().max(200),
      userId: z.number().int().positive(),
      status: z.enum(["aktif", "nonaktif"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      if (args.userId === me.id) throw new Error("Anda tidak bisa mengubah status akun sendiri.");
      const targetRoles = await rolesOf(db, args.userId);
      if (targetRoles.includes("superadmin") && !me.roles.includes("superadmin")) {
        throw new Error("Hanya superadmin yang bisa mengubah akun superadmin.");
      }
      await db.update(schema.users).set({ status: args.status }).where(eq(schema.users.id, args.userId));
      if (args.status === "nonaktif") {
        await db.delete(schema.sessions).where(eq(schema.sessions.userId, args.userId));
      }
      await audit(db, me.id, args.status === "aktif" ? "akun_aktifkan" : "akun_nonaktifkan", `User #${args.userId}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createStaffAccount: defineAction({
    privileged: [privileged.hashPasswordArgon2],
    description:
      "Superadmin membuat akun baru dengan peran apa pun (termasuk Admin dan Superadmin — peran staf tidak bisa mendaftar sendiri), lengkap dengan tingkat pemilik bila perlu.",
    request: z.object({
      sessionToken: z.string().max(200),
      name: z.string().trim().min(2).max(80),
      email: z.string().trim().email().max(120),
      phone: z.string().trim().max(25).default(""),
      password: z.string().min(8).max(100),
      roles: z
        .array(
          z.enum(["member", "pemilik", "penjual", "admin", "superadmin"]),
        )
        .min(1)
        .max(8),
      ownerTier: z.enum(["biasa", "pro"]).optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const email = args.email.toLowerCase();
      const taken = await db.select().from(schema.users).where(eq(schema.users.email, email));
      if (taken.length > 0) throw new Error("Email sudah terdaftar.");
      const inserted = await db
        .insert(schema.users)
        .values({
          name: args.name,
          email,
          phone: args.phone,
          passwordHash: await hashPassword(ctx, args.password),
        })
        .returning({ id: schema.users.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal membuat akun.");
      await db.insert(schema.userProfiles).values({ userId: row.id, whatsapp: args.phone });
      const roleSet = new Set<string>(args.roles);
      roleSet.add("member");
      const stmts: BatchItem<"sqlite">[] = [...roleSet].map((r) =>
        db.insert(schema.userRoles).values({ userId: row.id, role: r as Role }),
      );
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      if (roleSet.has("pemilik")) {
        await db.insert(schema.ownerProfiles).values({
          userId: row.id,
          tier: args.ownerTier ?? "biasa",
        });
      }
      await audit(db, me.id, "akun_buat", `${args.name} <${email}> peran: ${[...roleSet].join(",")}`);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  setUserRolesAdmin: defineAction({
    description: "Superadmin mengubah kumpulan peran satu akun (mis. menunjuk admin atau staf baru dari akun yang sudah ada).",
    request: z.object({
      sessionToken: z.string().max(200),
      userId: z.number().int().positive(),
      roles: z
        .array(
          z.enum(["member", "pemilik", "penjual", "admin", "superadmin"]),
        )
        .min(1)
        .max(8),
      ownerTier: z.enum(["biasa", "pro"]).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      if (args.userId === me.id && !args.roles.includes("superadmin")) {
        throw new Error("Anda tidak bisa mencabut peran superadmin Anda sendiri.");
      }
      await db.delete(schema.userRoles).where(eq(schema.userRoles.userId, args.userId));
      const roleSet = new Set<string>(args.roles);
      roleSet.add("member");
      const stmts: BatchItem<"sqlite">[] = [...roleSet].map((r) =>
        db.insert(schema.userRoles).values({ userId: args.userId, role: r as Role }),
      );
      const [first, ...rest] = stmts;
      if (first) await db.batch([first, ...rest]);
      if (roleSet.has("pemilik")) {
        const existing = await db
          .select()
          .from(schema.ownerProfiles)
          .where(eq(schema.ownerProfiles.userId, args.userId));
        if (existing.length === 0) {
          await db.insert(schema.ownerProfiles).values({
            userId: args.userId,
            tier: args.ownerTier ?? "biasa",
          });
        } else if (args.ownerTier) {
          await db
            .update(schema.ownerProfiles)
            .set({ tier: args.ownerTier })
            .where(eq(schema.ownerProfiles.userId, args.userId));
          await db
            .update(schema.properties)
            .set({ tier: args.ownerTier })
            .where(eq(schema.properties.ownerId, args.userId));
        }
      }
      await audit(db, me.id, "peran_ubah", `User #${args.userId}: ${[...roleSet].join(",")}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------------------------------------------------------- keuangan (superadmin)
  listTransactionsAdmin: defineAction({
    description:
      "Superadmin melihat semua transaksi pembayaran paket dengan bukti pembayaran dan statusnya; bisa difilter berdasarkan status.",
    request: z.object({
      sessionToken: z.string().max(200),
      status: z.enum(["menunggu", "terverifikasi", "gagal"]).optional(),
    }),
    response: z.object({
      transactions: z.array(
        z.object({
          id: z.number(),
          code: z.string(),
          userName: z.string(),
          kind: z.string(),
          packageName: z.string(),
          targetType: z.string(),
          targetId: z.number(),
          targetLabel: z.string(),
          amount: z.number(),
          method: z.string(),
          status: z.string(),
          proofUrl: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      let rows = await db
        .select()
        .from(schema.paymentTransactions)
        .orderBy(desc(schema.paymentTransactions.id))
        .limit(200);
      if (args.status) rows = rows.filter((t) => t.status === args.status);
      const out = [];
      for (const t of rows) {
        const userRows = await db.select().from(schema.users).where(eq(schema.users.id, t.userId));
        let label = "";
        if (t.kind === "slot_barang") {
          label = "Slot posting barang tambahan";
        } else if (t.targetType === "kos") {
          const pr = await db.select().from(schema.properties).where(eq(schema.properties.id, t.targetId));
          label = pr[0]?.title ?? `Kos #${t.targetId}`;
        } else if (t.targetType === "barang") {
          const ir = await db.select().from(schema.items).where(eq(schema.items.id, t.targetId));
          label = ir[0]?.title ?? `Barang #${t.targetId}`;
        } else {
          const pr = await db.select().from(schema.serviceProviders).where(eq(schema.serviceProviders.id, t.targetId));
          label = pr[0]?.name ?? `Layanan jasa #${t.targetId}`;
        }
        const proofUrls = t.proofBlobKey ? await photoUrls(ctx, [t.proofBlobKey]) : [];
        out.push({
          id: t.id,
          code: t.code,
          userName: userRows[0]?.name ?? "Pengguna",
          kind: t.kind,
          packageName: t.packageName,
          targetType: t.targetType,
          targetId: t.targetId,
          targetLabel: label,
          amount: t.amount,
          method: t.method,
          status: t.status,
          proofUrl: proofUrls[0] ?? null,
          createdAt: t.createdAt.toISOString(),
        });
      }
      return { transactions: out };
    },
  }),

  verifyPayment: defineAction({
    description:
      "Superadmin memverifikasi pembayaran manual: bila disetujui, promosi langsung aktif (atau 10 kredit boost untuk Paket 10, atau satu slot posting barang tambahan untuk transaksi slot); bila ditolak, transaksi berstatus Gagal dan pembeli menerima notifikasi.",
    request: z.object({
      sessionToken: z.string().max(200),
      transactionId: z.number().int().positive(),
      approve: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const rows = await db
        .select()
        .from(schema.paymentTransactions)
        .where(eq(schema.paymentTransactions.id, args.transactionId));
      const tx = rows[0];
      if (!tx) throw new Error("Transaksi tidak ditemukan.");
      if (tx.status !== "menunggu") throw new Error("Transaksi ini sudah diproses.");
      if (!args.approve) {
        await db
          .update(schema.paymentTransactions)
          .set({ status: "gagal" })
          .where(eq(schema.paymentTransactions.id, tx.id));
        // Pembayaran gagal = voucher belum terpakai: lepas pencatatan
        // pemakaian agar pembeli bisa memakai voucher itu lagi.
        await db
          .delete(schema.couponRedemptions)
          .where(eq(schema.couponRedemptions.transactionId, tx.id));
        await notify(db, tx.userId, "Pembayaran tidak terverifikasi", `Pembayaran ${tx.packageName} (${tx.code}) dinyatakan gagal. Hubungi admin bila ini keliru.`, "pembayaran");
        await audit(db, me.id, "pembayaran_tolak", `${tx.code} Rp${tx.amount}`);
        ctx.invalidateQueries();
        return { ok: true };
      }
      await db
        .update(schema.paymentTransactions)
        .set({ status: "terverifikasi", verifiedAt: new Date() })
        .where(eq(schema.paymentTransactions.id, tx.id));
      // Slot posting barang tambahan (PRD v1.4): terverifikasi = satu slot
      // aktif untuk penjual, terpakai pada posting berikutnya lewat batas.
      if (tx.kind === "slot_barang") {
        await db.insert(schema.postingSlots).values({ userId: tx.userId, transactionId: tx.id });
      }
      const activation = PROMO_ACTIVATION[tx.packageKey];
      const now = new Date();
      if (activation && "credits" in activation) {
        const stmts: BatchItem<"sqlite">[] = [];
        for (let i = 0; i < activation.credits; i++) {
          stmts.push(
            db.insert(schema.promoCredits).values({
              userId: tx.userId,
              transactionId: tx.id,
              targetType: tx.targetType,
              kind: activation.kind,
              days: activation.days,
            }),
          );
        }
        const [first, ...rest] = stmts;
        if (first) await db.batch([first, ...rest]);
      } else if (activation) {
        await db.insert(schema.promotions).values({
          transactionId: tx.id,
          targetType: tx.targetType,
          targetId: tx.targetId,
          kind: activation.kind,
          startsAt: now,
          endsAt: new Date(now.getTime() + activation.days * 24 * 3600 * 1000),
        });
      }
      await notify(db, tx.userId, "Pembayaran terverifikasi", `${tx.packageName} (${tx.code}) sudah aktif.`, "pembayaran");
      await audit(db, me.id, "pembayaran_verifikasi", `${tx.code} Rp${tx.amount}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listRevenueSharesAdmin: defineAction({
    description: "Superadmin melihat semua catatan bagi hasil Pro beserta bagian platform, dan dapat mengubah status penagihannya.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      shares: z.array(
        z.object({
          id: z.number(),
          propertyTitle: z.string(),
          ownerName: z.string(),
          rentAmount: z.number(),
          platformPercent: z.number(),
          platformAmount: z.number(),
          status: z.string(),
          note: z.string(),
          createdAt: z.string(),
        }),
      ),
      totals: z.object({
        platform: z.number(),
        count: z.number(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const rows = await db
        .select()
        .from(schema.revenueShares)
        .orderBy(desc(schema.revenueShares.id))
        .limit(200);
      const out = [];
      let platform = 0;
      for (const s of rows) {
        platform += s.platformAmount;
        const propRows = await db.select().from(schema.properties).where(eq(schema.properties.id, s.propertyId));
        const ownerRows = await db.select().from(schema.users).where(eq(schema.users.id, s.ownerId));
        out.push({
          id: s.id,
          propertyTitle: propRows[0]?.title ?? "Kos",
          ownerName: ownerRows[0]?.name ?? "Pemilik",
          rentAmount: s.rentAmount,
          platformPercent: s.platformPercent,
          platformAmount: s.platformAmount,
          status: s.status,
          note: s.note,
          createdAt: s.createdAt.toISOString(),
        });
      }
      return { shares: out, totals: { platform, count: rows.length } };
    },
  }),

  setRevenueShareStatus: defineAction({
    description: "Superadmin mengubah status penagihan bagi hasil: tercatat, ditagih, atau lunas.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      status: z.enum(["tercatat", "ditagih", "lunas"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      await db
        .update(schema.revenueShares)
        .set({ status: args.status })
        .where(eq(schema.revenueShares.id, args.id));
      await audit(db, me.id, "bagi_hasil_status", `#${args.id} -> ${args.status}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  incomeReport: defineAction({
    description:
      "Laporan pendapatan Superadmin untuk satu periode (harian/bulanan/tahunan pada tanggal acuan), dikelompokkan berdasarkan TANGGAL KEJADIAN, bukan tanggal dibuat: pembayaran per sumber (termasuk slot posting barang tambahan) berdasarkan tanggal pembayaran terverifikasi (verifiedAt), pendapatan jasa platform (seluruh total pesanan jasa selesai — tidak ada lagi komisi mitra sejak PRD v1.3) berdasarkan tanggal pesanan selesai (completedAt), bagi hasil Pro, biaya operasional berupa gaji bulanan pekerja lapangan berdasarkan PERIODE gaji (YYYY-MM, diperlakukan sebagai tanggal 1 bulan periode itu), dan pendapatan bersih setelah biaya gaji (PRD v1.4).",
    request: z.object({
      sessionToken: z.string().max(200),
      period: z.enum(["hari", "bulan", "tahun"]),
      anchor: z.string().trim().min(4).max(20),
    }),
    response: z.object({
      periodLabel: z.string(),
      iklanKos: z.number(),
      boostBarang: z.number(),
      promoJasa: z.number(),
      slotBarang: z.number(),
      bagiHasilPlatform: z.number(),
      pendapatanJasa: z.number(),
      biayaGaji: z.number(),
      pendapatanBersih: z.number(),
      totalTransaksi: z.number(),
      jumlahTransaksi: z.number(),
      jumlahPesananSelesai: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const anchorDate = new Date(`${args.anchor}T00:00:00`);
      if (Number.isNaN(anchorDate.getTime())) throw new Error("Tanggal acuan tidak valid.");
      let start: Date;
      let end: Date;
      let label: string;
      if (args.period === "hari") {
        start = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate());
        end = new Date(start.getTime() + 24 * 3600 * 1000);
        label = start.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
      } else if (args.period === "bulan") {
        start = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
        end = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 1);
        label = start.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
      } else {
        start = new Date(anchorDate.getFullYear(), 0, 1);
        end = new Date(anchorDate.getFullYear() + 1, 0, 1);
        label = String(anchorDate.getFullYear());
      }
      const inRange = (d: Date) => d.getTime() >= start.getTime() && d.getTime() < end.getTime();
      // Pengelompokan berdasarkan tanggal KEJADIAN (bukan tanggal dibuat):
      // - transaksi: tanggal pembayaran terverifikasi (verifiedAt); baris
      //   lama tanpa verifiedAt memakai createdAt sebagai cadangan.
      // - pesanan jasa: tanggal pesanan selesai (completedAt); pesanan lama
      //   tanpa completedAt memakai createdAt sebagai cadangan.
      // - gaji: periode gaji YYYY-MM, diperlakukan sebagai tanggal 1 pada
      //   bulan periode tersebut.
      const txs = await db.select().from(schema.paymentTransactions);
      const verified = txs.filter((t) => t.status === "terverifikasi" && inRange(t.verifiedAt ?? t.createdAt));
      const shares = await db.select().from(schema.revenueShares);
      const periodShares = shares.filter((s) => inRange(s.createdAt));
      const orders = await db.select().from(schema.serviceOrders);
      const doneOrders = orders.filter((o) => o.status === "selesai" && inRange(o.completedAt ?? o.createdAt));
      const pays = await db.select().from(schema.salaryPayments);
      const periodPays = pays.filter((p) => {
        const periodDate = new Date(`${p.period}-01T00:00:00`);
        return !Number.isNaN(periodDate.getTime()) && inRange(periodDate);
      });
      const sum = (arr: number[]) => arr.reduce((s, n) => s + n, 0);
      const iklanKos = sum(verified.filter((t) => t.kind === "iklan_kos").map((t) => t.amount));
      const boostBarang = sum(verified.filter((t) => t.kind === "boost_barang").map((t) => t.amount));
      const promoJasa = sum(verified.filter((t) => t.kind === "promo_jasa").map((t) => t.amount));
      const slotBarang = sum(verified.filter((t) => t.kind === "slot_barang").map((t) => t.amount));
      const bagiHasilPlatform = sum(periodShares.map((s) => s.platformAmount));
      const pendapatanJasa = sum(doneOrders.map((o) => o.total));
      const biayaGaji = sum(periodPays.map((p) => p.amount));
      return {
        periodLabel: label,
        iklanKos,
        boostBarang,
        promoJasa,
        slotBarang,
        bagiHasilPlatform,
        pendapatanJasa,
        biayaGaji,
        pendapatanBersih:
          iklanKos + boostBarang + promoJasa + slotBarang + bagiHasilPlatform + pendapatanJasa - biayaGaji,
        totalTransaksi: sum(verified.map((t) => t.amount)),
        jumlahTransaksi: verified.length,
        jumlahPesananSelesai: doneOrders.length,
      };
    },
  }),

  // ---------------------------------------------------------- superadmin
  updateSettings: defineAction({
    description:
      "Superadmin mengubah pengaturan sistem: harga semua paket iklan/boost, harga slot posting barang tambahan, persentase bagi hasil Pro, batas listing/posting gratis, dan batas foto.",
    request: z.object({
      sessionToken: z.string().max(200),
      values: z.record(z.string(), z.number().int().min(0).max(2_000_000_000)),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const allowed = new Set(Object.keys(SETTING_DEFAULTS));
      const entries = Object.entries(args.values).filter(([k]) => allowed.has(k));
      if (entries.length === 0) throw new Error("Tidak ada pengaturan yang dikenal.");
      for (const [key, value] of entries) {
        const existing = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
        if (existing.length > 0) {
          await db.update(schema.settings).set({ value: String(value) }).where(eq(schema.settings.key, key));
        } else {
          await db.insert(schema.settings).values({ key, value: String(value) });
        }
      }
      await audit(db, me.id, "pengaturan_ubah", entries.map(([k, v]) => `${k}=${v}`).join(", "));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getBrandingSettings: defineAction({
    description:
      "Superadmin membaca pengaturan logo aplikasi dan QRIS pembayaran resmi saat ini: kunci blob, URL pratinjau, dan nama pemilik rekening.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      logoBlobKey: z.string(),
      logoUrl: z.string().nullable(),
      qrisBlobKey: z.string(),
      qrisUrl: z.string().nullable(),
      qrisAccountName: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const b = await getBranding(db);
      const [logoUrls, qrisUrls] = await Promise.all([
        b.logoBlobKey ? photoUrls(ctx, [b.logoBlobKey]) : Promise.resolve([] as (string | null)[]),
        b.qrisBlobKey ? photoUrls(ctx, [b.qrisBlobKey]) : Promise.resolve([] as (string | null)[]),
      ]);
      return {
        logoBlobKey: b.logoBlobKey,
        logoUrl: logoUrls[0] ?? null,
        qrisBlobKey: b.qrisBlobKey,
        qrisUrl: qrisUrls[0] ?? null,
        qrisAccountName: b.qrisAccountName,
      };
    },
  }),

  updateBranding: defineAction({
    description:
      "Superadmin mengatur logo aplikasi dan QRIS pembayaran resmi: kunci blob dari uploadImage (string kosong = gambar dihapus) plus nama pemilik rekening yang tampil di halaman pembayaran promo/slot.",
    request: z.object({
      sessionToken: z.string().max(200),
      logoBlobKey: z.string().trim().max(300),
      qrisBlobKey: z.string().trim().max(300),
      qrisAccountName: z.string().trim().max(120),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      // Kunci blob harus benar-benar ada di penyimpanan (berasal dari
      // uploadImage) — jangan simpan kunci karangan yang tidak bisa tampil.
      for (const [label, key] of [
        ["Logo", args.logoBlobKey],
        ["QRIS", args.qrisBlobKey],
      ] as const) {
        if (key) {
          const meta = await ctx.blobs.head(key);
          if (!meta) {
            throw new Error(`Berkas ${label} tidak ditemukan. Unggah ulang gambarnya.`);
          }
        }
      }
      const prev = await getBranding(db);
      await setSettingString(db, BRANDING_KEYS.logo, args.logoBlobKey);
      await setSettingString(db, BRANDING_KEYS.qris, args.qrisBlobKey);
      await setSettingString(db, BRANDING_KEYS.qrisName, args.qrisAccountName);
      // Blob lama yang sudah diganti/dihapus dibersihkan agar tidak menumpuk.
      for (const oldKey of [prev.logoBlobKey, prev.qrisBlobKey]) {
        if (oldKey && oldKey !== args.logoBlobKey && oldKey !== args.qrisBlobKey) {
          try {
            await ctx.blobs.delete(oldKey);
          } catch {
            // Pembersihan blob lama bersifat best-effort.
          }
        }
      }
      await audit(
        db,
        me.id,
        "branding_ubah",
        `logo=${args.logoBlobKey ? "ada" : "kosong"}, qris=${args.qrisBlobKey ? "ada" : "kosong"}, nama_pemilik=${args.qrisAccountName || "-"}`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listAuditLogs: defineAction({
    description: "Superadmin melihat riwayat aktivitas staf (audit log): siapa mengubah apa dan kapan.",
    request: z.object({
      sessionToken: z.string().max(200),
      limit: z.number().int().positive().max(300).default(100),
    }),
    response: z.object({
      logs: z.array(
        z.object({
          id: z.number(),
          actorName: z.string(),
          action: z.string(),
          detail: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const rows = await db
        .select()
        .from(schema.auditLogs)
        .orderBy(desc(schema.auditLogs.id))
        .limit(args.limit);
      const out = [];
      for (const l of rows) {
        const actorRows = l.actorId
          ? await db.select().from(schema.users).where(eq(schema.users.id, l.actorId))
          : [];
        out.push({
          id: l.id,
          actorName: actorRows[0]?.name ?? "Sistem",
          action: l.action,
          detail: l.detail,
          createdAt: l.createdAt.toISOString(),
        });
      }
      return { logs: out };
    },
  }),

  // ---------------------------------------------------------- banner Beranda
  listBanners: defineAction({
    description:
      "Memuat banner carousel AKTIF untuk bagian paling atas Beranda (publik, tanpa sesi). Daftar kosong berarti bagian banner tidak ditampilkan sama sekali.",
    request: z.object({}),
    response: z.object({
      banners: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          imageUrl: z.string().nullable(),
          linkType: z.string(),
          linkValue: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.homeBanners)
        .where(eq(schema.homeBanners.active, true))
        .orderBy(asc(schema.homeBanners.sortOrder), asc(schema.homeBanners.id));
      const urls = await photoUrls(ctx, rows.map((r) => r.imageBlobKey));
      return {
        banners: rows.map((r, i) => ({
          id: r.id,
          title: r.title,
          imageUrl: urls[i] ?? null,
          linkType: r.linkType,
          linkValue: r.linkValue,
        })),
      };
    },
  }),

  listBannersAdmin: defineAction({
    description:
      "Admin/Superadmin melihat semua banner Beranda (termasuk yang nonaktif) untuk dikelola dari panel: tambah, ubah, hapus, aktif/nonaktif.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({
      banners: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          imageBlobKey: z.string(),
          imageUrl: z.string().nullable(),
          linkType: z.string(),
          linkValue: z.string(),
          sortOrder: z.number(),
          active: z.boolean(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const rows = await db
        .select()
        .from(schema.homeBanners)
        .orderBy(asc(schema.homeBanners.sortOrder), asc(schema.homeBanners.id));
      const urls = await photoUrls(ctx, rows.map((r) => r.imageBlobKey));
      return {
        banners: rows.map((r, i) => ({
          id: r.id,
          title: r.title,
          imageBlobKey: r.imageBlobKey,
          imageUrl: urls[i] ?? null,
          linkType: r.linkType,
          linkValue: r.linkValue,
          sortOrder: r.sortOrder,
          active: r.active,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  saveBanner: defineAction({
    description:
      "Admin/Superadmin menambah banner Beranda baru atau mengubah banner yang ada: gambar, judul, tautan tujuan, urutan tampil, dan status aktif.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive().nullable().default(null),
      title: z.string().trim().max(120).default(""),
      imageBlobKey: z.string().min(3).max(300),
      linkType: z
        .enum([
          "none",
          "kos",
          "barang",
          "jasa",
          "posting",
          "properti",
          "barang_detail",
          "jasa_detail",
          "eksternal",
        ])
        .default("none"),
      linkValue: z.string().trim().max(500).default(""),
      sortOrder: z.number().int().min(0).max(999).default(0),
      active: z.boolean().default(true),
    }),
    response: z.object({ ok: z.literal(true), id: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; id: number }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      if (
        args.linkType === "properti" ||
        args.linkType === "barang_detail" ||
        args.linkType === "jasa_detail"
      ) {
        const targetId = Number(args.linkValue);
        if (!Number.isInteger(targetId) || targetId <= 0) {
          throw new Error("Isi ID tujuan yang valid untuk tautan detail ini.");
        }
      }
      if (
        args.linkType === "eksternal" &&
        !/^https?:\/\/.+/i.test(args.linkValue)
      ) {
        throw new Error("Tautan luar harus berupa URL lengkap diawali http:// atau https://.");
      }
      const values = {
        title: args.title,
        imageBlobKey: args.imageBlobKey,
        linkType: args.linkType,
        linkValue:
          args.linkType === "none" ||
          args.linkType === "kos" ||
          args.linkType === "barang" ||
          args.linkType === "jasa" ||
          args.linkType === "posting"
            ? ""
            : args.linkValue,
        sortOrder: args.sortOrder,
        active: args.active,
      };
      if (args.id != null) {
        const existing = await db
          .select()
          .from(schema.homeBanners)
          .where(eq(schema.homeBanners.id, args.id));
        if (existing.length === 0) throw new Error("Banner tidak ditemukan.");
        await db
          .update(schema.homeBanners)
          .set(values)
          .where(eq(schema.homeBanners.id, args.id));
        await audit(db, me.id, "banner_ubah", `#${args.id} ${args.title}`.trim());
        ctx.invalidateQueries();
        return { ok: true, id: args.id };
      }
      const inserted = await db
        .insert(schema.homeBanners)
        .values(values)
        .returning({ id: schema.homeBanners.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menyimpan banner.");
      await audit(db, me.id, "banner_tambah", `#${row.id} ${args.title}`.trim());
      ctx.invalidateQueries();
      return { ok: true, id: row.id };
    },
  }),

  setBannerActive: defineAction({
    description: "Admin/Superadmin mengaktifkan atau menonaktifkan satu banner Beranda tanpa mengubah isinya.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
      active: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const existing = await db
        .select()
        .from(schema.homeBanners)
        .where(eq(schema.homeBanners.id, args.id));
      if (existing.length === 0) throw new Error("Banner tidak ditemukan.");
      await db
        .update(schema.homeBanners)
        .set({ active: args.active })
        .where(eq(schema.homeBanners.id, args.id));
      await audit(
        db,
        me.id,
        args.active ? "banner_aktifkan" : "banner_nonaktifkan",
        `#${args.id}`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteBanner: defineAction({
    description: "Admin/Superadmin menghapus satu banner Beranda secara permanen.",
    request: z.object({
      sessionToken: z.string().max(200),
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "admin", "superadmin");
      const existing = await db
        .select()
        .from(schema.homeBanners)
        .where(eq(schema.homeBanners.id, args.id));
      if (existing.length === 0) throw new Error("Banner tidak ditemukan.");
      await db.delete(schema.homeBanners).where(eq(schema.homeBanners.id, args.id));
      await audit(db, me.id, "banner_hapus", `#${args.id} ${existing[0]?.title ?? ""}`.trim());
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  seedSampleBanners: defineAction({
    description:
      "Menanam 3 banner contoh di Beranda (promo kos, jual beli barang kos, jasa laundry & cleaning) agar carousel langsung terlihat bergerak. Idempoten: hanya berjalan sekali — ditandai di tabel settings — dan tidak menimpa banner yang sudah dibuat staf. Banner contoh adalah baris home_banners biasa sehingga bisa diubah/dihapus dari tab Banner Beranda di Panel Admin.",
    request: z.object({ sessionToken: tokenArg }),
    response: z.object({ seeded: z.number(), skipped: z.boolean() }),
    async handler(ctx, args): Promise<{ seeded: number; skipped: boolean }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const marker = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, "banner_contoh_ditanam"));
      if (marker.length > 0) return { seeded: 0, skipped: true };
      const markDone = async (value: string) => {
        await db
          .insert(schema.settings)
          .values({ key: "banner_contoh_ditanam", value });
      };
      const existing = await db.select().from(schema.homeBanners);
      if (existing.length > 0) {
        // Staf sudah punya banner sendiri — jangan ditimpa banner contoh.
        await markDone("dilewati");
        return { seeded: 0, skipped: true };
      }
      const samples: {
        title: string;
        linkType: "kos" | "barang" | "jasa";
        key: string;
        prompt: string;
      }[] = [
        {
          title: "Banner Contoh — Promo Kos, klik untuk Cari Kos",
          linkType: "kos",
          key: "banner-contoh/kos",
          prompt:
            "Flat vector-style illustration for a wide website banner, absolutely no text or letters: a cozy Indonesian student boarding room (kamar kos) with a single bed with an orange blanket, a study desk with a laptop and books, a wardrobe and a window with warm daylight. Deep blue and white palette with bright orange accents, clean modern flat design, generous empty space, wide landscape composition.",
        },
        {
          title: "Banner Contoh — Jual Beli Barang Kos, klik untuk Cari Barang",
          linkType: "barang",
          key: "banner-contoh/barang",
          prompt:
            "Flat vector-style illustration for a wide website banner, absolutely no text or letters: preloved dorm-room essentials arranged like a friendly marketplace display — a mini fridge, a standing fan, a folding study desk, a rolled mattress, a rice cooker and cardboard boxes, one item with a blank orange price tag shape (no numbers, no letters). Deep blue and white palette with bright orange accents, clean modern flat design, wide landscape composition.",
        },
        {
          title: "Banner Contoh — Jasa Laundry & Cleaning, klik untuk Cari Jasa",
          linkType: "jasa",
          key: "banner-contoh/jasa",
          prompt:
            "Flat vector-style illustration for a wide website banner, absolutely no text or letters: a laundry and home-cleaning service scene — a front-loading washing machine, a basket of neatly folded clothes, a mop, a bucket and a spray bottle with small sparkle shapes around them. Deep blue and white palette with bright orange accents, clean modern flat design, wide landscape composition.",
        },
      ];
      let seeded = 0;
      for (const [i, s] of samples.entries()) {
        const media = await ctx.tool.generate_media(s.prompt, {
          orientation: "landscape",
          key: s.key,
        });
        await db.insert(schema.homeBanners).values({
          title: s.title,
          imageBlobKey: media.blobKey,
          linkType: s.linkType,
          linkValue: "",
          sortOrder: i + 1,
          active: true,
        });
        seeded += 1;
      }
      await markDone("1");
      await audit(
        db,
        null,
        "banner_contoh_tanam",
        `${seeded} banner contoh ditanam di Beranda (promo kos, jual beli barang kos, jasa laundry & cleaning)`,
      );
      ctx.invalidateQueries();
      return { seeded, skipped: false };
    },
  }),

  seedSampleListings: defineAction({
    privileged: [privileged.hashPasswordArgon2],
    description:
      "Menanam data contoh yang DIMINTA Danny agar tampilan listing bisa dilihat: 4 listing kos aktif (putra/putri/campur di Yogyakarta & Sleman) dan 6 barang kos aktif (kasur, lemari, meja belajar, kipas angin, rice cooker, kulkas mini), semuanya berlabel \"Contoh\" di judul dan dimiliki dua akun contoh berlabel jelas (Pemilik Contoh & Penjual Contoh). Idempoten dua lapis seperti seedSampleBanners: penanda di tabel settings membuat aksi hanya berjalan sekali, dan setiap akun/listing/barang juga dicek keberadaannya per baris sebelum ditambah. Baris yang ditanam adalah baris properties/items biasa berstatus aktif sehingga bisa diubah/dinonaktifkan/dihapus Danny dari Panel Admin seperti listing biasa. Foto tidak diunggah: kartu dan galeri menampilkan ilustrasi kamar bawaan aplikasi untuk listing tanpa foto. Tidak menyentuh data master wilayah, banner, atau akun yang sudah ada.",
    request: z.object({ sessionToken: tokenArg }),
    response: z.object({
      propertiesSeeded: z.number(),
      itemsSeeded: z.number(),
      skipped: z.boolean(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      propertiesSeeded: number;
      itemsSeeded: number;
      skipped: boolean;
    }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const marker = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, "listing_contoh_ditanam"));
      if (marker.length > 0) {
        return { propertiesSeeded: 0, itemsSeeded: 0, skipped: true };
      }

      // --- Akun contoh (label jelas; kata sandi acak yang tidak dibagikan,
      // akun hanya menjadi pemilik baris contoh dan dikelola dari Panel Admin).
      async function ensureSampleUser(args: {
        name: string;
        email: string;
        role: "pemilik" | "penjual";
        shopName?: string;
      }): Promise<number> {
        const existing = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.email, args.email));
        if (existing[0]) return existing[0].id;
        const inserted = await db
          .insert(schema.users)
          .values({
            name: args.name,
            email: args.email,
            phone: "",
            passwordHash: await hashPassword(ctx, `contoh-tidak-untuk-login-${crypto.randomUUID()}`,
            ),
          })
          .returning({ id: schema.users.id });
        const row = inserted[0];
        if (!row) throw new Error("Gagal membuat akun contoh.");
        await db.insert(schema.userProfiles).values({
          userId: row.id,
          shopName: args.shopName ?? "",
        });
        await db.insert(schema.userRoles).values([
          { userId: row.id, role: "member" as const },
          { userId: row.id, role: args.role },
        ]);
        if (args.role === "pemilik") {
          await db.insert(schema.ownerProfiles).values({
            userId: row.id,
            tier: "biasa",
          });
        }
        return row.id;
      }
      const ownerId = await ensureSampleUser({
        name: "Pemilik Contoh — Akun Contoh adakamar",
        email: "pemilik.contoh@adakamar.id",
        role: "pemilik",
      });
      const sellerId = await ensureSampleUser({
        name: "Penjual Contoh — Akun Contoh adakamar",
        email: "penjual.contoh@adakamar.id",
        role: "penjual",
        shopName: "Toko Contoh adakamar",
      });

      // --- Rujukan wilayah: kota lama tersimpan tanpa awalan ("Yogyakarta",
      // "Sleman"), kota hasil seed Indonesia memakai awalan "Kota "/"Kab. ".
      const allCities = await db.select().from(schema.cities);
      const allDistricts = await db.select().from(schema.districts);
      const baseName = (n: string) =>
        n.replace(/^(Kota|Kab\.)\s+/i, "").toLowerCase();
      const findCity = (base: string) =>
        allCities.find((c) => baseName(c.name) === base.toLowerCase()) ?? null;
      const findDistrict = (cityId: number, name: string) =>
        allDistricts.find(
          (d) => d.cityId === cityId && d.name.toLowerCase() === name.toLowerCase(),
        ) ?? null;
      const jogja = findCity("Yogyakarta");
      const sleman = findCity("Sleman");

      // --- 4 listing kos contoh (status aktif = langsung tampil).
      const kosPlan: {
        title: string;
        genderType: "putra" | "putri" | "campur";
        city: typeof jogja;
        districtName: string | null;
        address: string;
        latitude: number | null;
        longitude: number | null;
        monthlyPrice: number;
        dailyPrice: number | null;
        yearlyPrice: number | null;
        totalRooms: number;
        availableRooms: number;
        facilities: string[];
        description: string;
      }[] = [
        {
          title: "Kos Contoh Melati — Putra Dekat UGM",
          genderType: "putra",
          city: sleman,
          districtName: "Depok",
          address: "Jl. Contoh Melati No. 1, Caturtunggal, Depok, Sleman (alamat contoh)",
          latitude: -7.7714,
          longitude: 110.3775,
          monthlyPrice: 850000,
          dailyPrice: 75000,
          yearlyPrice: 8500000,
          totalRooms: 12,
          availableRooms: 5,
          facilities: ["AC", "Wi-Fi", "Kamar mandi dalam", "Kasur", "Lemari", "Meja belajar", "Parkir motor", "CCTV", "Bebas jam malam"],
          description:
            "Listing CONTOH untuk melihat tampilan aplikasi — bukan kos sungguhan. Kos putra contoh di kawasan Depok, Sleman, dekat kampus UGM. Kamar contoh dilengkapi perabot dasar; biaya listrik contoh ditanggung penghuni.",
        },
        {
          title: "Kos Contoh Anggrek — Putri Gondokusuman",
          genderType: "putri",
          city: jogja,
          districtName: "Gondokusuman",
          address: "Jl. Contoh Anggrek No. 2, Gondokusuman, Yogyakarta (alamat contoh)",
          latitude: -7.7831,
          longitude: 110.3869,
          monthlyPrice: 1200000,
          dailyPrice: null,
          yearlyPrice: 12000000,
          totalRooms: 10,
          availableRooms: 3,
          facilities: ["Wi-Fi", "Kamar mandi dalam", "Dapur bersama", "Kulkas bersama", "Dispenser", "Laundry", "Penjaga kos", "Parkir motor"],
          description:
            "Listing CONTOH untuk melihat tampilan aplikasi — bukan kos sungguhan. Kos putri contoh di Gondokusuman, Yogyakarta, dengan dapur bersama dan penjaga kos.",
        },
        {
          title: "Kos Contoh Cempaka — Campur Mlati",
          genderType: "campur",
          city: sleman,
          districtName: "Mlati",
          address: "Jl. Contoh Cempaka No. 3, Mlati, Sleman (alamat contoh)",
          latitude: -7.7602,
          longitude: 110.3398,
          monthlyPrice: 650000,
          dailyPrice: null,
          yearlyPrice: null,
          totalRooms: 8,
          availableRooms: 8,
          facilities: ["Wi-Fi", "Parkir motor", "Parkir mobil", "Kamar mandi luar", "Kasur", "Dapur bersama"],
          description:
            "Listing CONTOH untuk melihat tampilan aplikasi — bukan kos sungguhan. Kos campur contoh berharga paling terjangkau di Mlati, Sleman, dengan parkir motor dan mobil.",
        },
        {
          title: "Kos Contoh Flamboyan — Campur Umbulharjo",
          genderType: "campur",
          city: jogja,
          districtName: "Umbulharjo",
          address: "Jl. Contoh Flamboyan No. 4, Umbulharjo, Yogyakarta (alamat contoh)",
          latitude: -7.8103,
          longitude: 110.3865,
          monthlyPrice: 950000,
          dailyPrice: 60000,
          yearlyPrice: null,
          totalRooms: 15,
          availableRooms: 6,
          facilities: ["AC", "Wi-Fi", "Kamar mandi dalam", "Meja belajar", "Lemari", "CCTV", "Laundry", "Bebas jam malam"],
          description:
            "Listing CONTOH untuk melihat tampilan aplikasi — bukan kos sungguhan. Kos campur contoh di Umbulharjo, Yogyakarta, bisa sewa harian maupun bulanan.",
        },
      ];
      let propertiesSeeded = 0;
      for (const plan of kosPlan) {
        const dup = await db
          .select()
          .from(schema.properties)
          .where(eq(schema.properties.title, plan.title));
        if (dup.length > 0) continue;
        const district =
          plan.city && plan.districtName
            ? findDistrict(plan.city.id, plan.districtName)
            : null;
        const inserted = await db
          .insert(schema.properties)
          .values({
            ownerId,
            title: plan.title,
            slug: `${slugify(plan.title)}-contoh`,
            propertyType: "kos",
            genderType: plan.genderType,
            address: plan.address,
            cityId: plan.city?.id ?? null,
            districtId: district?.id ?? null,
            latitude: plan.latitude,
            longitude: plan.longitude,
            monthlyPrice: plan.monthlyPrice,
            dailyPrice: plan.dailyPrice,
            yearlyPrice: plan.yearlyPrice,
            totalRooms: plan.totalRooms,
            availableRooms: plan.availableRooms,
            description: plan.description,
            extraFees: "Biaya contoh: listrik token ditanggung penghuni.",
            whatsapp: "",
            tier: "biasa",
            status: "aktif",
          })
          .returning({ id: schema.properties.id });
        const row = inserted[0];
        if (!row) throw new Error("Gagal menanam listing kos contoh.");
        await db
          .update(schema.properties)
          .set({ slug: `${slugify(plan.title)}-${row.id}` })
          .where(eq(schema.properties.id, row.id));
        const stmts: BatchItem<"sqlite">[] = plan.facilities.map((f) =>
          db
            .insert(schema.propertyFacilities)
            .values({ propertyId: row.id, facility: f }),
        );
        const [first, ...rest] = stmts;
        if (first) await db.batch([first, ...rest]);
        propertiesSeeded += 1;
      }

      // --- 6 barang kos contoh (status aktif = langsung tampil).
      const allCategories = await db.select().from(schema.itemCategories);
      const findCategory = (name: string) =>
        allCategories.find(
          (c) => c.name.toLowerCase() === name.toLowerCase(),
        ) ?? null;
      const barangPlan: {
        title: string;
        categoryName: string;
        price: number;
        condition: "bekas" | "seperti_baru";
        city: typeof jogja;
        districtName: string | null;
        description: string;
      }[] = [
        {
          title: "Contoh — Kasur Busa Single 90x200",
          categoryName: "Kasur dan spring bed",
          price: 350000,
          condition: "seperti_baru",
          city: sleman,
          districtName: "Depok",
          description: "Barang CONTOH untuk melihat tampilan aplikasi — bukan barang sungguhan. Kasur busa contoh ukuran single, pemakaian contoh satu semester.",
        },
        {
          title: "Contoh — Lemari Pakaian 2 Pintu",
          categoryName: "Lemari pakaian",
          price: 475000,
          condition: "bekas",
          city: jogja,
          districtName: "Gondokusuman",
          description: "Barang CONTOH untuk melihat tampilan aplikasi — bukan barang sungguhan. Lemari pakaian contoh dua pintu dengan cermin.",
        },
        {
          title: "Contoh — Meja Belajar Lipat",
          categoryName: "Meja belajar",
          price: 150000,
          condition: "bekas",
          city: sleman,
          districtName: "Mlati",
          description: "Barang CONTOH untuk melihat tampilan aplikasi — bukan barang sungguhan. Meja belajar lipat contoh, ringan dan mudah dipindah.",
        },
        {
          title: "Contoh — Kipas Angin Berdiri 16 Inci",
          categoryName: "Kipas angin",
          price: 175000,
          condition: "seperti_baru",
          city: jogja,
          districtName: "Umbulharjo",
          description: "Barang CONTOH untuk melihat tampilan aplikasi — bukan barang sungguhan. Kipas angin berdiri contoh tiga kecepatan.",
        },
        {
          title: "Contoh — Rice Cooker 1,8 Liter",
          categoryName: "Rice cooker",
          price: 200000,
          condition: "bekas",
          city: sleman,
          districtName: "Depok",
          description: "Barang CONTOH untuk melihat tampilan aplikasi — bukan barang sungguhan. Rice cooker contoh kapasitas 1,8 liter untuk anak kos.",
        },
        {
          title: "Contoh — Kulkas Mini 1 Pintu",
          categoryName: "Kulkas",
          price: 850000,
          condition: "seperti_baru",
          city: jogja,
          districtName: "Gondokusuman",
          description: "Barang CONTOH untuk melihat tampilan aplikasi — bukan barang sungguhan. Kulkas mini contoh satu pintu, hemat listrik.",
        },
      ];
      let itemsSeeded = 0;
      for (const plan of barangPlan) {
        const dup = await db
          .select()
          .from(schema.items)
          .where(eq(schema.items.title, plan.title));
        if (dup.length > 0) continue;
        const district =
          plan.city && plan.districtName
            ? findDistrict(plan.city.id, plan.districtName)
            : null;
        await db.insert(schema.items).values({
          sellerId,
          title: plan.title,
          categoryId: findCategory(plan.categoryName)?.id ?? null,
          price: plan.price,
          condition: plan.condition,
          cityId: plan.city?.id ?? null,
          districtId: district?.id ?? null,
          description: plan.description,
          whatsapp: "",
          status: "aktif",
        });
        itemsSeeded += 1;
      }

      await db
        .insert(schema.settings)
        .values({ key: "listing_contoh_ditanam", value: "1" });
      await audit(
        db,
        null,
        "listing_contoh_tanam",
        `${propertiesSeeded} listing kos contoh dan ${itemsSeeded} barang contoh ditanam (akun Pemilik Contoh & Penjual Contoh) atas permintaan Danny`,
      );
      ctx.invalidateQueries();
      return { propertiesSeeded, itemsSeeded, skipped: false };
    },
  }),

  seedSampleNearbyPlaces: defineAction({
    description:
      "Mengisi data contoh \"Tempat Terdekat\" untuk 4 listing kos contoh (Melati/Anggrek/Cempaka/Flamboyan) yang ditanam seedSampleListings sebelum fitur tempat terdekat ada, supaya bagian Tempat Terdekat langsung terlihat di halaman detail kos contoh: tiap kos diberi 5-6 tempat yang masuk akal dengan lokasinya di Yogyakarta/Sleman (kampus, minimarket, masjid, warung makan, apotek, rumah sakit, dll.) lengkap dengan kategori dan jarak meter. HANYA menyentuh listing milik akun Pemilik Contoh yang judulnya persis judul contoh dan yang BELUM punya baris tempat terdekat sama sekali — listing asli pengguna dan isi manual admin tidak pernah diubah. Idempoten: penanda di tabel settings membuat aksi hanya berjalan sekali. Boleh dipanggil tanpa sesi oleh pemanggilan sistem satu kali (post-submit) karena cakupannya sempit dan datanya tetap; bila token sesi disertakan, token itu wajib milik superadmin.",
    request: z.object({ sessionToken: tokenArg }),
    response: z.object({
      propertiesFilled: z.number(),
      placesSeeded: z.number(),
      skipped: z.boolean(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      propertiesFilled: number;
      placesSeeded: number;
      skipped: boolean;
    }> {
      const db = ctx.db<typeof schema>();
      // Panggilan UI (dengan token) wajib superadmin; panggilan sistem
      // satu kali tanpa token diizinkan karena aksi ini hanya menulis
      // data contoh tetap ke listing contoh (lihat deskripsi aksi).
      if (args.sessionToken) {
        const me = await requireUser(db, args.sessionToken);
        requireRole(me, "superadmin");
      }
      const marker = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, "tempat_terdekat_contoh_ditanam"));
      if (marker.length > 0) {
        return { propertiesFilled: 0, placesSeeded: 0, skipped: true };
      }
      const ownerRows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, "pemilik.contoh@adakamar.id"));
      const owner = ownerRows[0];
      if (!owner) {
        // Listing contoh belum ditanam — jangan pasang penanda, supaya
        // aksi masih bisa berjalan setelah listing contoh ada.
        return { propertiesFilled: 0, placesSeeded: 0, skipped: true };
      }

      // Rencana tempat terdekat per judul kos contoh, disesuaikan dengan
      // kawasan contohnya (koordinat contoh di seedSampleListings).
      type NearbyCategory =
        (typeof schema.propertyNearbyPlaces.$inferInsert)["category"];
      const plans: {
        title: string;
        places: { category: NearbyCategory; name: string; distanceMeters: number }[];
      }[] = [
        {
          // Depok, Sleman — kawasan Bulaksumur/UGM.
          title: "Kos Contoh Melati — Putra Dekat UGM",
          places: [
            { category: "makan", name: "Warung Burjo & Indomie 24 Jam", distanceMeters: 200 },
            { category: "minimarket", name: "Indomaret Caturtunggal", distanceMeters: 350 },
            { category: "kampus", name: "Universitas Gadjah Mada (UGM)", distanceMeters: 500 },
            { category: "ibadah", name: "Masjid Kampus UGM", distanceMeters: 900 },
            { category: "lainnya", name: "Apotek K-24 Gejayan", distanceMeters: 1100 },
            { category: "rumah_sakit", name: "RSUP Dr. Sardjito", distanceMeters: 1800 },
          ],
        },
        {
          // Gondokusuman, Yogyakarta — kawasan Demangan/Jl. Solo.
          title: "Kos Contoh Anggrek — Putri Gondokusuman",
          places: [
            { category: "makan", name: "Warung Makan Bu Tini", distanceMeters: 200 },
            { category: "minimarket", name: "Alfamart Demangan", distanceMeters: 300 },
            { category: "belanja", name: "Galeria Mall Yogyakarta", distanceMeters: 800 },
            { category: "kampus", name: "Kampus UIN Sunan Kalijaga", distanceMeters: 1200 },
            { category: "ibadah", name: "Masjid Syuhada Kotabaru", distanceMeters: 1500 },
            { category: "rumah_sakit", name: "RS Bethesda Yogyakarta", distanceMeters: 1700 },
          ],
        },
        {
          // Mlati, Sleman — kawasan Jombor/Jl. Magelang.
          title: "Kos Contoh Cempaka — Campur Mlati",
          places: [
            { category: "makan", name: "Warung Sate & Tongseng Pak Dul", distanceMeters: 350 },
            { category: "minimarket", name: "Indomaret Jl. Magelang", distanceMeters: 400 },
            { category: "ibadah", name: "Masjid Al-Ikhlas Mlati", distanceMeters: 600 },
            { category: "kampus", name: "Kampus UTY Jombor", distanceMeters: 1300 },
            { category: "transportasi", name: "Terminal Jombor", distanceMeters: 1400 },
            { category: "belanja", name: "Jogja City Mall", distanceMeters: 1900 },
          ],
        },
        {
          // Umbulharjo, Yogyakarta — kawasan Prawirotaman.
          title: "Kos Contoh Flamboyan — Campur Umbulharjo",
          places: [
            { category: "minimarket", name: "Indomaret Prawirotaman", distanceMeters: 250 },
            { category: "makan", name: "Angkringan & Kopi Prawirotaman", distanceMeters: 300 },
            { category: "belanja", name: "Pasar Prawirotaman", distanceMeters: 500 },
            { category: "kampus", name: "Kampus UAD Umbulharjo", distanceMeters: 900 },
            { category: "rumah_sakit", name: "RSUD Kota Yogyakarta (Wirosaban)", distanceMeters: 1300 },
            { category: "ibadah", name: "Masjid Jogokariyan", distanceMeters: 1600 },
          ],
        },
      ];

      let propertiesFilled = 0;
      let placesSeeded = 0;
      for (const plan of plans) {
        const propRows = await db
          .select()
          .from(schema.properties)
          .where(eq(schema.properties.title, plan.title));
        const prop = propRows.find((p) => p.ownerId === owner.id);
        if (!prop) continue;
        const existing = await db
          .select()
          .from(schema.propertyNearbyPlaces)
          .where(eq(schema.propertyNearbyPlaces.propertyId, prop.id));
        // Sudah ada isian (manual dari admin/pemilik) — jangan ditimpa.
        if (existing.length > 0) continue;
        const stmts: BatchItem<"sqlite">[] = plan.places.map((np, i) =>
          db.insert(schema.propertyNearbyPlaces).values({
            propertyId: prop.id,
            category: np.category,
            name: np.name,
            distanceMeters: np.distanceMeters,
            sortOrder: i + 1,
          }),
        );
        const [first, ...rest] = stmts;
        if (first) await db.batch([first, ...rest]);
        propertiesFilled += 1;
        placesSeeded += plan.places.length;
      }

      await db
        .insert(schema.settings)
        .values({ key: "tempat_terdekat_contoh_ditanam", value: "1" });
      await audit(
        db,
        null,
        "tempat_terdekat_contoh_tanam",
        `${placesSeeded} tempat terdekat contoh ditanam untuk ${propertiesFilled} listing kos contoh atas permintaan Danny`,
      );
      ctx.invalidateQueries();
      return { propertiesFilled, placesSeeded, skipped: false };
    },
  }),

  seedFirstLaunchCities: defineAction({
    description:
      "Menanam data master kota pertama (keputusan PRD No. 1, opsi A): Kota Yogyakarta dengan 14 kecamatan dan Kabupaten Sleman dengan 4 kecamatan, plus kata kunci tempat \"UGM\" yang dipetakan ke Sleman (kampus UGM di Depok, Sleman). Idempoten dua lapis: penanda di tabel settings membuat aksi hanya berjalan sekali, dan setiap kota/kecamatan/kata kunci juga dicek keberadaannya per baris sebelum ditambah sehingga tidak pernah menduplikasi. Tidak mengubah data lain dan tidak menanam listing/barang/pesanan contoh apa pun.",
    request: z.object({ sessionToken: tokenArg }),
    response: z.object({
      citiesAdded: z.number(),
      districtsAdded: z.number(),
      keywordsAdded: z.number(),
      skipped: z.boolean(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      citiesAdded: number;
      districtsAdded: number;
      keywordsAdded: number;
      skipped: boolean;
    }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const marker = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, "kota_pertama_ditanam"));
      if (marker.length > 0) {
        return { citiesAdded: 0, districtsAdded: 0, keywordsAdded: 0, skipped: true };
      }
      // Persis file paket-kota-pertama-adakamar.md (keputusan No. 1, opsi A).
      const plan: { city: string; districts: string[] }[] = [
        {
          city: "Yogyakarta",
          districts: [
            "Danurejan",
            "Gedongtengen",
            "Gondokusuman",
            "Gondomanan",
            "Jetis",
            "Kotagede",
            "Kraton",
            "Mantrijeron",
            "Mergangsan",
            "Ngampilan",
            "Pakualaman",
            "Tegalrejo",
            "Umbulharjo",
            "Wirobrajan",
          ],
        },
        {
          city: "Sleman",
          districts: ["Depok", "Mlati", "Gamping", "Ngaglik"],
        },
      ];
      let citiesAdded = 0;
      let districtsAdded = 0;
      let keywordsAdded = 0;
      const cityIdByName = new Map<string, number>();
      for (const entry of plan) {
        const existingCity = await db
          .select()
          .from(schema.cities)
          .where(eq(schema.cities.name, entry.city));
        let cityId: number;
        if (existingCity[0]) {
          cityId = existingCity[0].id;
        } else {
          const inserted = await db
            .insert(schema.cities)
            .values({ name: entry.city })
            .returning({ id: schema.cities.id });
          if (!inserted[0]) throw new Error("Gagal menanam kota pertama.");
          cityId = inserted[0].id;
          citiesAdded += 1;
        }
        cityIdByName.set(entry.city, cityId);
        for (const districtName of entry.districts) {
          const existingDistrict = await db
            .select()
            .from(schema.districts)
            .where(
              and(
                eq(schema.districts.cityId, cityId),
                eq(schema.districts.name, districtName),
              ),
            );
          if (existingDistrict.length === 0) {
            await db
              .insert(schema.districts)
              .values({ cityId, name: districtName });
            districtsAdded += 1;
          }
        }
      }
      // Hanya "UGM" yang dipetakan (terverifikasi: kampus UGM di Bulaksumur,
      // Caturtunggal, Kec. Depok, Kab. Sleman). UNY/UIN/UPN sengaja belum
      // dipetakan — pemetaannya belum terverifikasi.
      const slemanId = cityIdByName.get("Sleman");
      if (slemanId != null) {
        const existingKeyword = await db
          .select()
          .from(schema.placeKeywords)
          .where(eq(schema.placeKeywords.keyword, "UGM"));
        if (existingKeyword.length === 0) {
          await db
            .insert(schema.placeKeywords)
            .values({ keyword: "UGM", cityId: slemanId });
          keywordsAdded += 1;
        }
      }
      await db
        .insert(schema.settings)
        .values({ key: "kota_pertama_ditanam", value: "1" });
      await audit(
        db,
        null,
        "kota_pertama_tanam",
        `Data master kota pertama ditanam: ${citiesAdded} kota, ${districtsAdded} kecamatan, ${keywordsAdded} kata kunci (Yogyakarta 14 kecamatan, Sleman 4 kecamatan, UGM -> Sleman)`,
      );
      ctx.invalidateQueries();
      return { citiesAdded, districtsAdded, keywordsAdded, skipped: false };
    },
  }),

  seedAllIndonesiaRegions: defineAction({
    description:
      "Menanam SEMUA kabupaten/kota dan kecamatan di Indonesia ke data master wilayah: 514 kabupaten/kota (98 kota + 416 kabupaten) dan 7.215 kecamatan dalam 34 provinsi, dari dataset terbuka edwardsamuel/Wilayah-Administratif-Indonesia (data Kemendagri). Idempoten: penanda di tabel settings membuat aksi hanya berjalan sekali, dan pencocokan per baris memakai kode Kemendagri (kota/kecamatan yang kodenya sudah ada dilewati; dua kota lama Yogyakarta 3471 dan Sleman 3404 dikenali dari kodenya, tidak diduplikasi, dan hanya kecamatan mereka yang belum ada yang ditambahkan). Nama tampil kota baru memakai awalan \"Kota \" / \"Kab. \" agar 26 nama yang dobel antara kota dan kabupaten tidak bentrok. Tidak mengubah data lain dan tidak menanam data contoh apa pun.",
    request: z.object({ sessionToken: tokenArg }),
    response: z.object({
      citiesAdded: z.number(),
      districtsAdded: z.number(),
      totalCities: z.number(),
      totalDistricts: z.number(),
      skipped: z.boolean(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      citiesAdded: number;
      districtsAdded: number;
      totalCities: number;
      totalDistricts: number;
      skipped: boolean;
    }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const marker = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, "wilayah_indonesia_ditanam"));
      const existingCities = await db.select().from(schema.cities);
      const existingDistricts = await db.select().from(schema.districts);
      if (marker.length > 0) {
        return {
          citiesAdded: 0,
          districtsAdded: 0,
          totalCities: existingCities.length,
          totalDistricts: existingDistricts.length,
          skipped: true,
        };
      }

      // Indeks baris yang sudah ada: berdasarkan kode Kemendagri, lalu nama
      // tampil, lalu nama dasar (baris lama "Yogyakarta"/"Sleman" belum
      // memakai awalan "Kota "/"Kab. ").
      const cityByCode = new Map<string, number>();
      const cityByName = new Map<string, number>();
      for (const c of existingCities) {
        if (c.code) cityByCode.set(c.code, c.id);
        cityByName.set(c.name, c.id);
      }
      const districtKeysByCity = new Map<number, Set<string>>();
      for (const d of existingDistricts) {
        let set = districtKeysByCity.get(d.cityId);
        if (!set) {
          set = new Set<string>();
          districtKeysByCity.set(d.cityId, set);
        }
        if (d.code) set.add(`kode:${d.code}`);
        set.add(`nama:${d.name}`);
        // Kunci rapat (tanpa spasi, huruf kecil): baris lama "Gedongtengen"
        // di dataset tertulis "Gedong Tengen" — keduanya kecamatan yang sama
        // dan tidak boleh diduplikasi.
        set.add(`rapat:${d.name.toLowerCase().replace(/\s+/g, "")}`);
      }

      let citiesAdded = 0;
      let districtsAdded = 0;
      const statements: BatchItem<"sqlite">[] = [];
      for (const [code, type, baseName, districts] of WILAYAH_INDONESIA) {
        const display = type === "kota" ? `Kota ${baseName}` : `Kab. ${baseName}`;
        let cityId =
          cityByCode.get(code) ?? cityByName.get(display) ?? cityByName.get(baseName);
        if (cityId == null) {
          const inserted = await db
            .insert(schema.cities)
            .values({ name: display, code })
            .returning({ id: schema.cities.id });
          if (!inserted[0]) throw new Error("Gagal menanam kota wilayah Indonesia.");
          cityId = inserted[0].id;
          citiesAdded += 1;
          cityByCode.set(code, cityId);
          cityByName.set(display, cityId);
        }
        const known = districtKeysByCity.get(cityId) ?? new Set<string>();
        districtKeysByCity.set(cityId, known);
        const newDistricts = districts
          .filter(
            ([dCode, dName]) =>
              !known.has(`kode:${dCode}`) &&
              !known.has(`nama:${dName}`) &&
              !known.has(`rapat:${dName.toLowerCase().replace(/\s+/g, "")}`),
          )
          .map(([dCode, dName]) => ({ cityId, name: dName, code: dCode }));
        for (const nd of newDistricts) {
          known.add(`kode:${nd.code}`);
          known.add(`nama:${nd.name}`);
          known.add(`rapat:${nd.name.toLowerCase().replace(/\s+/g, "")}`);
        }
        // Potong per 100 baris agar satu pernyataan batch tidak terlalu besar.
        for (let i = 0; i < newDistricts.length; i += 100) {
          statements.push(
            db.insert(schema.districts).values(newDistricts.slice(i, i + 100)),
          );
          districtsAdded += Math.min(100, newDistricts.length - i);
        }
      }
      const [firstStmt, ...restStmts] = statements;
      if (firstStmt) await db.batch([firstStmt, ...restStmts]);

      const totalCities = (await db.select().from(schema.cities)).length;
      const totalDistricts = (await db.select().from(schema.districts)).length;
      await db
        .insert(schema.settings)
        .values({ key: "wilayah_indonesia_ditanam", value: "1" });
      await audit(
        db,
        null,
        "wilayah_indonesia_tanam",
        `Data master wilayah Indonesia ditanam: ${citiesAdded} kota baru, ${districtsAdded} kecamatan baru; total kini ${totalCities} kota dan ${totalDistricts} kecamatan (dataset Kemendagri via edwardsamuel/Wilayah-Administratif-Indonesia)`,
      );
      ctx.invalidateQueries();
      return { citiesAdded, districtsAdded, totalCities, totalDistricts, skipped: false };
    },
  }),

  verifyIndonesiaRegions: defineAction({
    description:
      "Verifikasi baca-saja data master wilayah setelah seed Indonesia: total kota, total kecamatan, jumlah nama kota yang dobel, dan rincian dua kota lama (Yogyakarta dan Sleman) beserta jumlah kecamatannya. Tidak mengubah data apa pun.",
    request: z.object({ sessionToken: tokenArg }),
    response: z.object({
      totalCities: z.number(),
      totalDistricts: z.number(),
      duplicateCityNames: z.number(),
      yogyakartaDistricts: z.number(),
      slemanDistricts: z.number(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      totalCities: number;
      totalDistricts: number;
      duplicateCityNames: number;
      yogyakartaDistricts: number;
      slemanDistricts: number;
    }> {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(db, args.sessionToken);
      requireRole(me, "superadmin");
      const cityRows = await db.select().from(schema.cities);
      const districtRows = await db.select().from(schema.districts);
      const nameCounts = new Map<string, number>();
      for (const c of cityRows) {
        nameCounts.set(c.name, (nameCounts.get(c.name) ?? 0) + 1);
      }
      let duplicateCityNames = 0;
      for (const n of nameCounts.values()) if (n > 1) duplicateCityNames += 1;
      const countFor = (pred: (name: string) => boolean) => {
        const city = cityRows.find((c) => pred(c.name));
        if (!city) return 0;
        return districtRows.filter((d) => d.cityId === city.id).length;
      };
      return {
        totalCities: cityRows.length,
        totalDistricts: districtRows.length,
        duplicateCityNames,
        yogyakartaDistricts: countFor(
          (n) => n === "Yogyakarta" || n === "Kota Yogyakarta",
        ),
        slemanDistricts: countFor((n) => n === "Sleman" || n === "Kab. Sleman"),
      };
    },
  }),
};

export const Actions = {
  ...authActions,
  ...catalogActions,
  ...interactionActions,
  ...manageActions,
  ...shopActions,
  ...staffActions,
} satisfies ActionsModule;
