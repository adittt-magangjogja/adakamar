import { useRef, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { fileToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
rp,
useApp,
type ItemCard,
type PropertyCard,
} from "./lib";
import ilustrasiKamar from "./assets/ilustrasi-kamar.webp";

const FIELDS = actionFields<typeof Actions>();

// ------------------------------------------------------------ potongan UI

export function Chip({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "blue" | "orange" | "green" | "red" | "dark";
}) {
  const tones: Record<string, string> = {
    default: "bg-[var(--surface-2)] text-[var(--dim)]",
    blue: "bg-[#0b5ed7] text-white",
    orange: "bg-[#ff7a1a] text-white",
    green: "bg-[#e5f7ec] text-[#137a3f]",
    red: "bg-[#fdecea] text-[#b42318]",
    dark: "bg-[#0a2540] text-white",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function PromoBadges({ promotions, tier }: { promotions: Record<string, string>; tier?: string }) {
  return (
    <>
      {tier === "pro" && <Chip tone="dark">Dikelola adakamar</Chip>}
      {promotions["homepage"] && <Chip tone="orange">Halaman Utama</Chip>}
      {promotions["premium"] && <Chip tone="orange">Premium</Chip>}
      {promotions["highlight"] && <Chip tone="orange">Unggulan</Chip>}
    </>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <img
        src={ilustrasiKamar}
        alt=""
        className="mb-4 w-44 rounded-2xl"
        loading="lazy"
      />
      <p className="text-base font-bold text-[var(--text)]">{title}</p>
      <p className="mt-1 max-w-xs text-sm text-[var(--dim)]">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="text-lg font-extrabold tracking-tight text-[var(--text)]">{children}</h2>
      {action}
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type ?? "button"}
      onClick={onClick}
      disabled={disabled}
      className="min-h-11 w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-bold text-[var(--text)] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--dim)]";
export const labelCls = "mb-1 block text-xs font-bold text-[var(--dim)]";

export function FieldError({ msg }: { msg: string | null }) {
  if (!msg) return null;
  return <p className="mt-1 text-xs font-semibold text-[var(--danger)]">{msg}</p>;
}

// ------------------------------------------------------------ unggah foto

export function PhotoUploader({
  keys,
  urls,
  onChange,
  max,
  label,
}: {
  keys: string[];
  urls: (string | null)[];
  onChange: (keys: string[], urls: (string | null)[]) => void;
  max: number;
  label: string;
}) {
  const { token } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFiles(files: FileList | null) {
    if (!files || !token) return;
    setError(null);
    setBusy(true);
    try {
      const nextKeys = [...keys];
      const nextUrls = [...urls];
      for (const file of Array.from(files)) {
        if (nextKeys.length >= max) break;
        const { dataBase64, mimeType } = await fileToBase64(file);
        const res = await api.uploadImage({
          sessionToken: token,
          dataBase64,
          mimeType,
        });
        nextKeys.push(res.blobKey);
        nextUrls.push(res.url);
      }
      onChange(nextKeys, nextUrls);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengunggah foto.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <span className={labelCls}>
        {label} ({keys.length}/{max})
      </span>
      <div className="flex flex-wrap gap-2">
        {urls.map((u, i) => (
          <div key={keys[i] ?? i} className="relative h-20 w-20 overflow-hidden rounded-xl bg-[var(--surface-2)]">
            {u ? (
              <img src={u} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-[var(--dim)]">Foto</div>
            )}
            <button
              type="button"
              aria-label={`Hapus foto ${i + 1}`}
              onClick={() =>
                onChange(
                  keys.filter((_, j) => j !== i),
                  urls.filter((_, j) => j !== i),
                )
              }
              className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-xs font-bold text-white"
            >
              ×
            </button>
          </div>
        ))}
        {keys.length < max && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-dashed border-[var(--border)] text-xs font-bold text-[var(--dim)] disabled:opacity-50"
          >
            <span className="text-xl leading-none">+</span>
            {busy ? "Mengunggah…" : "Tambah"}
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <FieldError msg={error} />
    </div>
  );
}

// ------------------------------------------------------------ kartu katalog

export function KosCard({ card }: { card: PropertyCard }) {
  const { go, toggleCompare, compareIds, favoriteKeys, token, me } = useApp();
  const favMut = useMutation({
    mutationFn: async () =>
      token
        ? await api.toggleFavorite({ sessionToken: token, targetType: "kos", targetId: card.id })
        : { favorited: false },
  });
  const isFav = favoriteKeys.has(`kos:${card.id}`);
  const inCompare = compareIds.includes(card.id);
  return (
    <article className="overflow-hidden rounded-2xl bg-[var(--surface)] shadow-sm ring-1 ring-[var(--border)]">
      <button
        type="button"
        onClick={() => go({ name: "property", id: card.id })}
        className="block w-full text-left"
        aria-label={`Lihat detail ${card.title}`}
      >
        <div className="relative aspect-[16/10] w-full bg-[var(--surface-2)]">
          {card.photoUrl ? (
            <img src={card.photoUrl} alt={card.title} className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <img src={ilustrasiKamar} alt="" className="h-full w-full object-cover opacity-70" loading="lazy" />
          )}
          <div className="absolute left-2 top-2 flex flex-wrap gap-1">
            <PromoBadges promotions={card.promotions} tier={card.tier} />
          </div>
        </div>
        <div className="p-3">
          <p className="text-base font-extrabold text-[var(--accent)]">
            {card.monthlyPrice != null
              ? `${rp(card.monthlyPrice)}`
              : card.effectiveMonthly != null
                ? `${rp(card.effectiveMonthly)}`
                : "Harga hubungi pemilik"}
            {card.monthlyPrice != null || card.effectiveMonthly != null ? (
              <span className="text-xs font-semibold text-[var(--dim)]"> /bulan{card.priceConverted ? " (konversi)" : ""}</span>
            ) : null}
          </p>
          <h3 className="mt-0.5 line-clamp-1 text-sm font-bold text-[var(--text)]">{card.title}</h3>
          <p className="mt-0.5 line-clamp-1 text-xs text-[var(--dim)]">
            {[card.districtName, card.cityName].filter(Boolean).join(", ") || "Lokasi belum diisi"}
            {card.distanceKm != null ? ` · ${card.distanceKm} km` : ""}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <Chip>{card.genderType === "putra" ? "Putra" : card.genderType === "putri" ? "Putri" : "Campur"}</Chip>
            <Chip>{card.availableRooms} kamar tersedia</Chip>
            {card.ownerVerified && <Chip tone="green">Pemilik terverifikasi</Chip>}
          </div>
        </div>
      </button>
      <div className="flex gap-2 px-3 pb-3">
        <button
          type="button"
          aria-label={isFav ? `Hapus ${card.title} dari favorit` : `Simpan ${card.title} ke favorit`}
          onClick={() => {
            if (!token) {
              go({ name: "auth", mode: "login" });
              return;
            }
            favMut.mutate(undefined, { onSuccess: () => undefined });
            // pembaruan daftar favorit diambil dari query favorit global di App
            setTimeout(() => window.dispatchEvent(new Event("adakamar:fav-changed")), 400);
          }}
          className={`flex min-h-9 flex-1 items-center justify-center rounded-lg text-xs font-bold ${isFav ? "bg-[#fdecea] text-[#b42318]" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
        >
          {isFav ? "♥ Tersimpan" : "♡ Favorit"}
        </button>
        <button
          type="button"
          aria-label={inCompare ? `Keluarkan ${card.title} dari perbandingan` : `Bandingkan ${card.title}`}
          onClick={() => toggleCompare(card.id)}
          disabled={!inCompare && compareIds.length >= 3}
          className={`flex min-h-9 flex-1 items-center justify-center rounded-lg text-xs font-bold disabled:opacity-40 ${inCompare ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
        >
          {inCompare ? "✓ Dibandingkan" : "Bandingkan"}
        </button>
        {me == null && <span className="hidden" />}
      </div>
    </article>
  );
}

export function BarangCard({ item }: { item: ItemCard }) {
  const { go, favoriteKeys, token } = useApp();
  const favMut = useMutation({
    mutationFn: async () =>
      token
        ? await api.toggleFavorite({ sessionToken: token, targetType: "barang", targetId: item.id })
        : { favorited: false },
  });
  const isFav = favoriteKeys.has(`barang:${item.id}`);
  return (
    <article className="overflow-hidden rounded-2xl bg-[var(--surface)] shadow-sm ring-1 ring-[var(--border)]">
      <button
        type="button"
        onClick={() => go({ name: "item", id: item.id })}
        className="block w-full text-left"
        aria-label={`Lihat detail ${item.title}`}
      >
        <div className="relative aspect-square w-full bg-[var(--surface-2)]">
          {item.photoUrl ? (
            <img src={item.photoUrl} alt={item.title} className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <img src={ilustrasiKamar} alt="" className="h-full w-full object-cover opacity-70" loading="lazy" />
          )}
          {item.promoted && (
            <div className="absolute left-2 top-2">
              <Chip tone="orange">Unggulan</Chip>
            </div>
          )}
        </div>
        <div className="p-3">
          <p className="text-base font-extrabold text-[var(--accent)]">{rp(item.price)}</p>
          <h3 className="mt-0.5 line-clamp-2 text-sm font-bold text-[var(--text)]">{item.title}</h3>
          <p className="mt-0.5 line-clamp-1 text-xs text-[var(--dim)]">
            {item.condition === "baru" ? "Baru" : item.condition === "seperti_baru" ? "Seperti baru" : "Bekas"}
            {item.cityName ? ` · ${item.cityName}` : ""}
          </p>
          <p className="mt-0.5 line-clamp-1 text-xs text-[var(--dim)]">{item.shopName || item.sellerName}</p>
        </div>
      </button>
      <div className="px-3 pb-3">
        <button
          type="button"
          aria-label={isFav ? `Hapus ${item.title} dari favorit` : `Simpan ${item.title} ke favorit`}
          onClick={() => {
            if (!token) {
              go({ name: "auth", mode: "login" });
              return;
            }
            favMut.mutate();
            setTimeout(() => window.dispatchEvent(new Event("adakamar:fav-changed")), 400);
          }}
          className={`min-h-9 w-full rounded-lg text-xs font-bold ${isFav ? "bg-[#fdecea] text-[#b42318]" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
        >
          {isFav ? "♥ Tersimpan" : "♡ Favorit"}
        </button>
      </div>
    </article>
  );
}

// ------------------------------------------------------------ laporan

export function ReportSheet({
  targetType,
  targetId,
  onClose,
}: {
  targetType: "kos" | "barang" | "jasa";
  targetId: number;
  onClose: () => void;
}) {
  const { token } = useApp();
  const [reason, setReason] = useState("Informasi tidak sesuai");
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () =>
      await api.createReport({
        sessionToken: token ?? undefined,
        targetType,
        targetId,
        reason,
        note,
      }),
    onSuccess: () => setDone(true),
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal mengirim laporan."),
  });
  const REASONS = [
    "Informasi tidak sesuai",
    "Foto bukan aslinya",
    "Nomor tidak bisa dihubungi",
    "Dugaan penipuan",
    "Konten tidak pantas",
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" role="dialog" aria-label="Laporkan listing">
      <div className="w-full max-w-lg rounded-t-3xl bg-[var(--surface)] p-5 pb-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[var(--text)]">Laporkan listing</h3>
          <button type="button" onClick={onClose} aria-label="Tutup laporan" className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-2)] text-lg">
            ×
          </button>
        </div>
        {done ? (
          <div>
            <p className="text-sm text-[var(--text)]">Terima kasih — laporan Anda sudah masuk ke antrean Admin untuk diperiksa.</p>
            <div className="mt-4">
              <PrimaryButton onClick={onClose}>Selesai</PrimaryButton>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  aria-pressed={reason === r}
                  className={`min-h-9 rounded-full px-3 text-xs font-bold ${reason === r ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
                >
                  {r}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="report-note" className={labelCls}>Keterangan tambahan</label>
              <textarea
                id="report-note"
                {...FIELDS.createReport.note}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                className={inputCls}
                placeholder="Ceritakan singkat masalahnya…"
              />
            </div>
            <FieldError msg={error} />
            <PrimaryButton onClick={() => mut.mutate()} disabled={mut.isPending}>
              {mut.isPending ? "Mengirim…" : "Kirim laporan"}
            </PrimaryButton>
          </div>
        )}
      </div>
    </div>
  );
}

export function Stars({ value }: { value: number }) {
  return (
    <span aria-label={`Rating ${value} dari 5`} className="text-sm text-[#ff7a1a]">
      {"★★★★★".slice(0, Math.round(value))}
      <span className="text-[var(--border)]">{"★★★★★".slice(Math.round(value))}</span>
    </span>
  );
}
