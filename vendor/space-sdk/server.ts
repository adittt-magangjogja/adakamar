// Pengganti sisi server @hatch/space-sdk (hanya untuk jalan di lokal).
import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";

export { z };

export type Ctx = {
  db<S extends Record<string, unknown> = Record<string, unknown>>(): BunSQLiteDatabase<S> & {
    batch: (items: any[]) => Promise<any[]>;
  };
};

export type ActionDef<Req extends z.ZodTypeAny, Res extends z.ZodTypeAny> = {
  description?: string;
  request: Req;
  response: Res;
  handler: (ctx: Ctx, args: z.output<Req>) => Promise<z.input<Res>> | z.input<Res>;
};

export function defineAction<Req extends z.ZodTypeAny, Res extends z.ZodTypeAny>(
  def: ActionDef<Req, Res>,
): ActionDef<Req, Res> {
  return def;
}

export type ActionsModule = Record<string, ActionDef<any, any>>;
