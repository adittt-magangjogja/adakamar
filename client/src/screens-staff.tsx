import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Bar,
BarChart,
CartesianGrid,
ResponsiveContainer,
Tooltip,
XAxis,
YAxis,
} from "recharts";
import { actionFields } from "@hatch/space-sdk/fields";
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { PROPERTY_TYPE_LABEL, STATUS_LABEL, rp, tanggal, tanggalWaktu, useApp } from "./lib";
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

// ------------------------------------------------------------ Shared Staff Components & Types

export type StaffTabKey =
  | "statistik"
  | "moderasi"
  | "verifikasi"
  | "jasa"
  | "konten"
  | "pengguna"
  | "keuangan"
  | "staf"
  | "pengaturan";

function StatCard({ value, label, accent }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="rounded-2xl bg-[var(--surface)] p-3 text-center ring-1 ring-[var(--border)]">
      <p className={`text-lg font-extrabold ${accent ? "text-[#137a3f]" : "text-[var(--accent)]"}`}>{value}</p>
      <p className="text-[11px] font-bold text-[var(--dim)]">{label}</p>
    </div>
  );
}

function OccupancyBar({ occupied, total }: { occupied: number; total: number }) {
  const pct = total > 0 ? Math.min(100, (occupied / total) * 100) : 0;
  return (
    <div
      className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]"
      role="img"
      aria-label={`Tingkat hunian ${pct.toFixed(0)} persen`}
    >
      <div className="h-full rounded-full bg-[#137a3f]" style={{ width: `${pct}%` }} />
    </div>
  );
}

function KosStatsTab() {
  const { token, go } = useApp();
  const stats = useQuery({
    queryKey: ["admin-property-stats", token],
    queryFn: () => api.adminPropertyStats({ sessionToken: token! }),
    enabled: token != null,
  });
  if (stats.isPending) {
    return <p className="text-sm text-[var(--dim)]">Memuat statistik kos…</p>;
  }
  const s = stats.data;
  if (!s) {
    return (
      <EmptyState
        title="Statistik belum tersedia"
        body="Data statistik kos gagal dimuat. Periksa koneksi lalu buka kembali tab ini."
      />
    );
  }
  const st = s.listingsByStatus;
  const statusChips: { status: string; count: number; tone: "green" | "orange" | "red" | "blue" | "default" }[] = [
    { status: "aktif", count: st.aktif, tone: "green" },
    { status: "penuh", count: st.penuh, tone: "blue" },
    { status: "menunggu", count: st.menunggu, tone: "orange" },
    { status: "nonaktif", count: st.nonaktif, tone: "default" },
    { status: "ditolak", count: st.ditolak, tone: "red" },
  ];
  return (
    <div className="space-y-6">
      <section>
        <SectionTitle>Ringkasan kos platform</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          <StatCard value={String(s.listingsTotal)} label="Total listing kos" />
          <StatCard value={String(st.aktif)} label="Listing aktif" />
          <StatCard value={String(s.ownersTotal)} label="Pemilik kos" />
          <StatCard value={String(s.roomsTotal)} label="Total kamar" />
          <StatCard value={String(s.roomsAvailable)} label="Kamar kosong" />
          <StatCard value={String(s.roomsOccupied)} label="Kamar terisi" accent />
        </div>
        <div className="mt-3 rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
          <p className="flex items-baseline justify-between text-sm font-bold text-[var(--text)]">
            Tingkat hunian
            <span className="text-base font-extrabold text-[#137a3f]">
              {s.occupancyPercent.toLocaleString("id-ID")}%
            </span>
          </p>
          <div className="mt-2">
            <OccupancyBar occupied={s.roomsOccupied} total={s.roomsTotal} />
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">
            {s.roomsOccupied} dari {s.roomsTotal} kamar pada listing aktif &amp; penuh sudah terisi ·{" "}
            {s.roomsAvailable} kamar masih kosong · listing dilihat {s.viewsTotal.toLocaleString("id-ID")} kali
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {statusChips.map((c) => (
              <Chip key={c.status} tone={c.tone}>
                {STATUS_LABEL[c.status] ?? c.status}: {c.count}
              </Chip>
            ))}
          </div>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <StatCard value={String(s.bookings.total)} label="Total pengajuan sewa" />
          <StatCard value={String(s.bookings.menunggu)} label="Pengajuan menunggu" />
          <StatCard value={String(s.bookings.diterima)} label="Pengajuan diterima" accent />
        </div>
      </section>

      <section>
        <SectionTitle>Per tingkat pemilik (listing aktif &amp; penuh)</SectionTitle>
        <ul className="space-y-2">
          {s.byTier.map((t) => (
            <li key={t.tier} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="flex items-center justify-between text-sm font-bold text-[var(--text)]">
                Pemilik {t.tier === "pro" ? "Pro" : "Biasa"}
                <span className="text-xs font-bold text-[var(--dim)]">{t.listings} listing</span>
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                {t.roomsTotal} kamar · {t.roomsAvailable} kosong · {t.roomsOccupied} terisi
              </p>
              <div className="mt-2">
                <OccupancyBar occupied={t.roomsOccupied} total={t.roomsTotal} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionTitle>Per kota (listing aktif &amp; penuh)</SectionTitle>
        {s.byCity.length === 0 && (
          <p className="text-sm text-[var(--dim)]">Belum ada listing aktif, jadi belum ada rincian per kota.</p>
        )}
        <ul className="space-y-2">
          {s.byCity.map((c) => (
            <li key={c.cityName} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="flex items-center justify-between text-sm font-bold text-[var(--text)]">
                {c.cityName}
                <span className="text-xs font-bold text-[var(--dim)]">{c.listings} listing</span>
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                {c.roomsTotal} kamar · {c.roomsAvailable} kosong · {c.roomsOccupied} terisi
              </p>
              <div className="mt-2">
                <OccupancyBar occupied={c.roomsOccupied} total={c.roomsTotal} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionTitle>Semua listing kos ({s.properties.length})</SectionTitle>
        {s.properties.length === 0 && (
          <EmptyState
            title="Belum ada listing kos"
            body="Listing kos yang dipasang pemilik akan muncul di sini lengkap dengan rincian kamarnya."
          />
        )}
        <ul className="space-y-2">
          {s.properties.map((p) => (
            <li key={p.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <div className="flex gap-3">
                <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                  {p.photoUrl && <img src={p.photoUrl} alt={p.title} className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => go({ name: "property", id: p.id })}
                    className="line-clamp-1 text-left text-sm font-bold text-[var(--text)]"
                  >
                    {p.title}
                  </button>
                  <p className="text-xs text-[var(--dim)]">
                    {p.ownerName} · {PROPERTY_TYPE_LABEL[p.propertyType] ?? p.propertyType} ·{" "}
                    {[p.districtName, p.cityName].filter(Boolean).join(", ") || "Lokasi belum diatur"} ·{" "}
                    {p.monthlyPrice != null ? `${rp(p.monthlyPrice)}/bln` : "Harga belum diatur"}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Chip
                      tone={
                        p.status === "aktif"
                          ? "green"
                          : p.status === "menunggu"
                            ? "orange"
                            : p.status === "ditolak"
                              ? "red"
                              : p.status === "penuh"
                                ? "blue"
                                : "default"
                      }
                    >
                      {STATUS_LABEL[p.status] ?? p.status}
                    </Chip>
                    <Chip tone={p.tier === "pro" ? "dark" : "default"}>
                      {p.tier === "pro" ? "Pro" : "Biasa"}
                    </Chip>
                    {p.bookingsPending > 0 && <Chip tone="orange">{p.bookingsPending} pengajuan menunggu</Chip>}
                  </div>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[var(--surface-2)] p-2">
                  <p className="text-sm font-extrabold text-[var(--text)]">{p.totalRooms}</p>
                  <p className="text-[11px] font-bold text-[var(--dim)]">Total kamar</p>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)] p-2">
                  <p className="text-sm font-extrabold text-[var(--text)]">{p.availableRooms}</p>
                  <p className="text-[11px] font-bold text-[var(--dim)]">Kosong</p>
                </div>
                <div className="rounded-xl bg-[var(--surface-2)] p-2">
                  <p className="text-sm font-extrabold text-[#137a3f]">{p.occupiedRooms}</p>
                  <p className="text-[11px] font-bold text-[var(--dim)]">Terisi</p>
                </div>
              </div>
              <div className="mt-2">
                <OccupancyBar occupied={p.occupiedRooms} total={p.totalRooms} />
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--dim)]">
                Dilihat {p.views.toLocaleString("id-ID")} kali · dipasang {tanggal(p.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ModerationTab() {
  const { token, go } = useApp();
  const queryClient = useQueryClient();
  const queue = useQuery({
    queryKey: ["moderation-queue", token],
    queryFn: () => api.moderationQueue({ sessionToken: token! }),
    enabled: token != null,
  });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const propMut = useMutation({
    mutationFn: async (args: { id: number; approve: boolean }) =>
      await api.moderateProperty({ sessionToken: token!, id: args.id, approve: args.approve, note: notes[`p${args.id}`] ?? "" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["moderation-queue"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-property-stats"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal memproses."),
  });
  const itemMut = useMutation({
    mutationFn: async (args: { id: number; approve: boolean }) =>
      await api.moderateItem({ sessionToken: token!, id: args.id, approve: args.approve, note: notes[`i${args.id}`] ?? "" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["moderation-queue"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-property-stats"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal memproses."),
  });
  return (
    <div className="space-y-6">
      <FieldError msg={error} />
      <section>
        <SectionTitle>Kos menunggu moderasi</SectionTitle>
        {queue.data && queue.data.properties.length === 0 && <p className="text-sm text-[var(--dim)]">Antrean kosong.</p>}
        <ul className="space-y-3">
          {queue.data?.properties.map((p) => (
            <li key={p.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <div className="flex gap-3">
                <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                  {p.photoUrl && <img src={p.photoUrl} alt={p.title} className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => go({ name: "property", id: p.id })} className="line-clamp-1 text-left text-sm font-bold text-[var(--text)]">
                    {p.title}
                  </button>
                  <p className="text-xs text-[var(--dim)]">{p.ownerName} · {p.cityName ?? "—"} · {p.monthlyPrice != null ? rp(p.monthlyPrice) : "—"} · tingkat {p.tier}</p>
                </div>
              </div>
              <label htmlFor={`note-p${p.id}`} className={labelCls}>Alasan penolakan (wajib bila menolak)</label>
              <input id={`note-p${p.id}`} {...FIELDS.moderateProperty.note} value={notes[`p${p.id}`] ?? ""} onChange={(e) => setNotes({ ...notes, [`p${p.id}`]: e.target.value })} className={inputCls} placeholder="cth. Foto bukan foto properti" />
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => propMut.mutate({ id: p.id, approve: true })} className="min-h-10 flex-1 rounded-xl bg-[#137a3f] text-sm font-bold text-white">Setujui</button>
                <button type="button" onClick={() => propMut.mutate({ id: p.id, approve: false })} className="min-h-10 flex-1 rounded-xl bg-[var(--surface-2)] text-sm font-bold text-[var(--danger)]">Tolak</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <SectionTitle>Barang menunggu moderasi</SectionTitle>
        {queue.data && queue.data.items.length === 0 && <p className="text-sm text-[var(--dim)]">Antrean kosong.</p>}
        <ul className="space-y-3">
          {queue.data?.items.map((it) => (
            <li key={it.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <div className="flex gap-3">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                  {it.photoUrl && <img src={it.photoUrl} alt={it.title} className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => go({ name: "item", id: it.id })} className="line-clamp-1 text-left text-sm font-bold text-[var(--text)]">
                    {it.title}
                  </button>
                  <p className="text-xs text-[var(--dim)]">{it.sellerName} · {rp(it.price)}</p>
                </div>
              </div>
              <label htmlFor={`note-i${it.id}`} className={labelCls}>Alasan penolakan (wajib bila menolak)</label>
              <input id={`note-i${it.id}`} {...FIELDS.moderateItem.note} value={notes[`i${it.id}`] ?? ""} onChange={(e) => setNotes({ ...notes, [`i${it.id}`]: e.target.value })} className={inputCls} />
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => itemMut.mutate({ id: it.id, approve: true })} className="min-h-10 flex-1 rounded-xl bg-[#137a3f] text-sm font-bold text-white">Setujui</button>
                <button type="button" onClick={() => itemMut.mutate({ id: it.id, approve: false })} className="min-h-10 flex-1 rounded-xl bg-[var(--surface-2)] text-sm font-bold text-[var(--danger)]">Tolak</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ReportsTab() {
  const { token, go } = useApp();
  const queryClient = useQueryClient();
  const reports = useQuery({
    queryKey: ["admin-reports", token],
    queryFn: () => api.listReportsAdmin({ sessionToken: token! }),
    enabled: token != null,
  });
  const mut = useMutation({
    mutationFn: async (args: { id: number; status: "ditutup" | "perlu_perbaikan" | "ditindak" }) =>
      await api.resolveReport({ sessionToken: token!, ...args }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-reports"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-property-stats"] });
    },
  });
  return (
    <div>
      {reports.data && reports.data.reports.length === 0 && <p className="text-sm text-[var(--dim)]">Belum ada laporan.</p>}
      <ul className="space-y-2">
        {reports.data?.reports.map((r) => (
          <li key={r.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
            <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
              <button
                type="button"
                className="text-left"
                onClick={() =>
                  go(
                    r.targetType === "kos"
                      ? { name: "property", id: r.targetId }
                      : r.targetType === "barang"
                        ? { name: "item", id: r.targetId }
                        : { name: "provider", id: r.targetId },
                  )
                }
              >
                {r.targetLabel}
              </button>
              <Chip tone={r.status === "baru" ? "orange" : r.status === "ditindak" ? "red" : "default"}>
                {STATUS_LABEL[r.status] ?? r.status}
              </Chip>
            </p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {r.reason} · oleh {r.reporterName} · {tanggalWaktu(r.createdAt)}
            </p>
            {r.note && <p className="mt-1 text-xs text-[var(--text)]">{r.note}</p>}
            {r.status === "baru" && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => mut.mutate({ id: r.id, status: "ditutup" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">Tutup (tidak terbukti)</button>
                <button type="button" onClick={() => mut.mutate({ id: r.id, status: "perlu_perbaikan" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">Perlu perbaikan</button>
                <button type="button" onClick={() => mut.mutate({ id: r.id, status: "ditindak" })} className="min-h-9 rounded-lg bg-[var(--danger)] px-3 text-xs font-bold text-white">Tindak (nonaktifkan)</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ModerationReportsTab({
  activeSubTab = "listing",
  onSubTabChange,
  pendingListingsCount,
  pendingReportsCount,
}: {
  activeSubTab?: "listing" | "laporan";
  onSubTabChange?: (sub: "listing" | "laporan") => void;
  pendingListingsCount?: number;
  pendingReportsCount?: number;
}) {
  const [subTab, setSubTab] = useState<"listing" | "laporan">(activeSubTab);

  useEffect(() => {
    setSubTab(activeSubTab);
  }, [activeSubTab]);

  const handleSelect = (next: "listing" | "laporan") => {
    setSubTab(next);
    onSubTabChange?.(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-2" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "listing"}
          onClick={() => handleSelect("listing")}
          className={`min-h-9 rounded-xl px-4 text-xs font-bold transition-colors ${
            subTab === "listing"
              ? "bg-[#0b5ed7] text-white"
              : "bg-[var(--surface-2)] text-[var(--dim)] hover:text-[var(--text)]"
          }`}
        >
          Moderasi Listing (Kos &amp; Barang)
          {pendingListingsCount != null && pendingListingsCount > 0 ? ` (${pendingListingsCount})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "laporan"}
          onClick={() => handleSelect("laporan")}
          className={`min-h-9 rounded-xl px-4 text-xs font-bold transition-colors ${
            subTab === "laporan"
              ? "bg-[#0b5ed7] text-white"
              : "bg-[var(--surface-2)] text-[var(--dim)] hover:text-[var(--text)]"
          }`}
        >
          Laporan Pengaduan
          {pendingReportsCount != null && pendingReportsCount > 0 ? ` (${pendingReportsCount})` : ""}
        </button>
      </div>
      <div>
        {subTab === "listing" && <ModerationTab />}
        {subTab === "laporan" && <ReportsTab />}
      </div>
    </div>
  );
}

function VerificationsTab() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const verifs = useQuery({
    queryKey: ["admin-verifications", token],
    queryFn: () => api.listVerifications({ sessionToken: token! }),
    enabled: token != null,
  });
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async (args: { id: number; approve: boolean }) =>
      await api.resolveVerification({ sessionToken: token!, id: args.id, approve: args.approve, note: notes[args.id] ?? "" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-verifications"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal memproses."),
  });
  return (
    <div>
      <FieldError msg={error} />
      {verifs.data && verifs.data.verifications.length === 0 && <p className="text-sm text-[var(--dim)]">Belum ada pengajuan verifikasi.</p>}
      <ul className="space-y-3">
        {verifs.data?.verifications.map((v) => (
          <li key={v.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
            <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
              {v.userName}
              <Chip tone={v.status === "menunggu" ? "orange" : v.status === "terverifikasi" ? "green" : "red"}>
                {STATUS_LABEL[v.status] ?? v.status}
              </Chip>
            </p>
            <p className="text-xs text-[var(--dim)]">{v.userEmail} · {v.docType} · {tanggal(v.createdAt)}</p>
            <div className="mt-2 flex gap-2">
              {v.docUrl && (
                <a href={v.docUrl} target="_blank" rel="noreferrer" className="block h-24 w-32 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                  <img src={v.docUrl} alt={`Dokumen ${v.docType} ${v.userName}`} className="h-full w-full object-cover" />
                </a>
              )}
              {v.selfieUrl && (
                <a href={v.selfieUrl} target="_blank" rel="noreferrer" className="block h-24 w-32 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                  <img src={v.selfieUrl} alt={`Selfie ${v.userName}`} className="h-full w-full object-cover" />
                </a>
              )}
            </div>
            {v.status === "menunggu" && (
              <>
                <label htmlFor={`vnote-${v.id}`} className={labelCls}>Alasan penolakan (wajib bila menolak)</label>
                <input id={`vnote-${v.id}`} {...FIELDS.resolveVerification.note} value={notes[v.id] ?? ""} onChange={(e) => setNotes({ ...notes, [v.id]: e.target.value })} className={inputCls} />
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => mut.mutate({ id: v.id, approve: true })} className="min-h-10 flex-1 rounded-xl bg-[#137a3f] text-sm font-bold text-white">Setujui</button>
                  <button type="button" onClick={() => mut.mutate({ id: v.id, approve: false })} className="min-h-10 flex-1 rounded-xl bg-[var(--surface-2)] text-sm font-bold text-[var(--danger)]">Tolak</button>
                </div>
              </>
            )}
            {v.note && <p className="mt-1 text-xs text-[var(--dim)]">Catatan: {v.note}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProviderInlineForm({
  provider,
  onClose,
}: {
  provider?: {
    id: number;
    name: string;
    kind: "laundry" | "cleaning";
    description: string;
    cityId: number | null;
    districtId: number | null;
    serviceArea: string;
    hours: string;
    whatsapp: string;
    photoKeys: string[];
    photoUrls: (string | null)[];
  } | null;
  onClose: () => void;
}) {
  const { token, boot } = useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState(provider?.name ?? "");
  const [kind, setKind] = useState<"laundry" | "cleaning">(provider?.kind ?? "laundry");
  const [description, setDescription] = useState(provider?.description ?? "");
  const [cityId, setCityId] = useState(provider?.cityId != null ? String(provider.cityId) : "");
  const [districtId, setDistrictId] = useState(provider?.districtId != null ? String(provider.districtId) : "");
  const [serviceArea, setServiceArea] = useState(provider?.serviceArea ?? "");
  const [hours, setHours] = useState(provider?.hours ?? "");
  const [whatsapp, setWhatsapp] = useState(provider?.whatsapp ?? "");
  const [photoKeys, setPhotoKeys] = useState<string[]>(provider?.photoKeys ?? []);
  const [photoUrls, setPhotoUrls] = useState<(string | null)[]>(provider?.photoUrls ?? []);
  const [error, setError] = useState<string | null>(null);

  const districts = boot?.cities.find((c) => c.id === Number(cityId))?.districts ?? [];

  const mut = useMutation({
    mutationFn: async () =>
      await api.saveProvider({
        sessionToken: token!,
        providerId: provider?.id,
        provider: {
          name: name.trim(),
          kind,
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
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
      onClose();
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

  return (
    <form onSubmit={submit} className="mb-6 space-y-4 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
      <div className="flex items-center justify-between">
        <SectionTitle>{provider ? "Ubah profil jasa platform" : "Buat profil jasa baru"}</SectionTitle>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-bold text-[var(--dim)] hover:text-[var(--text)]"
        >
          Batal
        </button>
      </div>
      <div>
        <label htmlFor="pv-name" className={labelCls}>Nama layanan</label>
        <input
          id="pv-name"
          {...FIELDS.saveProvider.provider.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="cth. Laundry adakamar Depok"
          className={inputCls}
        />
      </div>
      <div>
        <span className={labelCls}>Jenis jasa</span>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { k: "laundry" as const, l: "Laundry" },
              { k: "cleaning" as const, l: "Cleaning Service" },
            ] as const
          ).map((o) => (
            <button
              key={o.k}
              type="button"
              aria-pressed={kind === o.k}
              onClick={() => setKind(o.k)}
              className={`min-h-11 rounded-xl text-sm font-bold ${
                kind === o.k
                  ? "bg-[#0b5ed7] text-white"
                  : "bg-[var(--surface-2)] text-[var(--text)]"
              }`}
            >
              {o.l}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="pv-desc" className={labelCls}>Deskripsi layanan</label>
        <textarea
          id="pv-desc"
          {...FIELDS.saveProvider.provider.description}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          className={inputCls}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pv-city" className={labelCls}>Kota</label>
          <select
            id="pv-city"
            value={cityId}
            onChange={(e) => {
              setCityId(e.target.value);
              setDistrictId("");
            }}
            className={inputCls}
          >
            <option value="">Pilih kota</option>
            {boot?.cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="pv-district" className={labelCls}>Kecamatan</label>
          <select
            id="pv-district"
            value={districtId}
            onChange={(e) => setDistrictId(e.target.value)}
            className={inputCls}
          >
            <option value="">Pilih kecamatan</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="pv-area" className={labelCls}>Wilayah jangkauan</label>
        <input
          id="pv-area"
          {...FIELDS.saveProvider.provider.serviceArea}
          value={serviceArea}
          onChange={(e) => setServiceArea(e.target.value)}
          placeholder="cth. Depok, Mlati, dan sekitar kampus"
          className={inputCls}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pv-hours" className={labelCls}>Jam operasional</label>
          <input
            id="pv-hours"
            {...FIELDS.saveProvider.provider.hours}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            placeholder="cth. 07.00–21.00 setiap hari"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="pv-wa" className={labelCls}>Nomor WhatsApp</label>
          <input
            id="pv-wa"
            {...FIELDS.saveProvider.provider.whatsapp}
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            inputMode="tel"
            placeholder="08xxxxxxxxxx"
            className={inputCls}
          />
        </div>
      </div>
      <PhotoUploader
        label="Foto hasil kerja / profil layanan"
        max={10}
        keys={photoKeys}
        urls={photoUrls}
        onChange={(k, u) => {
          setPhotoKeys(k);
          setPhotoUrls(u);
        }}
      />
      <FieldError msg={error} />
      <div className="flex gap-2">
        <PrimaryButton type="submit" disabled={mut.isPending}>
          {mut.isPending ? "Menyimpan…" : provider ? "Simpan Perubahan" : "Simpan Profil Jasa"}
        </PrimaryButton>
        <GhostButton onClick={onClose}>
          Batal
        </GhostButton>
      </div>
    </form>
  );
}

function JasaTab() {
  const { token, go } = useApp();
  const queryClient = useQueryClient();
  const [providerForm, setProviderForm] = useState<{ mode: "create" } | { mode: "edit"; provider: any } | null>(null);
  const panel = useQuery({
    queryKey: ["admin-service-panel", token],
    queryFn: () => api.adminServicePanel({ sessionToken: token! }),
    enabled: token != null,
  });
  const orderMut = useMutation({
    mutationFn: async (args: { orderId: number; status: "dikonfirmasi" | "dikerjakan" | "selesai" | "dibatalkan" }) =>
      await api.updateServiceOrderStatus({ sessionToken: token!, ...args }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["admin-service-panel"] }),
  });
  const toggleMut = useMutation({
    mutationFn: async (args: { id: number; active: boolean }) =>
      await api.setListingActiveByAdmin({ sessionToken: token!, targetType: "jasa", targetId: args.id, active: args.active }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-service-panel"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
  });
  if (panel.isPending) return <p className="text-sm text-[var(--dim)]">Memuat data jasa…</p>;
  const d = panel.data;
  if (!d) return <EmptyState title="Data jasa belum tersedia" body="Panel jasa gagal dimuat. Buka kembali tab ini." />;
  const pendingOrders = d.orders.filter((o) => o.status === "menunggu").length;
  return (
    <div className="space-y-6">
      <section>
        <div className="grid grid-cols-3 gap-2">
          <StatCard value={String(d.providers.length)} label="Profil jasa platform" />
          <StatCard value={String(d.orders.length)} label="Pesanan jasa" />
          <StatCard value={rp(d.totalRevenue)} label="Pendapatan jasa (selesai)" accent />
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">
          Laundry &amp; cleaning dikelola langsung oleh Admin/Superadmin — tidak ada mitra jasa. Seluruh
          nilai pesanan yang selesai adalah pendapatan platform (tanpa potongan komisi).
          {pendingOrders > 0 ? ` Ada ${pendingOrders} pesanan menunggu konfirmasi.` : ""}
        </p>
        <div className="mt-3">
          {providerForm == null && (
            <PrimaryButton onClick={() => setProviderForm({ mode: "create" })}>+ Buat profil jasa baru</PrimaryButton>
          )}
        </div>
      </section>

      {providerForm && (
        <ProviderInlineForm
          provider={providerForm.mode === "edit" ? providerForm.provider : null}
          onClose={() => setProviderForm(null)}
        />
      )}

      <section>
        <SectionTitle>Profil jasa platform</SectionTitle>
        {d.providers.length === 0 && (
          <EmptyState title="Belum ada profil jasa" body="Buat profil laundry atau cleaning pertama yang dikelola tim adakamar lewat tombol di atas." />
        )}
        <ul className="space-y-3">
          {d.providers.map((pv) => (
            <li key={pv.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <div className="flex gap-3">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                  {pv.photoUrls[0] && <img src={pv.photoUrls[0]} alt={pv.name} className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-sm font-bold text-[var(--text)]">{pv.name}</p>
                  <p className="text-xs text-[var(--dim)]">
                    {pv.kind === "laundry" ? "Laundry" : "Cleaning service"} · {pv.serviceArea || "Wilayah belum diisi"}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Chip tone={pv.status === "aktif" ? "green" : "default"}>{pv.status}</Chip>
                    <Chip>{pv.services.length} layanan</Chip>
                    {pv.rating != null && <Chip tone="blue">Rating {pv.rating} ({pv.reviewCount})</Chip>}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => go({ name: "provider", id: pv.id })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
                  Lihat publik
                </button>
                <button
                  type="button"
                  onClick={() => setProviderForm({ mode: "edit", provider: pv })}
                  className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]"
                >
                  Ubah profil
                </button>
                <button
                  type="button"
                  onClick={() => toggleMut.mutate({ id: pv.id, active: pv.status !== "aktif" })}
                  className={`min-h-9 rounded-lg px-3 text-xs font-bold ${pv.status === "aktif" ? "bg-[var(--surface-2)] text-[var(--danger)]" : "bg-[#137a3f] text-white"}`}
                >
                  {pv.status === "aktif" ? "Nonaktifkan" : "Aktifkan"}
                </button>
              </div>
              <ProviderServicesManager providerId={pv.id} kind={pv.kind} services={pv.services} />
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionTitle>Pesanan jasa masuk</SectionTitle>
        {d.orders.length === 0 && (
          <p className="text-sm text-[var(--dim)]">Belum ada pesanan jasa. Pesanan dari pelanggan akan muncul di sini untuk dikonfirmasi dan dikerjakan tim.</p>
        )}
        <ul className="space-y-2">
          {d.orders.map((o) => (
            <li key={o.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
                {o.serviceName} — {o.customerName}
                <Chip tone={o.status === "selesai" ? "green" : o.status === "dibatalkan" ? "red" : "orange"}>
                  {STATUS_LABEL[o.status] ?? o.status}
                </Chip>
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                {o.providerName} · {o.qty} × · total {rp(o.total)} · jadwal {o.scheduleDate || "—"} · {tanggalWaktu(o.createdAt)}
              </p>
              {o.address && <p className="mt-0.5 text-xs text-[var(--text)]">Alamat: {o.address}</p>}
              {o.note && <p className="mt-0.5 text-xs text-[var(--text)]">Catatan: {o.note}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {o.status === "menunggu" && (
                  <>
                    <button type="button" onClick={() => orderMut.mutate({ orderId: o.id, status: "dikonfirmasi" })} className="min-h-9 rounded-lg bg-[#137a3f] px-3 text-xs font-bold text-white">Konfirmasi</button>
                    <button type="button" onClick={() => orderMut.mutate({ orderId: o.id, status: "dibatalkan" })} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]">Tolak</button>
                  </>
                )}
                {o.status === "dikonfirmasi" && (
                  <button type="button" onClick={() => orderMut.mutate({ orderId: o.id, status: "dikerjakan" })} className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)]">Mulai kerjakan</button>
                )}
                {o.status === "dikerjakan" && (
                  <button type="button" onClick={() => orderMut.mutate({ orderId: o.id, status: "selesai" })} className="min-h-9 rounded-lg bg-[#137a3f] px-3 text-xs font-bold text-white">Tandai selesai</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <FieldWorkersManager workers={d.workers} salaryPayments={d.salaryPayments} totalSalaryPaid={d.totalSalaryPaid} />
    </div>
  );
}

type PanelWorker = {
  id: number;
  name: string;
  phone: string;
  kind: string;
  area: string;
  monthlySalary: number;
  status: string;
  note: string;
  paidPeriods: string[];
  totalPaid: number;
};

type PanelSalaryPayment = {
  id: number;
  workerId: number;
  workerName: string;
  period: string;
  amount: number;
  note: string;
  createdAt: string;
};

const WORKER_KIND_LABEL: Record<string, string> = {
  laundry: "Laundry",
  cleaning: "Cleaning",
  umum: "Umum / serabutan",
};

function periodLabel(period: string): string {
  const d = new Date(`${period}-02T00:00:00`);
  if (Number.isNaN(d.getTime())) return period;
  return d.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
}

function FieldWorkersManager({
  workers,
  salaryPayments,
  totalSalaryPaid,
}: {
  workers: PanelWorker[];
  salaryPayments: PanelSalaryPayment[];
  totalSalaryPaid: number;
}) {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["admin-service-panel"] });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", kind: "umum", area: "", salary: "", status: "aktif", note: "" });
  const [formError, setFormError] = useState<string | null>(null);
  const [payWorkerId, setPayWorkerId] = useState<number | null>(null);
  const [payPeriod, setPayPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");
  const [payError, setPayError] = useState<string | null>(null);
  const [payMsg, setPayMsg] = useState<string | null>(null);

  const saveMut = useMutation({
    mutationFn: async () =>
      await api.saveFieldWorker({
        sessionToken: token!,
        workerId: editingId ?? undefined,
        worker: {
          name: form.name.trim(),
          phone: form.phone.trim(),
          kind: form.kind as "laundry" | "cleaning" | "umum",
          area: form.area.trim(),
          monthlySalary: Number(form.salary || 0),
          status: form.status as "aktif" | "nonaktif",
          note: form.note.trim(),
        },
      }),
    onSuccess: () => {
      setEditingId(null);
      setForm({ name: "", phone: "", kind: "umum", area: "", salary: "", status: "aktif", note: "" });
      invalidate();
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Gagal menyimpan data pekerja."),
  });
  const [confirmDelete, setConfirmDelete] = useState<PanelWorker | null>(null);
  const [deleteMsg, setDeleteMsg] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const delMut = useMutation({
    mutationFn: async (workerId: number) => await api.deleteFieldWorker({ sessionToken: token!, workerId }),
    onSuccess: (res) => {
      setConfirmDelete(null);
      setDeleteMsg(
        res.mode === "dinonaktifkan"
          ? "Pekerja dinonaktifkan — riwayat gajinya tetap tersimpan dan tidak ikut terhapus."
          : "Data pekerja terhapus permanen.",
      );
      invalidate();
    },
    onError: (e) => setDeleteError(e instanceof Error ? e.message : "Gagal menghapus data pekerja."),
  });
  const payMut = useMutation({
    mutationFn: async () =>
      await api.recordSalaryPayment({
        sessionToken: token!,
        workerId: payWorkerId!,
        period: payPeriod,
        amount: Number(payAmount),
        note: payNote.trim(),
      }),
    onSuccess: () => {
      setPayMsg("Pembayaran gaji tercatat sebagai biaya operasional.");
      setPayNote("");
      invalidate();
    },
    onError: (e) => setPayError(e instanceof Error ? e.message : "Gagal mencatat gaji."),
  });

  const payWorker = workers.find((w) => w.id === payWorkerId) ?? null;
  return (
    <section>
      <SectionTitle>Pekerja lapangan (vendor) — gaji bulanan</SectionTitle>
      <p className="-mt-1 text-xs leading-relaxed text-[var(--dim)]">
        Pekerja yang mengerjakan laundry &amp; cleaning di lapangan dicatat sebagai data vendor yang dikelola
        admin dan digaji bulanan (bukan per pesanan). Total gaji terbayar sejauh ini:{" "}
        <span className="font-bold text-[var(--text)]">{rp(totalSalaryPaid)}</span> — tercatat sebagai biaya
        operasional di laporan Keuangan Superadmin.
      </p>

      <ul className="mt-3 space-y-2">
        {workers.map((w) => (
          <li key={w.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
            <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
              {w.name}
              <Chip tone={w.status === "aktif" ? "green" : "default"}>{w.status}</Chip>
            </p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {WORKER_KIND_LABEL[w.kind] ?? w.kind}
              {w.area ? ` · ${w.area}` : ""}
              {w.phone ? ` · ${w.phone}` : ""} · gaji {rp(w.monthlySalary)}/bulan
            </p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              Sudah dibayar {w.paidPeriods.length} bulan · total {rp(w.totalPaid)}
              {w.note ? ` · ${w.note}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPayWorkerId(w.id);
                  setPayAmount(String(w.monthlySalary));
                  setPayError(null);
                  setPayMsg(null);
                }}
                className="min-h-9 rounded-lg bg-[#137a3f] px-3 text-xs font-bold text-white"
              >
                Catat gaji bulan ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(w.id);
                  setForm({
                    name: w.name,
                    phone: w.phone,
                    kind: w.kind,
                    area: w.area,
                    salary: String(w.monthlySalary),
                    status: w.status,
                    note: w.note,
                  });
                  setFormError(null);
                }}
                className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]"
              >
                Ubah
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(w);
                  setDeleteMsg(null);
                  setDeleteError(null);
                }}
                aria-label={`Hapus pekerja ${w.name}`}
                className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]"
              >
                Hapus
              </button>
            </div>
          </li>
        ))}
        {workers.length === 0 && (
          <li className="text-sm text-[var(--dim)]">Belum ada data pekerja lapangan. Tambahkan lewat formulir di bawah.</li>
        )}
      </ul>

      {deleteMsg && <p className="mt-2 text-xs font-bold text-[#137a3f]" role="status">{deleteMsg}</p>}
      <FieldError msg={deleteError} />
      {confirmDelete && (
        <div role="alertdialog" aria-label={`Konfirmasi hapus pekerja ${confirmDelete.name}`} className="mt-3 rounded-2xl bg-[var(--surface)] p-3 ring-2 ring-[var(--danger)]">
          <p className="text-sm font-extrabold text-[var(--text)]">Hapus {confirmDelete.name}?</p>
          {confirmDelete.paidPeriods.length > 0 ? (
            <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
              Pekerja ini punya riwayat gaji ({confirmDelete.paidPeriods.length} bulan, total {rp(confirmDelete.totalPaid)}).
              Agar riwayat gaji tidak ikut terhapus, data pekerja <span className="font-bold text-[var(--text)]">tidak dihapus permanen</span> —
              statusnya diubah menjadi <span className="font-bold text-[var(--text)]">nonaktif</span> dan riwayat gajinya tetap tersimpan.
            </p>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
              Pekerja ini belum punya riwayat pembayaran gaji, jadi datanya akan dihapus permanen dan tidak bisa dikembalikan.
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => delMut.mutate(confirmDelete.id)}
              disabled={delMut.isPending}
              className="min-h-10 flex-1 rounded-xl bg-[var(--danger)] text-sm font-bold text-white disabled:opacity-50"
            >
              {delMut.isPending ? "Memproses…" : confirmDelete.paidPeriods.length > 0 ? "Ya, nonaktifkan" : "Ya, hapus permanen"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="min-h-10 rounded-xl bg-[var(--surface-2)] px-4 text-sm font-bold text-[var(--text)]"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {payWorker && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setPayError(null);
            setPayMsg(null);
            if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(payPeriod)) {
              setPayError("Pilih bulan periode gaji.");
              return;
            }
            if (!payAmount || Number(payAmount) <= 0) {
              setPayError("Isi nominal gaji yang dibayarkan.");
              return;
            }
            payMut.mutate();
          }}
          className="mt-3 space-y-3 rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]"
        >
          <p className="text-sm font-extrabold text-[var(--text)]">Catat pembayaran gaji — {payWorker.name}</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-period" className={labelCls}>Periode (bulan)</label>
              <input id="pay-period" type="month" value={payPeriod} onChange={(e) => setPayPeriod(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="pay-amount" className={labelCls}>Nominal dibayar (Rp)</label>
              <input id="pay-amount" {...FIELDS.recordSalaryPayment.amount} inputMode="numeric" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div>
            <label htmlFor="pay-note" className={labelCls}>Catatan (opsional)</label>
            <input id="pay-note" {...FIELDS.recordSalaryPayment.note} value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="cth. Transfer BCA 25 Nov" className={inputCls} />
          </div>
          <FieldError msg={payError} />
          {payMsg && <p className="text-xs font-bold text-[#137a3f]">{payMsg}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={payMut.isPending} className="min-h-10 flex-1 rounded-xl bg-[#137a3f] text-sm font-bold text-white disabled:opacity-50">
              {payMut.isPending ? "Mencatat…" : "Simpan pembayaran gaji"}
            </button>
            <button type="button" onClick={() => setPayWorkerId(null)} className="min-h-10 rounded-xl bg-[var(--surface-2)] px-4 text-sm font-bold text-[var(--text)]">
              Tutup
            </button>
          </div>
        </form>
      )}

      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setFormError(null);
          if (form.name.trim().length < 2) {
            setFormError("Isi nama pekerja (min. 2 karakter).");
            return;
          }
          if (form.salary === "" || Number(form.salary) < 0) {
            setFormError("Isi gaji bulanan pekerja.");
            return;
          }
          saveMut.mutate();
        }}
        className="mt-3 space-y-3 rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]"
      >
        <p className="text-sm font-extrabold text-[var(--text)]">{editingId != null ? "Ubah data pekerja" : "Tambah pekerja lapangan"}</p>
        <div>
          <label htmlFor="worker-name" className={labelCls}>Nama pekerja / vendor</label>
          <input id="worker-name" {...FIELDS.saveFieldWorker.worker.name} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="cth. Pak Dedi — tim laundry" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="worker-kind" className={labelCls}>Jenis pekerjaan</label>
            <select id="worker-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className={inputCls}>
              <option value="laundry">Laundry</option>
              <option value="cleaning">Cleaning</option>
              <option value="umum">Umum / serabutan</option>
            </select>
          </div>
          <div>
            <label htmlFor="worker-phone" className={labelCls}>Nomor HP / WhatsApp</label>
            <input id="worker-phone" {...FIELDS.saveFieldWorker.worker.phone} inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} placeholder="08xxxxxxxxxx" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="worker-area" className={labelCls}>Wilayah tugas</label>
            <input id="worker-area" {...FIELDS.saveFieldWorker.worker.area} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} className={inputCls} placeholder="cth. Sleman & Kota Jogja" />
          </div>
          <div>
            <label htmlFor="worker-salary" className={labelCls}>Gaji bulanan (Rp)</label>
            <input id="worker-salary" {...FIELDS.saveFieldWorker.worker.monthlySalary} inputMode="numeric" value={form.salary} onChange={(e) => setForm({ ...form, salary: e.target.value })} className={inputCls} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="worker-status" className={labelCls}>Status</label>
            <select id="worker-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputCls}>
              <option value="aktif">Aktif</option>
              <option value="nonaktif">Nonaktif</option>
            </select>
          </div>
          <div>
            <label htmlFor="worker-note" className={labelCls}>Catatan (opsional)</label>
            <input id="worker-note" {...FIELDS.saveFieldWorker.worker.note} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputCls} />
          </div>
        </div>
        <FieldError msg={formError} />
        <div className="flex gap-2">
          <button type="submit" disabled={saveMut.isPending} className="min-h-10 flex-1 rounded-xl bg-[var(--accent)] text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50">
            {saveMut.isPending ? "Menyimpan…" : editingId != null ? "Simpan perubahan" : "Tambah pekerja"}
          </button>
          {editingId != null && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm({ name: "", phone: "", kind: "umum", area: "", salary: "", status: "aktif", note: "" });
              }}
              className="min-h-10 rounded-xl bg-[var(--surface-2)] px-4 text-sm font-bold text-[var(--text)]"
            >
              Batal ubah
            </button>
          )}
        </div>
      </form>

      {salaryPayments.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-extrabold text-[var(--dim)]">Riwayat pembayaran gaji terakhir</p>
          <ul className="mt-1 divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
            {salaryPayments.slice(0, 20).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 p-3">
                <div>
                  <p className="text-sm font-bold text-[var(--text)]">{p.workerName}</p>
                  <p className="text-xs text-[var(--dim)]">
                    Gaji {periodLabel(p.period)} · dicatat {tanggal(p.createdAt)}
                    {p.note ? ` · ${p.note}` : ""}
                  </p>
                </div>
                <span className="text-sm font-extrabold text-[var(--danger)]">−{rp(p.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ProviderServicesManager({
  providerId,
  kind,
  services,
}: {
  providerId: number;
  kind: string;
  services: { id: number; name: string; price: number; unit: string; active: boolean }[];
}) {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({ name: "", price: "", unit: "", active: true });
  const [editError, setEditError] = useState<string | null>(null);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["admin-service-panel"] });
  const addMut = useMutation({
    mutationFn: async () =>
      await api.saveService({ sessionToken: token!, providerId, name: name.trim(), price: Number(price), unit: unit.trim(), active: true }),
    onSuccess: () => {
      setName("");
      setPrice("");
      setUnit("");
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menambah layanan."),
  });
  const editMut = useMutation({
    mutationFn: async () =>
      await api.saveService({
        sessionToken: token!,
        providerId,
        serviceId: editId!,
        name: editForm.name.trim(),
        price: Number(editForm.price),
        unit: editForm.unit.trim(),
        active: editForm.active,
      }),
    onSuccess: () => {
      setEditId(null);
      invalidate();
    },
    onError: (e) => setEditError(e instanceof Error ? e.message : "Gagal mengubah layanan."),
  });
  const toggleMut = useMutation({
    mutationFn: async (sv: { id: number; name: string; price: number; unit: string; active: boolean }) =>
      await api.saveService({ sessionToken: token!, providerId, serviceId: sv.id, name: sv.name, price: sv.price, unit: sv.unit, active: !sv.active }),
    onSuccess: invalidate,
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal mengubah status layanan."),
  });
  const delMut = useMutation({
    mutationFn: async (serviceId: number) => await api.deleteService({ sessionToken: token!, serviceId }),
    onSuccess: invalidate,
  });
  return (
    <div className="mt-3 border-t border-[var(--border)] pt-3">
      <p className="text-xs font-extrabold text-[var(--dim)]">Layanan &amp; harga</p>
      <ul className="mt-1 divide-y divide-[var(--border)]">
        {services.map((sv) => (
          <li key={sv.id} className="py-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-[var(--text)]">{sv.name} {!sv.active && <span className="text-[var(--dim)]">(nonaktif)</span>}</p>
                <p className="text-sm font-extrabold text-[var(--accent)]">{rp(sv.price)}{sv.unit ? ` /${sv.unit}` : ""}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditId(sv.id);
                    setEditForm({ name: sv.name, price: String(sv.price), unit: sv.unit, active: sv.active });
                    setEditError(null);
                  }}
                  aria-label={`Ubah harga layanan ${sv.name}`}
                  className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]"
                >
                  Ubah harga
                </button>
                <button
                  type="button"
                  onClick={() => toggleMut.mutate(sv)}
                  disabled={toggleMut.isPending}
                  aria-label={sv.active ? `Nonaktifkan layanan ${sv.name}` : `Aktifkan layanan ${sv.name}`}
                  aria-pressed={sv.active}
                  className={`min-h-9 rounded-lg px-3 text-xs font-bold disabled:opacity-50 ${sv.active ? "bg-[var(--surface-2)] text-[var(--danger)]" : "bg-[#137a3f] text-white"}`}
                >
                  {sv.active ? "Nonaktifkan" : "Aktifkan"}
                </button>
                <button type="button" onClick={() => delMut.mutate(sv.id)} aria-label={`Hapus layanan ${sv.name}`} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]">
                  Hapus
                </button>
              </div>
            </div>
            {editId === sv.id && (
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  setEditError(null);
                  if (editForm.name.trim().length < 2) {
                    setEditError("Nama layanan minimal 2 karakter.");
                    return;
                  }
                  if (editForm.price === "" || Number(editForm.price) < 0) {
                    setEditError("Isi harga layanan.");
                    return;
                  }
                  editMut.mutate();
                }}
                className="mt-2 space-y-2 rounded-xl bg-[var(--surface-2)] p-3"
              >
                <div className="grid grid-cols-[1fr_110px_90px] gap-2">
                  <div>
                    <label htmlFor={`jsvc-edit-name-${sv.id}`} className={labelCls}>Nama layanan</label>
                    <input id={`jsvc-edit-name-${sv.id}`} {...FIELDS.saveService.name} value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className={inputCls} />
                  </div>
                  <div>
                    <label htmlFor={`jsvc-edit-price-${sv.id}`} className={labelCls}>Harga (Rp)</label>
                    <input id={`jsvc-edit-price-${sv.id}`} {...FIELDS.saveService.price} inputMode="numeric" value={editForm.price} onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} className={inputCls} />
                  </div>
                  <div>
                    <label htmlFor={`jsvc-edit-unit-${sv.id}`} className={labelCls}>Satuan</label>
                    <input id={`jsvc-edit-unit-${sv.id}`} {...FIELDS.saveService.unit} value={editForm.unit} onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })} className={inputCls} />
                  </div>
                </div>
                <label htmlFor={`jsvc-edit-active-${sv.id}`} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm font-bold text-[var(--text)]">
                  <input
                    id={`jsvc-edit-active-${sv.id}`}
                    type="checkbox"
                    checked={editForm.active}
                    onChange={(e) => setEditForm({ ...editForm, active: e.target.checked })}
                    className="h-5 w-5 accent-[#0b5ed7]"
                  />
                  Layanan aktif (bisa dipesan pelanggan)
                </label>
                <FieldError msg={editError} />
                <div className="flex gap-2">
                  <button type="submit" disabled={editMut.isPending} className="min-h-9 flex-1 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)] disabled:opacity-50">
                    {editMut.isPending ? "Menyimpan…" : "Simpan perubahan"}
                  </button>
                  <button type="button" onClick={() => setEditId(null)} className="min-h-9 rounded-lg bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] ring-1 ring-[var(--border)]">
                    Batal
                  </button>
                </div>
              </form>
            )}
          </li>
        ))}
        {services.length === 0 && <li className="py-2 text-sm text-[var(--dim)]">Belum ada layanan.</li>}
      </ul>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          if (name.trim().length < 2) {
            setError("Nama layanan minimal 2 karakter.");
            return;
          }
          if (!price || Number(price) < 0) {
            setError("Isi harga layanan.");
            return;
          }
          addMut.mutate();
        }}
        className="mt-2 grid grid-cols-[1fr_110px_90px_auto] items-end gap-2"
      >
        <div>
          <label htmlFor={`jsvc-name-${providerId}`} className={labelCls}>Nama layanan baru</label>
          <input id={`jsvc-name-${providerId}`} {...FIELDS.saveService.name} value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "laundry" ? "cth. Cuci kiloan reguler" : "cth. Cleaning kamar"} className={inputCls} />
        </div>
        <div>
          <label htmlFor={`jsvc-price-${providerId}`} className={labelCls}>Harga (Rp)</label>
          <input id={`jsvc-price-${providerId}`} {...FIELDS.saveService.price} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor={`jsvc-unit-${providerId}`} className={labelCls}>Satuan</label>
          <input id={`jsvc-unit-${providerId}`} {...FIELDS.saveService.unit} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="kg/kamar" className={inputCls} />
        </div>
        <button type="submit" disabled={addMut.isPending} className="min-h-10 rounded-xl bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)] disabled:opacity-50">
          Tambah
        </button>
      </form>
      <FieldError msg={error} />
    </div>
  );
}

function MasterDataTab() {
  const { token, boot } = useApp();
  const queryClient = useQueryClient();
  const [cityName, setCityName] = useState("");
  const [districtName, setDistrictName] = useState("");
  const [districtCity, setDistrictCity] = useState("");
  const [keyword, setKeyword] = useState("");
  const [keywordCity, setKeywordCity] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  const onErr = (e: Error) => setError(e.message);
  const cityMut = useMutation({ mutationFn: async () => await api.saveCity({ sessionToken: token!, name: cityName.trim() }), onSuccess: () => { setCityName(""); invalidate(); }, onError: onErr });
  const delCityMut = useMutation({ mutationFn: async (id: number) => await api.deleteCity({ sessionToken: token!, id }), onSuccess: invalidate, onError: onErr });
  const districtMut = useMutation({ mutationFn: async () => await api.saveDistrict({ sessionToken: token!, cityId: Number(districtCity), name: districtName.trim() }), onSuccess: () => { setDistrictName(""); invalidate(); }, onError: onErr });
  const delDistrictMut = useMutation({ mutationFn: async (id: number) => await api.deleteDistrict({ sessionToken: token!, id }), onSuccess: invalidate, onError: onErr });
  const keywordMut = useMutation({ mutationFn: async () => await api.saveKeyword({ sessionToken: token!, keyword: keyword.trim(), cityId: keywordCity ? Number(keywordCity) : null }), onSuccess: () => { setKeyword(""); invalidate(); }, onError: onErr });
  const delKeywordMut = useMutation({ mutationFn: async (id: number) => await api.deleteKeyword({ sessionToken: token!, id }), onSuccess: invalidate, onError: onErr });
  const catMut = useMutation({ mutationFn: async () => await api.saveItemCategory({ sessionToken: token!, name: category.trim() }), onSuccess: () => { setCategory(""); invalidate(); }, onError: onErr });
  const delCatMut = useMutation({ mutationFn: async (id: number) => await api.deleteItemCategory({ sessionToken: token!, id }), onSuccess: invalidate, onError: onErr });

  return (
    <div className="space-y-6">
      <FieldError msg={error} />
      <section className="rounded-2xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <SectionTitle>Kota & kecamatan</SectionTitle>
        <form
          onSubmit={(e) => { e.preventDefault(); if (cityName.trim().length >= 2) cityMut.mutate(); }}
          className="flex gap-2"
        >
          <label className="sr-only" htmlFor="md-city">Nama kota baru</label>
          <input id="md-city" {...FIELDS.saveCity.name} value={cityName} onChange={(e) => setCityName(e.target.value)} placeholder="Nama kota, cth. Yogyakarta" className={`${inputCls} flex-1`} />
          <button type="submit" className="min-h-10 shrink-0 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)]">Tambah kota</button>
        </form>
        <ul className="mt-3 space-y-3">
          {boot?.cities.map((c) => (
            <li key={c.id}>
              <p className="flex items-center justify-between text-sm font-bold text-[var(--text)]">
                {c.name}
                <button type="button" onClick={() => delCityMut.mutate(c.id)} aria-label={`Hapus kota ${c.name}`} className="min-h-8 rounded-lg bg-[var(--surface-2)] px-2 text-xs font-bold text-[var(--danger)]">Hapus kota</button>
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {c.districts.map((d) => (
                  <span key={d.id} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] py-1 pl-3 pr-1 text-xs font-semibold text-[var(--text)]">
                    {d.name}
                    <button type="button" onClick={() => delDistrictMut.mutate(d.id)} aria-label={`Hapus kecamatan ${d.name}`} className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--danger)]">×</button>
                  </span>
                ))}
                {c.districts.length === 0 && <span className="text-xs text-[var(--dim)]">Belum ada kecamatan.</span>}
              </div>
            </li>
          ))}
          {boot && boot.cities.length === 0 && <li className="text-sm text-[var(--dim)]">Belum ada kota. Tambahkan kota pertama peluncuran di atas.</li>}
        </ul>
        <form
          onSubmit={(e) => { e.preventDefault(); if (districtCity && districtName.trim().length >= 2) districtMut.mutate(); }}
          className="mt-4 grid grid-cols-[1fr_1fr_auto] gap-2"
        >
          <div>
            <label className="sr-only" htmlFor="md-district-city">Kota untuk kecamatan baru</label>
            <select id="md-district-city" value={districtCity} onChange={(e) => setDistrictCity(e.target.value)} className={inputCls}>
              <option value="">Pilih kota</option>
              {boot?.cities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="sr-only" htmlFor="md-district">Nama kecamatan baru</label>
            <input id="md-district" {...FIELDS.saveDistrict.name} value={districtName} onChange={(e) => setDistrictName(e.target.value)} placeholder="Nama kecamatan" className={inputCls} />
          </div>
          <button type="submit" className="min-h-10 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)]">Tambah</button>
        </form>
      </section>

      <section className="rounded-2xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <SectionTitle>Kata kunci tempat (kampus/kantor)</SectionTitle>
        <p className="mb-2 text-xs text-[var(--dim)]">Pencarian persis dengan kata kunci ini diarahkan ke kotanya — mis. nama universitas.</p>
        <form
          onSubmit={(e) => { e.preventDefault(); if (keyword.trim().length >= 2) keywordMut.mutate(); }}
          className="grid grid-cols-[1fr_1fr_auto] gap-2"
        >
          <div>
            <label className="sr-only" htmlFor="md-keyword">Kata kunci tempat baru</label>
            <input id="md-keyword" {...FIELDS.saveKeyword.keyword} value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="cth. nama universitas" className={inputCls} />
          </div>
          <div>
            <label className="sr-only" htmlFor="md-keyword-city">Kota kata kunci</label>
            <select id="md-keyword-city" value={keywordCity} onChange={(e) => setKeywordCity(e.target.value)} className={inputCls}>
              <option value="">Pilih kota</option>
              {boot?.cities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="min-h-10 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)]">Tambah</button>
        </form>
        <div className="mt-2 flex flex-wrap gap-1">
          {boot?.keywords.map((k) => (
            <span key={k.id} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] py-1 pl-3 pr-1 text-xs font-semibold text-[var(--text)]">
              {k.keyword}
              <button type="button" onClick={() => delKeywordMut.mutate(k.id)} aria-label={`Hapus kata kunci ${k.keyword}`} className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--danger)]">×</button>
            </span>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <SectionTitle>Kategori barang</SectionTitle>
        <form
          onSubmit={(e) => { e.preventDefault(); if (category.trim().length >= 2) catMut.mutate(); }}
          className="flex gap-2"
        >
          <label className="sr-only" htmlFor="md-category">Kategori barang baru</label>
          <input id="md-category" {...FIELDS.saveItemCategory.name} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Nama kategori" className={`${inputCls} flex-1`} />
          <button type="submit" className="min-h-10 shrink-0 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)]">Tambah</button>
        </form>
        <div className="mt-2 flex flex-wrap gap-1">
          {boot?.itemCategories.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] py-1 pl-3 pr-1 text-xs font-semibold text-[var(--text)]">
              {c.name}
              <button type="button" onClick={() => delCatMut.mutate(c.id)} aria-label={`Hapus kategori ${c.name}`} className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--danger)]">×</button>
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}

function CouponsTab() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const coupons = useQuery({
    queryKey: ["admin-coupons", token],
    queryFn: () => api.listCoupons({ sessionToken: token! }),
    enabled: token != null,
  });
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState("10");
  const [error, setError] = useState<string | null>(null);
  const saveMut = useMutation({
    mutationFn: async () => await api.saveCoupon({ sessionToken: token!, code: code.trim(), discountPercent: Number(percent), active: true }),
    onSuccess: () => {
      setCode("");
      void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan voucher."),
  });
  const delMut = useMutation({
    mutationFn: async (id: number) => await api.deleteCoupon({ sessionToken: token!, id }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menghapus voucher."),
  });
  const toggleMut = useMutation({
    mutationFn: async (c: { id: number; code: string; discountPercent: number; active: boolean }) =>
      await api.saveCoupon({ sessionToken: token!, id: c.id, code: c.code, discountPercent: c.discountPercent, active: !c.active }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] }),
  });
  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (code.trim().length < 3) {
            setError("Kode voucher minimal 3 karakter.");
            return;
          }
          saveMut.mutate();
        }}
        className="grid grid-cols-[1fr_110px_auto] gap-2"
      >
        <div>
          <label className="sr-only" htmlFor="coupon-code">Kode voucher baru</label>
          <input id="coupon-code" {...FIELDS.saveCoupon.code} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kode, cth. HEMAT10" className={inputCls} />
        </div>
        <div>
          <label className="sr-only" htmlFor="coupon-percent">Persen potongan</label>
          <input id="coupon-percent" {...FIELDS.saveCoupon.discountPercent} value={percent} onChange={(e) => setPercent(e.target.value)} className={inputCls} aria-label="Persen potongan" />
        </div>
        <button type="submit" className="min-h-10 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)]">Buat</button>
      </form>
      <FieldError msg={error} />
      <ul className="mt-3 space-y-2">
        {coupons.data?.coupons.map((c) => (
          <li key={c.id} className="flex items-center justify-between rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
            <span className="text-sm font-bold text-[var(--text)]">
              {c.code} <span className="text-[var(--accent)]">−{c.discountPercent}%</span>{" "}
              <span className="text-xs text-[var(--dim)]">
                {c.active ? "aktif" : "nonaktif"}
                {c.usedCount > 0 ? ` · sudah dipakai ${c.usedCount}×` : ""}
              </span>
            </span>
            <span className="flex gap-2">
              <button type="button" onClick={() => toggleMut.mutate(c)} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]">
                {c.active ? "Nonaktifkan" : "Aktifkan"}
              </button>
              <button
                type="button"
                onClick={() => delMut.mutate(c.id)}
                disabled={c.usedCount > 0}
                title={c.usedCount > 0 ? "Kupon sudah pernah dipakai, tidak bisa dihapus" : undefined}
                aria-label={c.usedCount > 0 ? `Voucher ${c.code} sudah pernah dipakai, tidak bisa dihapus` : `Hapus voucher ${c.code}`}
                className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)] disabled:opacity-40"
              >
                Hapus
              </button>
            </span>
          </li>
        ))}
        {coupons.data && coupons.data.coupons.length === 0 && <li className="text-sm text-[var(--dim)]">Belum ada voucher.</li>}
      </ul>
    </div>
  );
}

function UsersTab() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const users = useQuery({
    queryKey: ["admin-users", token, query],
    queryFn: () => api.listUsersAdmin({ sessionToken: token!, query }),
    enabled: token != null,
  });
  const statusMut = useMutation({
    mutationFn: async (args: { userId: number; status: "aktif" | "nonaktif" }) =>
      await api.setUserStatusAdmin({ sessionToken: token!, ...args }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
  });
  return (
    <div>
      <label className="sr-only" htmlFor="users-search">Cari pengguna</label>
      <input id="users-search" {...FIELDS.listUsersAdmin.query} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama atau email…" className={`${inputCls} min-h-11`} />
      <ul className="mt-3 space-y-2">
        {users.data?.users.map((u) => (
          <li key={u.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
            <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
              {u.name}
              <Chip tone={u.status === "aktif" ? "green" : "red"}>{u.status}</Chip>
            </p>
            <p className="text-xs text-[var(--dim)]">{u.email} · {u.phone || "—"} · sejak {tanggal(u.createdAt)}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {u.roles.map((r) => (
                <Chip key={r}>{r}</Chip>
              ))}
              {u.ownerTier && <Chip tone="orange">Pemilik {u.ownerTier}</Chip>}
              {u.verified && <Chip tone="green">Terverifikasi</Chip>}
            </div>
            <button
              type="button"
              onClick={() => statusMut.mutate({ userId: u.id, status: u.status === "aktif" ? "nonaktif" : "aktif" })}
              className={`mt-2 min-h-9 rounded-lg px-3 text-xs font-bold ${u.status === "aktif" ? "bg-[var(--surface-2)] text-[var(--danger)]" : "bg-[#137a3f] text-white"}`}
            >
              {u.status === "aktif" ? "Nonaktifkan akun" : "Aktifkan kembali"}
            </button>
          </li>
        ))}
        {users.data && users.data.users.length === 0 && <li className="text-sm text-[var(--dim)]">Tidak ada pengguna yang cocok.</li>}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------ banner Beranda

const BANNER_LINK_OPTIONS = [
  { v: "none", l: "Tanpa tautan (tidak bisa diklik)" },
  { v: "kos", l: "Tab Cari — Kos" },
  { v: "barang", l: "Tab Cari — Barang" },
  { v: "jasa", l: "Tab Cari — Jasa (Laundry & Cleaning)" },
  { v: "posting", l: "Halaman Posting" },
  { v: "properti", l: "Detail kos tertentu" },
  { v: "barang_detail", l: "Detail barang tertentu" },
  { v: "jasa_detail", l: "Detail layanan jasa tertentu" },
  { v: "eksternal", l: "Tautan luar (URL)" },
] as const;

type BannerLinkType = (typeof BANNER_LINK_OPTIONS)[number]["v"];
type AdminBanner = {
  id: number;
  title: string;
  imageBlobKey: string;
  imageUrl: string | null;
  linkType: string;
  linkValue: string;
  sortOrder: number;
  active: boolean;
};

function bannerLinkLabel(b: AdminBanner): string {
  const opt = BANNER_LINK_OPTIONS.find((o) => o.v === b.linkType);
  const base = opt ? opt.l : b.linkType;
  return b.linkValue ? `${base} — ${b.linkValue}` : base;
}

function BannersTab() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [imageKeys, setImageKeys] = useState<string[]>([]);
  const [imageUrls, setImageUrls] = useState<(string | null)[]>([]);
  const [linkType, setLinkType] = useState<BannerLinkType>("none");
  const [linkValue, setLinkValue] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [active, setActive] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<AdminBanner | null>(null);

  const banners = useQuery({
    queryKey: ["admin-banners", token],
    queryFn: () => api.listBannersAdmin({ sessionToken: token! }),
    enabled: token != null,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-banners"] });
    void queryClient.invalidateQueries({ queryKey: ["home-banners"] });
  };
  const onErr = (e: Error) => setError(e.message);

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setImageKeys([]);
    setImageUrls([]);
    setLinkType("none");
    setLinkValue("");
    setSortOrder("0");
    setActive(true);
  }

  function startEdit(b: AdminBanner) {
    setError(null);
    setEditingId(b.id);
    setTitle(b.title);
    setImageKeys([b.imageBlobKey]);
    setImageUrls([b.imageUrl]);
    setLinkType(
      (BANNER_LINK_OPTIONS.some((o) => o.v === b.linkType)
        ? b.linkType
        : "none") as BannerLinkType,
    );
    setLinkValue(b.linkValue);
    setSortOrder(String(b.sortOrder));
    setActive(b.active);
  }

  const saveMut = useMutation({
    mutationFn: async () =>
      await api.saveBanner({
        sessionToken: token!,
        id: editingId,
        title: title.trim(),
        imageBlobKey: imageKeys[0] ?? "",
        linkType,
        linkValue: linkValue.trim(),
        sortOrder: Number(sortOrder) || 0,
        active,
      }),
    onSuccess: () => {
      resetForm();
      invalidate();
    },
    onError: onErr,
  });
  const toggleMut = useMutation({
    mutationFn: async (b: AdminBanner) =>
      await api.setBannerActive({ sessionToken: token!, id: b.id, active: !b.active }),
    onSuccess: invalidate,
    onError: onErr,
  });
  const delMut = useMutation({
    mutationFn: async (id: number) => await api.deleteBanner({ sessionToken: token!, id }),
    onSuccess: () => {
      setConfirmDelete(null);
      invalidate();
    },
    onError: onErr,
  });

  const needsValue =
    linkType === "properti" ||
    linkType === "barang_detail" ||
    linkType === "jasa_detail" ||
    linkType === "eksternal";

  return (
    <div className="space-y-6">
      <p className="text-sm text-[var(--dim)]">
        Banner tampil bergeser (carousel) di bagian paling atas Beranda, di atas kolom pencarian.
        Hanya banner aktif yang tampil — bila tidak ada banner aktif, Beranda tampil seperti biasa
        tanpa banner. Gambar melebar penuh; siapkan gambar lanskap (mis. 16:7) agar tidak banyak terpotong.
      </p>
      <FieldError msg={error} />

      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          if (!imageKeys[0]) {
            setError("Pilih gambar banner dulu.");
            return;
          }
          if (
            (linkType === "properti" || linkType === "barang_detail" || linkType === "jasa_detail") &&
            (!Number.isInteger(Number(linkValue)) || Number(linkValue) <= 0)
          ) {
            setError("Isi ID tujuan yang valid (angka) untuk tautan detail ini.");
            return;
          }
          if (linkType === "eksternal" && !/^https?:\/\/.+/i.test(linkValue.trim())) {
            setError("Tautan luar harus berupa URL lengkap diawali http:// atau https://.");
            return;
          }
          saveMut.mutate();
        }}
        className="space-y-3 rounded-2xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]"
      >
        <SectionTitle>{editingId != null ? "Ubah banner" : "Tambah banner baru"}</SectionTitle>
        <PhotoUploader
          keys={imageKeys}
          urls={imageUrls}
          onChange={(k, u) => {
            setImageKeys(k);
            setImageUrls(u);
          }}
          max={1}
          label="Gambar banner"
        />
        <div>
          <label htmlFor="bn-title" className={labelCls}>Judul (opsional, tampil di atas gambar)</label>
          <input
            id="bn-title"
            {...FIELDS.saveBanner.title}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="cth. Promo kos unggulan bulan ini"
            className={inputCls}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="bn-link-type" className={labelCls}>Tautan tujuan saat diklik</label>
            <select
              id="bn-link-type"
              value={linkType}
              onChange={(e) => setLinkType(e.target.value as BannerLinkType)}
              className={inputCls}
            >
              {BANNER_LINK_OPTIONS.map((o) => (
                <option key={o.v} value={o.v}>{o.l}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bn-sort" className={labelCls}>Urutan tampil (kecil = lebih dulu)</label>
            <input
              id="bn-sort"
              {...FIELDS.saveBanner.sortOrder}
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>
        {needsValue && (
          <div>
            <label htmlFor="bn-link-value" className={labelCls}>
              {linkType === "eksternal"
                ? "URL tujuan (https://…)"
                : linkType === "properti"
                  ? "ID kos tujuan"
                  : linkType === "barang_detail"
                    ? "ID barang tujuan"
                    : "ID layanan jasa tujuan"}
            </label>
            <input
              id="bn-link-value"
              {...FIELDS.saveBanner.linkValue}
              value={linkValue}
              onChange={(e) => setLinkValue(e.target.value)}
              placeholder={linkType === "eksternal" ? "https://contoh.com/promo" : "cth. 12"}
              inputMode={linkType === "eksternal" ? "url" : "numeric"}
              className={inputCls}
            />
          </div>
        )}
        <label className="flex min-h-10 items-center gap-2 text-sm font-bold text-[var(--text)]">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="h-5 w-5"
          />
          Banner aktif (tampil di Beranda)
        </label>
        <div className="flex gap-2">
          <div className="flex-1">
            <PrimaryButton type="submit" disabled={saveMut.isPending}>
              {saveMut.isPending ? "Menyimpan…" : editingId != null ? "Simpan perubahan" : "Tambah banner"}
            </PrimaryButton>
          </div>
          {editingId != null && (
            <div className="flex-1">
              <GhostButton onClick={resetForm}>Batal ubah</GhostButton>
            </div>
          )}
        </div>
      </form>

      <section aria-label="Daftar banner">
        <SectionTitle>Banner tersimpan ({banners.data?.banners.length ?? 0})</SectionTitle>
        {banners.isPending && <p className="text-sm text-[var(--dim)]">Memuat banner…</p>}
        {banners.data && banners.data.banners.length === 0 && (
          <EmptyState
            title="Belum ada banner"
            body="Beranda saat ini tampil tanpa banner. Tambahkan banner pertama lewat formulir di atas."
          />
        )}
        <ul className="space-y-3">
          {banners.data?.banners.map((b) => (
            <li key={b.id} className="overflow-hidden rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
              <div className="relative aspect-[16/5] bg-[var(--surface-2)]">
                {b.imageUrl ? (
                  <img src={b.imageUrl} alt={b.title || "Gambar banner"} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-[var(--dim)]">Gambar tidak tersedia</div>
                )}
                <span
                  className={`absolute left-2 top-2 rounded-full px-2.5 py-1 text-[11px] font-extrabold text-white ${
                    b.active ? "bg-[#137a3f]" : "bg-black/55"
                  }`}
                >
                  {b.active ? "Aktif" : "Nonaktif"}
                </span>
              </div>
              <div className="p-3">
                <p className="text-sm font-extrabold text-[var(--text)]">{b.title || "(Tanpa judul)"}</p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  Urutan {b.sortOrder} · Tujuan: {bannerLinkLabel(b)}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(b)}
                    className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]"
                  >
                    Ubah
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMut.mutate(b)}
                    disabled={toggleMut.isPending}
                    aria-label={`${b.active ? "Nonaktifkan" : "Aktifkan"} banner ${b.title || b.id}`}
                    className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)] disabled:opacity-50"
                  >
                    {b.active ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(b)}
                    aria-label={`Hapus banner ${b.title || b.id}`}
                    className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]"
                  >
                    Hapus
                  </button>
                </div>
                {confirmDelete?.id === b.id && (
                  <div role="alertdialog" aria-label={`Konfirmasi hapus banner ${b.title || b.id}`} className="mt-3 rounded-xl p-3 ring-2 ring-[var(--danger)]">
                    <p className="text-sm font-extrabold text-[var(--text)]">Hapus banner ini permanen?</p>
                    <p className="mt-1 text-xs text-[var(--dim)]">Banner tidak lagi tampil di Beranda dan tidak bisa dikembalikan.</p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => delMut.mutate(b.id)}
                        disabled={delMut.isPending}
                        className="min-h-9 rounded-lg bg-[var(--danger)] px-3 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {delMut.isPending ? "Menghapus…" : "Ya, hapus"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function AnnouncementForm() {
  const { token } = useApp();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.sendAnnouncement({ sessionToken: token!, title: title.trim(), body }),
    onSuccess: (res) => {
      setMsg(`Pengumuman terkirim ke ${res.recipients} pengguna.`);
      setTitle("");
      setBody("");
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Gagal mengirim."),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        if (title.trim().length < 3) {
          setMsg("Judul pengumuman minimal 3 karakter.");
          return;
        }
        mut.mutate();
      }}
      className="mt-8 space-y-3 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]"
    >
      <SectionTitle>Pengumuman platform</SectionTitle>
      <div>
        <label htmlFor="ann-title" className={labelCls}>Judul</label>
        <input id="ann-title" {...FIELDS.sendAnnouncement.title} value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
      </div>
      <div>
        <label htmlFor="ann-body" className={labelCls}>Isi pengumuman</label>
        <textarea id="ann-body" {...FIELDS.sendAnnouncement.body} value={body} onChange={(e) => setBody(e.target.value)} rows={3} className={inputCls} />
      </div>
      {msg && <p className="text-xs font-bold text-[var(--dim)]">{msg}</p>}
      <PrimaryButton type="submit" disabled={mut.isPending}>Kirim ke semua pengguna</PrimaryButton>
    </form>
  );
}

type ContentSubTab = "master" | "banner" | "voucher" | "pengumuman";

function ContentMasterTab({
  activeSubTab = "master",
  onSubTabChange,
}: {
  activeSubTab?: ContentSubTab;
  onSubTabChange?: (sub: ContentSubTab) => void;
}) {
  const [subTab, setSubTab] = useState<ContentSubTab>(activeSubTab);

  useEffect(() => {
    setSubTab(activeSubTab);
  }, [activeSubTab]);

  const handleSelect = (next: ContentSubTab) => {
    setSubTab(next);
    onSubTabChange?.(next);
  };

  const subTabs: { k: ContentSubTab; l: string }[] = [
    { k: "master", l: "Data Master (Wilayah & Kategori)" },
    { k: "banner", l: "Banner Beranda" },
    { k: "voucher", l: "Voucher Promo" },
    { k: "pengumuman", l: "Pengumuman Platform" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-2" role="tablist">
        {subTabs.map((st) => (
          <button
            key={st.k}
            type="button"
            role="tab"
            aria-selected={subTab === st.k}
            onClick={() => handleSelect(st.k)}
            className={`min-h-9 rounded-xl px-4 text-xs font-bold transition-colors ${
              subTab === st.k
                ? "bg-[#0b5ed7] text-white"
                : "bg-[var(--surface-2)] text-[var(--dim)] hover:text-[var(--text)]"
            }`}
          >
            {st.l}
          </button>
        ))}
      </div>
      <div>
        {subTab === "master" && <MasterDataTab />}
        {subTab === "banner" && <BannersTab />}
        {subTab === "voucher" && <CouponsTab />}
        {subTab === "pengumuman" && <AnnouncementForm />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ Keuangan (bagian Panel Superadmin)

function KeuanganSection() {
  const { token, me } = useApp();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<"hari" | "bulan" | "tahun">("bulan");
  const [anchor, setAnchor] = useState(() => new Date().toISOString().slice(0, 10));
  const report = useQuery({
    queryKey: ["super-report", token, period, anchor],
    queryFn: () => api.incomeReport({ sessionToken: token!, period, anchor }),
    enabled: token != null,
  });
  const [txStatus, setTxStatus] = useState<"menunggu" | "terverifikasi" | "gagal" | "">("menunggu");
  const txs = useQuery({
    queryKey: ["super-txs", token, txStatus],
    queryFn: () =>
      api.listTransactionsAdmin({
        sessionToken: token!,
        status: txStatus === "" ? undefined : txStatus,
      }),
    enabled: token != null,
  });
  const shares = useQuery({
    queryKey: ["super-shares", token],
    queryFn: () => api.listRevenueSharesAdmin({ sessionToken: token! }),
    enabled: token != null,
  });
  const verifyMut = useMutation({
    mutationFn: async (args: { transactionId: number; approve: boolean }) =>
      await api.verifyPayment({ sessionToken: token!, ...args }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["super-txs"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["super-report"] });
    },
  });
  const shareMut = useMutation({
    mutationFn: async (args: { id: number; status: "tercatat" | "ditagih" | "lunas" }) =>
      await api.setRevenueShareStatus({ sessionToken: token!, ...args }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["super-shares"] }),
  });

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Panel keuangan tersedia untuk superadmin yang masuk." />
      </div>
    );
  }
  const r = report.data;
  const chartData = r
    ? [
        { sumber: "Iklan kos", nilai: r.iklanKos },
        { sumber: "Boost barang", nilai: r.boostBarang },
        { sumber: "Slot barang", nilai: r.slotBarang },
        { sumber: "Promo jasa", nilai: r.promoJasa },
        { sumber: "Bagi hasil", nilai: r.bagiHasilPlatform },
        { sumber: "Pendapatan jasa", nilai: r.pendapatanJasa },
      ]
    : [];
  return (
    <>
      <section className="mt-6 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <SectionTitle>Keuangan — laporan pendapatan</SectionTitle>
        <div className="grid grid-cols-[1fr_1fr] gap-2">
          <div>
            <label htmlFor="fin-period" className={labelCls}>Periode</label>
            <select id="fin-period" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} className={inputCls}>
              <option value="hari">Harian</option>
              <option value="bulan">Bulanan</option>
              <option value="tahun">Tahunan</option>
            </select>
          </div>
          <div>
            <label htmlFor="fin-anchor" className={labelCls}>Tanggal acuan</label>
            <input id="fin-anchor" {...FIELDS.incomeReport.anchor} type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} className={inputCls} />
          </div>
        </div>
        {r && (
          <>
            <p className="mt-3 text-sm font-bold text-[var(--text)]">{r.periodLabel}</p>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
              {[
                { l: "Iklan kos terverifikasi", v: r.iklanKos },
                { l: "Boost barang terverifikasi", v: r.boostBarang },
                { l: "Slot posting barang terverifikasi", v: r.slotBarang },
                { l: "Promo jasa terverifikasi", v: r.promoJasa },
                { l: "Bagi hasil platform (Pro)", v: r.bagiHasilPlatform },
                { l: "Pendapatan jasa (total pesanan selesai)", v: r.pendapatanJasa },
                { l: "Biaya operasional — gaji pekerja lapangan", v: r.biayaGaji },
                { l: "Pendapatan bersih (setelah biaya gaji)", v: r.pendapatanBersih },
              ].map((row) => (
                <div key={row.l} className="rounded-xl bg-[var(--surface-2)] p-3">
                  <dt className="text-[11px] font-bold text-[var(--dim)]">{row.l}</dt>
                  <dd className="text-base font-extrabold text-[var(--text)]">{rp(row.v)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-[var(--dim)]">
              {r.jumlahTransaksi} transaksi terverifikasi · total pembayaran masuk {rp(r.totalTransaksi)} · {r.jumlahPesananSelesai} pesanan jasa selesai · gaji pekerja lapangan tercatat {rp(r.biayaGaji)} · pendapatan bersih {rp(r.pendapatanBersih)} pada periode ini.
            </p>
            <p className="mt-1 text-xs text-[var(--dim)]">
              Dihitung berdasarkan tanggal kejadian: pembayaran dari tanggal terverifikasi, pendapatan jasa dari tanggal pesanan selesai, dan gaji dari periode gajinya (YYYY-MM).
            </p>
            <div className="mt-3 h-52" aria-label="Grafik pendapatan per sumber">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="sumber" tick={{ fontSize: 10 }} interval={0} angle={-12} textAnchor="end" height={44} />
                  <YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => `${Math.round(v / 1000)}rb`} width={44} />
                  <Tooltip formatter={(v) => [rp(Number(v ?? 0)), "Pendapatan"]} />
                  <Bar dataKey="nilai" fill="#0b5ed7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      <section className="mt-6">
        <SectionTitle>Transaksi pembayaran</SectionTitle>
        <div className="mb-3 flex gap-2" role="group" aria-label="Filter status transaksi">
          {[
            { v: "menunggu" as const, l: "Menunggu" },
            { v: "terverifikasi" as const, l: "Terverifikasi" },
            { v: "gagal" as const, l: "Gagal" },
            { v: "" as const, l: "Semua" },
          ].map((o) => (
            <button
              key={o.l}
              type="button"
              aria-pressed={txStatus === o.v}
              onClick={() => setTxStatus(o.v)}
              className={`min-h-9 rounded-full px-3 text-xs font-bold ${txStatus === o.v ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"}`}
            >
              {o.l}
            </button>
          ))}
        </div>
        {txs.data && txs.data.transactions.length === 0 && <p className="text-sm text-[var(--dim)]">Tidak ada transaksi pada filter ini.</p>}
        <ul className="space-y-2">
          {txs.data?.transactions.map((t) => (
            <li key={t.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
                {t.packageName}
                <Chip tone={t.status === "terverifikasi" ? "green" : t.status === "gagal" ? "red" : "orange"}>
                  {STATUS_LABEL[t.status] ?? t.status}
                </Chip>
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                {t.code} · {t.userName} · {t.targetLabel} · {rp(t.amount)} · {t.method} · {tanggalWaktu(t.createdAt)}
              </p>
              {t.proofUrl && (
                <a href={t.proofUrl} target="_blank" rel="noreferrer" className="mt-2 block h-24 w-32 overflow-hidden rounded-xl bg-[var(--surface-2)]">
                  <img src={t.proofUrl} alt={`Bukti pembayaran ${t.code}`} className="h-full w-full object-cover" />
                </a>
              )}
              {t.status === "menunggu" && (
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => verifyMut.mutate({ transactionId: t.id, approve: true })} disabled={verifyMut.isPending} className="min-h-10 flex-1 rounded-xl bg-[#137a3f] text-sm font-bold text-white disabled:opacity-50">
                    Verifikasi & aktifkan
                  </button>
                  <button type="button" onClick={() => verifyMut.mutate({ transactionId: t.id, approve: false })} disabled={verifyMut.isPending} className="min-h-10 flex-1 rounded-xl bg-[var(--surface-2)] text-sm font-bold text-[var(--danger)] disabled:opacity-50">
                    Tolak
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6">
        <SectionTitle>Bagi hasil Pro</SectionTitle>
        {shares.data && (
          <p className="mb-2 text-sm text-[var(--dim)]">
            {shares.data.totals.count} catatan · total bagian platform {rp(shares.data.totals.platform)}
          </p>
        )}
        <ul className="space-y-2">
          {shares.data?.shares.map((s) => (
            <li key={s.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <p className="flex items-start justify-between gap-2 text-sm font-bold text-[var(--text)]">
                {s.propertyTitle}
                <Chip tone={s.status === "lunas" ? "green" : s.status === "ditagih" ? "orange" : "default"}>
                  {STATUS_LABEL[s.status] ?? s.status}
                </Chip>
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                Pemilik {s.ownerName} · sewa {rp(s.rentAmount)} · platform {s.platformPercent}% = {rp(s.platformAmount)} · {tanggal(s.createdAt)}
              </p>
              {s.note && <p className="mt-0.5 text-xs text-[var(--text)]">{s.note}</p>}
              <div className="mt-2 flex gap-2">
                {(["tercatat", "ditagih", "lunas"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => shareMut.mutate({ id: s.id, status: st })}
                    aria-pressed={s.status === st}
                    className={`min-h-9 rounded-lg px-3 text-xs font-bold ${s.status === st ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
                  >
                    {STATUS_LABEL[st]}
                  </button>
                ))}
              </div>
            </li>
          ))}
          {shares.data && shares.data.shares.length === 0 && <li className="text-sm text-[var(--dim)]">Belum ada catatan bagi hasil.</li>}
        </ul>
      </section>
    </>
  );
}

// ------------------------------------------------------------ Superadmin

const SETTING_LABELS: Record<string, string> = {
  harga_highlight_7: "Harga Kos Highlight 7 hari (Rp)",
  harga_highlight_30: "Harga Kos Highlight 30 hari (Rp)",
  harga_premium_30: "Harga Kos Premium 30 hari (Rp)",
  harga_homepage_kos_7: "Harga Kos Halaman Utama 7 hari (Rp)",
  harga_boost_7: "Harga Boost Barang 7 hari (Rp)",
  harga_boost_30: "Harga Boost Barang 30 hari (Rp)",
  harga_homepage_barang: "Harga Barang Halaman Utama (Rp)",
  harga_paket_10_boost: "Harga Paket 10 Boost (Rp)",
  bagi_hasil_persen: "Bagi hasil Pro — bagian platform dari sewa bulan pertama (%)",
  batas_listing_gratis: "Batas listing gratis Pemilik Biasa",
  batas_posting_barang_gratis: "Batas posting barang gratis per penjual",
  harga_slot_barang: "Harga slot posting barang tambahan (Rp per barang)",
  maks_foto_kos: "Maks. foto per listing kos",
  maks_foto_barang: "Maks. foto per barang",
};

// Logo aplikasi + QRIS resmi pembayaran: diunggah Superadmin lewat
// uploadImage yang sama seperti foto lain; tampil di header & halaman
// masuk (logo) dan di halaman pembayaran promo/slot (QRIS + nama pemilik
// rekening). Kosong = belum diatur, alur pembayaran manual tetap berjalan.
function BrandingSection() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const branding = useQuery({
    queryKey: ["branding-settings", token],
    queryFn: () => api.getBrandingSettings({ sessionToken: token! }),
    enabled: token != null,
  });
  const [logoKeys, setLogoKeys] = useState<string[]>([]);
  const [logoUrls, setLogoUrls] = useState<(string | null)[]>([]);
  const [qrisKeys, setQrisKeys] = useState<string[]>([]);
  const [qrisUrls, setQrisUrls] = useState<(string | null)[]>([]);
  const [qrisName, setQrisName] = useState("");
  const [seeded, setSeeded] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const data = branding.data;
  useEffect(() => {
    if (data && !seeded) {
      setLogoKeys(data.logoBlobKey ? [data.logoBlobKey] : []);
      setLogoUrls(data.logoUrl ? [data.logoUrl] : []);
      setQrisKeys(data.qrisBlobKey ? [data.qrisBlobKey] : []);
      setQrisUrls(data.qrisUrl ? [data.qrisUrl] : []);
      setQrisName(data.qrisAccountName);
      setSeeded(true);
    }
  }, [data, seeded]);

  const saveMut = useMutation({
    mutationFn: async () =>
      await api.updateBranding({
        sessionToken: token!,
        logoBlobKey: logoKeys[0] ?? "",
        qrisBlobKey: qrisKeys[0] ?? "",
        qrisAccountName: qrisName.trim(),
      }),
    onSuccess: () => {
      setMsg("Logo & QRIS tersimpan.");
      void queryClient.invalidateQueries({ queryKey: ["branding-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Gagal menyimpan logo & QRIS."),
  });

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setMsg(null);
        saveMut.mutate();
      }}
      className="mt-4 space-y-3 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]"
    >
      <SectionTitle>Logo aplikasi & QRIS pembayaran</SectionTitle>
      <p className="-mt-2 text-xs text-[var(--dim)]">
        Logo tampil di bagian atas aplikasi dan halaman masuk. Gambar QRIS beserta nama pemilik
        rekening tampil di halaman pembayaran promo dan slot posting. Hapus gambar lalu simpan
        untuk mengosongkannya lagi — tanpa QRIS, pembayaran tetap berjalan manual (transfer +
        unggah bukti + verifikasi Superadmin).
      </p>
      <PhotoUploader
        label="Logo aplikasi"
        max={1}
        keys={logoKeys}
        urls={logoUrls}
        onChange={(k, u) => { setLogoKeys(k); setLogoUrls(u); }}
      />
      <PhotoUploader
        label="Gambar QRIS resmi"
        max={1}
        keys={qrisKeys}
        urls={qrisUrls}
        onChange={(k, u) => { setQrisKeys(k); setQrisUrls(u); }}
      />
      <div>
        <label htmlFor="branding-qris-name" className={labelCls}>Nama pemilik rekening / QRIS</label>
        <input
          id="branding-qris-name"
          {...FIELDS.updateBranding.qrisAccountName}
          value={qrisName}
          onChange={(e) => setQrisName(e.target.value)}
          placeholder="cth. PT Ada Kamar Indonesia"
          className={inputCls}
        />
      </div>
      {msg && <p className="text-xs font-bold text-[var(--dim)]">{msg}</p>}
      <PrimaryButton type="submit" disabled={saveMut.isPending || !seeded}>Simpan logo & QRIS</PrimaryButton>
    </form>
  );
}



function RoleEditor() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const users = useQuery({
    queryKey: ["admin-users", token, query],
    queryFn: () => api.listUsersAdmin({ sessionToken: token!, query }),
    enabled: token != null,
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [tier, setTier] = useState<"biasa" | "pro">("biasa");
  const [msg, setMsg] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () =>
      await api.setUserRolesAdmin({
        sessionToken: token!,
        userId: selected!,
        roles: roles as ("member" | "pemilik" | "penjual" | "admin" | "superadmin")[],
        ownerTier: roles.includes("pemilik") ? tier : undefined,
      }),
    onSuccess: () => {
      setMsg("Peran tersimpan.");
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Gagal menyimpan peran."),
  });
  const ALL_ROLES = ["member", "pemilik", "penjual", "admin", "superadmin"];
  return (
    <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
      <SectionTitle>Ubah peran akun</SectionTitle>
      <label className="sr-only" htmlFor="role-search">Cari akun untuk diubah perannya</label>
      <input id="role-search" {...FIELDS.listUsersAdmin.query} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama/email akun…" className={`${inputCls} min-h-11`} />
      <ul className="mt-2 space-y-1">
        {users.data?.users.slice(0, 8).map((u) => (
          <li key={u.id}>
            <button
              type="button"
              onClick={() => {
                setSelected(u.id);
                setRoles(u.roles);
                setTier(u.ownerTier === "pro" ? "pro" : "biasa");
                setMsg(null);
              }}
              aria-pressed={selected === u.id}
              className={`min-h-10 w-full rounded-xl px-3 text-left text-sm font-bold ${selected === u.id ? "bg-[#eaf2fe] text-[var(--accent)]" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
            >
              {u.name} — {u.email}
            </button>
          </li>
        ))}
      </ul>
      {selected != null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setMsg(null);
            if (roles.length === 0) {
              setMsg("Pilih minimal satu peran.");
              return;
            }
            mut.mutate();
          }}
          className="mt-3 space-y-3"
        >
          <div className="flex flex-wrap gap-2">
            {ALL_ROLES.map((r) => {
              const on = roles.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setRoles(on ? roles.filter((x) => x !== r) : [...roles, r])}
                  className={`min-h-9 rounded-full px-3 text-xs font-bold ${on ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface-2)] text-[var(--text)]"}`}
                >
                  {r}
                </button>
              );
            })}
          </div>
          {roles.includes("pemilik") && (
            <div>
              <label htmlFor="role-tier" className={labelCls}>Tingkat pemilik</label>
              <select id="role-tier" value={tier} onChange={(e) => setTier(e.target.value as "biasa" | "pro")} className={inputCls}>
                <option value="biasa">Biasa (gratis)</option>
                <option value="pro">Pro (bagi hasil)</option>
              </select>
            </div>
          )}
          {msg && <p className="text-xs font-bold text-[var(--dim)]">{msg}</p>}
          <PrimaryButton type="submit" disabled={mut.isPending}>Simpan peran</PrimaryButton>
        </form>
      )}
    </section>
  );
}

function StaffRolesSection() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const [staff, setStaff] = useState({ name: "", email: "", phone: "", password: "", role: "admin" });
  const [staffMsg, setStaffMsg] = useState<string | null>(null);
  const staffMut = useMutation({
    mutationFn: async () =>
      await api.createStaffAccount({
        sessionToken: token!,
        name: staff.name.trim(),
        email: staff.email.trim(),
        phone: staff.phone,
        password: staff.password,
        roles: [staff.role as "admin" | "pemilik" | "penjual" | "member" | "superadmin"],
        ownerTier: staff.role === "pemilik" ? "biasa" : undefined,
      }),
    onSuccess: () => {
      setStaffMsg("Akun berhasil dibuat.");
      setStaff({ name: "", email: "", phone: "", password: "", role: "admin" });
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
    onError: (e) => setStaffMsg(e instanceof Error ? e.message : "Gagal membuat akun."),
  });

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setStaffMsg(null);
          if (staff.name.trim().length < 2) {
            setStaffMsg("Isi nama akun.");
            return;
          }
          if (staff.password.length < 8) {
            setStaffMsg("Kata sandi awal minimal 8 karakter.");
            return;
          }
          staffMut.mutate();
        }}
        className="space-y-3 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]"
      >
        <SectionTitle>Buat akun (termasuk staf)</SectionTitle>
        <p className="-mt-2 text-xs text-[var(--dim)]">
          Peran Admin dan Superadmin hanya dibuat dari sini — tidak ada pendaftaran mandiri untuk staf.
          Sampaikan kata sandi awal ke pemilik akun lewat jalur aman Anda sendiri.
        </p>
        <div>
          <label htmlFor="staff-name" className={labelCls}>Nama</label>
          <input id="staff-name" {...FIELDS.createStaffAccount.name} value={staff.name} onChange={(e) => setStaff({ ...staff, name: e.target.value })} className={inputCls} />
        </div>
        <div>
          <label htmlFor="staff-email" className={labelCls}>Email</label>
          <input id="staff-email" {...FIELDS.createStaffAccount.email} value={staff.email} onChange={(e) => setStaff({ ...staff, email: e.target.value })} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="staff-phone" className={labelCls}>Nomor HP</label>
            <input id="staff-phone" {...FIELDS.createStaffAccount.phone} value={staff.phone} onChange={(e) => setStaff({ ...staff, phone: e.target.value })} className={inputCls} inputMode="tel" />
          </div>
          <div>
            <label htmlFor="staff-role" className={labelCls}>Peran utama</label>
            <select id="staff-role" value={staff.role} onChange={(e) => setStaff({ ...staff, role: e.target.value })} className={inputCls}>
              <option value="admin">Admin</option>
              <option value="superadmin">Superadmin</option>
              <option value="pemilik">Pemilik kos</option>
              <option value="penjual">Penjual</option>
              <option value="member">Member</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="staff-password" className={labelCls}>Kata sandi awal</label>
          <input id="staff-password" {...FIELDS.createStaffAccount.password} value={staff.password} onChange={(e) => setStaff({ ...staff, password: e.target.value })} className={inputCls} autoComplete="new-password" />
        </div>
        {staffMsg && <p className="text-xs font-bold text-[var(--dim)]">{staffMsg}</p>}
        <PrimaryButton type="submit" disabled={staffMut.isPending}>Buat akun</PrimaryButton>
      </form>

      <RoleEditor />
    </div>
  );
}

function SettingsAuditSection() {
  const { token, boot } = useApp();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const settingsMut = useMutation({
    mutationFn: async () => {
      const nums: Record<string, number> = {};
      for (const [k, v] of Object.entries(values)) {
        if (v !== "") nums[k] = Number(v);
      }
      return await api.updateSettings({ sessionToken: token!, values: nums });
    },
    onSuccess: () => {
      setSettingsMsg("Pengaturan tersimpan.");
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (e) => setSettingsMsg(e instanceof Error ? e.message : "Gagal menyimpan."),
  });

  const logs = useQuery({
    queryKey: ["audit-logs", token],
    queryFn: () => api.listAuditLogs({ sessionToken: token!, limit: 100 }),
    enabled: token != null,
  });

  const settings = boot?.settings ?? {};

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setSettingsMsg(null);
          settingsMut.mutate();
        }}
        className="space-y-3 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]"
      >
        <SectionTitle>Pengaturan sistem &amp; harga</SectionTitle>
        <p className="-mt-2 text-xs text-[var(--dim)]">
          Semua harga dan persentase di sini adalah nilai yang berlaku saat ini dan bisa diubah kapan saja.
          Angka awal mengikuti usulan PRD Bab 9 (belum keputusan final).
        </p>
        {Object.entries(SETTING_LABELS).map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`set-${key}`} className={labelCls}>{label}</label>
            <input
              id={`set-${key}`}
              {...FIELDS.updateSettings.values}
              inputMode="numeric"
              value={values[key] ?? String(settings[key] ?? 0)}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              className={inputCls}
            />
          </div>
        ))}
        {settingsMsg && <p className="text-xs font-bold text-[var(--dim)]">{settingsMsg}</p>}
        <PrimaryButton type="submit" disabled={settingsMut.isPending}>Simpan pengaturan</PrimaryButton>
      </form>

      <section>
        <SectionTitle>Audit log aktivitas staf</SectionTitle>
        {logs.data && logs.data.logs.length === 0 && <p className="text-sm text-[var(--dim)]">Belum ada aktivitas staf tercatat.</p>}
        <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
          {logs.data?.logs.map((l) => (
            <li key={l.id} className="p-3">
              <p className="text-sm font-bold text-[var(--text)]">{l.action.replaceAll("_", " ")}</p>
              <p className="text-xs text-[var(--dim)]">{l.actorName} · {tanggalWaktu(l.createdAt)}{l.detail ? ` · ${l.detail}` : ""}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function StaffDashboardScreen({
  initialTab,
  defaultToSuperIfSuper,
}: {
  initialTab?: string;
  defaultToSuperIfSuper?: boolean;
}) {
  const { token, me } = useApp();
  const isSuper = me?.roles.includes("superadmin") ?? false;

  const resolveTab = (t?: string): StaffTabKey => {
    if (!t) return defaultToSuperIfSuper && isSuper ? "keuangan" : "statistik";
    if (t === "laporan") return "moderasi";
    if (t === "master" || t === "banner" || t === "voucher") return "konten";
    if (["keuangan", "staf", "pengaturan"].includes(t)) {
      return isSuper ? (t as StaffTabKey) : "statistik";
    }
    if (["statistik", "moderasi", "verifikasi", "jasa", "konten", "pengguna"].includes(t)) {
      return t as StaffTabKey;
    }
    return "statistik";
  };

  const [tab, setTab] = useState<StaffTabKey>(() => resolveTab(initialTab));
  const [contentSubTab, setContentSubTab] = useState<ContentSubTab>(() => {
    if (initialTab === "banner") return "banner";
    if (initialTab === "voucher") return "voucher";
    return "master";
  });
  const [modSubTab, setModSubTab] = useState<"listing" | "laporan">(() => {
    return initialTab === "laporan" ? "laporan" : "listing";
  });

  const overview = useQuery({
    queryKey: ["staff-overview", token],
    queryFn: () => api.staffOverview({ sessionToken: token! }),
    enabled: token != null,
  });

  if (!token || !me) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Panel staf tersedia untuk staf yang masuk." />
      </div>
    );
  }

  const isStaff = me.roles.includes("admin") || isSuper;
  if (!isStaff) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title="Akses Terbatas"
          body="Halaman ini hanya dapat diakses oleh staf terdaftar (Admin atau Superadmin)."
        />
      </div>
    );
  }

  const o = overview.data;

  const tabs: { k: StaffTabKey; l: string; badge?: number }[] = [
    { k: "statistik", l: "Statistik" },
    {
      k: "moderasi",
      l: "Moderasi & Laporan",
      badge: o ? o.pendingProperties + o.pendingItems + o.newReports : undefined,
    },
    {
      k: "verifikasi",
      l: "Verifikasi KTP",
      badge: o && o.pendingVerifications > 0 ? o.pendingVerifications : undefined,
    },
    { k: "jasa", l: "Kelola Jasa" },
    { k: "konten", l: "Master Data & Konten" },
    { k: "pengguna", l: "Pengguna" },
    ...(isSuper
      ? [
          {
            k: "keuangan" as const,
            l: "Keuangan",
            badge: o && o.pendingPayments > 0 ? o.pendingPayments : undefined,
          },
          { k: "staf" as const, l: "Staf & Role" },
          { k: "pengaturan" as const, l: "Pengaturan & Audit" },
        ]
      : []),
  ];

  return (
    <div className="px-4 pb-8 pt-4">
      {/* Header Mobile-Friendly */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold text-[var(--text)]">Dashboard Staf</h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                isSuper ? "bg-purple-600 text-white" : "bg-[#0b5ed7] text-white"
              }`}
            >
              {isSuper ? "Superadmin" : "Admin"}
            </span>
          </div>
          <p className="text-xs text-[var(--dim)]">
            Masuk sebagai <strong className="text-[var(--text)]">{me.name}</strong> ({me.email})
          </p>
        </div>
      </div>

      {/* Ringkasan Statistik Utama */}
      {o && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { v: o.users, l: "Pengguna" },
            { v: o.propertiesActive, l: "Kos aktif" },
            { v: o.roomsAvailable, l: "Kamar siap" },
            { v: o.itemsActive, l: "Barang aktif" },
            { v: o.providers, l: "Layanan jasa" },
            { v: o.pendingPayments, l: "Bayar tunggu", accent: isSuper && o.pendingPayments > 0 },
          ].map((s) => (
            <div
              key={s.l}
              className={`rounded-2xl bg-[var(--surface)] p-2.5 text-center ring-1 ${
                s.accent ? "ring-[var(--accent)]" : "ring-[var(--border)]"
              }`}
            >
              <p
                className={`text-lg font-extrabold ${
                  s.accent ? "text-[var(--accent)]" : "text-[var(--text)]"
                }`}
              >
                {s.v}
              </p>
              <p className="text-[10px] font-bold text-[var(--dim)]">{s.l}</p>
            </div>
          ))}
        </div>
      )}

      {/* Antrean Tunggu Tindakan Cepat */}
      {o && (
        <section
          aria-label="Info antrean staf"
          className="mt-3 rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]"
        >
          <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--dim)]">
            Antrean Menunggu Tindakan
          </p>
          <ul className="mt-2 space-y-2">
            <li className="flex items-center justify-between gap-2">
              <p className="text-xs text-[var(--text)]">
                <span className="font-extrabold text-[var(--accent)]">{o.pendingVerifications}</span> KTP
                menunggu verifikasi
              </p>
              <button
                type="button"
                onClick={() => setTab("verifikasi")}
                className="min-h-8 shrink-0 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)]"
              >
                Periksa
              </button>
            </li>
            <li className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
              <p className="text-xs text-[var(--text)]">
                <span className="font-extrabold text-[var(--accent)]">
                  {o.pendingProperties + o.pendingItems}
                </span>{" "}
                listing &middot;{" "}
                <span className="font-extrabold text-[var(--accent)]">{o.newReports}</span> laporan baru
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTab("moderasi");
                    setModSubTab("listing");
                  }}
                  className="min-h-8 shrink-0 rounded-lg bg-[var(--surface-2)] px-2.5 text-xs font-bold text-[var(--text)]"
                >
                  Listing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("moderasi");
                    setModSubTab("laporan");
                  }}
                  className="min-h-8 shrink-0 rounded-lg bg-[var(--surface-2)] px-2.5 text-xs font-bold text-[var(--text)]"
                >
                  Laporan
                </button>
              </div>
            </li>
            {isSuper && (
              <li className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                <p className="text-xs text-[var(--text)]">
                  <span className="font-extrabold text-[var(--accent)]">{o.pendingPayments}</span>{" "}
                  pembayaran menunggu verifikasi
                </p>
                <button
                  type="button"
                  onClick={() => setTab("keuangan")}
                  className="min-h-8 shrink-0 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]"
                >
                  Keuangan
                </button>
              </li>
            )}
          </ul>
        </section>
      )}

      {/* Navigasi Tab Mobile-Friendly Scrollable */}
      <div className="mt-4 flex gap-1.5 overflow-x-auto pb-2" role="tablist" aria-label="Menu navigasi dashboard staf">
        {tabs.map((t) => (
          <button
            key={t.k}
            role="tab"
            aria-selected={tab === t.k}
            type="button"
            onClick={() => setTab(t.k)}
            className={`min-h-9 shrink-0 rounded-full px-3.5 text-xs font-bold transition-colors ${
              tab === t.k
                ? "bg-[#0b5ed7] text-white"
                : "bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"
            }`}
          >
            {t.l}
            {t.badge != null && t.badge > 0 ? (
              <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                tab === t.k ? "bg-white/25 text-white" : "bg-[var(--accent)] text-[var(--accent-ink)]"
              }`}>
                {t.badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* Konten Tab */}
      <div className="mt-4">
        {tab === "statistik" && <KosStatsTab />}
        {tab === "moderasi" && (
          <ModerationReportsTab
            activeSubTab={modSubTab}
            onSubTabChange={setModSubTab}
            pendingListingsCount={o ? o.pendingProperties + o.pendingItems : undefined}
            pendingReportsCount={o?.newReports}
          />
        )}
        {tab === "verifikasi" && <VerificationsTab />}
        {tab === "jasa" && <JasaTab />}
        {tab === "konten" && (
          <ContentMasterTab
            activeSubTab={contentSubTab}
            onSubTabChange={setContentSubTab}
          />
        )}
        {tab === "pengguna" && <UsersTab />}
        {isSuper && tab === "keuangan" && <KeuanganSection />}
        {isSuper && tab === "staf" && <StaffRolesSection />}
        {isSuper && tab === "pengaturan" && (
          <>
            <BrandingSection />
            <SettingsAuditSection />
          </>
        )}
      </div>
    </div>
  );
}

export function AdminScreen({ initialTab }: { initialTab?: any }) {
  return <StaffDashboardScreen initialTab={initialTab} />;
}

export function SuperScreen() {
  return <StaffDashboardScreen initialTab="keuangan" defaultToSuperIfSuper />;
}
