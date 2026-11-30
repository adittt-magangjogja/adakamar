// Pengganti sisi server @hatch/space-sdk (hanya untuk jalan di lokal).
import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";

export { z };

export type PrivilegedContract = {
  request: z.ZodTypeAny;
  response: z.ZodTypeAny;
  capabilities?: string[];
  timeoutMs?: number;
};

export type Ctx = {
  db<S extends Record<string, unknown> = Record<string, unknown>>(): BunSQLiteDatabase<S> & {
    batch: (items: any[]) => Promise<any[]>;
  };
  executePrivileged<C extends PrivilegedContract>(
    contract: C,
    args: z.input<C["request"]>,
  ): Promise<z.output<C["response"]>>;
  [key: string]: any;
};

export type ActionDef<Req extends z.ZodTypeAny, Res extends z.ZodTypeAny> = {
  description?: string;
  privileged?: unknown[];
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

export function definePrivilegedContracts<T extends Record<string, PrivilegedContract>>(contracts: T): T {
  return contracts;
}

export function definePrivilegedHandlers<T extends Record<string, PrivilegedContract>>(
  _contracts: T,
  handlers: {
    [K in keyof T]: (args: z.output<T[K]["request"]>) => Promise<z.input<T[K]["response"]>> | z.input<T[K]["response"]>;
  },
) {
  return handlers;
}
