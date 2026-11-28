import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { eq } from "drizzle-orm";
import * as schema from "./server/src/schema";

async function hashPassword(plain: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`adakamar-v1:${plain}`),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}

type Role = "member" | "pemilik" | "penjual" | "admin" | "superadmin";

interface SeedAccount {
  name: string;
  email: string;
  phone: string;
  password: string;
  roles: Role[];
  shopName?: string;
  bio?: string;
  ownerTier?: "biasa" | "pro";
}

const SEED_ACCOUNTS: SeedAccount[] = [
  {
    name: "Customer Test",
    email: "customer@adakamar.test",
    phone: "081234567801",
    password: "Test12345",
    roles: ["member"],
    bio: "Akun uji coba customer",
  },
  {
    name: "Pemilik Test",
    email: "pemilik@adakamar.test",
    phone: "081234567802",
    password: "Test12345",
    roles: ["member", "pemilik"],
    ownerTier: "biasa",
    bio: "Akun uji coba pemilik kos",
  },
  {
    name: "Penjual Test",
    email: "penjual@adakamar.test",
    phone: "081234567803",
    password: "Test12345",
    roles: ["member", "penjual"],
    shopName: "Toko Penjual Test",
    bio: "Akun uji coba penjual barang",
  },
  {
    name: "Admin Test",
    email: "admin@adakamar.test",
    phone: "081234567804",
    password: "Test12345",
    roles: ["member", "admin"],
    bio: "Akun uji coba staf admin",
  },
  {
    name: "Kombinasi Test",
    email: "kombinasi@adakamar.test",
    phone: "081234567805",
    password: "Test12345",
    roles: ["member", "pemilik", "penjual"],
    ownerTier: "biasa",
    shopName: "Toko Kombinasi Test",
    bio: "Akun uji coba member + pemilik + penjual",
  },
];

async function main() {
  const sqlite = new Database("adakamar.db");
  sqlite.exec("PRAGMA journal_mode = WAL;");
  const db = drizzle(sqlite, { schema });

  console.log("Memulai seed akun uji coba...");

  for (const acc of SEED_ACCOUNTS) {
    const email = acc.email.toLowerCase();
    const existing = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, email));

    if (existing.length > 0) {
      console.log(`[SKIP] Akun ${email} sudah ada (ID: ${existing[0].id}).`);
      continue;
    }

    const passwordHash = await hashPassword(acc.password);
    const [insertedUser] = await db
      .insert(schema.users)
      .values({
        name: acc.name,
        email,
        phone: acc.phone,
        passwordHash,
        status: "aktif",
        verified: true,
      })
      .returning({ id: schema.users.id });

    if (!insertedUser) {
      console.error(`[ERROR] Gagal membuat user untuk ${email}`);
      continue;
    }

    const userId = insertedUser.id;

    // Profil dasar
    await db.insert(schema.userProfiles).values({
      userId,
      bio: acc.bio ?? "",
      whatsapp: acc.phone,
      shopName: acc.shopName ?? "",
    });

    // Roles (pastikan unik)
    const roleSet = new Set<Role>(acc.roles);
    roleSet.add("member"); // Setiap akun wajib punya role member
    for (const r of roleSet) {
      await db.insert(schema.userRoles).values({
        userId,
        role: r,
      });
    }

    // Profil pemilik jika memiliki role pemilik
    if (roleSet.has("pemilik")) {
      await db.insert(schema.ownerProfiles).values({
        userId,
        tier: acc.ownerTier ?? "biasa",
      });
    }

    console.log(
      `[OK] Dibuat: ${acc.name} <${email}> (ID: ${userId}) - Roles: ${[...roleSet].join(", ")}`,
    );
  }

  console.log("\nVerifikasi database saat ini:");
  const usersWithRoles = sqlite
    .query(
      `SELECT u.id, u.email, u.name, u.status, u.verified, GROUP_CONCAT(r.role) AS roles
       FROM users u
       LEFT JOIN user_roles r ON u.id = r.user_id
       GROUP BY u.id
       ORDER BY u.id ASC`,
    )
    .all() as {
    id: number;
    email: string;
    name: string;
    status: string;
    verified: number;
    roles: string;
  }[];

  console.table(usersWithRoles);

  sqlite.close();
}

main().catch((err) => {
  console.error("Gagal menjalankan seed-akun.ts:", err);
  process.exit(1);
});
