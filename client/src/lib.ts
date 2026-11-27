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
  LampDesk,
  MoonStar,
  Refrigerator,
  ShieldCheck,
  ShowerHead,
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
  | { name: "compare" }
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
  compareIds: number[];
  toggleCompare: (id: number) => void;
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
const COMPARE_KEY = "adakamar-compare";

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

export function loadCompare(): number[] {
  try {
    const raw = localStorage.getItem(COMPARE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((n): n is number => typeof n === "number").slice(0, 3)
      : [];
  } catch {
    return [];
  }
}

export function saveCompare(ids: number[]): void {
  try {
    localStorage.setItem(COMPARE_KEY, JSON.stringify(ids));
  } catch {
    // abaikan
  }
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
