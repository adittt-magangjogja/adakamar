// seed-kos.ts — isi data awal adakamar.id lewat aksi server yang SUDAH ADA.
// Jalankan: bun seed-kos.ts   (server `bun run dev` harus hidup di :3000)
//
// Catatan penting:
// - Skrip ini TIDAK menulis langsung ke adakamar.db dan tidak memakai drizzle.
//   Semua perubahan lewat POST http://localhost:3000/actions.
// - 10 kos dibuat oleh token ADMIN dengan ownerUserId = akun pemilik, karena
//   pemilik tier "biasa" sudah memakai 4 dari 5 slot listing gratis sehingga
//   createProperty oleh pemilik sendiri akan ditolak di kos kedua.
// - Login hanya SEKALI per akun (rate limit 5 percobaan / 15 menit). Gagal
//   login = berhenti, tidak diulang.
// - Idempoten: kota/kecamatan/kategori dicek lewat `bootstrap`, kos dicek lewat
//   `searchProperties` (aktif) + `moderationQueue` (menunggu). Yang sudah ada
//   dilewati, tidak diduplikasi.
// - saveCity/saveDistrict TIDAK punya parameter kode Kemendagri, jadi kolom
//   `code` di cities/districts tetap NULL. Kode hanya dipakai sebagai rujukan
//   nama wilayah yang benar di wilayah-indonesia.ts.

const BASE_URL = "http://localhost:3000/actions";

const ADMIN_EMAIL = "admin@adakamar.test";
const OWNER_EMAIL = "pemilik@adakamar.test";
const PASSWORD = "Test12345";

type Json = any;

async function call<T = Json>(
  action: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, args }),
    });
  } catch (e) {
    throw new Error(
      `[${action}] tidak bisa menghubungi ${BASE_URL} — pastikan "bun run dev" hidup. (${e instanceof Error ? e.message : String(e)})`,
    );
  }
  const text = await res.text();
  let data: Json;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`[${action}] respons bukan JSON (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  if (!res.ok || (data && typeof data === "object" && "error" in data)) {
    throw new Error(`[${action}] ${data?.error ?? text.slice(0, 300)}`);
  }
  return data as T;
}

// ------------------------------------------------------------------ data wilayah
// Nama kota & kecamatan diambil dari server/src/wilayah-indonesia.ts (nyata,
// Provinsi DI Yogyakarta). Kode Kemendagri dicatat sebagai rujukan saja.

const CITY_PLAN: {
  name: string;
  code: string;
  districts: { name: string; code: string }[];
}[] = [
  {
    name: "Kota Yogyakarta",
    code: "3471",
    districts: [
      { name: "Mantrijeron", code: "3471010" },
      { name: "Mergangsan", code: "3471030" },
      { name: "Umbulharjo", code: "3471040" },
      { name: "Gondokusuman", code: "3471060" },
    ],
  },
  {
    name: "Sleman",
    code: "3404",
    districts: [
      { name: "Depok", code: "3404070" },
      { name: "Mlati", code: "3404060" },
      { name: "Gamping", code: "3404050" },
      { name: "Ngaglik", code: "3404120" },
    ],
  },
  {
    name: "Bantul",
    code: "3402",
    districts: [
      { name: "Sewon", code: "3402140" },
      { name: "Banguntapan", code: "3402130" },
      { name: "Kasihan", code: "3402150" },
      { name: "Bantul", code: "3402070" },
    ],
  },
];

const CATEGORY_PLAN = ["Kasur", "Lemari", "Meja", "Kulkas", "Perlengkapan Kamar"];

// ------------------------------------------------------------------ data 10 kos
// Fasilitas memakai nama persis dari FASILITAS_OPTIONS di client/src/lib.ts
// supaya ikon & filter fasilitas di aplikasi bekerja.

interface KosPlan {
  title: string;
  genderType: "putra" | "putri" | "campur";
  city: string;
  district: string;
  monthlyPrice: number;
  totalRooms: number;
  facilities: string[];
  address: string;
  latitude: number;
  longitude: number;
  description: string;
}

const KOS_PLAN: KosPlan[] = [
  {
    title: "Kos Melati Putri",
    genderType: "putri",
    city: "Kota Yogyakarta",
    district: "Mantrijeron",
    monthlyPrice: 850_000,
    totalRooms: 12,
    facilities: ["Wi-Fi", "Kasur", "Lemari", "Kamar mandi dalam"],
    address: "Jl. Suryodiningratan No. 24, Mantrijeron",
    latitude: -7.813,
    longitude: 110.362,
    description:
      "Kos putri tenang di kawasan Mantrijeron dengan kamar mandi dalam dan Wi-Fi kencang. Dekat dengan pusat kuliner Prawirotaman dan mudah dijangkau kendaraan umum.",
  },
  {
    title: "Kos Mawar Putra",
    genderType: "putra",
    city: "Kota Yogyakarta",
    district: "Mergangsan",
    monthlyPrice: 700_000,
    totalRooms: 10,
    facilities: ["Wi-Fi", "Kasur", "Lemari", "Parkir motor"],
    address: "Jl. Prawirotaman No. 18, Mergangsan",
    latitude: -7.806,
    longitude: 110.372,
    description:
      "Kos putra sederhana di Mergangsan dengan parkir motor luas dan akses dekat Jalan Parangtritis. Cocok untuk mahasiswa atau pekerja yang butuh lokasi strategis.",
  },
  {
    title: "Kos Anggrek Campur",
    genderType: "campur",
    city: "Sleman",
    district: "Depok",
    monthlyPrice: 1_000_000,
    totalRooms: 8,
    facilities: ["Wi-Fi", "AC", "Kasur", "Kamar mandi dalam"],
    address: "Jl. Kaliurang Km 5 No. 42, Depok",
    latitude: -7.769,
    longitude: 110.387,
    description:
      "Kos campur ber-AC di kawasan Kaliurang Km 5 dengan kamar mandi dalam tiap unit. Sangat dekat kampus dan minimarket, suasana lingkungan tenang.",
  },
  {
    title: "Kos Kenanga Putri",
    genderType: "putri",
    city: "Sleman",
    district: "Mlati",
    monthlyPrice: 950_000,
    totalRooms: 15,
    facilities: ["Wi-Fi", "AC", "Dapur bersama", "Parkir motor"],
    address: "Jl. Magelang Km 7 No. 15, Mlati",
    latitude: -7.74,
    longitude: 110.356,
    description:
      "Kos putri di Mlati dengan dapur bersama dan parkir motor tertutup. Berada di jalur Jalan Magelang sehingga mudah mencapai pusat kota maupun kampus.",
  },
  {
    title: "Kos Dahlia Putra",
    genderType: "putra",
    city: "Sleman",
    district: "Gamping",
    monthlyPrice: 600_000,
    totalRooms: 20,
    facilities: ["Wi-Fi", "Kasur", "Lemari"],
    address: "Jl. Wates Km 4 No. 8, Gamping",
    latitude: -7.795,
    longitude: 110.326,
    description:
      "Kos putra harga terjangkau di Gamping dengan 20 kamar dan suasana kekeluargaan. Dekat pertigaan Wates serta akses ring road barat.",
  },
  {
    title: "Kos Flamboyan Putri",
    genderType: "putri",
    city: "Bantul",
    district: "Sewon",
    monthlyPrice: 550_000,
    totalRooms: 9,
    facilities: ["Wi-Fi", "Kasur", "Lemari", "Dapur bersama"],
    address: "Jl. Parangtritis Km 6 No. 31, Sewon",
    latitude: -7.83,
    longitude: 110.36,
    description:
      "Kos putri murah di Sewon dengan dapur bersama untuk memasak sendiri. Lokasinya di jalur Parangtritis, dekat kampus ISI dan pertokoan.",
  },
  {
    title: "Kos Cempaka Campur",
    genderType: "campur",
    city: "Bantul",
    district: "Banguntapan",
    monthlyPrice: 750_000,
    totalRooms: 14,
    facilities: ["Wi-Fi", "Kamar mandi dalam", "Parkir motor"],
    address: "Jl. Raya Banguntapan No. 55, Banguntapan",
    latitude: -7.818,
    longitude: 110.397,
    description:
      "Kos campur di Banguntapan dengan kamar mandi dalam dan parkir motor yang aman. Dekat ring road timur serta sentra kuliner Kotagede.",
  },
  {
    title: "Kos Teratai Putra Eksklusif",
    genderType: "putra",
    city: "Kota Yogyakarta",
    district: "Umbulharjo",
    monthlyPrice: 1_500_000,
    totalRooms: 6,
    facilities: ["Wi-Fi", "AC", "Kamar mandi dalam", "Kasur", "Lemari"],
    address: "Jl. Veteran No. 12, Umbulharjo",
    latitude: -7.807,
    longitude: 110.388,
    description:
      "Kos putra eksklusif ber-AC di Jalan Veteran dengan kamar mandi dalam dan hanya 6 unit. Fasilitas lengkap, cocok untuk pekerja yang mengutamakan privasi.",
  },
  {
    title: "Kos Seruni Putri Eksklusif",
    genderType: "putri",
    city: "Sleman",
    district: "Ngaglik",
    monthlyPrice: 1_800_000,
    totalRooms: 7,
    facilities: ["Wi-Fi", "AC", "Kamar mandi dalam", "Dapur bersama", "Parkir motor"],
    address: "Jl. Palagan Tentara Pelajar Km 9 No. 7, Ngaglik",
    latitude: -7.705,
    longitude: 110.376,
    description:
      "Kos putri eksklusif di Palagan dengan AC, kamar mandi dalam, dan dapur bersama. Lingkungan asri dan tenang, parkir motor tersedia di dalam pagar.",
  },
  {
    title: "Kos Bougenville Campur Hemat",
    genderType: "campur",
    city: "Kota Yogyakarta",
    district: "Gondokusuman",
    monthlyPrice: 450_000,
    totalRooms: 18,
    facilities: ["Wi-Fi", "Kasur"],
    address: "Jl. HOS Cokroaminoto No. 90, Gondokusuman",
    latitude: -7.787,
    longitude: 110.383,
    description:
      "Kos campur paling hemat di Gondokusuman dengan 18 kamar dan Wi-Fi gratis. Dekat kampus dan pusat perbelanjaan, cocok untuk mahasiswa baru.",
  },
];

// ------------------------------------------------------------------ util
const norm = (s: string) => s.trim().toLowerCase();

function fail(message: string): never {
  console.error(`\n[GAGAL] ${message}`);
  process.exit(1);
}

// ------------------------------------------------------------------ langkah
async function main() {
  console.log("== Seed kos adakamar.id ==");
  console.log(`Endpoint: ${BASE_URL}\n`);

  // (a) login admin — sekali saja.
  console.log(`Login admin: ${ADMIN_EMAIL}`);
  const adminLogin = await call<{ token: string; me: { id: number } }>("login", {
    email: ADMIN_EMAIL,
    password: PASSWORD,
  });
  const adminToken = adminLogin.token;
  const adminId = adminLogin.me.id;
  console.log(`  OK, admin id=${adminId}\n`);

  // Snapshot awal dari bootstrap (idempoten: sumber kebenaran kota/kecamatan/kategori).
  const boot0 = await call<{
    cities: { id: number; name: string; code: string | null; districts: { id: number; name: string }[] }[];
    itemCategories: { id: number; name: string }[];
  }>("bootstrap", { sessionToken: adminToken });

  const cityByName = new Map(boot0.cities.map((c) => [norm(c.name), c]));
  const categoryNames = new Set(boot0.itemCategories.map((c) => norm(c.name)));

  // (b) kota + kecamatan
  console.log("-- Wilayah --");
  const cityIdByName = new Map<string, number>();
  const districtIdByKey = new Map<string, number>();
  let citiesAdded = 0;
  let districtsAdded = 0;

  for (const city of CITY_PLAN) {
    let cityId: number;
    const existing = cityByName.get(norm(city.name));
    if (existing) {
      cityId = existing.id;
      console.log(`  kota "${city.name}" sudah ada (id=${cityId}), dilewati`);
    } else {
      const res = await call<{ id: number }>("saveCity", {
        sessionToken: adminToken,
        name: city.name,
      });
      cityId = res.id;
      citiesAdded += 1;
      console.log(`  kota "${city.name}" dibuat (id=${cityId})`);
    }
    cityIdByName.set(city.name, cityId);

    const existingDistricts = new Map(
      (existing?.districts ?? []).map((d) => [norm(d.name), d.id]),
    );
    for (const district of city.districts) {
      const found = existingDistricts.get(norm(district.name));
      if (found != null) {
        districtIdByKey.set(`${city.name}|${district.name}`, found);
        console.log(`    kec. "${district.name}" sudah ada (id=${found}), dilewati`);
        continue;
      }
      const res = await call<{ id: number }>("saveDistrict", {
        sessionToken: adminToken,
        cityId,
        name: district.name,
      });
      districtIdByKey.set(`${city.name}|${district.name}`, res.id);
      districtsAdded += 1;
      console.log(`    kec. "${district.name}" dibuat (id=${res.id})`);
    }
  }

  // (c) kategori barang
  console.log("\n-- Kategori barang --");
  let categoriesAdded = 0;
  for (const name of CATEGORY_PLAN) {
    if (categoryNames.has(norm(name))) {
      console.log(`  "${name}" sudah ada, dilewati`);
      continue;
    }
    const res = await call<{ id: number }>("saveItemCategory", {
      sessionToken: adminToken,
      name,
    });
    categoryNames.add(norm(name));
    categoriesAdded += 1;
    console.log(`  "${name}" dibuat (id=${res.id})`);
  }

  // (d) login pemilik — sekali saja, hanya untuk mengambil kontak WhatsApp
  //     yang dipasang di listing (kos dibuat oleh admin atas nama pemilik).
  console.log(`\n-- Akun pemilik --`);
  console.log(`Login pemilik: ${OWNER_EMAIL}`);
  const ownerLogin = await call<{
    token: string;
    me: { id: number; phone: string; whatsapp: string };
  }>("login", { email: OWNER_EMAIL, password: PASSWORD });
  const ownerId = ownerLogin.me.id;
  const ownerContact = ownerLogin.me.whatsapp || ownerLogin.me.phone || "";
  console.log(`  OK, pemilik id=${ownerId}, kontak=${ownerContact || "(kosong)"}`);

  // Kumpulan judul yang sudah ada: aktif (searchProperties) + menunggu (moderationQueue).
  const existingTitles = new Set<string>();

  const search = await call<{ properties: { title: string }[] }>("searchProperties", {
    limit: 100,
  });
  for (const p of search.properties) existingTitles.add(norm(p.title));

  const queue = await call<{ properties: { title: string }[] }>("moderationQueue", {
    sessionToken: adminToken,
  });
  for (const p of queue.properties) existingTitles.add(norm(p.title));

  // (d lanjut) buat 10 kos
  console.log("\n-- Kos --");
  let kosCreated = 0;
  let kosSkipped = 0;
  const createdIds: { id: number; title: string }[] = [];

  for (const kos of KOS_PLAN) {
    if (existingTitles.has(norm(kos.title))) {
      console.log(`  "${kos.title}" sudah ada, dilewati`);
      kosSkipped += 1;
      continue;
    }
    const cityId = cityIdByName.get(kos.city);
    const districtId = districtIdByKey.get(`${kos.city}|${kos.district}`);
    if (cityId == null) fail(`kota "${kos.city}" tidak punya id — hentikan.`);
    if (districtId == null) fail(`kecamatan "${kos.district}" (${kos.city}) tidak punya id — hentikan.`);

    const res = await call<{ id: number }>("createProperty", {
      sessionToken: adminToken,
      ownerUserId: ownerId,
      property: {
        title: kos.title,
        propertyType: "kos",
        genderType: kos.genderType,
        address: kos.address,
        cityId,
        districtId,
        latitude: kos.latitude,
        longitude: kos.longitude,
        monthlyPrice: kos.monthlyPrice,
        dailyPrice: null,
        yearlyPrice: null,
        totalRooms: kos.totalRooms,
        availableRooms: kos.totalRooms,
        description: kos.description,
        extraFees: "",
        whatsapp: ownerContact,
        facilities: kos.facilities,
        photoKeys: [],
      },
    });
    createdIds.push({ id: res.id, title: kos.title });
    kosCreated += 1;
    console.log(`  "${kos.title}" dibuat (id=${res.id}, status menunggu)`);
  }

  // (e) setujui tiap kos baru dengan token admin
  console.log("\n-- Moderasi (setujui) --");
  let approved = 0;
  for (const item of createdIds) {
    await call("moderateProperty", {
      sessionToken: adminToken,
      id: item.id,
      approve: true,
      note: "Disetujui otomatis oleh seed-kos.ts (data awal).",
    });
    approved += 1;
    console.log(`  #${item.id} "${item.title}" disetujui`);
  }

  // ---------------------------------------------------------------- verifikasi
  console.log("\n-- Verifikasi lewat searchProperties --");
  const verify = await call<{
    properties: {
      id: number;
      title: string;
      cityName: string | null;
      districtName: string | null;
      monthlyPrice: number | null;
      availableRooms: number;
      totalRooms: number;
    }[];
  }>("searchProperties", { limit: 100 });

  const wanted = new Set(KOS_PLAN.map((k) => norm(k.title)));
  const rows = verify.properties.filter((p) => wanted.has(norm(p.title)));

  const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - s.length));
  const rp = (n: number | null) => (n == null ? "-" : "Rp " + n.toLocaleString("id-ID"));

  console.log(
    pad("Judul", 32) + pad("Kota", 18) + pad("Kecamatan", 16) + pad("Harga/bulan", 16) + "Status",
  );
  console.log("-".repeat(95));
  for (const p of rows) {
    console.log(
      pad(p.title, 32) +
        pad(p.cityName ?? "-", 18) +
        pad(p.districtName ?? "-", 16) +
        pad(rp(p.monthlyPrice), 16) +
        "aktif",
    );
  }

  // ---------------------------------------------------------------- ringkasan
  console.log("\n== Ringkasan ==");
  console.log(`  cities         : +${citiesAdded}`);
  console.log(`  districts      : +${districtsAdded}`);
  console.log(`  item_categories: +${categoriesAdded}`);
  console.log(`  properties     : +${kosCreated} (dilewati: ${kosSkipped})`);
  console.log(`  moderasi       : ${approved} listing disetujui`);
  console.log(`  terverifikasi  : ${rows.length}/${KOS_PLAN.length} kos tampil di searchProperties`);

  if (rows.length !== KOS_PLAN.length) {
    fail(
      `hanya ${rows.length} dari ${KOS_PLAN.length} kos tampil sebagai aktif — periksa antrean moderasi.`,
    );
  }

  console.log("\nSelesai.");
}

main().catch((e) => {
  fail(e instanceof Error ? e.message : String(e));
});
