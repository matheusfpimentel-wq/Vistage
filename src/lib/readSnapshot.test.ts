import { describe, expect, it, vi } from "vitest";

// Mesma fronteira do backup.test.ts: banco via invoke do Tauri; Supabase mockado
// (buildReadSnapshot não deve tocar a nuvem, mas o módulo a importa).
vi.mock("@tauri-apps/api/core", async () => {
  const { testInvoke } = await import("@/test/sqliteDb");
  return { invoke: testInvoke, convertFileSrc: (p: string) => p };
});
vi.mock("@/lib/supabase", () => ({
  getPortableSession: async () => null,
  adoptPortableSession: async () => false,
  PORTABLE_SESSION_TTL_MS: 0,
  supabase: {},
  currentUser: async () => null,
}));

import { buildFixture } from "@/test/fixture";
import { runMigrations } from "@/lib/migrations";
import { getDb } from "@/lib/db";
import { buildReadSnapshot, stripSensitive, READ_SNAPSHOT_FORMAT } from "@/lib/readSnapshot";

describe("cópia de leitura", () => {
  it("leva as tabelas do documento, com finanças, e nunca as credenciais", async () => {
    const fx = await buildFixture();
    try {
      const db = getDb();
      await runMigrations(db);
      await db.execute(
        `INSERT INTO app_settings (key, value) VALUES ('todoist.token', 'NAO-PODE-SAIR')`
      );
      await db.execute(
        `INSERT INTO gcal_auth (id, access_token, refresh_token) VALUES (1, 'AT-SECRETO', 'RT-SECRETO')`
      );

      const snap = await buildReadSnapshot();
      expect(snap.format).toBe(READ_SNAPSHOT_FORMAT);
      const names = snap.tables.map((t) => t.table);

      // Tabelas de máquina (tokens) ficam de fora.
      expect(names).not.toContain("app_settings");
      expect(names).not.toContain("gcal_auth");
      const all = JSON.stringify(snap);
      expect(all).not.toContain("NAO-PODE-SAIR");
      expect(all).not.toContain("SECRETO");

      // O que o espelho mobile não leva tem que estar aqui.
      const byName = Object.fromEntries(snap.tables.map((t) => [t.table, t.rows]));
      expect(byName.gigs.length).toBe(fx.seeded.gigIds.length);
      expect(byName.finance_transactions.length).toBe(fx.seeded.txIds.length);
      expect(byName.equipment.length).toBe(fx.seeded.equipment.length);
      expect(names.length).toBeGreaterThan(50);
    } finally {
      fx.close();
    }
  });

  it("remove colunas com nome de credencial", () => {
    const rows = stripSensitive([
      { id: 1, name: "x", access_token: "a", client_secret: "b", api_key: "c", password_hint: "d" },
    ]);
    expect(rows).toEqual([{ id: 1, name: "x" }]);
  });
});
