import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { rp, useApp } from "./lib";
import { requestPosition, reverseGeocode, reverseGeocodeRegion } from "./geo";
import {
BarangCard,
Chip,
EmptyState,
KosCard,
SectionTitle,
Stars,
inputCls,
labelCls,
} from "./ui";

const FIELDS = actionFields<typeof Actions>();

// ------------------------------------------------------------ Beranda

type HomeBanner = ApiResponse<typeof api, "listBanners">["banners"][number];

// Carousel banner di paling atas Beranda: bergeser otomatis tiap 5 detik,
// bisa di-swipe / diklik panahnya, dan berhenti bergerak selama disentuh
// (lalu lanjut lagi beberapa detik setelah dilepas). Hanya dirender bila
// ada banner aktif — dikelola Admin/Superadmin dari Panel Admin.
function BannerCarousel({ banners }: { banners: HomeBanner[] }) {
  const { go } = useApp();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchX = useRef<number | null>(null);
  const resumeTimer = useRef<number | null>(null);
  const count = banners.length;
  const safeIndex = count === 0 ? 0 : ((index % count) + count) % count;

  const goTo = (i: number) => {
    if (count > 0) setIndex(((i % count) + count) % count);
  };

  useEffect(() => {
    if (count < 2 || paused) return;
    const t = window.setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, 5000);
    return () => window.clearInterval(t);
  }, [count, paused]);

  useEffect(
    () => () => {
      if (resumeTimer.current != null) window.clearTimeout(resumeTimer.current);
    },
    [],
  );

  function pauseBriefly() {
    setPaused(true);
    if (resumeTimer.current != null) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => setPaused(false), 6000);
  }

  function openBanner(b: HomeBanner) {
    const targetId = Number(b.linkValue);
    switch (b.linkType) {
      case "kos":
        go({ name: "search", tab: "kos" });
        break;
      case "barang":
        go({ name: "search", tab: "barang" });
        break;
      case "jasa":
        go({ name: "search", tab: "jasa" });
        break;
      case "posting":
        go({ name: "post" });
        break;
      case "properti":
        if (Number.isInteger(targetId) && targetId > 0) go({ name: "property", id: targetId });
        break;
      case "barang_detail":
        if (Number.isInteger(targetId) && targetId > 0) go({ name: "item", id: targetId });
        break;
      case "jasa_detail":
        if (Number.isInteger(targetId) && targetId > 0) go({ name: "provider", id: targetId });
        break;
      default:
        break;
    }
  }

  if (count === 0) return null;

  return (
    <section
      aria-label="Banner"
      aria-roledescription="carousel"
      className="relative overflow-hidden rounded-2xl shadow-sm ring-1 ring-[var(--border)]"
      onTouchStart={(e) => {
        touchX.current = e.touches[0]?.clientX ?? null;
        setPaused(true);
        if (resumeTimer.current != null) window.clearTimeout(resumeTimer.current);
      }}
      onTouchEnd={(e) => {
        const start = touchX.current;
        touchX.current = null;
        const end = e.changedTouches[0]?.clientX;
        if (start != null && end != null) {
          const dx = end - start;
          if (dx <= -40) goTo(safeIndex + 1);
          else if (dx >= 40) goTo(safeIndex - 1);
        }
        pauseBriefly();
      }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="flex transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {banners.map((b, i) => {
          const label = b.title || `Banner ${i + 1}`;
          const clickable = b.linkType !== "none" && b.linkType !== "eksternal";
          const external = b.linkType === "eksternal" && /^https?:\/\//i.test(b.linkValue);
          return (
            <div
              key={b.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} dari ${count}`}
              aria-hidden={i !== safeIndex}
              className="relative aspect-[16/7] w-full shrink-0 bg-[var(--surface-2)]"
            >
              {b.imageUrl ? (
                <img
                  src={b.imageUrl}
                  alt={b.title}
                  draggable={false}
                  className="h-full w-full select-none object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center px-4 text-center text-sm font-bold text-[var(--dim)]">
                  {b.title}
                </div>
              )}
              {b.title && b.imageUrl && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 via-black/25 to-transparent px-4 pb-7 pt-10">
                  <p className="text-base font-extrabold leading-snug text-white sm:text-lg">{b.title}</p>
                </div>
              )}
              {clickable && (
                <button
                  type="button"
                  aria-label={`Buka: ${label}`}
                  tabIndex={i === safeIndex ? 0 : -1}
                  onClick={() => openBanner(b)}
                  className="absolute inset-0 h-full w-full"
                />
              )}
              {external && (
                <a
                  href={b.linkValue}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Buka tautan: ${label}`}
                  tabIndex={i === safeIndex ? 0 : -1}
                  className="absolute inset-0 block"
                />
              )}
            </div>
          );
        })}
      </div>

      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Banner sebelumnya"
            onClick={() => {
              goTo(safeIndex - 1);
              pauseBriefly();
            }}
            className="absolute left-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-lg font-bold text-white"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Banner berikutnya"
            onClick={() => {
              goTo(safeIndex + 1);
              pauseBriefly();
            }}
            className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-lg font-bold text-white"
          >
            ›
          </button>
          <div className="absolute bottom-1 right-2 flex" role="tablist" aria-label="Pilih banner">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={i === safeIndex}
                aria-label={`Ke banner ${i + 1}${b.title ? `: ${b.title}` : ""}`}
                onClick={() => {
                  goTo(i);
                  pauseBriefly();
                }}
                className="flex h-8 w-7 items-center justify-center"
              >
                <span
                  aria-hidden
                  className={`h-2.5 rounded-full transition-all ${
                    i === safeIndex ? "w-6 bg-white" : "w-2.5 bg-white/50"
                  }`}
                />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function HomeScreen() {
  const { go, boot } = useApp();
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  // Nama kota/kabupaten tempat pengguna terdeteksi (dari Nominatim) —
  // dipakai untuk mengurutkan chip kota terdekat, bukan ditampilkan.
  const [detectedCity, setDetectedCity] = useState<string | null>(null);
  const feed = useQuery({
    queryKey: ["home-feed", coords],
    queryFn: () =>
      api.homeFeed({
        userLat: coords?.lat,
        userLng: coords?.lng,
      }),
  });

  // Tombol "Gunakan lokasi saya untuk kos terdekat": posisi dari
  // Geolocation API browser (gratis, tanpa kunci API), lalu nama wilayah
  // posisi itu diambil dari Nominatim OpenStreetMap. Bila izin ditolak /
  // gagal, pesan jelas ditampilkan dan pencarian manual tetap berjalan.
  async function useMyLocation() {
    setLocBusy(true);
    setLocError(null);
    try {
      const pos = await requestPosition();
      setCoords(pos);
      const region = await reverseGeocodeRegion(pos.lat, pos.lng);
      setDetectedCity(region.cityName);
    } catch (e) {
      setLocError(
        e instanceof Error
          ? e.message
          : "Lokasi tidak berhasil didapat. Pencarian manual tetap bisa dipakai.",
      );
    } finally {
      setLocBusy(false);
    }
  }
  const banners = useQuery({
    queryKey: ["home-banners"],
    queryFn: () => api.listBanners({}),
  });

  function submitSearch() {
    go({ name: "search", tab: "kos", query: query.trim() });
  }

  // Chip kota di bawah pencarian: satu baris yang bisa digeser. Bila
  // lokasi aktif dan kota pengguna terdeteksi di data master, chip
  // menampilkan kota-kota terdekat lebih dulu — kota pengguna, lalu
  // kota lain seprovinsi (2 digit pertama kode Kemendagri sama), lalu
  // sisanya — disusul chip kata kunci. Tanpa lokasi: urutan seperti
  // sebelumnya (abjad dari server, 6 kota pertama).
  const chipCities = useMemo(() => {
    const all = boot?.cities ?? [];
    if (!coords || !detectedCity || all.length === 0) return all.slice(0, 6);
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/^(kota|kab\.|kabupaten)\s+/, "")
        .replace(/\s+/g, " ")
        .trim();
    const wanted = norm(detectedCity);
    const mine = all.find((c) => norm(c.name) === wanted);
    if (!mine) return all.slice(0, 6);
    const prov = mine.code?.slice(0, 2);
    const sameProv = prov
      ? all.filter((c) => c.id !== mine.id && c.code?.slice(0, 2) === prov)
      : [];
    const rest = all.filter(
      (c) => c.id !== mine.id && !sameProv.some((s) => s.id === c.id),
    );
    return [mine, ...sameProv, ...rest].slice(0, 10);
  }, [boot, coords, detectedCity]);
  const chipCityIds = useMemo(
    () => new Set(chipCities.map((c) => c.id)),
    [chipCities],
  );
  // Kata kunci yang terhubung ke kota terdekat tampil lebih dulu
  // (mis. "UGM" terhubung ke Sleman), sisanya mengikuti.
  const chipKeywords = useMemo(() => {
    const all = boot?.keywords ?? [];
    if (!coords) return all.slice(0, 4);
    const near = all.filter((k) => k.cityId != null && chipCityIds.has(k.cityId));
    const rest = all.filter((k) => !near.some((n) => n.id === k.id));
    return [...near, ...rest].slice(0, 4);
  }, [boot, coords, chipCityIds]);

  return (
    <div className="space-y-8 px-4 pb-6 pt-4">
      {/* Banner carousel paling atas — hanya tampil bila ada banner aktif */}
      {banners.data && banners.data.banners.length > 0 && (
        <BannerCarousel banners={banners.data.banners} />
      )}
      {/* Pencarian adalah pemeran utama Beranda */}
      <section>
        <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-[var(--text)]">
          Cari kos, barang, & jasa buat anak kos
        </h1>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Ketik kota, kecamatan, atau nama kampus — misalnya nama universitas di kotamu.
        </p>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submitSearch();
          }}
        >
          <label className="sr-only" htmlFor="home-search">Cari kos, kota, atau kampus</label>
          <input
            id="home-search"
            {...FIELDS.searchProperties.query}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari kota / kampus / kos…"
            className={`${inputCls} min-h-12 flex-1 text-base shadow-sm`}
          />
          <button
            type="submit"
            className="min-h-12 shrink-0 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]"
          >
            Cari
          </button>
        </form>
        {/* Status lokasi: satu baris pendek; atribusi OpenStreetMap
            kecil di ujung kanan baris yang sama saat lokasi aktif. */}
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void useMyLocation()}
            disabled={locBusy}
            className="text-xs font-bold text-[var(--accent)] disabled:opacity-60"
          >
            {locBusy
              ? "Mencari lokasi Anda…"
              : coords
                ? "✓ Lokasi dipakai · Terdekat dulu"
                : "Gunakan lokasi saya untuk kos terdekat"}
          </button>
          {coords && (
            <span className="ml-auto shrink-0 text-[10px] text-[var(--dim)]">
              © OpenStreetMap
            </span>
          )}
        </div>
        {locError && (
          <p role="alert" className="mt-1 text-xs font-semibold leading-relaxed text-[var(--danger)]">
            {locError}
          </p>
        )}
        {boot && boot.cities.length > 0 && (
          <div
            className="scrollbar-none -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1"
            aria-label="Pintasan kota dan kata kunci"
          >
            {chipCities.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => go({ name: "search", tab: "kos", query: c.name })}
                className="min-h-9 shrink-0 whitespace-nowrap rounded-full bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)]"
              >
                Kos di {c.name}
              </button>
            ))}
            {chipKeywords.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => go({ name: "search", tab: "kos", query: k.keyword })}
                className="min-h-9 shrink-0 whitespace-nowrap rounded-full bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)]"
              >
                Dekat {k.keyword}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Kategori layanan */}
      <section aria-label="Kategori layanan">
        <div className="grid grid-cols-4 gap-2">
          {[
            { label: "Cari Kos", tab: "kos" as const, icon: "⌂" },
            { label: "Barang Kos", tab: "barang" as const, icon: "▦" },
            { label: "Laundry", tab: "jasa" as const, icon: "◍" },
            { label: "Cleaning", tab: "jasa" as const, icon: "✦" },
          ].map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => go({ name: "search", tab: c.tab })}
              className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl bg-[var(--surface)] text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)]"
            >
              <span className="text-2xl text-[var(--accent)]" aria-hidden>{c.icon}</span>
              {c.label}
            </button>
          ))}
        </div>
      </section>

      {feed.isPending && <p className="text-sm text-[var(--dim)]">Memuat rekomendasi…</p>}
      {feed.error && (
        <p className="text-sm text-[var(--danger)]">Gagal memuat. Periksa koneksi lalu coba lagi.</p>
      )}
      {feed.data && (
        <>
          <section>
            <SectionTitle>{coords ? "Kos terdekat dari Anda" : "Kos unggulan & rekomendasi"}</SectionTitle>
            {feed.data.featuredKos.length === 0 ? (
              <EmptyState
                title="Belum ada kos yang tampil"
                body="Listing kos yang sudah disetujui admin akan muncul di sini. Punya kos? Pasang iklan pertamamu gratis."
                action={
                  <button
                    type="button"
                    onClick={() => go({ name: "post" })}
                    className="min-h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]"
                  >
                    Pasang iklan kos
                  </button>
                }
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {feed.data.featuredKos.map((c) => (
                  <KosCard key={c.id} card={c} />
                ))}
              </div>
            )}
          </section>

          {feed.data.newestItems.length > 0 && (
            <section>
              <SectionTitle
                action={
                  <button type="button" onClick={() => go({ name: "search", tab: "barang" })} className="min-h-9 text-xs font-bold text-[var(--accent)]">
                    Lihat semua
                  </button>
                }
              >
                Barang kos terbaru
              </SectionTitle>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                {feed.data.newestItems.map((it) => (
                  <BarangCard
                    key={it.id}
                    item={{
                      id: it.id,
                      title: it.title,
                      price: it.price,
                      condition: it.condition,
                      categoryName: null,
                      cityName: it.cityName,
                      districtName: null,
                      photoUrl: it.photoUrl,
                      promoted: it.promoted,
                      sellerName: "",
                      shopName: "",
                    }}
                  />
                ))}
              </div>
            </section>
          )}

          {feed.data.providers.length > 0 && (
            <section>
              <SectionTitle
                action={
                  <button type="button" onClick={() => go({ name: "search", tab: "jasa" })} className="min-h-9 text-xs font-bold text-[var(--accent)]">
                    Lihat semua
                  </button>
                }
              >
                Laundry & cleaning adakamar
              </SectionTitle>
              <div className="grid gap-3 sm:grid-cols-2">
                {feed.data.providers.map((p) => (
                  <ProviderCard
                    key={p.id}
                    id={p.id}
                    name={p.name}
                    kind={p.kind}
                    cityName={p.cityName}
                    photoUrl={p.photoUrl}
                    rating={p.rating}
                    reviewCount={p.reviewCount}
                    startingPrice={p.startingPrice}
                    area=""
                  />
                ))}
              </div>
            </section>
          )}

          {/* CTA pemilik — baris ringkas di paling bawah Beranda, setelah semua bagian produk */}
          <section className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-[var(--surface)] px-4 py-3 ring-1 ring-[var(--border)]">
            <p className="min-w-0 flex-1 text-sm font-bold text-[var(--text)]">
              Punya kos kosong? Pasang iklan gratis — Biasa atau Pro bagi hasil.
            </p>
            <button
              type="button"
              onClick={() => go({ name: "post" })}
              className="min-h-9 shrink-0 rounded-lg bg-[#ff7a1a] px-4 text-sm font-bold text-white"
            >
              Pasang iklan
            </button>
          </section>
        </>
      )}
    </div>
  );
}

export function ProviderCard({
  id,
  name,
  kind,
  cityName,
  photoUrl,
  rating,
  reviewCount,
  startingPrice,
  area,
  promoted,
}: {
  id: number;
  name: string;
  kind: string;
  cityName: string | null;
  photoUrl: string | null;
  rating: number | null;
  reviewCount: number;
  startingPrice: number | null;
  area: string;
  promoted?: boolean;
}) {
  const { go } = useApp();
  return (
    <button
      type="button"
      onClick={() => go({ name: "provider", id })}
      className="flex w-full gap-3 rounded-2xl bg-[var(--surface)] p-3 text-left ring-1 ring-[var(--border)]"
      aria-label={`Lihat profil ${name}`}
    >
      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-2)]">
        {photoUrl ? (
          <img src={photoUrl} alt={name} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-2xl text-[var(--accent)]" aria-hidden>
            {kind === "laundry" ? "◍" : "✦"}
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1">
          <h3 className="line-clamp-1 text-sm font-bold text-[var(--text)]">{name}</h3>
          {promoted && <Chip tone="orange">Unggulan</Chip>}
        </div>
        <p className="text-xs text-[var(--dim)]">
          {kind === "laundry" ? "Laundry" : "Cleaning service"}
          {cityName ? ` · ${cityName}` : ""}
          {area ? ` · ${area}` : ""}
        </p>
        {rating != null ? (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--dim)]">
            <Stars value={rating} /> {rating} ({reviewCount} ulasan)
          </p>
        ) : (
          <p className="mt-0.5 text-xs text-[var(--dim)]">Belum ada ulasan</p>
        )}
        {startingPrice != null && (
          <p className="mt-0.5 text-sm font-extrabold text-[var(--accent)]">Mulai {rp(startingPrice)}</p>
        )}
      </div>
    </button>
  );
}

// ------------------------------------------------------------ Cari

export function SearchScreen({ initialTab, initialQuery }: { initialTab: "kos" | "barang" | "jasa"; initialQuery?: string }) {
  const [tab, setTab] = useState(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  return (
    <div className="px-4 pb-6 pt-4">
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-[var(--surface-2)] p-1" role="tablist" aria-label="Jenis pencarian">
        {(
          [
            { key: "kos", label: "Kos" },
            { key: "barang", label: "Barang" },
            { key: "jasa", label: "Jasa" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`min-h-10 rounded-xl text-sm font-bold ${tab === t.key ? "bg-[var(--surface)] text-[var(--accent)] shadow-sm" : "text-[var(--dim)]"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "kos" && <KosSearch initialQuery={initialQuery} />}
      {tab === "barang" && <BarangSearch />}
      {tab === "jasa" && <JasaSearch />}
    </div>
  );
}

function KosSearch({ initialQuery }: { initialQuery?: string }) {
  const { boot } = useApp();
  const [query, setQuery] = useState(initialQuery ?? "");
  const [cityId, setCityId] = useState<number | undefined>(undefined);
  const [gender, setGender] = useState<string | undefined>(undefined);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [bathroom, setBathroom] = useState<string | undefined>(undefined);
  const [facilities, setFacilities] = useState<string[]>([]);
  const [period, setPeriod] = useState<string | undefined>(undefined);
  const [sort, setSort] = useState<"rekomendasi" | "termurah" | "termahal" | "terdekat" | "terbaru">("rekomendasi");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  // Posisi dari Geolocation API browser (gratis, tanpa kunci API); nama
  // wilayah dari Nominatim OpenStreetMap. Gagal/ditolak -> pesan jelas,
  // pencarian manual dan filter lain tetap berjalan.
  async function useMyLocation() {
    setLocBusy(true);
    setLocError(null);
    try {
      const pos = await requestPosition();
      setCoords(pos);
      setSort("terdekat");
      setPlaceName(await reverseGeocode(pos.lat, pos.lng));
    } catch (e) {
      setLocError(
        e instanceof Error
          ? e.message
          : "Lokasi tidak berhasil didapat. Pencarian manual tetap bisa dipakai.",
      );
    } finally {
      setLocBusy(false);
    }
  }

  useEffect(() => {
    if (initialQuery != null) setQuery(initialQuery);
  }, [initialQuery]);

  const args = useMemo(
    () => ({
      query: query.trim(),
      cityId,
      genderType: gender as "putra" | "putri" | "campur" | undefined,
      minPrice: minPrice ? Number(minPrice) : undefined,
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
      bathroom: bathroom as "dalam" | "luar" | undefined,
      facilities,
      period: period as "bulanan" | "tahunan" | "harian" | undefined,
      sort,
      userLat: coords?.lat,
      userLng: coords?.lng,
      limit: 50,
    }),
    [query, cityId, gender, minPrice, maxPrice, bathroom, facilities, period, sort, coords],
  );
  const results = useQuery({
    queryKey: ["search-kos", args],
    queryFn: () => api.searchProperties(args),
  });

  const FACILITIES = ["AC", "Wi-Fi", "Parkir motor", "Parkir mobil", "Laundry", "Dapur bersama", "CCTV", "Bebas jam malam"];

  return (
    <div>
      <form
        onSubmit={(e) => e.preventDefault()}
        className="flex gap-2"
        role="search"
        aria-label="Pencarian kos"
      >
        <label className="sr-only" htmlFor="kos-query">Kata kunci kos</label>
        <input
          id="kos-query"
          {...FIELDS.searchProperties.query}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kota, kecamatan, kampus, nama kos…"
          className={`${inputCls} min-h-11 flex-1`}
        />
        <button
          type="button"
          onClick={() => setShowFilters((s) => !s)}
          aria-expanded={showFilters}
          className="min-h-11 shrink-0 rounded-xl bg-[var(--surface)] px-4 text-sm font-bold text-[var(--text)] ring-1 ring-[var(--border)]"
        >
          Filter
        </button>
      </form>

      {showFilters && (
        <div className="mt-3 space-y-4 rounded-2xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
          <div>
            <label htmlFor="kos-city" className={labelCls}>Kota</label>
            <select
              id="kos-city"
              value={cityId ?? ""}
              onChange={(e) => setCityId(e.target.value ? Number(e.target.value) : undefined)}
              className={inputCls}
            >
              <option value="">Semua kota</option>
              {boot?.cities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <span className={labelCls}>Tipe penghuni</span>
            <div className="flex gap-2">
              {[
                { v: undefined, l: "Semua" },
                { v: "putra", l: "Putra" },
                { v: "putri", l: "Putri" },
                { v: "campur", l: "Campur" },
              ].map((o) => (
                <button
                  key={o.l}
                  type="button"
                  aria-pressed={gender === o.v}
                  onClick={() => setGender(o.v)}
                  className={`min-h-9 flex-1 rounded-lg text-xs font-bold ${gender === o.v ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
                >
                  {o.l}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="kos-min" className={labelCls}>Harga minimum /bulan</label>
              <input id="kos-min" {...FIELDS.searchProperties.minPrice} inputMode="numeric" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} placeholder="0" className={inputCls} />
            </div>
            <div>
              <label htmlFor="kos-max" className={labelCls}>Harga maksimum /bulan</label>
              <input id="kos-max" {...FIELDS.searchProperties.maxPrice} inputMode="numeric" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder="2.000.000" className={inputCls} />
            </div>
          </div>
          <div>
            <span className={labelCls}>Kamar mandi</span>
            <div className="flex gap-2">
              {[
                { v: undefined, l: "Semua" },
                { v: "dalam", l: "Di dalam" },
                { v: "luar", l: "Di luar" },
              ].map((o) => (
                <button
                  key={o.l}
                  type="button"
                  aria-pressed={bathroom === o.v}
                  onClick={() => setBathroom(o.v)}
                  className={`min-h-9 flex-1 rounded-lg text-xs font-bold ${bathroom === o.v ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
                >
                  {o.l}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className={labelCls}>Fasilitas (kos harus punya semua yang dipilih)</span>
            <div className="flex flex-wrap gap-2">
              {FACILITIES.map((f) => {
                const on = facilities.includes(f);
                return (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFacilities(on ? facilities.filter((x) => x !== f) : [...facilities, f])}
                    className={`min-h-9 rounded-full px-3 text-xs font-bold ${on ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
                  >
                    {f}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="kos-period" className={labelCls}>Periode sewa</label>
              <select id="kos-period" value={period ?? ""} onChange={(e) => setPeriod(e.target.value || undefined)} className={inputCls}>
                <option value="">Semua</option>
                <option value="bulanan">Bulanan</option>
                <option value="tahunan">Tahunan</option>
                <option value="harian">Harian</option>
              </select>
            </div>
            <div>
              <label htmlFor="kos-sort" className={labelCls}>Urutkan</label>
              <select
                id="kos-sort"
                value={sort}
                onChange={(e) => {
                  const v = e.target.value as typeof sort;
                  setSort(v);
                  // Urutan terdekat butuh koordinat: minta lokasi pengguna
                  // (Geolocation API) bila belum ada.
                  if (v === "terdekat" && !coords) void useMyLocation();
                }}
                className={inputCls}
              >
                <option value="rekomendasi">Rekomendasi</option>
                <option value="terbaru">Terbaru</option>
                <option value="termurah">Harga termurah</option>
                <option value="termahal">Harga termahal</option>
                <option value="terdekat">Terdekat dari saya</option>
              </select>
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void useMyLocation()}
              disabled={locBusy}
              className="text-xs font-bold text-[var(--accent)] disabled:opacity-60"
            >
              {locBusy
                ? "Mencari lokasi Anda…"
                : coords
                  ? "✓ Lokasi saya aktif — hasil diurutkan dari yang terdekat"
                  : "Pakai lokasi saya untuk urutan terdekat"}
            </button>
            {coords && placeName && (
              <p className="mt-1 text-xs text-[var(--dim)]">
                Lokasi Anda: <span className="font-bold text-[var(--text)]">{placeName}</span>{" "}
                <span className="whitespace-nowrap">(© OpenStreetMap)</span>
              </p>
            )}
            {locError && (
              <p role="alert" className="mt-1 text-xs font-semibold leading-relaxed text-[var(--danger)]">
                {locError}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="mt-4">
        {results.isPending && <p className="text-sm text-[var(--dim)]">Mencari kos…</p>}
        {results.error && <p className="text-sm text-[var(--danger)]">Pencarian gagal. Coba lagi.</p>}
        {results.data && results.data.properties.length === 0 && (
          <EmptyState
            title="Tidak ada kos yang cocok"
            body="Coba longgarkan filter atau kata kunci lain. Listing baru ditambahkan pemilik setiap hari."
          />
        )}
        {results.data && results.data.properties.length > 0 && (
          <>
            <p className="mb-3 text-xs font-semibold text-[var(--dim)]">{results.data.properties.length} kos ditemukan</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {results.data.properties.map((c) => (
                <KosCard key={c.id} card={c} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function BarangSearch() {
  const { boot } = useApp();
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<number | undefined>(undefined);
  const [cityId, setCityId] = useState<number | undefined>(undefined);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState<"rekomendasi" | "termurah" | "termahal" | "terbaru">("rekomendasi");
  const args = useMemo(
    () => ({
      query: query.trim(),
      categoryId,
      cityId,
      minPrice: minPrice ? Number(minPrice) : undefined,
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
      sort,
      limit: 60,
    }),
    [query, categoryId, cityId, minPrice, maxPrice, sort],
  );
  const results = useQuery({
    queryKey: ["search-barang", args],
    queryFn: () => api.searchItems(args),
  });
  return (
    <div>
      <label className="sr-only" htmlFor="barang-query">Cari barang kos</label>
      <input
        id="barang-query"
        {...FIELDS.searchItems.query}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Cari kasur, lemari, meja, kulkas…"
        className={`${inputCls} min-h-11 w-full`}
      />
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Kategori barang">
        <button
          type="button"
          aria-pressed={categoryId === undefined}
          onClick={() => setCategoryId(undefined)}
          className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-bold ${categoryId === undefined ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"}`}
        >
          Semua
        </button>
        {boot?.itemCategories.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={categoryId === c.id}
            onClick={() => setCategoryId(categoryId === c.id ? undefined : c.id)}
            className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-bold ${categoryId === c.id ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"}`}
          >
            {c.name}
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <div>
          <label htmlFor="barang-city" className={labelCls}>Kota</label>
          <select id="barang-city" value={cityId ?? ""} onChange={(e) => setCityId(e.target.value ? Number(e.target.value) : undefined)} className={inputCls}>
            <option value="">Semua</option>
            {boot?.cities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="barang-min" className={labelCls}>Min. harga</label>
          <input id="barang-min" {...FIELDS.searchItems.minPrice} inputMode="numeric" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="barang-max" className={labelCls}>Maks. harga</label>
          <input id="barang-max" {...FIELDS.searchItems.maxPrice} inputMode="numeric" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} className={inputCls} />
        </div>
      </div>
      <div className="mt-2">
        <label htmlFor="barang-sort" className={labelCls}>Urutkan</label>
        <select id="barang-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className={inputCls}>
          <option value="rekomendasi">Rekomendasi</option>
          <option value="terbaru">Terbaru</option>
          <option value="termurah">Harga termurah</option>
          <option value="termahal">Harga termahal</option>
        </select>
      </div>
      <div className="mt-4">
        {results.isPending && <p className="text-sm text-[var(--dim)]">Mencari barang…</p>}
        {results.data && results.data.items.length === 0 && (
          <EmptyState title="Tidak ada barang yang cocok" body="Coba kata kunci atau kategori lain — atau jual barang kosmu yang sudah tidak terpakai." />
        )}
        {results.data && results.data.items.length > 0 && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {results.data.items.map((it) => (
              <BarangCard key={it.id} item={it} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function JasaSearch() {
  const { boot } = useApp();
  const [kind, setKind] = useState<"laundry" | "cleaning">("laundry");
  const [cityId, setCityId] = useState<number | undefined>(undefined);
  const [query, setQuery] = useState("");
  const results = useQuery({
    queryKey: ["search-jasa", kind, cityId, query],
    queryFn: () => api.listProviders({ kind, cityId, query: query.trim() }),
  });
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="Jenis jasa">
        {(
          [
            { k: "laundry" as const, l: "Laundry" },
            { k: "cleaning" as const, l: "Cleaning Service" },
          ]
        ).map((o) => (
          <button
            key={o.k}
            type="button"
            aria-pressed={kind === o.k}
            onClick={() => setKind(o.k)}
            className={`min-h-11 rounded-xl text-sm font-bold ${kind === o.k ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"}`}
          >
            {o.l}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_130px] gap-2">
        <div>
          <label className="sr-only" htmlFor="jasa-query">Cari layanan jasa</label>
          <input id="jasa-query" {...FIELDS.listProviders.query} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nama layanan / wilayah…" className={`${inputCls} min-h-11`} />
        </div>
        <div>
          <label className="sr-only" htmlFor="jasa-city">Kota layanan</label>
          <select id="jasa-city" value={cityId ?? ""} onChange={(e) => setCityId(e.target.value ? Number(e.target.value) : undefined)} className={`${inputCls} min-h-11`}>
            <option value="">Semua kota</option>
            {boot?.cities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-4 space-y-3">
        {results.isPending && <p className="text-sm text-[var(--dim)]">Memuat layanan…</p>}
        {results.data && results.data.providers.length === 0 && (
          <EmptyState
            title="Belum ada layanan di sini"
            body={kind === "laundry" ? "Layanan laundry adakamar di wilayah ini belum tersedia. Layanan ini dikelola langsung oleh tim adakamar dan dibuka bertahap per wilayah." : "Layanan cleaning adakamar di wilayah ini belum tersedia. Layanan ini dikelola langsung oleh tim adakamar dan dibuka bertahap per wilayah."}
          />
        )}
        {results.data?.providers.map((p) => (
          <ProviderCard
            key={p.id}
            id={p.id}
            name={p.name}
            kind={p.kind}
            cityName={p.cityName}
            photoUrl={p.photoUrl}
            rating={p.rating}
            reviewCount={p.reviewCount}
            startingPrice={p.startingPrice}
            area={p.serviceArea}
            promoted={p.promoted}
          />
        ))}
      </div>
    </div>
  );
}
