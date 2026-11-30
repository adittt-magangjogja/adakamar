// Skema database adakamar.id — dipetakan dari PRD v1.1 Bab 11 (27 tabel)
// ke SQLite/Drizzle. PostGIS diganti kolom latitude/longitude + jarak
// Haversine yang dihitung di server.

import {
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const ts = (name: string) =>
  integer(name, { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

// ---------------------------------------------------------------- akun & peran

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  status: text("status", { enum: ["aktif", "nonaktif"] })
    .notNull()
    .default("aktif"),
  verified: integer("verified", { mode: "boolean" }).notNull().default(false),
  createdAt: ts("created_at"),
});

export const userProfiles = sqliteTable("user_profiles", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id),
  bio: text("bio").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  photoBlobKey: text("photo_blob_key"),
  shopName: text("shop_name").notNull().default(""),
});

export const userRoles = sqliteTable(
  "user_roles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role", {
      enum: [
        "member",
        "pemilik",
        "penjual",
        "admin",
        "superadmin",
      ],
    }).notNull(),
  },
  (t) => [
    // Satu peran hanya boleh ada satu kali per pengguna: tanpa ini, dua
    // panggilan setupSuperadmin/addRole yang bersamaan bisa menyimpan
    // peran ganda (balapan cek-lalu-tulis).
    uniqueIndex("user_roles_user_id_role_unique").on(t.userId, t.role),
  ],
);

// Tingkat pemilik (PRD Bab 4.1): biasa = gratis kelola sendiri,
// pro = bagi hasil dikelola tim platform (admin).
export const ownerProfiles = sqliteTable("owner_profiles", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id),
  tier: text("tier", { enum: ["biasa", "pro"] }).notNull().default("biasa"),
});

export const sessions = sqliteTable("sessions", {
  token: text("token").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  // Sesi kedaluwarsa 30 hari setelah dibuat (diisi createSession).
  // NULL = sesi lama sebelum migrasi 0013, diperlakukan sebagai masih
  // berlaku agar pengguna yang sedang masuk tidak langsung terlempar.
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  createdAt: ts("created_at"),
});

// Percobaan autentikasi/upload untuk pembatasan laju (rate limit):
// satu baris per kunci (mis. "login:email@x.com" atau "upload:12"),
// dihitung di dalam satu jendela waktu; jendela yang kedaluwarsa
// direset pada percobaan berikutnya.
export const authAttempts = sqliteTable("auth_attempts", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  windowStart: integer("window_start", { mode: "timestamp_ms" }).notNull(),
  updatedAt: ts("updated_at"),
});

// ---------------------------------------------------------------- data master

export const cities = sqliteTable("cities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  // Kode Kemendagri kabupaten/kota (4 digit, mis. "3471" Kota Yogyakarta).
  // Diisi oleh seed wilayah Indonesia untuk pencocokan idempoten; kota yang
  // dibuat manual dari panel Admin boleh kosong (null).
  code: text("code").unique(),
});

export const districts = sqliteTable("districts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  cityId: integer("city_id")
    .notNull()
    .references(() => cities.id),
  name: text("name").notNull(),
  // Kode Kemendagri kecamatan (7 digit, mis. "3471010"). Sama seperti kode
  // kota: diisi seed wilayah, boleh kosong untuk entri manual.
  code: text("code").unique(),
});

export const placeKeywords = sqliteTable("place_keywords", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  keyword: text("keyword").notNull(),
  cityId: integer("city_id").references(() => cities.id),
});

export const itemCategories = sqliteTable("item_categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// ---------------------------------------------------------------- kos

export const properties = sqliteTable("properties", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: integer("owner_id")
    .notNull()
    .references(() => users.id),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  propertyType: text("property_type", {
    enum: ["kos", "kontrakan", "guest_house", "villa"],
  }).notNull(),
  genderType: text("gender_type", { enum: ["putra", "putri", "campur"] })
    .notNull()
    .default("campur"),
  address: text("address").notNull().default(""),
  cityId: integer("city_id").references(() => cities.id),
  districtId: integer("district_id").references(() => districts.id),
  latitude: real("latitude"),
  longitude: real("longitude"),
  monthlyPrice: integer("monthly_price"),
  dailyPrice: integer("daily_price"),
  yearlyPrice: integer("yearly_price"),
  totalRooms: integer("total_rooms").notNull().default(0),
  availableRooms: integer("available_rooms").notNull().default(0),
  description: text("description").notNull().default(""),
  extraFees: text("extra_fees").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  tier: text("tier", { enum: ["biasa", "pro"] }).notNull().default("biasa"),
  status: text("status", {
    enum: ["menunggu", "aktif", "ditolak", "penuh", "nonaktif"],
  })
    .notNull()
    .default("menunggu"),
  moderationNote: text("moderation_note").notNull().default(""),
  views: integer("views").notNull().default(0),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const propertyFacilities = sqliteTable("property_facilities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  propertyId: integer("property_id")
    .notNull()
    .references(() => properties.id),
  facility: text("facility").notNull(),
});

// Tempat terdekat dari kos — DIISI MANUAL oleh pemilik/admin saat
// posting/ubah listing (keputusan Danny 2026-11-30, menggantikan peta di
// halaman detail). Jarak disimpan dalam meter; tampilan mengubahnya ke
// m/km. Listing lama tanpa baris di tabel ini tidak menampilkan bagian
// "Tempat Terdekat" sama sekali.
export const propertyNearbyPlaces = sqliteTable("property_nearby_places", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  propertyId: integer("property_id")
    .notNull()
    .references(() => properties.id),
  category: text("category", {
    enum: [
      "makan",
      "minimarket",
      "ibadah",
      "kampus",
      "rumah_sakit",
      "belanja",
      "transportasi",
      "lainnya",
    ],
  }).notNull(),
  name: text("name").notNull(),
  distanceMeters: integer("distance_meters").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const propertyPhotos = sqliteTable("property_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  propertyId: integer("property_id")
    .notNull()
    .references(() => properties.id),
  blobKey: text("blob_key").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

// ---------------------------------------------------------------- barang

export const items = sqliteTable("items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sellerId: integer("seller_id")
    .notNull()
    .references(() => users.id),
  title: text("title").notNull(),
  categoryId: integer("category_id").references(() => itemCategories.id),
  price: integer("price").notNull().default(0),
  condition: text("condition", { enum: ["baru", "bekas", "seperti_baru"] })
    .notNull()
    .default("bekas"),
  cityId: integer("city_id").references(() => cities.id),
  districtId: integer("district_id").references(() => districts.id),
  description: text("description").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  status: text("status", {
    enum: ["menunggu", "aktif", "ditolak", "terjual", "nonaktif"],
  })
    .notNull()
    .default("menunggu"),
  moderationNote: text("moderation_note").notNull().default(""),
  views: integer("views").notNull().default(0),
  createdAt: ts("created_at"),
});

export const itemPhotos = sqliteTable("item_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  blobKey: text("blob_key").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

// ------------------------------------------------- jasa platform (dikelola admin/superadmin)
// Laundry & cleaning adalah layanan platform (PRD v1.3): tidak ada peran
// Mitra jasa. Baris service_providers dibuat dan dikelola staf; kolom
// user_id menunjuk akun staf pengelola (akun tim), bukan pemilik usaha
// pihak ketiga.

export const serviceProviders = sqliteTable("service_providers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["laundry", "cleaning"] }).notNull(),
  description: text("description").notNull().default(""),
  cityId: integer("city_id").references(() => cities.id),
  districtId: integer("district_id").references(() => districts.id),
  serviceArea: text("service_area").notNull().default(""),
  hours: text("hours").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  status: text("status", { enum: ["aktif", "nonaktif"] })
    .notNull()
    .default("aktif"),
  createdAt: ts("created_at"),
});

export const services = sqliteTable("services", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  providerId: integer("provider_id")
    .notNull()
    .references(() => serviceProviders.id),
  name: text("name").notNull(),
  price: integer("price").notNull().default(0),
  unit: text("unit").notNull().default(""),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const providerPhotos = sqliteTable("provider_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  providerId: integer("provider_id")
    .notNull()
    .references(() => serviceProviders.id),
  blobKey: text("blob_key").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

// ---------------------------------------------------------------- aktivitas

export const favorites = sqliteTable("favorites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  targetType: text("target_type", { enum: ["kos", "barang"] }).notNull(),
  targetId: integer("target_id").notNull(),
  createdAt: ts("created_at"),
});

export const leads = sqliteTable("leads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  targetType: text("target_type", { enum: ["kos", "barang", "jasa"] }).notNull(),
  targetId: integer("target_id").notNull(),
  ownerUserId: integer("owner_user_id")
    .notNull()
    .references(() => users.id),
  clickerUserId: integer("clicker_user_id").references(() => users.id),
  channel: text("channel", { enum: ["whatsapp", "chat"] }).notNull(),
  createdAt: ts("created_at"),
});

export const conversations = sqliteTable("conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userAId: integer("user_a_id")
    .notNull()
    .references(() => users.id),
  userBId: integer("user_b_id")
    .notNull()
    .references(() => users.id),
  contextType: text("context_type", { enum: ["kos", "barang", "jasa"] }).notNull(),
  contextId: integer("context_id").notNull(),
  contextLabel: text("context_label").notNull().default(""),
  createdAt: ts("created_at"),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => conversations.id),
  senderId: integer("sender_id")
    .notNull()
    .references(() => users.id),
  body: text("body").notNull(),
  createdAt: ts("created_at"),
});

// ---------------------------------------------------------------- transaksi

// Pengajuan sewa / booking kos (PRD Bab 8.2 langkah 14, Fase 3 booking).
export const bookings = sqliteTable("bookings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  propertyId: integer("property_id")
    .notNull()
    .references(() => properties.id),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  checkInDate: text("check_in_date").notNull().default(""),
  months: integer("months").notNull().default(1),
  note: text("note").notNull().default(""),
  status: text("status", {
    enum: ["menunggu", "diterima", "ditolak", "dibatalkan", "selesai"],
  })
    .notNull()
    .default("menunggu"),
  createdAt: ts("created_at"),
});

// Pesanan jasa online (Fase 3, PRD Bab 8.4). Sejak PRD v1.3 jasa dikelola
// platform, jadi tidak ada komisi mitra: kolom commission selalu 0 dan
// seluruh nilai pesanan selesai adalah pendapatan jasa platform.
export const serviceOrders = sqliteTable("service_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id")
    .notNull()
    .references(() => users.id),
  providerId: integer("provider_id")
    .notNull()
    .references(() => serviceProviders.id),
  serviceId: integer("service_id").references(() => services.id),
  serviceName: text("service_name").notNull(),
  qty: integer("qty").notNull().default(1),
  unitPrice: integer("unit_price").notNull().default(0),
  total: integer("total").notNull().default(0),
  commission: integer("commission").notNull().default(0),
  scheduleDate: text("schedule_date").notNull().default(""),
  address: text("address").notNull().default(""),
  note: text("note").notNull().default(""),
  status: text("status", {
    enum: ["menunggu", "dikonfirmasi", "dikerjakan", "selesai", "dibatalkan"],
  })
    .notNull()
    .default("menunggu"),
  createdAt: ts("created_at"),
  // Tanggal kejadian selesai (diisi saat status berubah ke "selesai") —
  // laporan keuangan mengelompokkan pendapatan jasa berdasarkan tanggal
  // ini, bukan tanggal pesanan dibuat. Null untuk pesanan lama yang
  // selesai sebelum kolom ini ada; laporan memakai createdAt sebagai
  // cadangan untuk baris tersebut.
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

export const reviews = sqliteTable("reviews", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  providerId: integer("provider_id")
    .notNull()
    .references(() => serviceProviders.id),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  orderId: integer("order_id").references(() => serviceOrders.id),
  rating: integer("rating").notNull(),
  comment: text("comment").notNull().default(""),
  createdAt: ts("created_at"),
});

// Pembayaran paket platform (iklan/boost/promo) — jalur manual + verifikasi
// Superadmin sesuai PRD Bab 9.7 (gateway belum diputuskan, Bab 17 No. 12).
export const paymentTransactions = sqliteTable("payment_transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  kind: text("kind", { enum: ["iklan_kos", "boost_barang", "promo_jasa", "slot_barang"] }).notNull(),
  packageKey: text("package_key").notNull().default(""),
  packageName: text("package_name").notNull(),
  targetType: text("target_type", { enum: ["kos", "barang", "jasa"] }).notNull(),
  targetId: integer("target_id").notNull(),
  amount: integer("amount").notNull().default(0),
  method: text("method").notNull().default("transfer"),
  status: text("status", { enum: ["menunggu", "terverifikasi", "gagal"] })
    .notNull()
    .default("menunggu"),
  proofBlobKey: text("proof_blob_key"),
  createdAt: ts("created_at"),
  verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
});

export const promotions = sqliteTable("promotions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  transactionId: integer("transaction_id").references(
    () => paymentTransactions.id,
  ),
  targetType: text("target_type", { enum: ["kos", "barang", "jasa"] }).notNull(),
  targetId: integer("target_id").notNull(),
  kind: text("kind", {
    enum: ["highlight", "premium", "homepage", "boost"],
  }).notNull(),
  startsAt: ts("starts_at"),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
});

// Bagi hasil Pemilik Pro (PRD Bab 9.3).
export const revenueShares = sqliteTable("revenue_shares", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  propertyId: integer("property_id")
    .notNull()
    .references(() => properties.id),
  ownerId: integer("owner_id")
    .notNull()
    .references(() => users.id),
  bookingId: integer("booking_id").references(() => bookings.id),
  rentAmount: integer("rent_amount").notNull().default(0),
  platformPercent: integer("platform_percent").notNull().default(10),
  platformAmount: integer("platform_amount").notNull().default(0),
  status: text("status", { enum: ["tercatat", "ditagih", "lunas"] })
    .notNull()
    .default("tercatat"),
  note: text("note").notNull().default(""),
  createdAt: ts("created_at"),
});

// Kredit promosi dari paket bundel (mis. Paket 10 iklan unggulan barang):
// dibeli sekali, dipakai satu per satu ke listing/barang pilihan pemiliknya.
export const promoCredits = sqliteTable("promo_credits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  transactionId: integer("transaction_id").references(
    () => paymentTransactions.id,
  ),
  targetType: text("target_type", { enum: ["kos", "barang", "jasa"] }).notNull(),
  kind: text("kind", {
    enum: ["highlight", "premium", "homepage", "boost"],
  }).notNull(),
  days: integer("days").notNull().default(7),
  usedTargetId: integer("used_target_id"),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  createdAt: ts("created_at"),
});

// Slot posting barang berbayar (PRD v1.4, keputusan No. 6): penjual yang
// melewati batas posting gratis membeli slot tambahan per barang lewat
// pembayaran manual yang diverifikasi Superadmin (kind transaksi
// "slot_barang"). Satu baris = satu slot untuk satu barang; terpakai saat
// barang dibuat (used_item_id terisi).
export const postingSlots = sqliteTable("posting_slots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  transactionId: integer("transaction_id").references(
    () => paymentTransactions.id,
  ),
  usedItemId: integer("used_item_id").references(() => items.id),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  createdAt: ts("created_at"),
});

// Pekerja lapangan jasa (PRD v1.4, keputusan No. 29): data vendor yang
// dikelola Admin/Superadmin dan digaji BULANAN (bukan per pesanan).
export const fieldWorkers = sqliteTable("field_workers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  kind: text("kind", { enum: ["laundry", "cleaning", "umum"] })
    .notNull()
    .default("umum"),
  area: text("area").notNull().default(""),
  monthlySalary: integer("monthly_salary").notNull().default(0),
  status: text("status", { enum: ["aktif", "nonaktif"] })
    .notNull()
    .default("aktif"),
  note: text("note").notNull().default(""),
  createdAt: ts("created_at"),
});

// Pembayaran gaji bulanan pekerja lapangan — dicatat sebagai biaya
// operasional platform (satu baris per pekerja per periode bulan).
export const salaryPayments = sqliteTable("salary_payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  workerId: integer("worker_id")
    .notNull()
    .references(() => fieldWorkers.id),
  period: text("period").notNull(),
  amount: integer("amount").notNull().default(0),
  note: text("note").notNull().default(""),
  createdAt: ts("created_at"),
});

export const coupons = sqliteTable("coupons", {  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  discountPercent: integer("discount_percent").notNull().default(0),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: ts("created_at"),
});

// Pencatatan pemakaian voucher (migrasi 0014): satu voucher hanya bisa
// dipakai satu kali per pengguna — unique(coupon_id, user_id). Baris
// dibuat saat transaksi pembelian dibuat, dan dihapus bila pembayaran
// ditolak Superadmin sehingga voucher bisa dipakai lagi.
export const couponRedemptions = sqliteTable(
  "coupon_redemptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    couponId: integer("coupon_id")
      .notNull()
      .references(() => coupons.id),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    transactionId: integer("transaction_id").references(
      () => paymentTransactions.id,
    ),
    usedAt: ts("used_at"),
  },
  (t) => [
    uniqueIndex("coupon_redemptions_coupon_id_user_id_unique").on(
      t.couponId,
      t.userId,
    ),
  ],
);

// ---------------------------------------------------------------- moderasi

export const reports = sqliteTable("reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  reporterId: integer("reporter_id").references(() => users.id),
  targetType: text("target_type", { enum: ["kos", "barang", "jasa"] }).notNull(),
  targetId: integer("target_id").notNull(),
  reason: text("reason").notNull(),
  note: text("note").notNull().default(""),
  status: text("status", {
    enum: ["baru", "ditutup", "perlu_perbaikan", "ditindak"],
  })
    .notNull()
    .default("baru"),
  createdAt: ts("created_at"),
});

export const verificationRequests = sqliteTable("verification_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  docType: text("doc_type").notNull().default("KTP"),
  docBlobKey: text("doc_blob_key").notNull(),
  selfieBlobKey: text("selfie_blob_key"),
  status: text("status", { enum: ["menunggu", "terverifikasi", "ditolak"] })
    .notNull()
    .default("menunggu"),
  note: text("note").notNull().default(""),
  createdAt: ts("created_at"),
});

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  kind: text("kind").notNull().default("info"),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: ts("created_at"),
});

// Banner carousel Beranda: dikelola Admin/Superadmin dari panel (gambar +
// judul + tautan tujuan). Hanya banner aktif yang tampil di Beranda tamu;
// bila tidak ada yang aktif, bagian banner tidak dirender sama sekali.
export const homeBanners = sqliteTable("home_banners", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull().default(""),
  imageBlobKey: text("image_blob_key").notNull(),
  // Tujuan saat banner diklik: none = tidak bisa diklik; kos/barang/jasa =
  // tab Cari; posting = hub Posting; properti/barang_detail/jasa_detail =
  // halaman detail (linkValue = id numerik); eksternal = URL http(s) di
  // linkValue yang dibuka di tab baru.
  linkType: text("link_type", {
    enum: [
      "none",
      "kos",
      "barang",
      "jasa",
      "posting",
      "properti",
      "barang_detail",
      "jasa_detail",
      "eksternal",
    ],
  })
    .notNull()
    .default("none"),
  linkValue: text("link_value").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: ts("created_at"),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actorId: integer("actor_id").references(() => users.id),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: ts("created_at"),
});
