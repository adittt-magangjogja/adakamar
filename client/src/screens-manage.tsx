import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { STATUS_LABEL, rp, tanggal, tanggalWaktu, useApp } from "./lib";
import {
Chip,
EmptyState,
FieldError,
PrimaryButton,
PromoBadges,
SectionTitle,
inputCls,
labelCls,
} from "./ui";

const FIELDS = actionFields<typeof Actions>();

type MyProperty = ApiResponse<typeof api, "myProperties">["own"][number];

// ------------------------------------------------------------ dashboard pemilik

export function OwnerDashboardScreen() {
  const { token, me, go } = useApp();
  const queryClient = useQueryClient();
  const data = useQuery({
    queryKey: ["my-properties", token],
    queryFn: () => api.myProperties({ sessionToken: token! }),
    enabled: token != null,
  });
  const respondMut = useMutation({
    mutationFn: async (args: { bookingId: number; accept: boolean }) =>
      await api.respondBooking({ sessionToken: token!, ...args }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-properties"] }),
  });
  const statusMut = useMutation({
    mutationFn: async (args: { id: number; status: "aktif" | "penuh" | "nonaktif" | "menunggu" }) =>
      await api.setPropertyStatus({ sessionToken: token!, ...args }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-properties"] }),
  });

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Dashboard pemilik tersedia setelah masuk." />
      </div>
    );
  }
  const own = data.data?.own ?? [];
  const totalViews = own.reduce((s, p) => s + p.views, 0);
  const totalLeads = data.data?.leads.length ?? 0;
  const pendingBookings = (data.data?.incomingBookings ?? []).filter((b) => b.status === "menunggu");

  function propertyRow(p: MyProperty) {
    return (
      <li key={p.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
        <div className="flex gap-3">
          <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-2)]">
            {p.photoUrl && <img src={p.photoUrl} alt={p.title} className="h-full w-full object-cover" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-1 text-sm font-bold text-[var(--text)]">{p.title}</p>
            <p className="text-xs text-[var(--dim)]">
              {p.cityName ?? "—"} · {p.monthlyPrice != null ? `${rp(p.monthlyPrice)}/bln` : "Harga lain"} · {p.availableRooms}/{p.totalRooms} kamar
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              <Chip tone={p.status === "aktif" ? "green" : p.status === "menunggu" ? "orange" : p.status === "ditolak" ? "red" : "default"}>
                {STATUS_LABEL[p.status] ?? p.status}
              </Chip>
              <PromoBadges promotions={p.promotions} tier={p.tier} />
            </div>
            <p className="mt-1 text-[11px] text-[var(--dim)]">Dilihat {p.views}× · {p.leads} leads</p>
            {p.status === "ditolak" && p.moderationNote && (
              <p className="mt-1 text-xs font-semibold text-[var(--danger)]">Alasan ditolak: {p.moderationNote}</p>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => go({ name: "postProperty", editId: p.id })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
            Ubah
          </button>
          <button type="button" onClick={() => go({ name: "property", id: p.id })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
            Lihat
          </button>
          <button type="button" onClick={() => go({ name: "buyPromo", targetType: "kos", targetId: p.id, targetLabel: p.title })} className="min-h-9 rounded-lg bg-[#ff7a1a] px-3 text-xs font-bold text-white">
            Promosikan
          </button>
          {p.tier === "pro" && (
            <RecordFilledButton propertyId={p.id} title={p.title} />
          )}
          {p.status === "aktif" && (
            <button type="button" onClick={() => statusMut.mutate({ id: p.id, status: "penuh" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
              Tandai penuh
            </button>
          )}
          {p.status === "penuh" && (
            <button type="button" onClick={() => statusMut.mutate({ id: p.id, status: "aktif" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
              Ada kamar kosong
            </button>
          )}
          {(p.status === "ditolak" || p.status === "nonaktif") && (
            <button type="button" onClick={() => statusMut.mutate({ id: p.id, status: "menunggu" })} className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)]">
              Ajukan ulang
            </button>
          )}
          {p.status !== "nonaktif" && (
            <button type="button" onClick={() => statusMut.mutate({ id: p.id, status: "nonaktif" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]">
              Nonaktifkan
            </button>
          )}
        </div>
      </li>
    );
  }

  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">Dashboard pemilik</h1>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-[var(--surface)] p-3 text-center ring-1 ring-[var(--border)]">
          <p className="text-xl font-extrabold text-[var(--accent)]">{own.length}</p>
          <p className="text-[11px] font-bold text-[var(--dim)]">Properti</p>
        </div>
        <div className="rounded-2xl bg-[var(--surface)] p-3 text-center ring-1 ring-[var(--border)]">
          <p className="text-xl font-extrabold text-[var(--accent)]">{totalViews}</p>
          <p className="text-[11px] font-bold text-[var(--dim)]">Kunjungan listing</p>
        </div>
        <div className="rounded-2xl bg-[var(--surface)] p-3 text-center ring-1 ring-[var(--border)]">
          <p className="text-xl font-extrabold text-[var(--accent)]">{totalLeads}</p>
          <p className="text-[11px] font-bold text-[var(--dim)]">Leads tercatat</p>
        </div>
      </div>

      <TierCard />

      <div className="mt-4">
        <PrimaryButton onClick={() => go({ name: "postProperty" })}>+ Pasang kos baru</PrimaryButton>
      </div>

      <section className="mt-6">
        <SectionTitle>Kos saya</SectionTitle>
        {data.isPending && <p className="text-sm text-[var(--dim)]">Memuat…</p>}
        {data.data && own.length === 0 && (
          <EmptyState title="Belum ada kos" body="Pasang listing pertama Anda — gratis untuk tingkat Biasa." />
        )}
        <ul className="space-y-3">{own.map(propertyRow)}</ul>
      </section>

      <section className="mt-6">
        <SectionTitle>Pengajuan sewa masuk{pendingBookings.length > 0 ? ` (${pendingBookings.length} menunggu)` : ""}</SectionTitle>
        {data.data && data.data.incomingBookings.length === 0 && (
          <p className="text-sm text-[var(--dim)]">Belum ada pengajuan masuk.</p>
        )}
        <ul className="space-y-2">
          {data.data?.incomingBookings.map((b) => (
            <li key={b.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
                {b.tenantName} — {b.propertyTitle}
                <Chip tone={b.status === "diterima" ? "green" : b.status === "ditolak" || b.status === "dibatalkan" ? "red" : "orange"}>
                  {STATUS_LABEL[b.status] ?? b.status}
                </Chip>
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">Masuk {b.checkInDate || "—"} · {b.months} bulan · {tanggal(b.createdAt)}</p>
              {b.note && <p className="mt-1 text-xs text-[var(--text)]">{b.note}</p>}
              {b.status === "menunggu" && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => respondMut.mutate({ bookingId: b.id, accept: true })}
                    disabled={respondMut.isPending}
                    className="min-h-9 flex-1 rounded-lg bg-[#137a3f] text-xs font-bold text-white disabled:opacity-50"
                  >
                    Terima (kamar terisi)
                  </button>
                  <button
                    type="button"
                    onClick={() => respondMut.mutate({ bookingId: b.id, accept: false })}
                    disabled={respondMut.isPending}
                    className="min-h-9 flex-1 rounded-lg bg-[var(--surface-2)] text-xs font-bold text-[var(--danger)] disabled:opacity-50"
                  >
                    Tolak
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-[var(--dim)]">
          Menerima pengajuan mengurangi kamar tersedia. Untuk kos Pro, penerimaan otomatis mencatat bagi hasil
          dari sewa bulan pertama.
        </p>
      </section>

      <section className="mt-6">
        <SectionTitle>Leads (klik WhatsApp & chat)</SectionTitle>
        {data.data && data.data.leads.length === 0 && (
          <p className="text-sm text-[var(--dim)]">Belum ada leads. Leads tercatat setiap ada yang menekan tombol WhatsApp atau memulai chat dari listing Anda.</p>
        )}
        <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
          {data.data?.leads.slice(0, 30).map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 p-3">
              <div>
                <p className="text-sm font-bold text-[var(--text)]">{l.targetLabel}</p>
                <p className="text-xs text-[var(--dim)]">{l.clickerName} · via {l.channel === "whatsapp" ? "WhatsApp" : "chat aplikasi"}</p>
              </div>
              <span className="text-[11px] text-[var(--dim)]">{tanggalWaktu(l.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6">
        <SectionTitle>Keuangan — bagi hasil Pro</SectionTitle>
        {data.data && data.data.revenueShares.length === 0 && (
          <p className="text-sm text-[var(--dim)]">
            Belum ada catatan bagi hasil. Bagi hasil tercatat saat kamar kos Pro terisi lewat platform
            (pengajuan diterima atau dicatat manual).
          </p>
        )}
        <ul className="space-y-2">
          {data.data?.revenueShares.map((s) => (
            <li key={s.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
                {s.propertyTitle}
                <Chip tone={s.status === "lunas" ? "green" : s.status === "ditagih" ? "orange" : "default"}>
                  {STATUS_LABEL[s.status] ?? s.status}
                </Chip>
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                Sewa bulan pertama {rp(s.rentAmount)} · bagian platform {s.platformPercent}% = {rp(s.platformAmount)} · {tanggal(s.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function RecordFilledButton({ propertyId, title }: { propertyId: number; title: string }) {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [rent, setRent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () =>
      await api.recordFilledRoom({ sessionToken: token!, propertyId, rentAmount: Number(rent) }),
    onSuccess: () => {
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["my-properties"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal mencatat."),
  });
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-9 rounded-lg bg-[#0a2540] px-3 text-xs font-bold text-white">
        Catat kamar terisi
      </button>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        if (!rent || Number(rent) <= 0) {
          setError("Isi nilai sewa bulan pertama.");
          return;
        }
        mut.mutate();
      }}
      className="flex w-full flex-wrap items-end gap-2 rounded-xl bg-[var(--surface-2)] p-2"
    >
      <div className="min-w-40 flex-1">
        <label htmlFor={`rent-${propertyId}`} className={labelCls}>Sewa bulan pertama {title} (Rp)</label>
        <input id={`rent-${propertyId}`} {...FIELDS.recordFilledRoom.rentAmount} inputMode="numeric" value={rent} onChange={(e) => setRent(e.target.value)} className={inputCls} />
      </div>
      <button type="submit" disabled={mut.isPending} className="min-h-10 rounded-lg bg-[#0a2540] px-3 text-xs font-bold text-white disabled:opacity-50">
        Simpan
      </button>
      <button type="button" onClick={() => setOpen(false)} className="min-h-10 rounded-lg bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)]">
        Batal
      </button>
      <FieldError msg={error} />
    </form>
  );
}

function TierCard() {
  const { token, me, boot } = useApp();
  const queryClient = useQueryClient();
  const [tier, setTier] = useState<"biasa" | "pro">(me?.ownerTier === "pro" ? "pro" : "biasa");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const persen = boot?.settings["bagi_hasil_persen"] ?? 10;
  const mut = useMutation({
    mutationFn: async () => await api.setOwnerTier({ sessionToken: token!, tier }),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["my-properties"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan tingkat."),
  });
  return (
    <section className="mt-4 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
      <h2 className="text-base font-extrabold text-[var(--text)]">Tingkat pemilik saya</h2>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={tier === "biasa"}
          onClick={() => setTier("biasa")}
          className={`rounded-2xl p-3 text-left ring-1 ${tier === "biasa" ? "bg-[#eaf2fe] ring-[#0b5ed7]" : "ring-[var(--border)]"}`}
        >
          <p className="text-sm font-extrabold text-[var(--text)]">Biasa — Gratis</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">Kelola sendiri. Kontak langsung ke WhatsApp & chat Anda. Maks. {boot?.settings["batas_listing_gratis"] ?? 5} listing aktif.</p>
        </button>
        <button
          type="button"
          aria-pressed={tier === "pro"}
          onClick={() => setTier("pro")}
          className={`rounded-2xl p-3 text-left ring-1 ${tier === "pro" ? "bg-[#eaf2fe] ring-[#0b5ed7]" : "ring-[var(--border)]"}`}
        >
          <p className="text-sm font-extrabold text-[var(--text)]">Pro — Bagi hasil</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">Dikelola penuh tim adakamar (admin). Platform mengambil {persen}% dari sewa bulan pertama hanya saat kamar terisi lewat platform.</p>
        </button>
      </div>
      <FieldError msg={error} />
      {saved && <p className="mt-1 text-xs font-bold text-[#137a3f]">Tingkat pemilik tersimpan.</p>}
      <div className="mt-3">
        <PrimaryButton onClick={() => { setError(null); setSaved(false); mut.mutate(); }} disabled={mut.isPending}>
          Simpan tingkat
        </PrimaryButton>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ barang saya

export function SellerScreen() {
  const { token, me, go } = useApp();
  const queryClient = useQueryClient();
  const data = useQuery({
    queryKey: ["my-items", token],
    queryFn: () => api.myItems({ sessionToken: token! }),
    enabled: token != null,
  });
  const statusMut = useMutation({
    mutationFn: async (args: { id: number; status: "terjual" | "nonaktif" | "aktif" | "menunggu" }) =>
      await api.setItemStatus({ sessionToken: token!, ...args }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-items"] }),
  });
  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Barang jualan Anda tampil di sini setelah masuk." />
      </div>
    );
  }
  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="text-xl font-extrabold text-[var(--text)]">Barang saya</h1>
      <div className="mt-3">
        <PrimaryButton onClick={() => go({ name: "postItem" })}>+ Jual barang baru</PrimaryButton>
      </div>
      {data.data && (
        <div className="mt-3 rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
          <p className="text-sm font-bold text-[var(--text)]">
            Kuota posting: {data.data.posting.usedCount} dari {data.data.posting.freeLimit} gratis terpakai
          </p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {data.data.posting.unusedSlots > 0
              ? `${data.data.posting.unusedSlots} slot berbayar tersedia untuk posting berikutnya.`
              : data.data.posting.usedCount >= data.data.posting.freeLimit
                ? `Batas gratis tercapai — posting berikutnya memakai slot tambahan ${rp(data.data.posting.slotPrice)} per barang.`
                : "Lewat batas gratis, posting berikutnya memakai slot tambahan berbayar."}
            {data.data.posting.pendingSlotPayments > 0
              ? ` ${data.data.posting.pendingSlotPayments} pembelian slot menunggu verifikasi Superadmin.`
              : ""}
          </p>
          <button
            type="button"
            onClick={() => go({ name: "buySlot" })}
            className="mt-2 min-h-9 rounded-lg bg-[#ff7a1a] px-3 text-xs font-bold text-white"
          >
            Beli slot posting tambahan — {rp(data.data.posting.slotPrice)}
          </button>
        </div>
      )}
      {data.isPending && <p className="mt-4 text-sm text-[var(--dim)]">Memuat…</p>}
      {data.data && data.data.items.length === 0 && (
        <div className="mt-4">
          <EmptyState title="Belum ada barang" body="Jual kasur, lemari, atau barang kos lain yang sudah tidak terpakai." />
        </div>
      )}
      <ul className="mt-4 space-y-3">
        {data.data?.items.map((it) => (
          <li key={it.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
            <div className="flex gap-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                {it.photoUrl && <img src={it.photoUrl} alt={it.title} className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1 text-sm font-bold text-[var(--text)]">{it.title}</p>
                <p className="text-sm font-extrabold text-[var(--accent)]">{rp(it.price)}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Chip tone={it.status === "aktif" ? "green" : it.status === "menunggu" ? "orange" : it.status === "ditolak" ? "red" : "default"}>
                    {STATUS_LABEL[it.status] ?? it.status}
                  </Chip>
                  {Object.keys(it.promotions).length > 0 && <Chip tone="orange">Boost aktif</Chip>}
                </div>
                <p className="mt-1 text-[11px] text-[var(--dim)]">Dilihat {it.views}× · {it.leads} leads</p>
                {it.status === "ditolak" && it.moderationNote && (
                  <p className="mt-1 text-xs font-semibold text-[var(--danger)]">Alasan ditolak: {it.moderationNote}</p>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => go({ name: "postItem", editId: it.id })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
                Ubah
              </button>
              <button type="button" onClick={() => go({ name: "item", id: it.id })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
                Lihat
              </button>
              <button type="button" onClick={() => go({ name: "buyPromo", targetType: "barang", targetId: it.id, targetLabel: it.title })} className="min-h-9 rounded-lg bg-[#ff7a1a] px-3 text-xs font-bold text-white">
                Boost
              </button>
              {it.status === "aktif" && (
                <button type="button" onClick={() => statusMut.mutate({ id: it.id, status: "terjual" })} className="min-h-9 rounded-lg bg-[#137a3f] px-3 text-xs font-bold text-white">
                  Tandai terjual
                </button>
              )}
              {(it.status === "ditolak" || it.status === "nonaktif") && (
                <button type="button" onClick={() => statusMut.mutate({ id: it.id, status: "menunggu" })} className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)]">
                  Ajukan ulang
                </button>
              )}
              {it.status !== "nonaktif" && it.status !== "terjual" && (
                <button type="button" onClick={() => statusMut.mutate({ id: it.id, status: "nonaktif" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]">
                  Nonaktifkan
                </button>
              )}
              {it.status === "terjual" && (
                <button type="button" onClick={() => statusMut.mutate({ id: it.id, status: "aktif" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
                  Jual lagi
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
