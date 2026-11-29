// Fungsi privileged adakamar.id — implementasi host untuk hashing kata
// sandi Argon2id. Kode aksi (actions.ts) tidak boleh menyentuh global
// `Bun`, jadi hash/verifikasi Argon2id (Bun.password) tinggal di sini dan
// dipanggil dari aksi lewat ctx.executePrivileged dengan kontrak di bawah.
// Format hash yang dihasilkan sama persis dengan Bun.password.hash
// ("$argon2id$...") seperti versi repo GitHub adakamar.

import {
  definePrivilegedContracts,
  definePrivilegedHandlers,
  z,
} from "@hatch/space-sdk";

export const privileged = definePrivilegedContracts({
  hashPasswordArgon2: {
    request: z.object({ plain: z.string().min(1).max(200) }),
    response: z.object({ hash: z.string() }),
    capabilities: ["password.hash"],
    timeoutMs: 30000,
  },
  verifyPasswordArgon2: {
    request: z.object({
      plain: z.string().min(1).max(200),
      stored: z.string().min(1).max(500),
    }),
    response: z.object({ ok: z.boolean() }),
    capabilities: ["password.verify"],
    timeoutMs: 30000,
  },
});

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  async hashPasswordArgon2(args) {
    const hash = await Bun.password.hash(args.plain, {
      algorithm: "argon2id",
    });
    return { hash };
  },
  async verifyPasswordArgon2(args) {
    try {
      const ok = await Bun.password.verify(args.plain, args.stored);
      return { ok };
    } catch {
      return { ok: false };
    }
  },
});
