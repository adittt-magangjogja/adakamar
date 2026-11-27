import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api } from "./api";
import {
AppCtx,
loadCompare,
loadToken,
saveCompare,
saveToken,
type AppState,
type View,
} from "./lib";
import { HomeScreen, SearchScreen } from "./screens-public";
import {
ItemDetailScreen,
PropertyDetailScreen,
ProviderDetailScreen,
ShopScreen,
} from "./screens-detail";
import {
AccountScreen,
AuthScreen,
ChatRoomScreen,
ChatsScreen,
CompareScreen,
FavoritesScreen,
MyOrdersScreen,
NotificationsScreen,
} from "./screens-user";
import {
BuyPromoScreen,
BuySlotScreen,
ItemFormScreen,
PostScreen,
PropertyFormScreen,
ProviderFormScreen,
VerifyScreen,
} from "./screens-post";
import {
OwnerDashboardScreen,
SellerScreen,
} from "./screens-manage";
import { AdminScreen, SuperScreen } from "./screens-staff";

const ROOT_VIEWS: Record<string, View> = {
  home: { name: "home" },
  search: { name: "search", tab: "kos" },
  post: { name: "post" },
  favorites: { name: "favorites" },
  account: { name: "account" },
};

function rootOf(view: View): string {
  switch (view.name) {
    case "home":
      return "home";
    case "search":
    case "property":
    case "item":
    case "provider":
    case "shop":
      return "search";
    case "post":
    case "postProperty":
    case "postItem":
    case "postProvider":
      return "post";
    case "favorites":
    case "compare":
      return "favorites";
    default:
      return "account";
  }
}

export function App() {
  const queryClient = useQueryClient();
  const [token, setTokenState] = useState<string | null>(() => loadToken());
  const [stack, setStack] = useState<View[]>([{ name: "home" }]);
  const [compareIds, setCompareIds] = useState<number[]>(() => loadCompare());
  const view = stack[stack.length - 1] ?? { name: "home" as const };

  const setToken = useCallback((t: string | null) => {
    saveToken(t);
    setTokenState(t);
  }, []);

  const boot = useQuery({
    queryKey: ["bootstrap", token],
    queryFn: () => api.bootstrap({ sessionToken: token ?? undefined }),
    // Data wilayah (514 kota + 7.215 kecamatan) ikut di bootstrap: tanpa
    // staleTime, React Query me-refetch tiap mount/fokus dan mengunduh
    // ulang seluruh data master. Cache 10 menit sudah cukup — data master
    // jarang berubah dan invalidasi eksplisit tetap jalan lewat
    // ctx.invalidateQueries() di server setelah perubahan admin.
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  // Sesi kedaluwarsa/dihapus di server: bootstrap mengembalikan me=null
  // padahal token tersimpan -> bersihkan token lokal.
  useEffect(() => {
    if (boot.data && token && boot.data.me == null) {
      setToken(null);
    }
  }, [boot.data, token, setToken]);

  const favs = useQuery({
    queryKey: ["favorites", token],
    queryFn: () => api.listFavorites({ sessionToken: token! }),
    enabled: token != null && boot.data?.me != null,
  });
  const favoriteKeys = useMemo(
    () => new Set(favs.data?.favoriteKeys ?? []),
    [favs.data],
  );

  useEffect(() => {
    const onFav = () => {
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
    };
    window.addEventListener("adakamar:fav-changed", onFav);
    return () => window.removeEventListener("adakamar:fav-changed", onFav);
  }, [queryClient]);

  const go = useCallback((v: View) => {
    setStack((s) => [...s, v]);
  }, []);
  const goRoot = useCallback((root: string) => {
    const target = ROOT_VIEWS[root];
    if (target) setStack([target]);
  }, []);
  const back = useCallback(() => {
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);
  const toggleCompare = useCallback((id: number) => {
    setCompareIds((ids) => {
      const next = ids.includes(id)
        ? ids.filter((x) => x !== id)
        : ids.length >= 3
          ? ids
          : [...ids, id];
      saveCompare(next);
      return next;
    });
  }, []);
  const refreshFavorites = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["favorites"] });
  }, [queryClient]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

  const state: AppState = useMemo(
    () => ({
      token,
      setToken,
      me: boot.data?.me ?? null,
      boot: boot.data,
      view,
      go,
      back,
      compareIds,
      toggleCompare,
      favoriteKeys,
      refreshFavorites,
    }),
    [token, setToken, boot.data, view, go, back, compareIds, toggleCompare, favoriteKeys, refreshFavorites],
  );

  const needsSetup = boot.data?.needsSetup === true && boot.data.me == null;
  const activeRoot = rootOf(view);
  const unread = boot.data?.unreadNotifications ?? 0;

  return (
    <AppCtx.Provider value={state}>
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />

        {/* Bilah utilitas atas: kembali, chat, notifikasi (tanpa nama aplikasi — shell sudah menampilkannya) */}
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-2">
            {stack.length > 1 ? (
              <button
                type="button"
                onClick={back}
                aria-label="Kembali"
                className="flex min-h-10 items-center gap-1 rounded-full bg-[var(--surface)] px-3 text-sm font-bold text-[var(--text)] ring-1 ring-[var(--border)]"
              >
                ← Kembali
              </button>
            ) : (
              <span className="text-sm font-extrabold tracking-tight text-[var(--accent)]">
                Cari kos · Barang · Jasa
              </span>
            )}
            <span className="flex-1" />
            {compareIds.length > 0 && (
              <button
                type="button"
                onClick={() => go({ name: "compare" })}
                aria-label={`Bandingkan ${compareIds.length} kos`}
                className="relative flex min-h-10 items-center rounded-full bg-[var(--surface)] px-3 text-sm font-bold text-[var(--text)] ring-1 ring-[var(--border)]"
              >
                Bandingkan
                <span className="ml-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#ff7a1a] text-[11px] font-extrabold text-white">
                  {compareIds.length}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => go({ name: "chats" })}
              aria-label="Buka chat saya"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-lg ring-1 ring-[var(--border)]"
            >
              ✉
            </button>
            <button
              type="button"
              onClick={() => go({ name: "notifications" })}
              aria-label={unread > 0 ? `Buka notifikasi, ${unread} belum dibaca` : "Buka notifikasi"}
              className="relative flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-lg ring-1 ring-[var(--border)]"
            >
              ♪
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ff7a1a] px-1 text-[11px] font-extrabold text-white">
                  {unread}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-3xl pb-24">
          {boot.isPending ? (
            <p className="px-4 py-10 text-center text-sm text-[var(--dim)]">Memuat adakamar.id…</p>
          ) : needsSetup ? (
            <AuthScreen mode="setup" />
          ) : (
            <>
              {view.name === "home" && <HomeScreen />}
              {view.name === "search" && (
                <SearchScreen initialTab={view.tab} initialQuery={view.query} />
              )}
              {view.name === "property" && <PropertyDetailScreen id={view.id} />}
              {view.name === "item" && <ItemDetailScreen id={view.id} />}
              {view.name === "provider" && <ProviderDetailScreen id={view.id} />}
              {view.name === "shop" && <ShopScreen sellerId={view.sellerId} />}
              {view.name === "favorites" && <FavoritesScreen />}
              {view.name === "compare" && <CompareScreen />}
              {view.name === "post" && <PostScreen />}
              {view.name === "postProperty" && (
                <PropertyFormScreen editId={view.editId} ownerUserId={view.ownerUserId} />
              )}
              {view.name === "postItem" && <ItemFormScreen editId={view.editId} />}
              {view.name === "postProvider" && <ProviderFormScreen editId={view.editId} />}
              {view.name === "account" && <AccountScreen />}
              {view.name === "auth" && <AuthScreen mode={view.mode} />}
              {view.name === "chats" && <ChatsScreen />}
              {view.name === "chat" && <ChatRoomScreen conversationId={view.conversationId} />}
              {view.name === "notifications" && <NotificationsScreen />}
              {view.name === "myOrders" && <MyOrdersScreen />}
              {view.name === "owner" && <OwnerDashboardScreen />}
              {view.name === "seller" && <SellerScreen />}
              {view.name === "admin" && <AdminScreen initialTab={view.tab} />}
              {view.name === "super" && <SuperScreen />}
              {view.name === "buySlot" && <BuySlotScreen />}
              {view.name === "buyPromo" && (
                <BuyPromoScreen
                  targetType={view.targetType}
                  targetId={view.targetId}
                  targetLabel={view.targetLabel}
                />
              )}
              {view.name === "verify" && <VerifyScreen />}
            </>
          )}
        </main>

        {/* Navigasi bawah PWA (PRD Bab 7.9): Beranda, Cari, Posting, Favorit, Akun */}
        <nav
          aria-label="Navigasi utama"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--surface)] pb-safe"
        >
          <div className="mx-auto grid max-w-3xl grid-cols-5">
            {[
              { root: "home", label: "Beranda", icon: "⌂" },
              { root: "search", label: "Cari", icon: "⌕" },
              { root: "post", label: "Posting", icon: "+" },
              { root: "favorites", label: "Favorit", icon: "♡" },
              { root: "account", label: "Akun", icon: "◉" },
            ].map((n) => {
              const active = activeRoot === n.root;
              const isPost = n.root === "post";
              return (
                <button
                  key={n.root}
                  type="button"
                  onClick={() => goRoot(n.root)}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                    active ? "text-[var(--accent)]" : "text-[var(--dim)]"
                  }`}
                >
                  <span
                    aria-hidden
                    className={
                      isPost
                        ? "flex h-9 w-9 items-center justify-center rounded-full bg-[#ff7a1a] text-xl text-white"
                        : "text-xl leading-none"
                    }
                  >
                    {n.icon}
                  </span>
                  {n.label}
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </AppCtx.Provider>
  );
}
