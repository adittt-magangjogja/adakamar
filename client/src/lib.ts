import { createContext, useContext } from "react";
import {
  AirVent,
  Bath,
  BedDouble,
  Bike,
  Car,
  Cctv,
  CookingPot,
  DoorClosed,
  GlassWater,
  GraduationCap,
  HeartPulse,
  LampDesk,
  Landmark,
  MapPin,
  MoonStar,
  Refrigerator,
  ShieldCheck,
  ShowerHead,
  ShoppingBag,
  Store,
  TrainFront,
  UtensilsCrossed,
  WashingMachine,
  Wifi,
  type LucideIcon,
} from "lucide-react";
import type { ApiResponse } from "./api";
import type { api } from "./api";

export type Bootstrap = ApiResponse<typeof api, "bootstrap">;
export type Me = NonNullable<Bootstrap["me"]>;
export type PropertyCard = ApiResponse<
  typeof api,
  "searchProperties"
>["properties"][number];
export type ItemCard = ApiResponse<typeof api, "searchItems">["items"][number];

export type View =
  | { name: "home" }
  | { name: "search"; tab: "kos" | "barang" | "jasa"; query?: string }
  | { name: "property"; id: number }
  | { name: "item"; id: number }
  | { name: "provider"; id: number }
  | { name: "shop"; sellerId: number }
  | { name: "favorites" }
  | { name: "post" }
  | { name: "postProperty"; editId?: number; ownerUserId?: number }
  | { name: "postItem"; editId?: number }
  | { name: "postProvider"; editId?: number }
  | { name: "account" }
  | { name: "auth"; mode: "login" | "register" | "setup" }
  | { name: "chats" }
  | { name: "chat"; conversationId: number }
  | { name: "notifications" }
  | { name: "myOrders" }
  | { name: "owner" }
  | { name: "seller" }
  | { name: "admin"; tab?: "statistik" | "moderasi" | "laporan" | "verifikasi" | "jasa" | "banner" | "master" | "voucher" | "pengguna" }
  | { name: "super" }
  | { name: "buyPromo"; targetType: "kos" | "barang" | "jasa"; targetId: number; targetLabel: string }
  | { name: "buySlot" }
  | { name: "verify" };

export interface AppState {
  token: string | null;
  setToken: (t: string | null) => void;
  me: Me | null;
  boot: Bootstrap | undefined;
  view: View;
  go: (v: View) => void;
  back: () => void;
  favoriteKeys: Set<string>;
  refreshFavorites: () => void;
}

export const AppCtx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error("AppCtx belum tersedia");
  return ctx;
}

const TOKEN_KEY = "adakamar-token";

export function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveToken(t: string | null): void {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // penyimpanan tidak tersedia; sesi hanya di memori
  }
}

export type ParsedLocation = { lat: number; lng: number };

function validLocation(lat: number, lng: number): ParsedLocation | null {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
    ? { lat, lng }
    : null;
}

function coordinatePair(value: string): ParsedLocation | null {
  const match = value.trim().match(/^\s*(-?\d+(?:\.\d+)?)\s*(?:,|\s)\s*(-?\d+(?:\.\d+)?)\s*$/);
  return match ? validLocation(Number(match[1]), Number(match[2])) : null;
}

export function parseLocationInput(value: string): ParsedLocation | "short-link" | null {
  const text = value.trim();
  const direct = coordinatePair(text);
  if (direct) return direct;
  if (/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(text)) return "short-link";
  const patterns = [
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /[?&]q=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&]ll=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const point = match ? validLocation(Number(match[1]), Number(match[2])) : null;
    if (point) return point;
  }
  return null;
}

export function rp(n: number | null | undefined): string {
  if (n == null) return "—";
  return `Rp${n.toLocaleString("id-ID")}`;
}

export function tanggal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function tanggalWaktu(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleDateString("id-ID", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
}

export const FASILITAS_OPTIONS = [
  "AC",
  "Wi-Fi",
  "Parkir motor",
  "Parkir mobil",
  "Laundry",
  "Kamar mandi dalam",
  "Kamar mandi luar",
  "Dapur bersama",
  "Kasur",
  "Lemari",
  "Meja belajar",
  "Kulkas bersama",
  "Dispenser",
  "CCTV",
  "Penjaga kos",
  "Bebas jam malam",
] as const;

// Ikon per fasilitas untuk tampilan daftar centang (formulir pemilik dan
// detail kos sisi customer). Nama fasilitas di luar daftar tetap dirender
// tanpa ikon khusus (fallback Circle generik di komponen pemakai).
export const FASILITAS_ICONS: Record<string, LucideIcon> = {
  "AC": AirVent,
  "Wi-Fi": Wifi,
  "Parkir motor": Bike,
  "Parkir mobil": Car,
  "Laundry": WashingMachine,
  "Kamar mandi dalam": Bath,
  "Kamar mandi luar": ShowerHead,
  "Dapur bersama": CookingPot,
  "Kasur": BedDouble,
  "Lemari": DoorClosed,
  "Meja belajar": LampDesk,
  "Kulkas bersama": Refrigerator,
  "Dispenser": GlassWater,
  "CCTV": Cctv,
  "Penjaga kos": ShieldCheck,
  "Bebas jam malam": MoonStar,
};

// Kategori tempat terdekat (diisi manual pemilik/admin saat posting kos).
// Kunci kategori sama dengan enum kolom property_nearby_places.category.
export const NEARBY_CATEGORIES = [
  { key: "makan", label: "Tempat makan", icon: UtensilsCrossed },
  { key: "minimarket", label: "Minimarket", icon: Store },
  { key: "ibadah", label: "Tempat ibadah", icon: Landmark },
  { key: "kampus", label: "Kampus", icon: GraduationCap },
  { key: "rumah_sakit", label: "Rumah sakit", icon: HeartPulse },
  { key: "belanja", label: "Pusat perbelanjaan", icon: ShoppingBag },
  { key: "transportasi", label: "Stasiun/terminal", icon: TrainFront },
  { key: "lainnya", label: "Lainnya", icon: MapPin },
] as const;

export type NearbyCategoryKey = (typeof NEARBY_CATEGORIES)[number]["key"];

export function nearbyCategory(key: string): { label: string; icon: LucideIcon } {
  const found = NEARBY_CATEGORIES.find((c) => c.key === key);
  return found ?? { label: "Lainnya", icon: MapPin };
}

// Jarak tempat terdekat: meter bila dekat ("350 m"), kilometer bila jauh
// ("1,2 km") — angka disimpan dalam meter.
export function formatJarak(meters: number): string {
  if (meters < 1000) return `${meters} m`;
  const km = meters / 1000;
  return `${km.toLocaleString("id-ID", { maximumFractionDigits: 1 })} km`;
}

// Kelompok fasilitas untuk halaman detail kos (pola halaman detail
// marketplace kos): kamar, kamar mandi, umum, parkir, dan peraturan.
// Fasilitas di luar pemetaan masuk kelompok "Umum".
export const FASILITAS_GROUPS: { title: string; facilities: string[] }[] = [
  { title: "Fasilitas kamar", facilities: ["AC", "Kasur", "Lemari", "Meja belajar"] },
  { title: "Fasilitas kamar mandi", facilities: ["Kamar mandi dalam", "Kamar mandi luar"] },
  {
    title: "Fasilitas umum",
    facilities: ["Wi-Fi", "Dapur bersama", "Kulkas bersama", "Dispenser", "Laundry", "CCTV", "Penjaga kos"],
  },
  { title: "Fasilitas parkir", facilities: ["Parkir motor", "Parkir mobil"] },
  { title: "Peraturan kos", facilities: ["Bebas jam malam"] },
];

export function groupFacilities(facilities: string[]): { title: string; items: string[] }[] {
  const known = new Set(FASILITAS_GROUPS.flatMap((g) => g.facilities));
  const groups = FASILITAS_GROUPS.map((g) => ({
    title: g.title,
    items: facilities.filter((f) => g.facilities.includes(f)),
  })).filter((g) => g.items.length > 0);
  const extra = facilities.filter((f) => !known.has(f));
  if (extra.length > 0) {
    const umum = groups.find((g) => g.title === "Fasilitas umum");
    if (umum) umum.items.push(...extra);
    else groups.push({ title: "Fasilitas umum", items: extra });
  }
  return groups;
}

export const PROPERTY_TYPE_LABEL: Record<string, string> = {
  kos: "Kos",
  kontrakan: "Kontrakan",
  guest_house: "Guest House",
  villa: "Villa",
};

export const GENDER_LABEL: Record<string, string> = {
  putra: "Putra",
  putri: "Putri",
  campur: "Campur",
};

export const CONDITION_LABEL: Record<string, string> = {
  baru: "Baru",
  bekas: "Bekas",
  seperti_baru: "Seperti baru",
};

export const STATUS_LABEL: Record<string, string> = {
  menunggu: "Menunggu",
  aktif: "Aktif",
  ditolak: "Ditolak",
  penuh: "Penuh",
  nonaktif: "Nonaktif",
  terjual: "Terjual",
  diterima: "Diterima",
  dibatalkan: "Dibatalkan",
  selesai: "Selesai",
  dikonfirmasi: "Dikonfirmasi",
  dikerjakan: "Dikerjakan",
  terverifikasi: "Terverifikasi",
  gagal: "Gagal",
  tercatat: "Tercatat",
  ditagih: "Ditagih",
  lunas: "Lunas",
  baru: "Baru",
  ditutup: "Ditutup",
  perlu_perbaikan: "Perlu perbaikan",
  ditindak: "Ditindak",
};

export function waLink(number: string, text: string): string {
  const digits = number.replace(/[^0-9]/g, "");
  const intl = digits.startsWith("0")
    ? `62${digits.slice(1)}`
    : digits.startsWith("62")
      ? digits
      : `62${digits}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}
