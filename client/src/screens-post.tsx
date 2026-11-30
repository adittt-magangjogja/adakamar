import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields";
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { Check, Circle } from "lucide-react";
import { FASILITAS_ICONS, FASILITAS_OPTIONS, NEARBY_CATEGORIES, parseLocationInput, rp, useApp } from "./lib";
import { requestPosition, reverseGeocode } from "./geo";
import { OsmMap } from "./osm-map";
import {
Chip,
EmptyState,
FieldError,
GhostButton,
PhotoUploader,
PrimaryButton,
SectionTitle,
inputCls,
labelCls,
} from "./ui";

const FIELDS = actionFields<typeof Actions>();

// ------------------------------------------------------------ hub posting

export function PostScreen() {
  const { me, go, token, boot } = useApp();
  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title="Masuk untuk mulai posting"
          body="Pasang kos atau jual barang — semuanya dari satu akun. Layanan laundry & cleaning dikelola langsung oleh tim adakamar."
          action={
            <button type="button" onClick={() => go({ name: "auth", mode: "login" })} className="min-h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]">
              Masuk
            </button>
          }
        />
      </div>
    );
  }
  const card = "block w-full rounded-3xl bg-[var(--surface)] p-5 text-left ring-1 ring-[var(--border)]";
  return (
    <div className="space-y-3 px-4 pb-6 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">Mau posting apa?</h1>
      <button type="button" className={card} onClick={() => go({ name: "postProperty" })}>
        <p className="text-base font-extrabold text-[var(--text)]">Pasang Kos</p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Pemilik Biasa: gratis, kelola sendiri, kontak langsung ke WhatsApp Anda. Pemilik Pro: dikelola
          penuh tim adakamar dengan bagi hasil — atur tingkatnya di Dashboard Pemilik.
        </p>
      </button>
      <button type="button" className={card} onClick={() => go({ name: "postItem" })}>
        <p className="text-base font-extrabold text-[var(--text)]">Jual Barang Kos</p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Kasur, lemari, meja, kulkas, dan perlengkapan kamar lainnya. Gratis untuk {boot?.settings["batas_posting_barang_gratis"] ?? 10} barang
          aktif pertama; lewat dari itu bisa membeli slot tambahan ({rp(boot?.settings["harga_slot_barang"] ?? 0)} per barang).
        </p>
      </button>
      <div className={card} aria-label="Info layanan jasa">
        <p className="text-base font-extrabold text-[var(--text)]">Laundry & Cleaning</p>
        <p className="mt-1 text-sm text-[var(--dim)]">Layanan jasa kini dikelola langsung oleh tim adakamar dari dalam aplikasi — tidak ada pendaftaran mitra. Pesan layanannya dari tab Jasa di menu Cari.</p>
      </div>
      <p className="rounded-2xl bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
        Pemilik yang tidak sempat membuka website bisa meminta listing dibuatkan: kirim foto dan info kos
        lewat WhatsApp ke admin adakamar, dan ketersediaan dicek berkala lewat WhatsApp. Listing baru
        selalu melewati moderasi admin sebelum tampil.
      </p>
    </div>
  );
}

// ------------------------------------------------------------ formulir kos

interface PropertyFormState {
  title: string;
  propertyType: string;
  genderType: string;
  address: string;
  cityId: string;
  districtId: string;
  latitude: string;
  longitude: string;
  monthlyPrice: string;
  dailyPrice: string;
  yearlyPrice: string;
  totalRooms: string;
  availableRooms: string;
  description: string;
  extraFees: string;
  whatsapp: string;
  facilities: string[];
  photoKeys: string[];
  photoUrls: (string | null)[];
  nearbyPlaces: { category: string; name: string; distanceMeters: string }[];
}

const emptyPropertyForm: PropertyFormState = {
  title: "",
  propertyType: "kos",
  genderType: "campur",
  address: "",
  cityId: "",
  districtId: "",
  latitude: "",
  longitude: "",
  monthlyPrice: "",
  dailyPrice: "",
  yearlyPrice: "",
  totalRooms: "",
  availableRooms: "",
  description: "",
  extraFees: "",
  whatsapp: "",
  facilities: [],
  photoKeys: [],
  photoUrls: [],
  nearbyPlaces: [],
};

export function PropertyFormScreen({ editId, ownerUserId }: { editId?: number; ownerUserId?: number }) {
  const { token, boot, go, me } = useApp();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<PropertyFormState>(emptyPropertyForm);
  const [error, setError] = useState<string | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [areaName, setAreaName] = useState<string | null>(null);
  const [locationQuery, setLocationQuery] = useState("");
  const [locationSearchBusy, setLocationSearchBusy] = useState(false);
  const [locationSearchError, setLocationSearchError] = useState<string | null>(null);
  const [locationSearchNote, setLocationSearchNote] = useState<string | null>(null);

  // Nama wilayah perkiraan untuk titik terpilih, dari Nominatim
  // OpenStreetMap (gratis; panggilan dibatasi 1/detik di modul geo).
  async function lookupArea(la: number, ln: number) {
    setAreaName(await reverseGeocode(la, ln));
  }

  function pickPoint(la: number, ln: number) {
    setForm((f) => ({ ...f, latitude: la.toFixed(6), longitude: ln.toFixed(6) }));
    void lookupArea(la, ln);
  }

  async function searchLocation() {
    if (locationSearchBusy) return;
    const query = locationQuery.trim() || form.address.trim();
    setLocationSearchError(null);
    setLocationSearchNote(null);
    if (!query) {
      setLocationSearchError("Isi alamat atau tempel tautan/koordinat dulu.");
      return;
    }
    const parsed = parseLocationInput(query);
    if (parsed === "short-link") {
      setLocationSearchError("Tautan pendek tidak bisa dibaca. Buka tautannya di browser, lalu salin alamat panjang dari kolom alamat browser dan tempel di sini.");
      return;
    }
    if (parsed) {
      pickPoint(parsed.lat, parsed.lng);
      return;
    }
    setLocationSearchBusy(true);
    try {
      const rawParts = query.split(",").map((part) => part.trim()).filter(Boolean);
      const cleanedParts = rawParts
        .map((part, index) => {
          let cleaned = part
            .replace(/\b(?:Kec\.?|Kecamatan|Kab\.?|Kabupaten)\b/gi, "")
            .replace(/\bDaerah\s+Istimewa\b/gi, "")
            .replace(/\bDIY\b/gi, "")
            .replace(/\b\d{5}\b/g, "")
            .trim();
          if (index === 0) cleaned = cleaned.replace(/^(?:Jalan|Jl\.?)\s+/i, "").trim();
          return cleaned;
        })
        .filter(Boolean)
        .filter((part, index, all) => all.findIndex((candidate) => candidate.toLowerCase() === part.toLowerCase()) === index);
      const attempts = [
        cleanedParts,
        cleanedParts.slice(1),
        cleanedParts.slice(2),
        cleanedParts.slice(-2),
      ]
        .map((parts) => parts.join(", "))
        .filter((attempt, index, all) => attempt && all.indexOf(attempt) === index);
      let networkFailed = false;
      for (let index = 0; index < attempts.length; index += 1) {
        const keyword = attempts[index]!;
        console.debug("Nominatim pencarian lokasi", { keyword, attempt: index + 1 });
        try {
          const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=id&q=${encodeURIComponent(keyword)}`, {
            headers: { Accept: "application/json" },
          });
          if (!response.ok) throw new TypeError("network");
          const results = (await response.json()) as Array<{ lat: string; lon: string }>;
          console.debug("Nominatim hasil lokasi", { keyword, count: results.length });
          const result = results[0];
          if (result) {
            const la = Number(result.lat);
            const ln = Number(result.lon);
            if (Number.isFinite(la) && Number.isFinite(ln)) {
              pickPoint(la, ln);
              if (index > 0) setLocationSearchNote("Lokasi perkiraan di tingkat kecamatan/desa, geser penanda ke titik yang tepat.");
              return;
            }
          }
        } catch (e) {
          networkFailed = true;
          console.debug("Nominatim gagal", { keyword, error: e });
          break;
        }
        if (index < attempts.length - 1) await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      setLocationSearchError(networkFailed
        ? "Gagal menghubungi layanan peta. Periksa koneksi internet, lalu coba lagi."
        : "Lokasi tidak ditemukan, coba tempel koordinat atau tautan Google Maps.");
    } catch (e) {
      setLocationSearchError(e instanceof Error ? e.message : "Pencarian lokasi gagal.");
    } finally {
      setLocationSearchBusy(false);
    }
  }

  // "Pakai lokasi saya": Geolocation API browser (gratis, tanpa kunci API).
  async function useMyLocation() {
    setLocBusy(true);
    setLocError(null);
    try {
      const pos = await requestPosition();
      pickPoint(pos.lat, pos.lng);
    } catch (e) {
      setLocError(
        e instanceof Error
          ? e.message
          : "Lokasi tidak berhasil didapat. Tentukan titik lewat peta atau isi koordinat manual.",
      );
    } finally {
      setLocBusy(false);
    }
  }

  const editData = useQuery({
    queryKey: ["property-edit", editId, token],
    queryFn: () => api.getPropertyForEdit({ sessionToken: token!, id: editId! }),
    enabled: editId != null && token != null,
  });

  useEffect(() => {
    const p = editData.data?.property;
    if (p) {
      setForm({
        title: p.title,
        propertyType: p.propertyType,
        genderType: p.genderType,
        address: p.address,
        cityId: p.cityId != null ? String(p.cityId) : "",
        districtId: p.districtId != null ? String(p.districtId) : "",
        latitude: p.latitude != null ? String(p.latitude) : "",
        longitude: p.longitude != null ? String(p.longitude) : "",
        monthlyPrice: p.monthlyPrice != null ? String(p.monthlyPrice) : "",
        dailyPrice: p.dailyPrice != null ? String(p.dailyPrice) : "",
        yearlyPrice: p.yearlyPrice != null ? String(p.yearlyPrice) : "",
        totalRooms: String(p.totalRooms),
        availableRooms: String(p.availableRooms),
        description: p.description,
        extraFees: p.extraFees,
        whatsapp: p.whatsapp,
        facilities: p.facilities,
        photoKeys: p.photoKeys,
        photoUrls: p.photoUrls,
        nearbyPlaces: p.nearbyPlaces.map((n) => ({
          category: n.category,
          name: n.name,
          distanceMeters: String(n.distanceMeters),
        })),
      });
      if (p.latitude != null && p.longitude != null) {
        void lookupArea(p.latitude, p.longitude);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editData.data]);

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        title: form.title.trim(),
        propertyType: form.propertyType as "kos" | "kontrakan" | "guest_house" | "villa",
        genderType: form.genderType as "putra" | "putri" | "campur",
        address: form.address,
        cityId: form.cityId ? Number(form.cityId) : null,
        districtId: form.districtId ? Number(form.districtId) : null,
        latitude: form.latitude ? Number(form.latitude) : null,
        longitude: form.longitude ? Number(form.longitude) : null,
        monthlyPrice: form.monthlyPrice ? Number(form.monthlyPrice) : null,
        dailyPrice: form.dailyPrice ? Number(form.dailyPrice) : null,
        yearlyPrice: form.yearlyPrice ? Number(form.yearlyPrice) : null,
        totalRooms: Number(form.totalRooms || 0),
        availableRooms: Number(form.availableRooms || 0),
        description: form.description,
        extraFees: form.extraFees,
        whatsapp: form.whatsapp,
        facilities: form.facilities,
        photoKeys: form.photoKeys,
        nearbyPlaces: form.nearbyPlaces
          .filter((n) => n.name.trim() !== "")
          .map((n) => ({
            category: n.category as "makan" | "minimarket" | "ibadah" | "kampus" | "rumah_sakit" | "belanja" | "transportasi" | "lainnya",
            name: n.name.trim(),
            distanceMeters: Math.max(0, Math.round(Number(n.distanceMeters) || 0)),
          })),
      };
      if (editId != null) {
        return await api.updateProperty({ sessionToken: token!, id: editId, property: payload });
      }
      return await api.createProperty({ sessionToken: token!, property: payload, ownerUserId });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["my-properties"] });
      go({ name: "owner" });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan listing."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (form.title.trim().length < 4) {
      setError("Judul listing minimal 4 karakter.");
      return;
    }
    if (!form.monthlyPrice && !form.dailyPrice && !form.yearlyPrice) {
      setError("Isi minimal satu harga: bulanan, harian, atau tahunan.");
      return;
    }
    mut.mutate();
  }

  const districts = boot?.cities.find((c) => c.id === Number(form.cityId))?.districts ?? [];
  const maxPhotos = boot?.settings["maks_foto_kos"] ?? 10;
  const set = (patch: Partial<PropertyFormState>) => setForm((f) => ({ ...f, ...patch }));
  const latNum =
    form.latitude.trim() !== "" && Number.isFinite(Number(form.latitude)) ? Number(form.latitude) : null;
  const lngNum =
    form.longitude.trim() !== "" && Number.isFinite(Number(form.longitude)) ? Number(form.longitude) : null;

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Anda perlu masuk untuk memasang listing kos." />
      </div>
    );
  }
  if (editId != null && editData.isPending) return <p className="px-4 py-8 text-sm text-[var(--dim)]">Memuat listing…</p>;

  return (
    <div className="px-4 pb-8 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">{editId != null ? "Ubah listing kos" : "Pasang listing kos"}</h1>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {editId != null
          ? "Perubahan tersimpan langsung pada listing Anda."
          : "Listing baru berstatus Menunggu Moderasi dan tampil setelah disetujui admin."}
      </p>
      {ownerUserId != null && (
        <p className="mt-2 rounded-xl bg-[#eaf2fe] p-3 text-xs font-semibold text-[#0a2540]">
          Anda membuatkan listing untuk pemilik lain (model pemilik pasif via WhatsApp).
        </p>
      )}
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="prop-title" className={labelCls}>Judul listing</label>
          <input id="prop-title" {...FIELDS.createProperty.property.title} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="cth. Kos Melati dekat kampus" className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="prop-type" className={labelCls}>Tipe properti</label>
            <select id="prop-type" value={form.propertyType} onChange={(e) => set({ propertyType: e.target.value })} className={inputCls}>
              <option value="kos">Kos</option>
              <option value="kontrakan">Kontrakan</option>
              <option value="guest_house">Guest House</option>
              <option value="villa">Villa</option>
            </select>
          </div>
          <div>
            <label htmlFor="prop-gender" className={labelCls}>Tipe penghuni</label>
            <select id="prop-gender" value={form.genderType} onChange={(e) => set({ genderType: e.target.value })} className={inputCls}>
              <option value="putra">Putra</option>
              <option value="putri">Putri</option>
              <option value="campur">Campur</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="prop-city" className={labelCls}>Kota</label>
            <select id="prop-city" value={form.cityId} onChange={(e) => set({ cityId: e.target.value, districtId: "" })} className={inputCls}>
              <option value="">Pilih kota</option>
              {boot?.cities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="prop-district" className={labelCls}>Kecamatan</label>
            <select id="prop-district" value={form.districtId} onChange={(e) => set({ districtId: e.target.value })} className={inputCls}>
              <option value="">Pilih kecamatan</option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="prop-address" className={labelCls}>Alamat lengkap</label>
          <textarea id="prop-address" {...FIELDS.createProperty.property.address} value={form.address} onChange={(e) => set({ address: e.target.value })} rows={2} className={inputCls} placeholder="Nama jalan, nomor, RT/RW, kelurahan" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="prop-lat" className={labelCls}>Latitude (opsional, untuk urutan terdekat)</label>
            <input id="prop-lat" {...FIELDS.createProperty.property.latitude} value={form.latitude} onChange={(e) => set({ latitude: e.target.value })} inputMode="decimal" placeholder="-7.797068" className={inputCls} />
          </div>
          <div>
            <label htmlFor="prop-lng" className={labelCls}>Longitude (opsional)</label>
            <input id="prop-lng" {...FIELDS.createProperty.property.longitude} value={form.longitude} onChange={(e) => set({ longitude: e.target.value })} inputMode="decimal" placeholder="110.370529" className={inputCls} />
          </div>
        </div>
        <div>
          <label htmlFor="prop-location-search" className={labelCls}>Cari lokasi di peta</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="prop-location-search"
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void searchLocation(); } }}
              placeholder="Tempel tautan Google Maps, koordinat, atau cari alamat"
              className={`${inputCls} min-w-0 w-full flex-1`}
            />
            <div className="w-full shrink-0 sm:w-auto">
              <GhostButton onClick={() => void searchLocation()} disabled={locationSearchBusy}>
                {locationSearchBusy ? "Mencari..." : "Cari di peta"}
              </GhostButton>
            </div>
          </div>
          <FieldError msg={locationSearchError} />
          {locationSearchNote && <p className="mt-1 text-xs text-[var(--dim)]">{locationSearchNote}</p>}
          <span className={`${labelCls} mt-3`}>Titik lokasi di peta (OpenStreetMap)</span>
          <OsmMap lat={latNum} lng={lngNum} label="Titik lokasi kos" onPick={pickPoint} height={240} focusZoom={17} />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={() => void useMyLocation()}
              disabled={locBusy}
              className="min-h-9 rounded-lg bg-[var(--surface)] px-3 text-xs font-bold text-[var(--accent)] ring-1 ring-[var(--border)] disabled:opacity-60"
            >
              {locBusy ? "Mencari lokasi Anda…" : "Pakai lokasi saya"}
            </button>
            {areaName && (
              <p className="text-xs text-[var(--dim)]">
                Perkiraan wilayah titik ini: <span className="font-bold text-[var(--text)]">{areaName}</span>{" "}
                <span className="whitespace-nowrap">(© OpenStreetMap)</span>
              </p>
            )}
          </div>
          {locError && (
            <p role="alert" className="mt-1 text-xs font-semibold leading-relaxed text-[var(--danger)]">
              {locError}
            </p>
          )}
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--dim)]">
            Ketuk peta atau geser penanda untuk memasang titik kos — titik ini dipakai pencari untuk
            mengurutkan kos terdekat dari lokasi mereka.
          </p>
        </div>
        <div>
          <span className={labelCls}>Tempat terdekat (opsional)</span>
          <p className="mb-2 text-xs leading-relaxed text-[var(--dim)]">
            Isi tempat-tempat di sekitar kos secara manual — tampil di halaman kos sebagai daftar
            ikon + nama + jarak, menggantikan peta. Baris tanpa nama tempat tidak disimpan.
          </p>
          <div className="space-y-2">
            {form.nearbyPlaces.map((np, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2 rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
                <div className="min-w-32 flex-1">
                  <label htmlFor={`nearby-cat-${i}`} className={labelCls}>Kategori</label>
                  <select
                    id={`nearby-cat-${i}`}
                    value={np.category}
                    onChange={(e) =>
                      set({
                        nearbyPlaces: form.nearbyPlaces.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)),
                      })
                    }
                    className={inputCls}
                  >
                    {NEARBY_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div className="min-w-40 flex-[2]">
                  <label htmlFor={`nearby-name-${i}`} className={labelCls}>Nama tempat</label>
                  <input
                    id={`nearby-name-${i}`}
                    value={np.name}
                    maxLength={120}
                    onChange={(e) =>
                      set({
                        nearbyPlaces: form.nearbyPlaces.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                      })
                    }
                    placeholder="cth. Indomaret Point, UGM, Warteg Bahari"
                    className={inputCls}
                  />
                </div>
                <div className="w-28">
                  <label htmlFor={`nearby-dist-${i}`} className={labelCls}>Jarak (meter)</label>
                  <input
                    id={`nearby-dist-${i}`}
                    value={np.distanceMeters}
                    inputMode="numeric"
                    min={0}
                    max={1000000}
                    onChange={(e) =>
                      set({
                        nearbyPlaces: form.nearbyPlaces.map((x, j) => (j === i ? { ...x, distanceMeters: e.target.value } : x)),
                      })
                    }
                    placeholder="350"
                    className={inputCls}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => set({ nearbyPlaces: form.nearbyPlaces.filter((_, j) => j !== i) })}
                  aria-label={`Hapus tempat terdekat ${np.name || i + 1}`}
                  className="min-h-10 rounded-xl bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--danger)]"
                >
                  Hapus
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => set({ nearbyPlaces: [...form.nearbyPlaces, { category: "makan", name: "", distanceMeters: "" }] })}
            disabled={form.nearbyPlaces.length >= 30}
            className="mt-2 min-h-10 rounded-xl bg-[var(--surface)] px-4 text-sm font-bold text-[var(--accent)] ring-1 ring-[var(--border)] disabled:opacity-50"
          >
            + Tambah tempat terdekat
          </button>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="prop-monthly" className={labelCls}>Harga /bulan (Rp)</label>
            <input id="prop-monthly" {...FIELDS.createProperty.property.monthlyPrice} inputMode="numeric" value={form.monthlyPrice} onChange={(e) => set({ monthlyPrice: e.target.value })} placeholder="850000" className={inputCls} />
          </div>
          <div>
            <label htmlFor="prop-daily" className={labelCls}>Harga /hari (Rp)</label>
            <input id="prop-daily" {...FIELDS.createProperty.property.dailyPrice} inputMode="numeric" value={form.dailyPrice} onChange={(e) => set({ dailyPrice: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="prop-yearly" className={labelCls}>Harga /tahun (Rp)</label>
            <input id="prop-yearly" {...FIELDS.createProperty.property.yearlyPrice} inputMode="numeric" value={form.yearlyPrice} onChange={(e) => set({ yearlyPrice: e.target.value })} className={inputCls} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="prop-total" className={labelCls}>Total kamar</label>
            <input id="prop-total" {...FIELDS.createProperty.property.totalRooms} inputMode="numeric" value={form.totalRooms} onChange={(e) => set({ totalRooms: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="prop-avail" className={labelCls}>Kamar tersedia</label>
            <input id="prop-avail" {...FIELDS.createProperty.property.availableRooms} inputMode="numeric" value={form.availableRooms} onChange={(e) => set({ availableRooms: e.target.value })} className={inputCls} />
          </div>
        </div>
        <div>
          <span className={labelCls}>Fasilitas — centang yang tersedia di kos Anda</span>
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
            {FASILITAS_OPTIONS.map((f) => {
              const on = form.facilities.includes(f);
              const Icon = FASILITAS_ICONS[f] ?? Circle;
              return (
                <li key={f}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`Fasilitas ${f}`}
                    onClick={() => set({ facilities: on ? form.facilities.filter((x) => x !== f) : [...form.facilities, f] })}
                    className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left"
                  >
                    <span
                      aria-hidden
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ring-1 ${on ? "bg-[#0b5ed7] text-white ring-[#0b5ed7]" : "bg-[var(--surface)] text-transparent ring-[var(--border)]"}`}
                    >
                      <Check size={16} strokeWidth={3} />
                    </span>
                    <Icon aria-hidden size={20} className="shrink-0 text-[var(--accent)]" />
                    <span className={`text-sm ${on ? "font-bold text-[var(--text)]" : "font-semibold text-[var(--text)]"}`}>{f}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <label htmlFor="prop-desc" className={labelCls}>Deskripsi</label>
          <textarea id="prop-desc" {...FIELDS.createProperty.property.description} value={form.description} onChange={(e) => set({ description: e.target.value })} rows={4} className={inputCls} placeholder="Ceritakan kos Anda: ukuran kamar, aturan, lingkungan sekitar…" />
        </div>
        <div>
          <label htmlFor="prop-fees" className={labelCls}>Biaya tambahan (bila ada)</label>
          <textarea id="prop-fees" {...FIELDS.createProperty.property.extraFees} value={form.extraFees} onChange={(e) => set({ extraFees: e.target.value })} rows={2} className={inputCls} placeholder="cth. Listrik token sendiri, air termasuk, kebersihan Rp25.000/bulan" />
        </div>
        <div>
          <label htmlFor="prop-wa" className={labelCls}>Nomor WhatsApp pemilik (untuk tingkat Biasa)</label>
          <input id="prop-wa" {...FIELDS.createProperty.property.whatsapp} value={form.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} inputMode="tel" placeholder="08xxxxxxxxxx" className={inputCls} />
        </div>
        <PhotoUploader
          label="Foto kos"
          max={maxPhotos}
          keys={form.photoKeys}
          urls={form.photoUrls}
          onChange={(keys, urls) => set({ photoKeys: keys, photoUrls: urls })}
        />
        <FieldError msg={error} />
        <PrimaryButton type="submit" disabled={mut.isPending}>
          {mut.isPending ? "Menyimpan…" : editId != null ? "Simpan perubahan" : "Kirim untuk moderasi"}
        </PrimaryButton>
      </form>
    </div>
  );
}

// ------------------------------------------------------------ formulir barang

export function ItemFormScreen({ editId }: { editId?: number }) {
  const { token, boot, go, me } = useApp();
  const queryClient = useQueryClient();
  const myItems = useQuery({
    queryKey: ["my-items", token],
    queryFn: () => api.myItems({ sessionToken: token! }),
    enabled: token != null,
  });
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [price, setPrice] = useState("");
  const [condition, setCondition] = useState("bekas");
  const [cityId, setCityId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [description, setDescription] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [photoKeys, setPhotoKeys] = useState<string[]>([]);
  const [photoUrls, setPhotoUrls] = useState<(string | null)[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [slotOffer, setSlotOffer] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (editId == null || loaded) return;
    const it = myItems.data?.items.find((i) => i.id === editId);
    if (it) {
      setTitle(it.title);
      setCategoryId(it.categoryId != null ? String(it.categoryId) : "");
      setPrice(String(it.price));
      setCondition(it.condition);
      setCityId(it.cityId != null ? String(it.cityId) : "");
      setDistrictId(it.districtId != null ? String(it.districtId) : "");
      setDescription(it.description);
      setWhatsapp(it.whatsapp);
      setPhotoKeys(it.photoKeys);
      setPhotoUrls(it.photoKeys.map(() => null));
      setLoaded(true);
    }
  }, [editId, myItems.data, loaded]);

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        title: title.trim(),
        categoryId: categoryId ? Number(categoryId) : null,
        price: Number(price || 0),
        condition: condition as "baru" | "bekas" | "seperti_baru",
        cityId: cityId ? Number(cityId) : null,
        districtId: districtId ? Number(districtId) : null,
        description,
        whatsapp,
        photoKeys,
      };
      if (editId != null) return await api.updateItem({ sessionToken: token!, id: editId, item: payload });
      return await api.createItem({ sessionToken: token!, item: payload });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["my-items"] });
      go({ name: "seller" });
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : "Gagal menyimpan barang.";
      // Batas gratis tercapai dan tidak ada slot berbayar: tampilkan tawaran
      // beli slot, bukan penolakan mentah (PRD v1.4).
      if (msg.includes("SLOT_HABIS:")) {
        setSlotOffer(true);
        setError(null);
      } else {
        setError(msg);
      }
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSlotOffer(false);
    if (title.trim().length < 3) {
      setError("Judul barang minimal 3 karakter.");
      return;
    }
    if (!price || Number(price) <= 0) {
      setError("Isi harga barang yang benar.");
      return;
    }
    mut.mutate();
  }

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Anda perlu masuk untuk menjual barang." />
      </div>
    );
  }
  const districts = boot?.cities.find((c) => c.id === Number(cityId))?.districts ?? [];
  const maxPhotos = boot?.settings["maks_foto_barang"] ?? 8;
  return (
    <div className="px-4 pb-8 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">{editId != null ? "Ubah barang" : "Jual barang kos"}</h1>
      <p className="mt-1 text-sm text-[var(--dim)]">Barang baru berstatus Menunggu Moderasi dan tampil setelah disetujui admin. Transaksi berjalan lewat WhatsApp/chat langsung dengan pembeli.</p>
      {editId == null && myItems.data && (
        <p className="mt-2 rounded-2xl bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
          Kuota posting Anda: {myItems.data.posting.usedCount} dari {myItems.data.posting.freeLimit} posting gratis terpakai.
          {myItems.data.posting.unusedSlots > 0
            ? ` Anda punya ${myItems.data.posting.unusedSlots} slot berbayar tersedia — posting berikutnya memakai slot itu.`
            : myItems.data.posting.usedCount >= myItems.data.posting.freeLimit
              ? ` Lewat batas gratis, posting berikutnya memakai slot tambahan berbayar (${rp(myItems.data.posting.slotPrice)} per barang).`
              : ""}
          {myItems.data.posting.pendingSlotPayments > 0
            ? ` Ada ${myItems.data.posting.pendingSlotPayments} pembelian slot menunggu verifikasi Superadmin.`
            : ""}
        </p>
      )}
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="item-title" className={labelCls}>Judul barang</label>
          <input id="item-title" {...FIELDS.createItem.item.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="cth. Kasur busa 90x200 masih bagus" className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="item-category" className={labelCls}>Kategori</label>
            <select id="item-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputCls}>
              <option value="">Pilih kategori</option>
              {boot?.itemCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="item-condition" className={labelCls}>Kondisi</label>
            <select id="item-condition" value={condition} onChange={(e) => setCondition(e.target.value)} className={inputCls}>
              <option value="baru">Baru</option>
              <option value="bekas">Bekas</option>
              <option value="seperti_baru">Seperti baru</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="item-price" className={labelCls}>Harga (Rp)</label>
          <input id="item-price" {...FIELDS.createItem.item.price} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="item-city" className={labelCls}>Kota</label>
            <select id="item-city" value={cityId} onChange={(e) => { setCityId(e.target.value); setDistrictId(""); }} className={inputCls}>
              <option value="">Pilih kota</option>
              {boot?.cities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="item-district" className={labelCls}>Kecamatan</label>
            <select id="item-district" value={districtId} onChange={(e) => setDistrictId(e.target.value)} className={inputCls}>
              <option value="">Pilih kecamatan</option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="item-desc" className={labelCls}>Deskripsi</label>
          <textarea id="item-desc" {...FIELDS.createItem.item.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={4} className={inputCls} placeholder="Ukuran, lama pemakaian, minus bila ada, alasan dijual…" />
        </div>
        <div>
          <label htmlFor="item-wa" className={labelCls}>Nomor WhatsApp penjual</label>
          <input id="item-wa" {...FIELDS.createItem.item.whatsapp} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" placeholder="08xxxxxxxxxx" className={inputCls} />
        </div>
        <PhotoUploader label="Foto barang" max={maxPhotos} keys={photoKeys} urls={photoUrls} onChange={(k, u) => { setPhotoKeys(k); setPhotoUrls(u); }} />
        <FieldError msg={error} />
        {slotOffer && editId == null && (
          <div className="rounded-2xl bg-[#fff4e8] p-4 ring-1 ring-[#ff7a1a]">
            <p className="text-sm font-extrabold text-[var(--text)]">Batas posting gratis tercapai — lanjut dengan slot berbayar</p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Posting berikutnya memakai slot tambahan seharga {rp(boot?.settings["harga_slot_barang"] ?? 0)} per barang.
              Bayar lewat transfer/QRIS, dan slot aktif setelah pembayaran diverifikasi Superadmin — setelah itu
              kembali ke sini dan posting barang Anda.
            </p>
            <button
              type="button"
              onClick={() => go({ name: "buySlot" })}
              className="mt-3 min-h-11 w-full rounded-xl bg-[#ff7a1a] px-4 text-sm font-bold text-white"
            >
              Beli slot posting tambahan — {rp(boot?.settings["harga_slot_barang"] ?? 0)}
            </button>
          </div>
        )}
        <PrimaryButton type="submit" disabled={mut.isPending}>
          {mut.isPending ? "Menyimpan…" : editId != null ? "Simpan perubahan" : "Posting barang"}
        </PrimaryButton>
      </form>
    </div>
  );
}

// --------------------------------------- formulir jasa platform (staf)

export function ProviderFormScreen({ editId }: { editId?: number }) {
  const { token, boot, go, me } = useApp();
  const queryClient = useQueryClient();
  const isStaff = me?.roles.includes("admin") || me?.roles.includes("superadmin");
  const panel = useQuery({
    queryKey: ["admin-service-panel", token],
    queryFn: () => api.adminServicePanel({ sessionToken: token! }),
    enabled: token != null && isStaff === true,
  });
  const [name, setName] = useState("");
  const [kind, setKind] = useState("laundry");
  const [description, setDescription] = useState("");
  const [cityId, setCityId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [serviceArea, setServiceArea] = useState("");
  const [hours, setHours] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [photoKeys, setPhotoKeys] = useState<string[]>([]);
  const [photoUrls, setPhotoUrls] = useState<(string | null)[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (editId == null || loaded) return;
    const pv = panel.data?.providers.find((x) => x.id === editId);
    if (pv) {
      setName(pv.name);
      setKind(pv.kind);
      setDescription(pv.description);
      setCityId(pv.cityId != null ? String(pv.cityId) : "");
      setDistrictId(pv.districtId != null ? String(pv.districtId) : "");
      setServiceArea(pv.serviceArea);
      setHours(pv.hours);
      setWhatsapp(pv.whatsapp);
      setPhotoKeys(pv.photoKeys);
      setPhotoUrls(pv.photoUrls);
      setLoaded(true);
    }
  }, [editId, panel.data, loaded]);

  const mut = useMutation({
    mutationFn: async () =>
      await api.saveProvider({
        sessionToken: token!,
        providerId: editId,
        provider: {
          name: name.trim(),
          kind: kind as "laundry" | "cleaning",
          description,
          cityId: cityId ? Number(cityId) : null,
          districtId: districtId ? Number(districtId) : null,
          serviceArea,
          hours,
          whatsapp,
          photoKeys,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-service-panel"] });
      go({ name: "admin" });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan profil jasa."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 3) {
      setError("Nama layanan minimal 3 karakter.");
      return;
    }
    mut.mutate();
  }

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Anda perlu masuk untuk mengelola layanan jasa." />
      </div>
    );
  }
  if (!isStaff) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title="Jasa dikelola tim adakamar"
          body="Laundry & cleaning adalah layanan platform yang dikelola Admin/Superadmin — tidak ada pendaftaran mitra jasa. Anda bisa memesan layanannya dari tab Jasa di menu Cari."
          action={
            <button type="button" onClick={() => go({ name: "search", tab: "jasa" })} className="min-h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]">
              Lihat layanan jasa
            </button>
          }
        />
      </div>
    );
  }
  const districts = boot?.cities.find((c) => c.id === Number(cityId))?.districts ?? [];
  return (
    <div className="px-4 pb-8 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">{editId != null ? "Ubah profil jasa platform" : "Buat profil jasa platform"}</h1>
      <p className="mt-1 text-sm text-[var(--dim)]">Profil tampil langsung di daftar jasa. Daftar layanan dan harga diatur setelah ini di Panel Admin tab Kelola Jasa.</p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="prov-name" className={labelCls}>Nama layanan</label>
          <input id="prov-name" {...FIELDS.saveProvider.provider.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="cth. Laundry adakamar Depok" className={inputCls} />
        </div>
        <div>
          <span className={labelCls}>Jenis jasa</span>
          <div className="grid grid-cols-2 gap-2">
            {[
              { k: "laundry", l: "Laundry" },
              { k: "cleaning", l: "Cleaning Service" },
            ].map((o) => (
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
        </div>
        <div>
          <label htmlFor="prov-desc" className={labelCls}>Deskripsi layanan</label>
          <textarea id="prov-desc" {...FIELDS.saveProvider.provider.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="prov-city" className={labelCls}>Kota</label>
            <select id="prov-city" value={cityId} onChange={(e) => { setCityId(e.target.value); setDistrictId(""); }} className={inputCls}>
              <option value="">Pilih kota</option>
              {boot?.cities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="prov-district" className={labelCls}>Kecamatan</label>
            <select id="prov-district" value={districtId} onChange={(e) => setDistrictId(e.target.value)} className={inputCls}>
              <option value="">Pilih kecamatan</option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="prov-area" className={labelCls}>Wilayah layanan</label>
          <input id="prov-area" {...FIELDS.saveProvider.provider.serviceArea} value={serviceArea} onChange={(e) => setServiceArea(e.target.value)} placeholder="cth. Depok, Mlati, dan sekitar kampus" className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="prov-hours" className={labelCls}>Jam operasional</label>
            <input id="prov-hours" {...FIELDS.saveProvider.provider.hours} value={hours} onChange={(e) => setHours(e.target.value)} placeholder="cth. 07.00–21.00 setiap hari" className={inputCls} />
          </div>
          <div>
            <label htmlFor="prov-wa" className={labelCls}>Nomor WhatsApp layanan (tim adakamar)</label>
            <input id="prov-wa" {...FIELDS.saveProvider.provider.whatsapp} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" placeholder="08xxxxxxxxxx" className={inputCls} />
          </div>
        </div>
        <PhotoUploader label="Foto hasil kerja / tempat layanan" max={10} keys={photoKeys} urls={photoUrls} onChange={(k, u) => { setPhotoKeys(k); setPhotoUrls(u); }} />
        <FieldError msg={error} />
        <PrimaryButton type="submit" disabled={mut.isPending}>
          {mut.isPending ? "Menyimpan…" : "Simpan profil jasa"}
        </PrimaryButton>
      </form>
    </div>
  );
}

// ------------------------------------------------------------ verifikasi

export function VerifyScreen() {
  const { token, me, go } = useApp();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["my-verification", token],
    queryFn: () => api.myVerificationStatus({ sessionToken: token! }),
    enabled: token != null,
  });
  const [docKeys, setDocKeys] = useState<string[]>([]);
  const [docUrls, setDocUrls] = useState<(string | null)[]>([]);
  const [selfieKeys, setSelfieKeys] = useState<string[]>([]);
  const [selfieUrls, setSelfieUrls] = useState<(string | null)[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const mut = useMutation({
    mutationFn: async () =>
      await api.submitVerification({
        sessionToken: token!,
        docType: "KTP",
        docBlobKey: docKeys[0]!,
        selfieBlobKey: selfieKeys[0] ?? null,
      }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["my-verification"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal mengirim pengajuan."),
  });

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Verifikasi identitas tersedia untuk pengguna yang masuk." />
      </div>
    );
  }
  const latest = status.data?.latest;
  return (
    <div className="px-4 pb-8 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">Verifikasi identitas</h1>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Untuk pemilik kos dan penjual. Akun terverifikasi mendapat penanda khusus pada listing. Dokumen hanya
        bisa dilihat Admin/Superadmin yang berwenang dan tidak tampil di halaman publik mana pun.
      </p>
      {status.data?.verified ? (
        <div className="mt-4 rounded-2xl bg-[#e5f7ec] p-4 text-sm font-bold text-[#137a3f]">
          ✓ Identitas Anda sudah terverifikasi.
        </div>
      ) : latest?.status === "menunggu" ? (
        <div className="mt-4 rounded-2xl bg-[#fff4e0] p-4 text-sm font-bold text-[#8a5a00]">
          Pengajuan Anda sedang menunggu pemeriksaan admin.
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (docKeys.length === 0) {
              setError("Unggah foto dokumen identitas (KTP) terlebih dahulu.");
              return;
            }
            mut.mutate();
          }}
          className="mt-4 space-y-4"
        >
          {latest?.status === "ditolak" && (
            <p className="rounded-xl bg-[#fdecea] p-3 text-sm font-semibold text-[#b42318]">
              Pengajuan sebelumnya ditolak: {latest.note || "dokumen tidak jelas"}. Silakan ajukan ulang.
            </p>
          )}
          <PhotoUploader label="Foto KTP / dokumen identitas" max={1} keys={docKeys} urls={docUrls} onChange={(k, u) => { setDocKeys(k); setDocUrls(u); }} />
          <PhotoUploader label="Foto selfie memegang dokumen (opsional)" max={1} keys={selfieKeys} urls={selfieUrls} onChange={(k, u) => { setSelfieKeys(k); setSelfieUrls(u); }} />
          <FieldError msg={error} />
          {done && <p className="text-sm font-bold text-[#137a3f]">Pengajuan terkirim. Admin akan memeriksanya.</p>}
          <PrimaryButton type="submit" disabled={mut.isPending}>
            {mut.isPending ? "Mengirim…" : "Kirim pengajuan verifikasi"}
          </PrimaryButton>
        </form>
      )}
      <div className="mt-4">
        <GhostButton onClick={() => go({ name: "account" })}>Kembali ke Akun</GhostButton>
      </div>
      <span className="hidden">{me.name}</span>
    </div>
  );
}

// ------------------------------------------------------------ beli promosi

interface PackageOption {
  key: string;
  name: string;
  desc: string;
  price: number;
}

// QRIS resmi (diatur Superadmin di Pengaturan): tampil di halaman
// pembayaran promo/slot hanya bila gambarnya sudah diunggah. Bila belum,
// komponen ini tidak merender apa pun dan pembayaran berjalan manual
// (transfer + bukti + verifikasi Superadmin) seperti sebelumnya.
function QrisPaymentInfo() {
  const { boot } = useApp();
  const qrisUrl = boot?.branding.qrisUrl;
  if (!qrisUrl) return null;
  const name = boot?.branding.qrisAccountName ?? "";
  return (
    <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4 text-center ring-1 ring-[var(--border)]">
      <p className="text-sm font-extrabold text-[var(--text)]">Bayar dengan QRIS resmi adakamar.id</p>
      <img
        src={qrisUrl}
        alt="Kode QRIS resmi adakamar.id"
        className="mx-auto mt-3 w-full max-w-56 rounded-2xl ring-1 ring-[var(--border)]"
      />
      {name && <p className="mt-2 text-sm font-bold text-[var(--text)]">a.n. {name}</p>}
      <p className="mt-1 text-xs text-[var(--dim)]">
        Pindai kode di atas dengan aplikasi pembayaran Anda, lalu unggah buktinya — pembayaran
        diverifikasi Superadmin.
      </p>
    </div>
  );
}

export function BuyPromoScreen({
  targetType,
  targetId,
  targetLabel,
}: {
  targetType: "kos" | "barang" | "jasa";
  targetId: number;
  targetLabel: string;
}) {
  const { token, boot, go } = useApp();
  const queryClient = useQueryClient();
  const s = boot?.settings ?? {};
  const packages: PackageOption[] =
    targetType === "kos"
      ? [
          { key: "highlight_7", name: "Kos Highlight 7 hari", desc: "Posisi lebih atas + label Unggulan", price: s["harga_highlight_7"] ?? 0 },
          { key: "highlight_30", name: "Kos Highlight 30 hari", desc: "Posisi lebih atas + label Unggulan", price: s["harga_highlight_30"] ?? 0 },
          { key: "premium_30", name: "Kos Premium 30 hari", desc: "Unggulan + prioritas rekomendasi Beranda", price: s["harga_premium_30"] ?? 0 },
          { key: "homepage_kos_7", name: "Kos di Halaman Utama 7 hari", desc: "Tampil di slot unggulan Beranda", price: s["harga_homepage_kos_7"] ?? 0 },
        ]
      : targetType === "barang"
        ? [
            { key: "boost_7", name: "Boost Barang 7 hari", desc: "Posisi lebih atas di pencarian barang", price: s["harga_boost_7"] ?? 0 },
            { key: "boost_30", name: "Boost Barang 30 hari", desc: "Posisi lebih atas di pencarian barang", price: s["harga_boost_30"] ?? 0 },
            { key: "homepage_barang", name: "Barang di Halaman Utama", desc: "Tampil di slot unggulan Beranda", price: s["harga_homepage_barang"] ?? 0 },
            { key: "paket_10_boost", name: "Paket 10 Iklan Unggulan", desc: "10 kredit boost (masing-masing 7 hari), dipakai kapan saja ke barang mana pun", price: s["harga_paket_10_boost"] ?? 0 },
          ]
        : [];
  const [selected, setSelected] = useState(packages[0]?.key ?? "");
  const [coupon, setCoupon] = useState("");
  const [proofKeys, setProofKeys] = useState<string[]>([]);
  const [proofUrls, setProofUrls] = useState<(string | null)[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ code: string; amount: number } | null>(null);

  const buyMut = useMutation({
    mutationFn: async () =>
      await api.buyPromotion({
        sessionToken: token!,
        packageKey: selected as never,
        targetType,
        targetId,
        method: "transfer/QRIS",
        proofBlobKey: proofKeys[0] ?? null,
        couponCode: coupon.trim(),
      }),
    onSuccess: (res) => {
      setResult({ code: res.code, amount: res.amount });
      void queryClient.invalidateQueries({ queryKey: ["my-transactions"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal membuat transaksi."),
  });
  const txs = useQuery({
    queryKey: ["my-transactions", token],
    queryFn: () => api.myTransactions({ sessionToken: token! }),
    enabled: token != null,
  });
  const attachMut = useMutation({
    mutationFn: async (txId: number) =>
      await api.attachPaymentProof({ sessionToken: token!, transactionId: txId, proofBlobKey: proofKeys[0]! }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-transactions"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menempelkan bukti."),
  });

  const myTxs = txs.data?.transactions.filter((t) => t.targetType === targetType && t.targetId === targetId) ?? [];
  const myCredits = txs.data?.credits.filter((c) => !c.used) ?? [];
  const applyCredit = useMutation({
    mutationFn: async (creditId: number) => await api.applyPromoCredit({ sessionToken: token!, creditId, targetId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-transactions"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal memakai kredit."),
  });

  return (
    <div className="px-4 pb-8 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">Promosikan: {targetLabel}</h1>
      {targetType === "jasa" ? (
        <p className="mt-1 text-sm text-[var(--dim)]">
          Layanan jasa kini dikelola langsung oleh tim adakamar, jadi tidak ada lagi paket promosi jasa
          yang dijual. Profil jasa diatur dari Panel Admin tab Kelola Jasa.
        </p>
      ) : (
      <p className="mt-1 text-sm text-[var(--dim)]">
        Harga di bawah adalah harga yang berlaku saat ini (diatur Superadmin). Pembayaran lewat
        transfer/QRIS ke rekening resmi adakamar.id, lalu diverifikasi Superadmin — promosi aktif setelah
        terverifikasi. Pembelian juga bisa dilakukan lewat WhatsApp: admin yang mengaktifkan untuk Anda.
      </p>
      )}

      {targetType !== "jasa" && <QrisPaymentInfo />}

      {targetType === "jasa" ? null : result ? (
        <div className="mt-4 rounded-3xl bg-[#e5f7ec] p-4">
          <p className="text-sm font-extrabold text-[#137a3f]">Pesanan paket dibuat — kode {result.code}</p>
          <p className="mt-1 text-sm text-[#137a3f]">
            Total yang dibayar: {rp(result.amount)}. Selesaikan pembayaran lalu unggah buktinya di daftar
            transaksi bawah halaman ini (atau kirim ke admin lewat WhatsApp dengan menyebut kode transaksi).
          </p>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (!selected) {
              setError("Pilih paket dulu.");
              return;
            }
            buyMut.mutate();
          }}
          className="mt-4 space-y-3"
        >
          {packages.map((pkg) => (
            <label
              key={pkg.key}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl p-4 ring-1 ${selected === pkg.key ? "bg-[#eaf2fe] ring-[#0b5ed7]" : "bg-[var(--surface)] ring-[var(--border)]"}`}
            >
              <span className="flex items-start gap-3">
                <input
                  type="radio"
                  name="package"
                  value={pkg.key}
                  checked={selected === pkg.key}
                  onChange={() => setSelected(pkg.key)}
                  className="mt-1"
                  aria-label={pkg.name}
                />
                <span>
                  <span className="block text-sm font-extrabold text-[var(--text)]">{pkg.name}</span>
                  <span className="block text-xs text-[var(--dim)]">{pkg.desc}</span>
                </span>
              </span>
              <span className="text-sm font-extrabold text-[var(--accent)]">{pkg.price > 0 ? rp(pkg.price) : "Belum diatur"}</span>
            </label>
          ))}
          <div>
            <label htmlFor="promo-coupon" className={labelCls}>Kode voucher (bila ada)</label>
            <input id="promo-coupon" {...FIELDS.buyPromotion.couponCode} value={coupon} onChange={(e) => setCoupon(e.target.value)} className={inputCls} placeholder="cth. HEMAT10" />
          </div>
          <PhotoUploader label="Bukti pembayaran (opsional — bisa menyusul)" max={1} keys={proofKeys} urls={proofUrls} onChange={(k, u) => { setProofKeys(k); setProofUrls(u); }} />
          <FieldError msg={error} />
          <PrimaryButton type="submit" disabled={buyMut.isPending}>
            {buyMut.isPending ? "Membuat pesanan…" : "Buat pesanan paket"}
          </PrimaryButton>
        </form>
      )}

      {targetType === "barang" && myCredits.length > 0 && (
        <section className="mt-6">
          <SectionTitle>Kredit boost saya</SectionTitle>
          <ul className="space-y-2">
            {myCredits.map((c) => (
              <li key={c.id} className="flex items-center justify-between rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
                <span className="text-sm font-bold text-[var(--text)]">1 kredit boost · {c.days} hari</span>
                <button
                  type="button"
                  onClick={() => applyCredit.mutate(c.id)}
                  disabled={applyCredit.isPending}
                  className="min-h-9 rounded-lg bg-[#ff7a1a] px-3 text-xs font-bold text-white disabled:opacity-50"
                >
                  Pakai ke barang ini
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6">
        <SectionTitle>Transaksi untuk listing ini</SectionTitle>
        {myTxs.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">Belum ada transaksi.</p>
        ) : (
          <ul className="space-y-2">
            {myTxs.map((t) => (
              <li key={t.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
                <p className="flex items-center justify-between text-sm font-bold text-[var(--text)]">
                  {t.packageName}
                  <Chip tone={t.status === "terverifikasi" ? "green" : t.status === "gagal" ? "red" : "orange"}>
                    {t.status === "menunggu" ? "Menunggu verifikasi" : t.status === "terverifikasi" ? "Terverifikasi" : "Gagal"}
                  </Chip>
                </p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">{t.code} · {rp(t.amount)}</p>
                {t.status === "menunggu" && !t.hasProof && proofKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => attachMut.mutate(t.id)}
                    className="mt-2 min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)]"
                  >
                    Tempel bukti yang baru diunggah
                  </button>
                )}
                {t.status === "menunggu" && t.hasProof && (
                  <p className="mt-1 text-xs font-semibold text-[var(--dim)]">Bukti pembayaran sudah terlampir.</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="mt-6">
        <GhostButton onClick={() => go({ name: "account" })}>Kembali</GhostButton>
      </div>
    </div>
  );
}

// --------------------------------------- beli slot posting barang tambahan

export function BuySlotScreen() {
  const { token, boot, go, me } = useApp();
  const queryClient = useQueryClient();
  const price = boot?.settings["harga_slot_barang"] ?? 0;
  const freeLimit = boot?.settings["batas_posting_barang_gratis"] ?? 10;
  const [proofKeys, setProofKeys] = useState<string[]>([]);
  const [proofUrls, setProofUrls] = useState<(string | null)[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ code: string; amount: number } | null>(null);

  const mine = useQuery({
    queryKey: ["my-items", token],
    queryFn: () => api.myItems({ sessionToken: token! }),
    enabled: token != null,
  });
  const txs = useQuery({
    queryKey: ["my-transactions", token],
    queryFn: () => api.myTransactions({ sessionToken: token! }),
    enabled: token != null,
  });
  const buyMut = useMutation({
    mutationFn: async () =>
      await api.buyPostingSlot({
        sessionToken: token!,
        method: "transfer/QRIS",
        proofBlobKey: proofKeys[0] ?? null,
      }),
    onSuccess: (res) => {
      setResult({ code: res.code, amount: res.amount });
      void queryClient.invalidateQueries({ queryKey: ["my-transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["my-items"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal membuat transaksi slot."),
  });
  const attachMut = useMutation({
    mutationFn: async (txId: number) =>
      await api.attachPaymentProof({ sessionToken: token!, transactionId: txId, proofBlobKey: proofKeys[0]! }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-transactions"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menempelkan bukti."),
  });

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Anda perlu masuk untuk membeli slot posting tambahan." />
      </div>
    );
  }
  const posting = mine.data?.posting;
  const slotTxs = txs.data?.transactions.filter((t) => t.kind === "slot_barang") ?? [];
  return (
    <div className="px-4 pb-8 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">Slot posting barang tambahan</h1>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Setiap penjual gratis memposting sampai {freeLimit} barang aktif (batas diatur Superadmin). Lewat dari
        itu, posting berikutnya memakai slot tambahan seharga {rp(price)} per barang. Pembayaran lewat
        transfer/QRIS ke rekening resmi adakamar.id, lalu diverifikasi Superadmin — slot aktif setelah
        terverifikasi dan terpakai otomatis pada posting barang berikutnya.
      </p>
      <QrisPaymentInfo />
      {posting && (
        <p className="mt-3 rounded-2xl bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
          Kuota Anda saat ini: {posting.usedCount} dari {posting.freeLimit} posting gratis terpakai ·{" "}
          {posting.unusedSlots} slot berbayar tersedia
          {posting.pendingSlotPayments > 0 ? ` · ${posting.pendingSlotPayments} pembelian menunggu verifikasi` : ""}.
        </p>
      )}

      {result ? (
        <div className="mt-4 rounded-3xl bg-[#e5f7ec] p-4">
          <p className="text-sm font-extrabold text-[#137a3f]">Pesanan slot dibuat — kode {result.code}</p>
          <p className="mt-1 text-sm text-[#137a3f]">
            Total yang dibayar: {rp(result.amount)}. Selesaikan pembayaran lalu unggah buktinya di daftar
            transaksi bawah halaman ini (atau kirim ke admin lewat WhatsApp dengan menyebut kode transaksi).
            Setelah terverifikasi, kembali ke formulir posting barang.
          </p>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            buyMut.mutate();
          }}
          className="mt-4 space-y-3"
        >
          <div className="flex items-center justify-between rounded-2xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
            <span>
              <span className="block text-sm font-extrabold text-[var(--text)]">1 slot posting barang</span>
              <span className="block text-xs text-[var(--dim)]">Untuk 1 barang tambahan di luar batas gratis</span>
            </span>
            <span className="text-sm font-extrabold text-[var(--accent)]">{price > 0 ? rp(price) : "Belum diatur"}</span>
          </div>
          <PhotoUploader label="Bukti pembayaran (opsional — bisa menyusul)" max={1} keys={proofKeys} urls={proofUrls} onChange={(k, u) => { setProofKeys(k); setProofUrls(u); }} />
          <FieldError msg={error} />
          <PrimaryButton type="submit" disabled={buyMut.isPending || price <= 0}>
            {buyMut.isPending ? "Membuat pesanan…" : "Beli 1 slot posting"}
          </PrimaryButton>
        </form>
      )}

      <section className="mt-6">
        <SectionTitle>Pembelian slot saya</SectionTitle>
        {slotTxs.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">Belum ada pembelian slot.</p>
        ) : (
          <ul className="space-y-2">
            {slotTxs.map((t) => (
              <li key={t.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
                <p className="flex items-center justify-between text-sm font-bold text-[var(--text)]">
                  {t.packageName}
                  <Chip tone={t.status === "terverifikasi" ? "green" : t.status === "gagal" ? "red" : "orange"}>
                    {t.status === "menunggu" ? "Menunggu verifikasi" : t.status === "terverifikasi" ? "Slot aktif" : "Gagal"}
                  </Chip>
                </p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">{t.code} · {rp(t.amount)}</p>
                {t.status === "menunggu" && !t.hasProof && proofKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => attachMut.mutate(t.id)}
                    className="mt-2 min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)]"
                  >
                    Tempel bukti yang baru diunggah
                  </button>
                )}
                {t.status === "menunggu" && t.hasProof && (
                  <p className="mt-1 text-xs font-semibold text-[var(--dim)]">Bukti pembayaran sudah terlampir.</p>
                )}
                {t.status === "terverifikasi" && (
                  <button
                    type="button"
                    onClick={() => go({ name: "postItem" })}
                    className="mt-2 min-h-9 rounded-lg bg-[#ff7a1a] px-3 text-xs font-bold text-white"
                  >
                    Posting barang dengan slot ini
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="mt-6">
        <GhostButton onClick={() => go({ name: "seller" })}>Ke barang saya</GhostButton>
      </div>
    </div>
  );
}
