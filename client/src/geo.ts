// Lokasi serba gratis, tanpa kunci API dan tanpa layanan berbayar:
// - Posisi pengguna: Geolocation API bawaan browser (navigator.geolocation)
//   — gratis, tanpa kunci API, tanpa batas pemakaian.
// - Koordinat -> nama kota/kecamatan: Nominatim milik OpenStreetMap
//   (gratis). Kebijakan pemakaian Nominatim membatasi maksimal 1
//   permintaan per detik, jadi semua panggilan reverse-geocode diantrekan
//   lewat throttle di bawah. Atribusi OpenStreetMap ditampilkan di UI
//   setiap kali nama wilayah / peta dipakai.
// - TIDAK memakai Google Maps, layanan peta berbayar, atau lokasi
//   berbasis IP.

export interface Coords {
  lat: number;
  lng: number;
}

export type GeoErrorKind =
  | "unsupported"
  | "denied"
  | "unavailable"
  | "timeout"
  | "unknown";

export class GeoError extends Error {
  kind: GeoErrorKind;
  constructor(kind: GeoErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

// Meminta posisi pengguna lewat Geolocation API browser. Menolak dengan
// GeoError berpesan Bahasa Indonesia yang jelas; pemanggil menampilkan
// pesan itu dan membiarkan pencarian manual tetap berjalan.
export function requestPosition(): Promise<Coords> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(
        new GeoError(
          "unsupported",
          "Browser ini tidak mendukung deteksi lokasi. Pencarian manual tetap bisa dipakai — ketik kota, kecamatan, atau kampus di kolom pencarian.",
        ),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        switch (err.code) {
          case err.PERMISSION_DENIED:
            reject(
              new GeoError(
                "denied",
                "Izin lokasi ditolak, jadi kos tidak bisa diurutkan dari yang terdekat. Pencarian manual tetap berjalan seperti biasa — atau izinkan akses lokasi di pengaturan browser, lalu coba lagi.",
              ),
            );
            break;
          case err.POSITION_UNAVAILABLE:
            reject(
              new GeoError(
                "unavailable",
                "Posisi Anda belum bisa ditentukan saat ini. Coba lagi sebentar, atau pakai pencarian manual.",
              ),
            );
            break;
          case err.TIMEOUT:
            reject(
              new GeoError(
                "timeout",
                "Mencari lokasi kehabisan waktu. Coba lagi, atau pakai pencarian manual.",
              ),
            );
            break;
          default:
            reject(
              new GeoError(
                "unknown",
                "Lokasi tidak berhasil didapat. Pencarian manual tetap bisa dipakai.",
              ),
            );
        }
      },
      { timeout: 10000, maximumAge: 60000 },
    );
  });
}

// ------------------------------------------------------------------ Nominatim

let lastNominatimAt = 0;
let nominatimQueue: Promise<unknown> = Promise.resolve();

export interface GeoRegion {
  // Label tampil gabungan ("Kecamatan, Kota") — sama seperti yang
  // dikembalikan reverseGeocode.
  label: string | null;
  // Nama kota/kabupaten polos dari alamat terstruktur Nominatim (tanpa
  // awalan "Kota"/"Kab."), untuk dicocokkan ke data master kota.
  cityName: string | null;
}

async function callNominatim(lat: number, lng: number): Promise<GeoRegion> {
  const waitMs = Math.max(0, 1100 - (Date.now() - lastNominatimAt));
  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }
  lastNominatimAt = Date.now();
  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
      `&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}` +
      `&zoom=16&addressdetails=1`;
    const res = await fetch(url, { headers: { "Accept-Language": "id" } });
    if (!res.ok) return { label: null, cityName: null };
    const data = (await res.json()) as {
      address?: Record<string, string | undefined>;
    };
    const a = data.address ?? {};
    const parts: string[] = [];
    const push = (v: string | undefined) => {
      if (v && !parts.includes(v)) parts.push(v);
    };
    // Kecamatan/kelurahan dulu, lalu kota/kabupaten — sesuai cara alamat
    // Indonesia dibaca.
    push(a.suburb ?? a.village ?? a.neighbourhood ?? a.hamlet ?? a.quarter);
    push(a.city_district ?? a.district);
    push(a.city ?? a.town ?? a.county ?? a.state);
    return {
      label: parts.length > 0 ? parts.join(", ") : null,
      cityName: a.city ?? a.town ?? a.county ?? null,
    };
  } catch {
    return { label: null, cityName: null };
  }
}

function enqueueNominatim(lat: number, lng: number): Promise<GeoRegion> {
  const run = () => callNominatim(lat, lng);
  const result = nominatimQueue.then(run, run);
  nominatimQueue = result.catch(() => undefined);
  return result;
}

// Mengubah koordinat menjadi nama wilayah ("Kecamatan, Kota") lewat
// Nominatim OpenStreetMap. Mengembalikan null bila layanan tidak
// terjangkau — UI cukup tidak menampilkan nama wilayah, tanpa error.
export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  return (await enqueueNominatim(lat, lng)).label;
}

// Sama seperti reverseGeocode, tetapi juga mengembalikan nama
// kota/kabupaten terstruktur untuk dicocokkan ke data master (dipakai
// Beranda untuk menampilkan chip kota terdekat lebih dulu).
export function reverseGeocodeRegion(lat: number, lng: number): Promise<GeoRegion> {
  return enqueueNominatim(lat, lng);
}
