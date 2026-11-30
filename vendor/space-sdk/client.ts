// Pengganti sisi client @hatch/space-sdk (hanya untuk jalan di lokal).
import { QueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import type { ActionsModule } from "./server";


export const spaceQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

export type ActionClient<A extends ActionsModule> = {
  [K in keyof A]: (args: z.input<A[K]["request"]>) => Promise<z.output<A[K]["response"]>>;
};

export type ApiRequest<C, K extends keyof C> = C[K] extends (a: infer A) => any ? A : never;
export type ApiResponse<C, K extends keyof C> = C[K] extends (...a: any[]) => Promise<infer R> ? R : never;

export function createActionClient<A extends ActionsModule>(): ActionClient<A> {
  return new Proxy({} as ActionClient<A>, {
    get(_t, action) {
      if (typeof action !== "string" || action === "then") return undefined;
      return async (args: unknown = {}) => {
        const res = await fetch("./actions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, args }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? `Permintaan gagal (${res.status})`);
        return data;
      };
    },
  });
}

export function SafeAreaTopScrim(_props: { backgroundColor?: string }) {
  return null;
}

export function fileToBase64(
  file: Blob,
): Promise<{ dataBase64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () =>
      resolve({
        dataBase64: String(r.result).split(",")[1] ?? "",
        mimeType: file.type || "application/octet-stream",
      });
    r.onerror = () => reject(r.error ?? new Error("Gagal membaca file"));
    r.readAsDataURL(file);
  });
}
