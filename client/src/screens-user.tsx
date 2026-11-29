import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields";
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { STATUS_LABEL, rp, tanggal, tanggalWaktu, useApp } from "./lib";
import {
BarangCard,
Chip,
EmptyState,
FieldError,
GhostButton,
KosCard,
PrimaryButton,
SectionTitle,
inputCls,
labelCls,
} from "./ui";

const FIELDS = actionFields<typeof Actions>();

// ------------------------------------------------------------ autentikasi

export function AuthScreen({ mode }: { mode: "login" | "register" | "setup" }) {
  const { setToken, go } = useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: async () => {
      if (mode === "setup") {
        return await api.setupSuperadmin({ name, email, phone, password });
      }
      if (mode === "register") {
        return await api.register({ name, email, phone, password });
      }
      return await api.login({ email, password });
    },
    onSuccess: (res) => {
      setToken(res.token);
      void queryClient.invalidateQueries();
      go({ name: "account" });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal. Coba lagi."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode !== "login" && name.trim().length < 2) {
      setError("Isi nama lengkap Anda.");
      return;
    }
    if (mode === "register" && phone.trim().length < 6) {
      setError("Isi nomor HP yang bisa dihubungi.");
      return;
    }
    if (mode !== "login" && password.length < 8) {
      setError("Kata sandi minimal 8 karakter.");
      return;
    }
    mut.mutate();
  }

  const title =
    mode === "setup" ? "Buat akun Superadmin pertama" : mode === "register" ? "Daftar akun baru" : "Masuk ke adakamar.id";
  return (
    <div className="mx-auto max-w-md px-4 pb-8 pt-6">
      <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text)]">{title}</h1>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {mode === "setup"
          ? "Aplikasi baru pertama kali dibuka. Akun ini mengelola seluruh sistem; peran staf lain dibuat dari panel Superadmin."
          : mode === "register"
            ? "Satu akun untuk semua peran: pencari kos, pemilik, dan penjual."
            : "Selamat datang kembali."}
      </p>
      <form onSubmit={submit} className="mt-5 space-y-3">
        {mode !== "login" && (
          <div>
            <label htmlFor="auth-name" className={labelCls}>Nama lengkap</label>
            {mode === "setup" ? (
              <input id="auth-name" {...FIELDS.setupSuperadmin.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} autoComplete="name" />
            ) : (
              <input id="auth-name" {...FIELDS.register.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} autoComplete="name" />
            )}
          </div>
        )}
        <div>
          <label htmlFor="auth-email" className={labelCls}>Email</label>
          {mode === "login" ? (
            <input id="auth-email" {...FIELDS.login.email} value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoComplete="email" />
          ) : mode === "setup" ? (
            <input id="auth-email" {...FIELDS.setupSuperadmin.email} value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoComplete="email" />
          ) : (
            <input id="auth-email" {...FIELDS.register.email} value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoComplete="email" />
          )}
        </div>
        {mode !== "login" && (
          <div>
            <label htmlFor="auth-phone" className={labelCls}>Nomor HP / WhatsApp</label>
            {mode === "setup" ? (
              <input id="auth-phone" {...FIELDS.setupSuperadmin.phone} value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} autoComplete="tel" inputMode="tel" />
            ) : (
              <input id="auth-phone" {...FIELDS.register.phone} value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} autoComplete="tel" inputMode="tel" />
            )}
          </div>
        )}
        <div>
          <label htmlFor="auth-password" className={labelCls}>Kata sandi</label>
          {mode === "login" ? (
            <input id="auth-password" {...FIELDS.login.password} value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} autoComplete="current-password" />
          ) : mode === "setup" ? (
            <input id="auth-password" {...FIELDS.setupSuperadmin.password} value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} autoComplete="new-password" />
          ) : (
            <input id="auth-password" {...FIELDS.register.password} value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} autoComplete="new-password" />
          )}
          {mode !== "login" && <p className="mt-1 text-xs text-[var(--dim)]">Minimal 8 karakter.</p>}
        </div>
        <FieldError msg={error} />
        <PrimaryButton type="submit" disabled={mut.isPending}>
          {mut.isPending ? "Memproses…" : mode === "setup" ? "Buat Superadmin & Masuk" : mode === "register" ? "Daftar" : "Masuk"}
        </PrimaryButton>
      </form>
      {mode === "login" && (
        <div className="mt-5">
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-[var(--border)]" />
            <span className="text-xs font-bold text-[var(--dim)]">atau</span>
            <span className="h-px flex-1 bg-[var(--border)]" />
          </div>
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="mt-3 flex min-h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[var(--surface)] px-4 text-sm font-bold text-[var(--dim)] ring-1 ring-[var(--border)]"
          >
            <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--surface-2)] text-xs font-extrabold text-[var(--text)]">G</span>
            Masuk dengan Google (belum aktif)
          </button>
          <p className="mt-2 text-center text-xs leading-relaxed text-[var(--dim)]">
            Masuk dengan Google belum bisa dipakai: Client ID Google belum diisi Superadmin di Pengaturan.
            Untuk sementara, masuk dengan email dan kata sandi di atas.
          </p>
        </div>
      )}
      {mode === "login" && (
        <p className="mt-4 text-center text-sm text-[var(--dim)]">
          Belum punya akun?{" "}
          <button type="button" onClick={() => go({ name: "auth", mode: "register" })} className="font-bold text-[var(--accent)]">
            Daftar di sini
          </button>
        </p>
      )}
      {mode === "register" && (
        <p className="mt-4 text-center text-sm text-[var(--dim)]">
          Sudah punya akun?{" "}
          <button type="button" onClick={() => go({ name: "auth", mode: "login" })} className="font-bold text-[var(--accent)]">
            Masuk
          </button>
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------ favorit & bandingkan

export function FavoritesScreen() {
  const { token, go } = useApp();
  const favs = useQuery({
    queryKey: ["favorites", token],
    queryFn: () => api.listFavorites({ sessionToken: token! }),
    enabled: token != null,
  });
  if (!token) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title="Masuk untuk melihat favorit"
          body="Simpan kos dan barang yang menarik, lalu bandingkan sebelum memutuskan."
          action={
            <button type="button" onClick={() => go({ name: "auth", mode: "login" })} className="min-h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]">
              Masuk
            </button>
          }
        />
      </div>
    );
  }
  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="mb-4 text-xl font-extrabold text-[var(--text)]">Favorit saya</h1>
      {favs.isPending && <p className="text-sm text-[var(--dim)]">Memuat favorit…</p>}
      {favs.data && favs.data.kos.length === 0 && favs.data.barang.length === 0 && (
        <EmptyState title="Belum ada favorit" body="Tekan tombol Favorit pada kos atau barang untuk menyimpannya di sini." />
      )}
      {favs.data && favs.data.kos.length > 0 && (
        <section className="mb-6">
          <SectionTitle>Kos favorit</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            {favs.data.kos.map((c) => (
              <KosCard key={c.id} card={c} />
            ))}
          </div>
        </section>
      )}
      {favs.data && favs.data.barang.length > 0 && (
        <section>
          <SectionTitle>Barang favorit</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            {favs.data.barang.map((b) => (
              <div key={b.id} className="relative">
                <BarangCard
                  item={{
                    id: b.id,
                    title: b.title,
                    price: b.price,
                    condition: b.condition,
                    categoryName: null,
                    cityName: b.cityName,
                    districtName: null,
                    photoUrl: b.photoUrl,
                    promoted: false,
                    sellerName: "",
                    shopName: "",
                  }}
                />
                {b.status === "terjual" && (
                  <span className="absolute right-2 top-2">
                    <Chip tone="red">Sudah terjual</Chip>
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function CompareScreen() {
  const { compareIds, toggleCompare, go } = useApp();
  const compare = useQuery({
    queryKey: ["compare", compareIds],
    queryFn: () => api.compareProperties({ ids: compareIds }),
    enabled: compareIds.length > 0,
  });
  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="mb-1 text-xl font-extrabold text-[var(--text)]">Bandingkan kos</h1>
      <p className="mb-4 text-sm text-[var(--dim)]">Maksimal 3 kos berdampingan: harga, fasilitas, dan ketersediaan.</p>
      {compareIds.length === 0 && (
        <EmptyState
          title="Belum ada kos yang dibandingkan"
          body="Tekan tombol Bandingkan pada kartu kos (maksimal 3) untuk melihatnya berdampingan di sini."
          action={
            <button type="button" onClick={() => go({ name: "search", tab: "kos" })} className="min-h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]">
              Cari kos
            </button>
          }
        />
      )}
      {compare.data && (
        <div className={`grid gap-3 ${compare.data.properties.length === 3 ? "grid-cols-3" : compare.data.properties.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
          {compare.data.properties.map((p) => (
            <article key={p.id} className="overflow-hidden rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
              {p.photoUrl && <img src={p.photoUrl} alt={p.title} className="aspect-[4/3] w-full object-cover" />}
              <div className="p-3">
                <p className="text-sm font-extrabold text-[var(--accent)]">{rp(p.effectiveMonthly)}/bln</p>
                <h3 className="mt-0.5 line-clamp-2 text-xs font-bold text-[var(--text)]">{p.title}</h3>
                <dl className="mt-2 space-y-1 text-[11px] text-[var(--dim)]">
                  <div><dt className="font-bold">Lokasi</dt><dd className="text-[var(--text)]">{[p.districtName, p.cityName].filter(Boolean).join(", ") || "—"}</dd></div>
                  <div><dt className="font-bold">Penghuni</dt><dd className="text-[var(--text)]">{p.genderType}</dd></div>
                  <div><dt className="font-bold">Kamar tersedia</dt><dd className="text-[var(--text)]">{p.availableRooms} / {p.totalRooms}</dd></div>
                  <div><dt className="font-bold">Tingkat</dt><dd className="text-[var(--text)]">{p.tier === "pro" ? "Pro (dikelola adakamar)" : "Biasa"}</dd></div>
                  <div><dt className="font-bold">Fasilitas</dt><dd className="text-[var(--text)]">{p.facilities.length > 0 ? p.facilities.join(", ") : "—"}</dd></div>
                </dl>
                <button
                  type="button"
                  onClick={() => go({ name: "property", id: p.id })}
                  aria-label={`Lihat detail ${p.title}`}
                  className="mt-3 min-h-9 w-full rounded-lg bg-[var(--accent)] text-xs font-bold text-[var(--accent-ink)]"
                >
                  Lihat detail
                </button>
                <button
                  type="button"
                  onClick={() => toggleCompare(p.id)}
                  className="mt-2 min-h-9 w-full rounded-lg bg-[var(--surface-2)] text-xs font-bold text-[var(--text)]"
                >
                  Keluarkan
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ akun

export function AccountScreen() {
  const { me, token, go, setToken, boot } = useApp();
  const queryClient = useQueryClient();
  const logoutMut = useMutation({
    mutationFn: async () => (token ? await api.logout({ sessionToken: token }) : { ok: true as const }),
    onSettled: () => {
      setToken(null);
      void queryClient.invalidateQueries();
      go({ name: "home" });
    },
  });

  if (!me) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title={boot?.needsSetup ? "Aplikasi belum disiapkan" : "Anda belum masuk"}
          body={
            boot?.needsSetup
              ? "Buat akun Superadmin pertama untuk mulai mengelola adakamar.id."
              : "Masuk untuk menyimpan favorit, memposting, chat, dan mengelola listing Anda."
          }
          action={
            <div className="flex gap-2">
              {boot?.needsSetup ? (
                <button type="button" onClick={() => go({ name: "auth", mode: "setup" })} className="min-h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]">
                  Buat Superadmin
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => go({ name: "auth", mode: "login" })} className="min-h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)]">
                    Masuk
                  </button>
                  <button type="button" onClick={() => go({ name: "auth", mode: "register" })} className="min-h-11 rounded-xl bg-[var(--surface)] px-5 text-sm font-bold text-[var(--text)] ring-1 ring-[var(--border)]">
                    Daftar
                  </button>
                </>
              )}
            </div>
          }
        />
      </div>
    );
  }

  const roles = me.roles;
  const menuItem = "flex min-h-12 w-full items-center justify-between rounded-2xl bg-[var(--surface)] px-4 text-left text-sm font-bold text-[var(--text)] ring-1 ring-[var(--border)]";
  return (
    <div className="px-4 pb-6 pt-4">
      <div className="rounded-3xl bg-[#0a2540] p-5 text-white">
        <p className="text-lg font-extrabold">{me.name}</p>
        <p className="text-sm text-white/80">{me.email}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {roles.map((r) => (
            <Chip key={r} tone="blue">{r === "pemilik" ? "Pemilik kos" : r === "penjual" ? "Penjual" : r === "admin" ? "Admin" : r === "superadmin" ? "Superadmin" : "Member"}</Chip>
          ))}
          {me.ownerTier && <Chip tone="orange">Pemilik {me.ownerTier === "pro" ? "Pro — bagi hasil" : "Biasa — gratis"}</Chip>}
          {me.verified && <Chip tone="green">Terverifikasi</Chip>}
        </div>
      </div>

      <div className="mt-5 space-y-2">
        <button type="button" className={menuItem} onClick={() => go({ name: "myOrders" })}>
          Pesanan saya <span className="text-[var(--dim)]">Pengajuan sewa & pesanan jasa</span>
        </button>
        <button type="button" className={menuItem} onClick={() => go({ name: "chats" })}>
          Chat saya <span className="text-[var(--dim)]">Percakapan dalam aplikasi</span>
        </button>
        <button type="button" className={menuItem} onClick={() => go({ name: "favorites" })}>
          Favorit <span className="text-[var(--dim)]">Kos & barang tersimpan</span>
        </button>
        <button type="button" className={menuItem} onClick={() => go({ name: "compare" })}>
          Bandingkan kos <span className="text-[var(--dim)]">Maksimal 3 kos</span>
        </button>
        <button type="button" className={menuItem} onClick={() => go({ name: "notifications" })}>
          Notifikasi{" "}
          {boot && boot.unreadNotifications > 0 && <Chip tone="orange">{boot.unreadNotifications} baru</Chip>}
        </button>
        <button type="button" className={menuItem} onClick={() => go({ name: "verify" })}>
          Verifikasi identitas <span className="text-[var(--dim)]">{me.verified ? "Sudah terverifikasi" : "Untuk pemilik & penjual"}</span>
        </button>
      </div>

      {roles.includes("pemilik") && (
        <>
          <h2 className="mb-2 mt-6 text-sm font-extrabold text-[var(--dim)]">Pengelolaan kos</h2>
          <div className="space-y-2">
            <button type="button" className={menuItem} onClick={() => go({ name: "owner" })}>
              Dashboard pemilik <span className="text-[var(--dim)]">Kos, leads, bagi hasil</span>
            </button>
          </div>
        </>
      )}
      {roles.includes("penjual") && (
        <>
          <h2 className="mb-2 mt-6 text-sm font-extrabold text-[var(--dim)]">Jualan</h2>
          <div className="space-y-2">
            <button type="button" className={menuItem} onClick={() => go({ name: "seller" })}>
              Barang saya <span className="text-[var(--dim)]">Kelola & boost</span>
            </button>
          </div>
        </>
      )}
      {(roles.includes("admin") || roles.includes("superadmin")) && (
        <>
          <h2 className="mb-2 mt-6 text-sm font-extrabold text-[var(--dim)]">Panel staf</h2>
          <div className="space-y-2">
            <button type="button" className={menuItem} onClick={() => go({ name: "admin" })}>
              Panel Admin <span className="text-[var(--dim)]">Moderasi, laporan, data master</span>
            </button>
            {roles.includes("superadmin") && (
              <button type="button" className={menuItem} onClick={() => go({ name: "super" })}>
                Panel Superadmin <span className="text-[var(--dim)]">Pembayaran, bagi hasil, akun staf, pengaturan</span>
              </button>
            )}
          </div>
        </>
      )}

      <ProfileForm />
      <div className="mt-6">
        <GhostButton onClick={() => logoutMut.mutate()}>Keluar (logout)</GhostButton>
      </div>
    </div>
  );
}

function ProfileForm() {
  const { me, token } = useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState(me?.name ?? "");
  const [phone, setPhone] = useState(me?.phone ?? "");
  const [whatsapp, setWhatsapp] = useState(me?.whatsapp ?? "");
  const [bio, setBio] = useState(me?.bio ?? "");
  const [shopName, setShopName] = useState(me?.shopName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: async () =>
      await api.updateProfile({
        sessionToken: token!,
        name,
        phone,
        whatsapp,
        bio,
        shopName,
      }),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan profil."),
  });
  const pwMut = useMutation({
    mutationFn: async () => await api.changePassword({ sessionToken: token!, oldPassword: oldPw, newPassword: newPw }),
    onSuccess: () => {
      setPwMsg("Kata sandi berhasil diganti.");
      setOldPw("");
      setNewPw("");
    },
    onError: (e) => setPwMsg(e instanceof Error ? e.message : "Gagal mengganti kata sandi."),
  });

  if (!me) return null;
  return (
    <div className="mt-6 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
      <h2 className="mb-3 text-base font-extrabold text-[var(--text)]">Profil saya</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setSaved(false);
          if (name.trim().length < 2) {
            setError("Nama minimal 2 karakter.");
            return;
          }
          mut.mutate();
        }}
        className="space-y-3"
      >
        <div>
          <label htmlFor="pf-name" className={labelCls}>Nama</label>
          <input id="pf-name" {...FIELDS.updateProfile.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="pf-phone" className={labelCls}>Nomor HP</label>
            <input id="pf-phone" {...FIELDS.updateProfile.phone} value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} inputMode="tel" />
          </div>
          <div>
            <label htmlFor="pf-wa" className={labelCls}>Nomor WhatsApp</label>
            <input id="pf-wa" {...FIELDS.updateProfile.whatsapp} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} className={inputCls} inputMode="tel" />
          </div>
        </div>
        <div>
          <label htmlFor="pf-shop" className={labelCls}>Nama toko (untuk penjual)</label>
          <input id="pf-shop" {...FIELDS.updateProfile.shopName} value={shopName} onChange={(e) => setShopName(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="pf-bio" className={labelCls}>Bio singkat</label>
          <textarea id="pf-bio" {...FIELDS.updateProfile.bio} value={bio} onChange={(e) => setBio(e.target.value)} rows={2} className={inputCls} />
        </div>
        <FieldError msg={error} />
        {saved && <p className="text-xs font-bold text-[#137a3f]">Profil tersimpan.</p>}
        <PrimaryButton type="submit" disabled={mut.isPending}>Simpan profil</PrimaryButton>
      </form>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPwMsg(null);
          if (newPw.length < 8) {
            setPwMsg("Kata sandi baru minimal 8 karakter.");
            return;
          }
          pwMut.mutate();
        }}
        className="mt-5 space-y-3 border-t border-[var(--border)] pt-4"
      >
        <h3 className="text-sm font-extrabold text-[var(--text)]">Ganti kata sandi</h3>
        <div>
          <label htmlFor="pf-oldpw" className={labelCls}>Kata sandi lama</label>
          <input id="pf-oldpw" {...FIELDS.changePassword.oldPassword} value={oldPw} onChange={(e) => setOldPw(e.target.value)} className={inputCls} autoComplete="current-password" />
        </div>
        <div>
          <label htmlFor="pf-newpw" className={labelCls}>Kata sandi baru</label>
          <input id="pf-newpw" {...FIELDS.changePassword.newPassword} value={newPw} onChange={(e) => setNewPw(e.target.value)} className={inputCls} autoComplete="new-password" />
        </div>
        {pwMsg && <p className="text-xs font-bold text-[var(--dim)]">{pwMsg}</p>}
        <PrimaryButton type="submit" disabled={pwMut.isPending}>Ganti kata sandi</PrimaryButton>
      </form>
    </div>
  );
}

// ------------------------------------------------------------ pesanan saya

export function MyOrdersScreen() {
  const { token, go } = useApp();
  const queryClient = useQueryClient();
  const bookings = useQuery({
    queryKey: ["my-bookings", token],
    queryFn: () => api.listMyBookings({ sessionToken: token! }),
    enabled: token != null,
  });
  const orders = useQuery({
    queryKey: ["my-service-orders", token],
    queryFn: () => api.listMyServiceOrders({ sessionToken: token! }),
    enabled: token != null,
  });
  const cancelBooking = useMutation({
    mutationFn: async (id: number) => await api.cancelBooking({ sessionToken: token!, bookingId: id }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-bookings"] }),
  });
  const cancelOrder = useMutation({
    mutationFn: async (id: number) => await api.cancelServiceOrder({ sessionToken: token!, orderId: id }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-service-orders"] }),
  });
  const [reviewFor, setReviewFor] = useState<number | null>(null);

  if (!token) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Pengajuan sewa dan pesanan jasa Anda tampil di sini setelah masuk." />
      </div>
    );
  }
  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="mb-4 text-xl font-extrabold text-[var(--text)]">Pesanan saya</h1>
      <section className="mb-6">
        <SectionTitle>Pengajuan sewa kos</SectionTitle>
        {bookings.data && bookings.data.bookings.length === 0 && (
          <p className="text-sm text-[var(--dim)]">Belum ada pengajuan sewa. Buka detail kos lalu tekan Ajukan Sewa.</p>
        )}
        <ul className="space-y-2">
          {bookings.data?.bookings.map((b) => (
            <li key={b.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => go({ name: "property", id: b.propertyId })} className="text-left text-sm font-bold text-[var(--text)]">
                  {b.propertyTitle}
                </button>
                <Chip tone={b.status === "diterima" ? "green" : b.status === "ditolak" || b.status === "dibatalkan" ? "red" : "orange"}>
                  {STATUS_LABEL[b.status] ?? b.status}
                </Chip>
              </div>
              <p className="mt-1 text-xs text-[var(--dim)]">
                Masuk {b.checkInDate || "—"} · {b.months} bulan · diajukan {tanggal(b.createdAt)}
              </p>
              {b.note && <p className="mt-1 text-xs text-[var(--text)]">{b.note}</p>}
              {b.status === "menunggu" && (
                <button
                  type="button"
                  onClick={() => cancelBooking.mutate(b.id)}
                  className="mt-2 min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]"
                >
                  Batalkan pengajuan
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <SectionTitle>Pesanan jasa</SectionTitle>
        {orders.data && orders.data.orders.length === 0 && (
          <p className="text-sm text-[var(--dim)]">Belum ada pesanan jasa. Pesan laundry atau cleaning dari halaman layanan jasa.</p>
        )}
        <ul className="space-y-2">
          {orders.data?.orders.map((o) => (
            <li key={o.id} className="rounded-2xl bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => go({ name: "provider", id: o.providerId })} className="text-left text-sm font-bold text-[var(--text)]">
                  {o.serviceName} — {o.providerName}
                </button>
                <Chip tone={o.status === "selesai" ? "green" : o.status === "dibatalkan" ? "red" : "orange"}>
                  {STATUS_LABEL[o.status] ?? o.status}
                </Chip>
              </div>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {o.qty} × · total {rp(o.total)} · jadwal {o.scheduleDate || "—"}
              </p>
              <div className="mt-2 flex gap-2">
                {(o.status === "menunggu" || o.status === "dikonfirmasi") && (
                  <button type="button" onClick={() => cancelOrder.mutate(o.id)} className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--danger)]">
                    Batalkan
                  </button>
                )}
                {o.status === "selesai" && !o.hasReview && (
                  <button type="button" onClick={() => setReviewFor(reviewFor === o.id ? null : o.id)} className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-ink)]">
                    Beri ulasan
                  </button>
                )}
                {o.hasReview && <span className="text-xs font-semibold text-[var(--dim)]">Sudah diulas</span>}
              </div>
              {reviewFor === o.id && <ReviewForm orderId={o.id} onDone={() => setReviewFor(null)} />}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ReviewForm({ orderId, onDone }: { orderId: number; onDone: () => void }) {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.createReview({ sessionToken: token!, orderId, rating, comment }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["my-service-orders"] });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Gagal menyimpan ulasan."),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        mut.mutate();
      }}
      className="mt-3 space-y-2 rounded-xl bg-[var(--surface-2)] p-3"
    >
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} bintang`}
            onClick={() => setRating(n)}
            className={`text-2xl ${n <= rating ? "text-[#ff7a1a]" : "text-[var(--border)]"}`}
          >
            ★
          </button>
        ))}
        <span className="ml-1 text-xs font-bold text-[var(--dim)]">{rating}/5</span>
      </div>
      <div>
        <label htmlFor={`review-comment-${orderId}`} className={labelCls}>Ulasan</label>
        <textarea id={`review-comment-${orderId}`} {...FIELDS.createReview.comment} value={comment} onChange={(e) => setComment(e.target.value)} rows={2} className={inputCls} placeholder="Ceritakan pengalaman Anda…" />
      </div>
      <FieldError msg={error} />
      <button type="submit" disabled={mut.isPending} className="min-h-10 w-full rounded-xl bg-[var(--accent)] text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50">
        Kirim ulasan
      </button>
    </form>
  );
}

// ------------------------------------------------------------ chat

export function ChatsScreen() {
  const { token, go } = useApp();
  const chats = useQuery({
    queryKey: ["conversations", token],
    queryFn: () => api.listConversations({ sessionToken: token! }),
    enabled: token != null,
  });
  if (!token) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Chat dalam aplikasi tersedia untuk pengguna yang masuk." />
      </div>
    );
  }
  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="mb-4 text-xl font-extrabold text-[var(--text)]">Chat saya</h1>
      {chats.data && chats.data.conversations.length === 0 && (
        <EmptyState title="Belum ada percakapan" body="Mulai chat dari halaman detail kos, barang, atau layanan jasa." />
      )}
      <ul className="space-y-2">
        {chats.data?.conversations.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => go({ name: "chat", conversationId: c.id })}
              className="w-full rounded-2xl bg-[var(--surface)] p-3 text-left ring-1 ring-[var(--border)]"
              aria-label={`Buka chat dengan ${c.otherName} tentang ${c.contextLabel}`}
            >
              <p className="flex items-center justify-between text-sm font-bold text-[var(--text)]">
                {c.otherName}
                {c.lastAt && <span className="text-[11px] font-semibold text-[var(--dim)]">{tanggalWaktu(c.lastAt)}</span>}
              </p>
              <p className="text-xs font-semibold text-[var(--accent)]">{c.contextLabel}</p>
              <p className="line-clamp-1 text-xs text-[var(--dim)]">{c.lastMessage || "Belum ada pesan"}</p>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChatRoomScreen({ conversationId }: { conversationId: number }) {
  const { token, me } = useApp();
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const msgs = useQuery({
    queryKey: ["messages", conversationId, token],
    queryFn: () => api.listMessages({ sessionToken: token!, conversationId }),
    enabled: token != null,
    refetchInterval: 15000,
  });
  const send = useMutation({
    mutationFn: async () => await api.sendMessage({ sessionToken: token!, conversationId, body: body.trim() }),
    onSuccess: () => {
      setBody("");
      void queryClient.invalidateQueries({ queryKey: ["messages", conversationId] });
    },
  });
  return (
    <div className="flex min-h-[60vh] flex-col px-4 pb-6 pt-4">
      <h1 className="text-lg font-extrabold text-[var(--text)]">{msgs.data?.otherName ?? "Chat"}</h1>
      <p className="mb-3 text-xs font-semibold text-[var(--accent)]">{msgs.data?.contextLabel}</p>
      <div className="flex-1 space-y-2">
        {msgs.data && msgs.data.messages.length === 0 && (
          <p className="py-6 text-center text-sm text-[var(--dim)]">Belum ada pesan. Sapa dulu yuk.</p>
        )}
        {msgs.data?.messages.map((m) => {
          const mine = m.senderId === me?.id;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${mine ? "bg-[#0b5ed7] text-white" : "bg-[var(--surface)] text-[var(--text)] ring-1 ring-[var(--border)]"}`}>
                <p className="whitespace-pre-line">{m.body}</p>
                <p className={`mt-0.5 text-right text-[10px] ${mine ? "text-white/70" : "text-[var(--dim)]"}`}>{tanggalWaktu(m.createdAt)}</p>
              </div>
            </div>
          );
        })}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) send.mutate();
        }}
        className="sticky bottom-16 mt-4 flex gap-2 bg-[var(--bg)] py-2"
      >
        <label className="sr-only" htmlFor="chat-input">Tulis pesan</label>
        <input
          id="chat-input"
          {...FIELDS.sendMessage.body}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Tulis pesan…"
          className={`${inputCls} min-h-12 flex-1`}
        />
        <button type="submit" disabled={send.isPending || !body.trim()} className="min-h-12 shrink-0 rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50">
          Kirim
        </button>
      </form>
      {send.error && <p className="text-xs font-semibold text-[var(--danger)]">{send.error.message}</p>}
    </div>
  );
}

// ------------------------------------------------------------ notifikasi

export function NotificationsScreen() {
  const { token } = useApp();
  const queryClient = useQueryClient();
  const notifs = useQuery({
    queryKey: ["notifications", token],
    queryFn: () => api.listNotifications({ sessionToken: token! }),
    enabled: token != null,
  });
  const markRead = useMutation({
    mutationFn: async () => await api.markNotificationsRead({ sessionToken: token! }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });
  if (!token) {
    return (
      <div className="px-4 py-8">
        <EmptyState title="Masuk dulu" body="Notifikasi Anda tampil di sini setelah masuk." />
      </div>
    );
  }
  return (
    <div className="px-4 pb-6 pt-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-extrabold text-[var(--text)]">Notifikasi</h1>
        <button type="button" onClick={() => markRead.mutate()} className="min-h-9 text-xs font-bold text-[var(--accent)]">
          Tandai semua dibaca
        </button>
      </div>
      {notifs.data && notifs.data.notifications.length === 0 && (
        <EmptyState title="Belum ada notifikasi" body="Status listing, laporan, pesanan, dan pengumuman akan muncul di sini." />
      )}
      <ul className="space-y-2">
        {notifs.data?.notifications.map((n) => (
          <li key={n.id} className={`rounded-2xl p-3 ring-1 ring-[var(--border)] ${n.read ? "bg-[var(--surface)]" : "bg-[#eaf2fe]"}`}>
            <p className="text-sm font-bold text-[var(--text)]">{n.title}</p>
            {n.body && <p className="mt-0.5 text-sm text-[var(--dim)]">{n.body}</p>}
            <p className="mt-1 text-[11px] text-[var(--dim)]">{tanggalWaktu(n.createdAt)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
