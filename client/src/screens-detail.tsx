import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { Circle, Heart, MapPin, Share2 } from "lucide-react";
import {
CONDITION_LABEL,
FASILITAS_ICONS,
GENDER_LABEL,
PROPERTY_TYPE_LABEL,
formatJarak,
groupFacilities,
nearbyCategory,
rp,
tanggal,
useApp,
waLink,
} from "./lib";
import {
Chip,
EmptyState,
FieldError,
GhostButton,
PrimaryButton,
PromoBadges,
ReportSheet,
Stars,
inputCls,
labelCls,
} from "./ui";
import ilustrasiKamar from "./assets/ilustrasi-kamar.svg";

const FIELDS = actionFields<typeof Actions>();

function Gallery({ urls, alt }: { urls: (string | null)[]; alt: string }) {
  const [idx, setIdx] = useState(0);
  const valid = urls.filter((u): u is string => u != null);
  if (valid.length === 0) {
    return (
      <div className="aspect-[16/10] w-full bg-[var(--surface-2)]">
        <img src={ilustrasiKamar} alt="" className="h-full w-full object-cover opacity-80" />
      </div>
    );
  }
  const current = valid[Math.min(idx, valid.length - 1)]!;
  return (
    <div>
      <div className="aspect-[16/10] w-full bg-[var(--surface-2)]">
        <img src={current} alt={alt} className="h-full w-full object-cover" />
      </div>
      {valid.length > 1 && (
        <div className="flex gap-2 overflow-x-auto px-4 py-2">
          {valid.map((u, i) => (
            <button
              key={u + i}
              type="button"
              onClick={() => setIdx(i)}
              aria-label={`Foto ${i + 1} dari ${valid.length}`}
              aria-pressed={idx === i}
              className={`h-14 w-20 shrink-0 overflow-hidden rounded-lg ring-2 ${idx === i ? "ring-[#0b5ed7]" : "ring-transparent"}`}
            >
              <img src={u} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Galeri detail kos: satu foto besar + foto-foto kecil di bawahnya, dan
// tombol "Lihat semua foto" yang membuka galeri penuh layar.
function PropertyGallery({ urls, alt }: { urls: (string | null)[]; alt: string }) {
  const [idx, setIdx] = useState(0);
  const [allOpen, setAllOpen] = useState(false);
  const valid = urls.filter((u): u is string => u != null);
  if (valid.length === 0) {
    return (
      <div className="aspect-[16/10] w-full bg-[var(--surface-2)]">
        <img src={ilustrasiKamar} alt="" className="h-full w-full object-cover opacity-80" />
      </div>
    );
  }
  const current = valid[Math.min(idx, valid.length - 1)]!;
  return (
    <div>
      <div className="relative aspect-[16/10] w-full bg-[var(--surface-2)]">
        <img src={current} alt={alt} className="h-full w-full object-cover" />
        <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-bold text-white">
          {Math.min(idx, valid.length - 1) + 1} / {valid.length}
        </span>
        <button
          type="button"
          onClick={() => setAllOpen(true)}
          className="absolute bottom-2 right-2 min-h-9 rounded-full bg-white px-3 text-xs font-extrabold text-[#0a2540] shadow"
        >
          Lihat semua foto
        </button>
      </div>
      {valid.length > 1 && (
        <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 py-2">
          {valid.map((u, i) => (
            <button
              key={u + i}
              type="button"
              onClick={() => setIdx(i)}
              aria-label={`Foto ${i + 1} dari ${valid.length}`}
              aria-pressed={idx === i}
              className={`h-14 w-20 shrink-0 overflow-hidden rounded-lg ring-2 ${idx === i ? "ring-[#0b5ed7]" : "ring-transparent"}`}
            >
              <img src={u} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {allOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black" role="dialog" aria-label={`Semua foto ${alt}`}>
          <div className="sticky top-0 z-10 flex items-center justify-between bg-black/80 px-4 py-3 pt-safe">
            <p className="text-sm font-bold text-white">Semua foto ({valid.length})</p>
            <button
              type="button"
              onClick={() => setAllOpen(false)}
              aria-label="Tutup galeri foto"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-xl text-white"
            >
              ×
            </button>
          </div>
          <div className="space-y-2 pb-8">
            {valid.map((u, i) => (
              <img key={u + i} src={u} alt={`${alt} — foto ${i + 1}`} className="w-full object-cover" loading="lazy" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function useWhatsapp(targetType: "kos" | "barang" | "jasa", targetId: number, fallbackNumber: string | null, text: string) {
  const { token } = useApp();
  const mut = useMutation({
    mutationFn: async () =>
      await api.recordWhatsappClick({ sessionToken: token ?? undefined, targetType, targetId }),
  });
  return () => {
    mut.mutate();
    const number = fallbackNumber;
    if (number) {
      window.open(waLink(number, text), "_blank", "noopener");
    }
  };
}

// ------------------------------------------------------------ Detail kos

export function PropertyDetailScreen({ id }: { id: number }) {
  const { token, me, go, favoriteKeys } = useApp();
  const queryClient = useQueryClient();
  const [reportOpen, setReportOpen] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ["property", id, token],
    queryFn: () => api.getProperty({ id, sessionToken: token ?? undefined }),
  });
  const p = detail.data?.property;
  const openWa = useWhatsapp("kos", id, p?.whatsapp ?? null, p ? `Halo, saya tertarik dengan ${p.title} di adakamar.id. Apakah masih ada kamar tersedia?` : "");
  const chatMut = useMutation({
    mutationFn: async () => await api.startConversation({ sessionToken: token!, targetType: "kos", targetId: id }),
    onSuccess: (res) => go({ name: "chat", conversationId: res.conversationId }),
  });
  const favMut = useMutation({
    mutationFn: async () => await api.toggleFavorite({ sessionToken: token!, targetType: "kos", targetId: id }),
    onSuccess: () => {
      window.dispatchEvent(new Event("adakamar:fav-changed"));
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
    },
  });

  if (detail.isPending) return <p className="px-4 py-8 text-sm text-[var(--dim)]">Memuat detail kos…</p>;
  if (detail.error || !p) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Kos tidak tersedia" body="Listing ini mungkin sudah dinonaktifkan atau belum disetujui admin." />
      </div>
    );
  }
  const isFav = favoriteKeys.has(`kos:${id}`);
  const facilityGroups = groupFacilities(p.facilities);
  const priceMain =
    p.monthlyPrice != null
      ? { value: p.monthlyPrice, suffix: "/bulan" }
      : p.dailyPrice != null
        ? { value: p.dailyPrice, suffix: "/hari" }
        : p.yearlyPrice != null
          ? { value: p.yearlyPrice, suffix: "/tahun" }
          : null;
  const descLong = p.description.length > 280;
  const ownerSinceLabel = new Date(p.ownerSince).toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
  });
  const anchors = [
    { id: "detail-foto", label: "Foto" },
    { id: "detail-fasilitas", label: "Fasilitas" },
    { id: "detail-lokasi", label: "Lokasi" },
    { id: "detail-ulasan", label: "Ulasan" },
    { id: "detail-pemilik", label: "Pemilik" },
  ];
  const jumpTo = (anchorId: string) => {
    document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const share = async () => {
    setShareNote(null);
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({
          title: p.title,
          text: `${p.title} — ${[p.districtName, p.cityName].filter(Boolean).join(", ")} di adakamar.id`,
        });
      } catch {
        // Pengguna membatalkan bagikan — tidak perlu pesan.
      }
    } else {
      setShareNote("Peramban ini tidak mendukung tombol bagikan.");
    }
  };
  return (
    <div className="pb-56">
      <div id="detail-foto" className="scroll-mt-32">
        <PropertyGallery urls={p.photoUrls} alt={p.title} />
      </div>

      {/* Bilah navigasi jangkar di bawah header */}
      <nav
        aria-label="Navigasi bagian detail kos"
        className="sticky top-[57px] z-30 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur"
      >
        <div className="scrollbar-none mx-auto flex max-w-3xl gap-1.5 overflow-x-auto px-4 py-2">
          {anchors.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => jumpTo(a.id)}
              className="min-h-9 shrink-0 rounded-full bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)]"
            >
              {a.label}
            </button>
          ))}
        </div>
      </nav>

      <div className="space-y-6 px-4 pt-3">
        <div>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap gap-1">
                <PromoBadges promotions={p.promotions} tier={p.tier} />
                {p.status === "penuh" && <Chip tone="red">Penuh</Chip>}
              </div>
              <h1 className="mt-2 text-xl font-extrabold leading-snug text-[var(--text)]">{p.title}</h1>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!token) return go({ name: "auth", mode: "login" });
                favMut.mutate();
              }}
              aria-pressed={isFav}
              aria-label={isFav ? "Hapus dari favorit" : "Simpan ke favorit"}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ${isFav ? "bg-[#fdecea] text-[#b42318] ring-[#f3c2bd]" : "bg-[var(--surface)] text-[var(--text)] ring-[var(--border)]"}`}
            >
              <Heart aria-hidden size={20} fill={isFav ? "currentColor" : "none"} />
            </button>
            <button
              type="button"
              onClick={() => void share()}
              aria-label="Bagikan kos ini"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"
            >
              <Share2 aria-hidden size={20} />
            </button>
          </div>
          {shareNote && <p className="mt-1 text-xs font-semibold text-[var(--dim)]">{shareNote}</p>}
          <p className="mt-1 text-sm font-semibold text-[var(--text)]">
            {PROPERTY_TYPE_LABEL[p.propertyType] ?? p.propertyType} · {GENDER_LABEL[p.genderType] ?? p.genderType}
          </p>
          <p className="mt-0.5 flex items-center gap-1 text-sm text-[var(--dim)]">
            <MapPin aria-hidden size={15} className="shrink-0" />
            {[p.districtName, p.cityName].filter(Boolean).join(", ") || "Lokasi belum diisi"}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="text-[11px] font-bold text-[var(--dim)]">Bulanan</p>
              <p className="text-sm font-extrabold text-[var(--accent)]">{p.monthlyPrice != null ? rp(p.monthlyPrice) : "—"}</p>
            </div>
            <div className="rounded-xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="text-[11px] font-bold text-[var(--dim)]">Harian</p>
              <p className="text-sm font-extrabold text-[var(--accent)]">{p.dailyPrice != null ? rp(p.dailyPrice) : "—"}</p>
            </div>
            <div className="rounded-xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="text-[11px] font-bold text-[var(--dim)]">Tahunan</p>
              <p className="text-sm font-extrabold text-[var(--accent)]">{p.yearlyPrice != null ? rp(p.yearlyPrice) : "—"}</p>
            </div>
          </div>
          <p className="mt-2 text-sm font-semibold text-[var(--text)]">
            {p.availableRooms} dari {p.totalRooms} kamar tersedia
          </p>
        </div>

        {facilityGroups.length > 0 && (
          <section id="detail-fasilitas" className="scroll-mt-32">
            <h2 className="mb-2 text-base font-extrabold text-[var(--text)]">Fasilitas</h2>
            <div className="space-y-4">
              {facilityGroups.map((g) => (
                <div key={g.title}>
                  <h3 className="mb-1.5 text-sm font-bold text-[var(--dim)]">{g.title}</h3>
                  <ul className="grid grid-cols-2 gap-2">
                    {g.items.map((f) => {
                      const Icon = FASILITAS_ICONS[f] ?? Circle;
                      return (
                        <li
                          key={f}
                          className="flex min-h-11 items-center gap-2.5 rounded-xl bg-[var(--surface)] px-3 py-2 ring-1 ring-[var(--border)]"
                        >
                          <Icon aria-hidden size={19} className="shrink-0 text-[var(--accent)]" />
                          <span className="text-sm font-semibold text-[var(--text)]">{f}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}

        {p.description && (
          <section>
            <h2 className="mb-1 text-base font-extrabold text-[var(--text)]">Deskripsi</h2>
            <p className={`whitespace-pre-line text-sm leading-relaxed text-[var(--text)] ${descExpanded || !descLong ? "" : "line-clamp-4"}`}>
              {p.description}
            </p>
            {descLong && (
              <button
                type="button"
                onClick={() => setDescExpanded((v) => !v)}
                aria-expanded={descExpanded}
                className="mt-1 min-h-9 text-sm font-extrabold text-[var(--accent)]"
              >
                {descExpanded ? "Tutup" : "Selengkapnya"}
              </button>
            )}
          </section>
        )}

        {p.extraFees && (
          <section>
            <h2 className="mb-1 text-base font-extrabold text-[var(--text)]">Biaya tambahan</h2>
            <p className="whitespace-pre-line text-sm text-[var(--text)]">{p.extraFees}</p>
          </section>
        )}

        <section id="detail-lokasi" className="scroll-mt-32">
          <h2 className="mb-1 text-base font-extrabold text-[var(--text)]">Lokasi dan lingkungan sekitar</h2>
          <p className="flex items-center gap-1.5 text-sm text-[var(--text)]">
            <MapPin aria-hidden size={16} className="shrink-0 text-[var(--accent)]" />
            {[p.districtName, p.cityName].filter(Boolean).join(", ") || "Lokasi belum diisi"}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            Alamat lengkap diberikan oleh pemilik setelah pengajuan sewa Anda diterima.
          </p>
          {p.nearbyPlaces.length > 0 && (
            <div className="mt-3">
              <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">Tempat Terdekat</h3>
              <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
                {p.nearbyPlaces.map((np, i) => {
                  const cat = nearbyCategory(np.category);
                  const Icon = cat.icon;
                  return (
                    <li key={`${np.name}-${i}`} className="flex min-h-12 items-center gap-3 px-3 py-2">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--accent)]">
                        <Icon aria-hidden size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-[var(--text)]">{np.name}</span>
                        <span className="block text-xs text-[var(--dim)]">
                          {cat.label} · {formatJarak(np.distanceMeters)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        <section id="detail-pemilik" className="scroll-mt-32 rounded-2xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-lg font-extrabold text-[var(--accent-ink)]"
            >
              {(p.tier === "pro" ? "Tim adakamar" : p.ownerName).charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--text)]">
                {p.tier === "pro" ? "Tim adakamar" : p.ownerName}
                {p.ownerVerified && <Chip tone="green">Terverifikasi</Chip>}
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                {p.tier === "pro" ? "Dikelola penuh oleh tim adakamar" : "Pemilik kos"} · Aktif sejak {ownerSinceLabel} ·{" "}
                {p.ownerTransactions} transaksi berhasil
              </p>
            </div>
          </div>
          {p.tier === "pro" ? (
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              Listing ini dikelola penuh oleh tim adakamar. Pertanyaan awal dijawab tim, dan hanya calon
              penyewa yang serius yang diteruskan ke pemilik lewat WhatsApp.
            </p>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              Kontak langsung ke pemilik — platform tidak mengambil bagian apa pun dari transaksi Anda.
            </p>
          )}
        </section>

        <section id="detail-ulasan" className="scroll-mt-32">
          <h2 className="mb-2 text-base font-extrabold text-[var(--text)]">Ulasan</h2>
          <EmptyState title="Belum ada ulasan" body="Kos ini belum memiliki ulasan dari penyewa." />
        </section>

        {p.recommendations.length > 0 && (
          <section>
            <h2 className="mb-3 text-base font-extrabold text-[var(--text)]">Kamu mungkin menyukainya</h2>
            <div className="grid grid-cols-2 gap-3">
              {p.recommendations.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => go({ name: "property", id: r.id })}
                  className="overflow-hidden rounded-2xl bg-[var(--surface)] text-left ring-1 ring-[var(--border)]"
                  aria-label={`Lihat ${r.title}`}
                >
                  <div className="aspect-[4/3] bg-[var(--surface-2)]">
                    {r.photoUrl ? (
                      <img src={r.photoUrl} alt={r.title} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <img src={ilustrasiKamar} alt="" className="h-full w-full object-cover opacity-70" />
                    )}
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] font-bold text-[var(--dim)]">
                      {PROPERTY_TYPE_LABEL[r.propertyType] ?? r.propertyType} · {GENDER_LABEL[r.genderType] ?? r.genderType}
                    </p>
                    <p className="line-clamp-2 text-sm font-bold text-[var(--text)]">{r.title}</p>
                    <p className="mt-0.5 truncate text-xs text-[var(--dim)]">
                      {[r.districtName, r.cityName].filter(Boolean).join(", ")}
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-[var(--accent)]">
                      {r.effectiveMonthly != null ? `${rp(r.effectiveMonthly)}/bulan` : "Harga hubungi pemilik"}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="min-h-11 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold text-[var(--danger)] ring-1 ring-[var(--border)]"
          >
            Laporkan listing ini
          </button>
        </div>
        <p className="text-center text-xs text-[var(--dim)]">Dilihat {p.views} kali · Dipasang {tanggal(p.createdAt)}</p>
      </div>

      {/* Bilah harga + aksi yang menempel di bawah */}
      {!p.isMine && (
        <div className="fixed inset-x-0 bottom-16 z-40 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 pb-safe">
          <div className="mx-auto max-w-3xl">
            <div className="mb-2 flex items-end justify-between gap-3">
              <div>
                {priceMain ? (
                  <p className="text-lg font-extrabold leading-tight text-[var(--accent)]">
                    {rp(priceMain.value)}
                    <span className="text-xs font-bold text-[var(--dim)]">{priceMain.suffix}</span>
                  </p>
                ) : (
                  <p className="text-sm font-extrabold text-[var(--text)]">Harga hubungi pemilik</p>
                )}
                <p className="text-[11px] font-semibold text-[var(--dim)]">
                  {p.availableRooms} dari {p.totalRooms} kamar tersedia
                </p>
              </div>
              <p className="text-right text-[11px] font-semibold text-[var(--dim)]">
                {p.tier === "pro" ? "Dikelola Tim adakamar" : "Langsung ke pemilik"}
              </p>
            </div>
            <div className="flex gap-2">
              {p.tier === "biasa" && p.whatsapp && (
                <button
                  type="button"
                  onClick={openWa}
                  aria-label="WhatsApp pemilik"
                  className="min-h-12 flex-1 rounded-xl bg-[var(--wa)] text-sm font-bold text-white"
                >
                  WhatsApp
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!token) return go({ name: "auth", mode: "login" });
                  chatMut.mutate();
                }}
                disabled={chatMut.isPending}
                className="min-h-12 flex-1 rounded-xl bg-[var(--surface-2)] text-sm font-bold text-[var(--text)]"
              >
                {p.tier === "pro" ? "Chat Tim" : "Chat"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!token) return go({ name: "auth", mode: "login" });
                  setBookingOpen(true);
                }}
                disabled={p.status === "penuh"}
                className="min-h-12 flex-1 rounded-xl bg-[var(--accent)] text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50"
              >
                {p.status === "penuh" ? "Kamar Penuh" : "Ajukan Sewa"}
              </button>
            </div>
            {chatMut.error && <p className="mt-1 text-center text-xs font-semibold text-[var(--danger)]">{chatMut.error.message}</p>}
          </div>
        </div>
      )}
      {p.isMine && (
        <div className="fixed inset-x-0 bottom-16 z-40 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 pb-safe">
          <div className="mx-auto max-w-3xl">
            <PrimaryButton onClick={() => go({ name: "owner" })}>Kelola di Dashboard Pemilik</PrimaryButton>
          </div>
        </div>
      )}

      {bookingOpen && (
        <BookingSheet propertyId={id} title={p.title} onClose={() => setBookingOpen(false)} />
      )}
      {reportOpen && <ReportSheet targetType="kos" targetId={id} onClose={() => setReportOpen(false)} />}
      {me == null && <span className="hidden" />}
    </div>
  );
}
function BookingSheet({ propertyId, title, onClose }: { propertyId: number; title: string; onClose: () => void }) {
  const { token, go } = useApp();
  const queryClient = useQueryClient();
  const [checkIn, setCheckIn] = useState("");
  const [months, setMonths] = useState(1);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const mut = useMutation({
    mutationFn: async () =>
      await api.createBooking({
        sessionToken: token!,
        propertyId,
        checkInDate: checkIn,
        months,
        note,
      }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["my-bookings"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal mengirim pengajuan."),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    mut.mutate();
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" role="dialog" aria-label="Ajukan sewa">
      <div className="w-full max-w-lg rounded-t-3xl bg-[var(--surface)] p-5 pb-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[var(--text)]">Ajukan sewa — {title}</h3>
          <button type="button" onClick={onClose} aria-label="Tutup pengajuan" className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-2)] text-lg">×</button>
        </div>
        {done ? (
          <div>
            <p className="text-sm text-[var(--text)]">
              Pengajuan terkirim. Pemilik akan menerima dan menjawabnya — pantau statusnya di Pesanan Saya.
              Pembayaran sewa disepakati langsung dengan pemilik di luar sistem.
            </p>
            <div className="mt-4 space-y-2">
              <PrimaryButton onClick={() => go({ name: "myOrders" })}>Lihat Pesanan Saya</PrimaryButton>
              <GhostButton onClick={onClose}>Tutup</GhostButton>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label htmlFor="booking-checkin" className={labelCls}>Rencana tanggal masuk</label>
              <input id="booking-checkin" {...FIELDS.createBooking.checkInDate} type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="booking-months" className={labelCls}>Lama sewa (bulan)</label>
              <input id="booking-months" {...FIELDS.createBooking.months} value={months} onChange={(e) => setMonths(Number(e.target.value))} className={inputCls} />
            </div>
            <div>
              <label htmlFor="booking-note" className={labelCls}>Pesan untuk pemilik</label>
              <textarea id="booking-note" {...FIELDS.createBooking.note} value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={inputCls} placeholder="Perkenalan singkat, pekerjaan/kampus, dsb." />
            </div>
            <FieldError msg={error} />
            <PrimaryButton type="submit" disabled={mut.isPending}>
              {mut.isPending ? "Mengirim…" : "Kirim pengajuan"}
            </PrimaryButton>
          </form>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ Detail barang

export function ItemDetailScreen({ id }: { id: number }) {
  const { token, go, favoriteKeys } = useApp();
  const queryClient = useQueryClient();
  const [reportOpen, setReportOpen] = useState(false);
  const detail = useQuery({
    queryKey: ["item", id, token],
    queryFn: () => api.getItem({ id, sessionToken: token ?? undefined }),
  });
  const it = detail.data?.item;
  const openWa = useWhatsapp("barang", id, it?.whatsapp ?? null, it ? `Halo, saya tertarik dengan ${it.title} (${rp(it.price)}) di adakamar.id. Apakah masih tersedia?` : "");
  const chatMut = useMutation({
    mutationFn: async () => await api.startConversation({ sessionToken: token!, targetType: "barang", targetId: id }),
    onSuccess: (res) => go({ name: "chat", conversationId: res.conversationId }),
  });
  const favMut = useMutation({
    mutationFn: async () => await api.toggleFavorite({ sessionToken: token!, targetType: "barang", targetId: id }),
    onSuccess: () => {
      window.dispatchEvent(new Event("adakamar:fav-changed"));
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
    },
  });

  if (detail.isPending) return <p className="px-4 py-8 text-sm text-[var(--dim)]">Memuat detail barang…</p>;
  if (detail.error || !it) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Barang tidak tersedia" body="Barang ini mungkin sudah terjual atau dinonaktifkan." />
      </div>
    );
  }
  const isFav = favoriteKeys.has(`barang:${id}`);
  return (
    <div className="pb-32">
      <Gallery urls={it.photoUrls} alt={it.title} />
      <div className="space-y-5 px-4 pt-3">
        <div>
          <p className="text-2xl font-extrabold text-[var(--accent)]">{rp(it.price)}</p>
          <h1 className="mt-1 text-lg font-extrabold leading-snug text-[var(--text)]">{it.title}</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {CONDITION_LABEL[it.condition] ?? it.condition}
            {it.categoryName ? ` · ${it.categoryName}` : ""}
            {" · "}
            {[it.districtName, it.cityName].filter(Boolean).join(", ")}
          </p>
          {it.status === "terjual" && (
            <div className="mt-2">
              <Chip tone="red">Sudah terjual</Chip>
            </div>
          )}
        </div>
        {it.description && (
          <section>
            <h2 className="mb-1 text-base font-extrabold text-[var(--text)]">Deskripsi</h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text)]">{it.description}</p>
          </section>
        )}
        <button
          type="button"
          onClick={() => go({ name: "shop", sellerId: it.sellerId })}
          className="flex w-full items-center justify-between rounded-2xl bg-[var(--surface)] p-4 text-left ring-1 ring-[var(--border)]"
          aria-label={`Buka toko ${it.shopName || it.sellerName}`}
        >
          <div>
            <p className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
              {it.shopName || it.sellerName}
              {it.sellerVerified && <Chip tone="green">Terverifikasi</Chip>}
            </p>
            <p className="text-xs text-[var(--dim)]">
              {it.sellerActiveItems} barang aktif · berjualan sejak {tanggal(it.sellerSince)}
            </p>
          </div>
          <span className="text-sm font-bold text-[var(--accent)]">Lihat toko</span>
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              if (!token) return go({ name: "auth", mode: "login" });
              favMut.mutate();
            }}
            aria-pressed={isFav}
            className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${isFav ? "bg-[#fdecea] text-[#b42318]" : "bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"}`}
          >
            {isFav ? "♥ Di favorit" : "♡ Simpan favorit"}
          </button>
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="min-h-11 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold text-[var(--danger)] ring-1 ring-[var(--border)]"
          >
            Laporkan penipuan
          </button>
        </div>
        <p className="rounded-xl bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
          Transaksi barang berjalan langsung antara pembeli dan penjual di luar sistem (Fase 1–2). Utamakan
          bertemu langsung dan periksa barang sebelum membayar.
        </p>
      </div>
      {!it.isMine && it.status === "aktif" && (
        <div className="fixed inset-x-0 bottom-16 z-40 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 pb-safe">
          <div className="mx-auto flex max-w-3xl gap-2">
            {it.whatsapp && (
              <button type="button" onClick={openWa} className="min-h-12 flex-1 rounded-xl bg-[var(--wa)] text-sm font-bold text-white">
                WhatsApp Penjual
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!token) return go({ name: "auth", mode: "login" });
                chatMut.mutate();
              }}
              disabled={chatMut.isPending}
              className="min-h-12 flex-1 rounded-xl bg-[var(--accent)] text-sm font-bold text-[var(--accent-ink)]"
            >
              Chat Penjual
            </button>
          </div>
          {chatMut.error && <p className="mt-1 text-center text-xs font-semibold text-[var(--danger)]">{chatMut.error.message}</p>}
        </div>
      )}
      {it.isMine && (
        <div className="fixed inset-x-0 bottom-16 z-40 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 pb-safe">
          <div className="mx-auto max-w-3xl">
            <PrimaryButton onClick={() => go({ name: "seller" })}>Kelola di Barang Saya</PrimaryButton>
          </div>
        </div>
      )}
      {reportOpen && <ReportSheet targetType="barang" targetId={id} onClose={() => setReportOpen(false)} />}
    </div>
  );
}

// ------------------------------------------------------------ Toko penjual

export function ShopScreen({ sellerId }: { sellerId: number }) {
  const { go } = useApp();
  const shop = useQuery({
    queryKey: ["shop", sellerId],
    queryFn: () => api.getSellerShop({ sellerId }),
  });
  if (shop.isPending) return <p className="px-4 py-8 text-sm text-[var(--dim)]">Memuat toko…</p>;
  if (shop.error || !shop.data) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Toko tidak ditemukan" body="Penjual ini tidak tersedia." />
      </div>
    );
  }
  const s = shop.data.shop;
  return (
    <div className="px-4 pb-6 pt-4">
      <div className="rounded-3xl bg-[#0a2540] p-5 text-white">
        <h1 className="text-xl font-extrabold">{s.shopName || s.sellerName}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-white/80">
          oleh {s.sellerName}
          {s.verified && <Chip tone="green">Terverifikasi</Chip>}
        </p>
        <p className="mt-1 text-xs text-white/70">Berjualan sejak {tanggal(s.since)} · {s.items.length} barang aktif</p>
      </div>
      <h2 className="mb-3 mt-5 text-base font-extrabold text-[var(--text)]">Semua barang</h2>
      {s.items.length === 0 ? (
        <EmptyState title="Belum ada barang aktif" body="Penjual ini belum memiliki barang yang tampil." />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {s.items.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => go({ name: "item", id: it.id })}
              className="overflow-hidden rounded-2xl bg-[var(--surface)] text-left ring-1 ring-[var(--border)]"
              aria-label={`Lihat ${it.title}`}
            >
              <div className="aspect-square bg-[var(--surface-2)]">
                {it.photoUrl ? (
                  <img src={it.photoUrl} alt={it.title} className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <img src={ilustrasiKamar} alt="" className="h-full w-full object-cover opacity-70" />
                )}
              </div>
              <div className="p-3">
                <p className="text-sm font-extrabold text-[var(--accent)]">{rp(it.price)}</p>
                <p className="line-clamp-2 text-sm font-bold text-[var(--text)]">{it.title}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ Detail layanan jasa platform

export function ProviderDetailScreen({ id }: { id: number }) {
  const { token, go } = useApp();
  const [reportOpen, setReportOpen] = useState(false);
  const [orderService, setOrderService] = useState<{ id: number; name: string; price: number; unit: string } | null>(null);
  const detail = useQuery({
    queryKey: ["provider", id],
    queryFn: () => api.getProvider({ id }),
  });
  const pv = detail.data?.provider;
  const openWa = useWhatsapp("jasa", id, pv?.whatsapp ?? null, pv ? `Halo ${pv.name}, saya melihat profil Anda di adakamar.id dan ingin bertanya tentang layanan Anda.` : "");
  const chatMut = useMutation({
    mutationFn: async () => await api.startConversation({ sessionToken: token!, targetType: "jasa", targetId: id }),
    onSuccess: (res) => go({ name: "chat", conversationId: res.conversationId }),
  });

  if (detail.isPending) return <p className="px-4 py-8 text-sm text-[var(--dim)]">Memuat profil layanan…</p>;
  if (detail.error || !pv) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Layanan tidak tersedia" body="Profil layanan ini tidak ditemukan atau sudah nonaktif." />
      </div>
    );
  }
  return (
    <div className="pb-8">
      <Gallery urls={pv.photoUrls} alt={pv.name} />
      <div className="space-y-5 px-4 pt-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold text-[var(--text)]">{pv.name}</h1>
            <Chip tone="blue">Dikelola adakamar</Chip>
          </div>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {pv.kind === "laundry" ? "Laundry" : "Cleaning service"} · {[pv.districtName, pv.cityName].filter(Boolean).join(", ")}
          </p>
          {pv.rating != null ? (
            <p className="mt-1 flex items-center gap-2 text-sm text-[var(--dim)]">
              <Stars value={pv.rating} /> <span className="font-bold text-[var(--text)]">{pv.rating}</span> dari {pv.reviewCount} ulasan
            </p>
          ) : (
            <p className="mt-1 text-sm text-[var(--dim)]">Belum ada ulasan</p>
          )}
          {pv.hours && <p className="mt-1 text-sm text-[var(--text)]">Jam operasional: {pv.hours}</p>}
          {pv.serviceArea && <p className="text-sm text-[var(--text)]">Wilayah layanan: {pv.serviceArea}</p>}
        </div>
        {pv.description && (
          <section>
            <h2 className="mb-1 text-base font-extrabold text-[var(--text)]">Tentang layanan</h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text)]">{pv.description}</p>
          </section>
        )}
        <section>
          <h2 className="mb-2 text-base font-extrabold text-[var(--text)]">Layanan & harga</h2>
          {pv.services.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Tim adakamar belum menambahkan daftar layanan. Hubungi lewat WhatsApp untuk bertanya.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
              {pv.services.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 p-3">
                  <div>
                    <p className="text-sm font-bold text-[var(--text)]">{s.name}</p>
                    <p className="text-sm font-extrabold text-[var(--accent)]">
                      {rp(s.price)}
                      {s.unit ? <span className="text-xs font-semibold text-[var(--dim)]"> /{s.unit}</span> : null}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!token) return go({ name: "auth", mode: "login" });
                      setOrderService(s);
                    }}
                    className="min-h-10 shrink-0 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)]"
                  >
                    Pesan
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-[var(--dim)]">
            Pesanan online dicatat sistem dan dikerjakan oleh tim adakamar — tidak ada mitra pihak
            ketiga. Kesepakatan pembayaran mengikuti ketentuan layanan yang berlaku.
          </p>
        </section>
        {pv.reviews.length > 0 && (
          <section>
            <h2 className="mb-2 text-base font-extrabold text-[var(--text)]">Ulasan pelanggan</h2>
            <ul className="space-y-3">
              {pv.reviews.map((r) => (
                <li key={r.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
                  <p className="flex items-center justify-between text-sm font-bold text-[var(--text)]">
                    {r.userName}
                    <Stars value={r.rating} />
                  </p>
                  {r.comment && <p className="mt-1 text-sm text-[var(--text)]">{r.comment}</p>}
                  <p className="mt-1 text-xs text-[var(--dim)]">{tanggal(r.createdAt)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="flex gap-2">
          {pv.whatsapp && (
            <button type="button" onClick={openWa} className="min-h-12 flex-1 rounded-xl bg-[var(--wa)] text-sm font-bold text-white">
              WhatsApp Layanan
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!token) return go({ name: "auth", mode: "login" });
              chatMut.mutate();
            }}
            disabled={chatMut.isPending}
            className="min-h-12 flex-1 rounded-xl bg-[var(--accent)] text-sm font-bold text-[var(--accent-ink)]"
          >
            Chat Tim adakamar
          </button>
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="min-h-12 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold text-[var(--danger)] ring-1 ring-[var(--border)]"
          >
            Laporkan
          </button>
        </div>
        {chatMut.error && <p className="text-xs font-semibold text-[var(--danger)]">{chatMut.error.message}</p>}
        <p className="text-xs text-[var(--dim)]">Pemesanan lewat WhatsApp tetap tersedia di samping pemesanan online.</p>
      </div>
      {orderService && (
        <OrderServiceSheet providerId={id} providerName={pv.name} service={orderService} onClose={() => setOrderService(null)} />
      )}
      {reportOpen && <ReportSheet targetType="jasa" targetId={id} onClose={() => setReportOpen(false)} />}
    </div>
  );
}

function OrderServiceSheet({
  providerId,
  providerName,
  service,
  onClose,
}: {
  providerId: number;
  providerName: string;
  service: { id: number; name: string; price: number; unit: string };
  onClose: () => void;
}) {
  const { token, go } = useApp();
  const queryClient = useQueryClient();
  const [qty, setQty] = useState(1);
  const [date, setDate] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const mut = useMutation({
    mutationFn: async () =>
      await api.createServiceOrder({
        sessionToken: token!,
        providerId,
        serviceId: service.id,
        qty,
        scheduleDate: date,
        address,
        note,
      }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["my-service-orders"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal membuat pesanan."),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (qty < 1) {
      setError("Jumlah minimal 1.");
      return;
    }
    mut.mutate();
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" role="dialog" aria-label="Pesan jasa">
      <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--surface)] p-5 pb-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[var(--text)]">Pesan {service.name}</h3>
          <button type="button" onClick={onClose} aria-label="Tutup pesanan" className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-2)] text-lg">×</button>
        </div>
        <p className="mb-3 text-sm text-[var(--dim)]">{providerName}</p>
        {done ? (
          <div>
            <p className="text-sm text-[var(--text)]">Pesanan terkirim dan menunggu konfirmasi tim adakamar. Pantau statusnya di Pesanan Saya.</p>
            <div className="mt-4 space-y-2">
              <PrimaryButton onClick={() => go({ name: "myOrders" })}>Lihat Pesanan Saya</PrimaryButton>
              <GhostButton onClick={onClose}>Tutup</GhostButton>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label htmlFor="order-qty" className={labelCls}>Jumlah {service.unit ? `(${service.unit})` : ""}</label>
              <input id="order-qty" {...FIELDS.createServiceOrder.qty} value={qty} onChange={(e) => setQty(Number(e.target.value))} className={inputCls} />
              <p className="mt-1 text-sm font-bold text-[var(--text)]">Perkiraan total: {rp(service.price * (qty || 0))}</p>
            </div>
            <div>
              <label htmlFor="order-date" className={labelCls}>Tanggal penjemputan / pengerjaan</label>
              <input id="order-date" {...FIELDS.createServiceOrder.scheduleDate} type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="order-address" className={labelCls}>Alamat penjemputan / pengerjaan</label>
              <textarea id="order-address" {...FIELDS.createServiceOrder.address} value={address} onChange={(e) => setAddress(e.target.value)} rows={2} className={inputCls} />
            </div>
            <div>
              <label htmlFor="order-note" className={labelCls}>Catatan</label>
              <textarea id="order-note" {...FIELDS.createServiceOrder.note} value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputCls} />
            </div>
            <FieldError msg={error} />
            <PrimaryButton type="submit" disabled={mut.isPending}>
              {mut.isPending ? "Mengirim…" : "Buat pesanan"}
            </PrimaryButton>
          </form>
        )}
      </div>
    </div>
  );
}
