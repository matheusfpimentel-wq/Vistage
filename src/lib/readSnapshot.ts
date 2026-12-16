// Cópia de LEITURA completa do documento, para consulta externa (ex.: o Claude).
//
// Por quê: o espelho mobile (mobileSync.ts) sobe só o mínimo que o PWA precisa.
// O dono pediu para conseguir ler TODA a carreira de fora do app, e que isso
// sobreviva a uma troca de backend. Então a cópia tem duas camadas:
//
//   1. buildReadSnapshot() — PURA em relação à nuvem: lê o banco local e devolve
//      um JSON neutro (formato "vistage-read-snapshot", versionado). Não sabe
//      nada de Supabase. Trocar de backend = trocar só a camada 2.
//   2. pushReadSnapshot() — adaptador Supabase: uma linha por tabela em
//      public.read_snapshot. Só reenvia as tabelas cujo conteúdo mudou (hash),
//      porque o auto-sync roda a cada 3 min.
//
// Segurança (o repositório é público e o .vistage carrega credenciais):
//   • MACHINE_TABLES (app_settings, gcal_auth) NUNCA entram: lá ficam os tokens
//     OAuth do Google/Todoist/Notion, a senha de sync cifrada etc.
//   • Qualquer coluna com nome de credencial (token, secret, password, api_key,
//     credential) é removida de todas as tabelas, por precaução.
//   • Anexos (arquivos) não entram: só os dados das tabelas.
//
// Privacidade: diferente do espelho mobile, esta cópia INCLUI finanças
// detalhadas. Foi escolha explícita do dono (16/12/2026). Desligável pela chave
// app_settings "read_snapshot.enabled" = "0".

import { getDb } from "./db";
import { DOCUMENT_TABLES, MACHINE_TABLES } from "./backup";
import { supabase, currentUser } from "./supabase";

export const READ_SNAPSHOT_FORMAT = "vistage-read-snapshot";
export const READ_SNAPSHOT_VERSION = 1;

const SENSITIVE_COLUMN = /(token|secret|password|passwd|api_?key|credential)/i;

export type ReadSnapshotTable = {
  table: string;
  rows: Record<string, unknown>[];
};

export type ReadSnapshot = {
  format: typeof READ_SNAPSHOT_FORMAT;
  version: number;
  exportedAt: string;
  tables: ReadSnapshotTable[];
};

/** Remove colunas com nome de credencial de cada linha. */
export function stripSensitive(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) {
      if (!SENSITIVE_COLUMN.test(k)) out[k] = v;
    }
    return out;
  });
}

/** Tabelas que entram na cópia: todas as do documento, menos as de máquina. */
export function readSnapshotTables(): string[] {
  return DOCUMENT_TABLES.filter((t) => !MACHINE_TABLES.includes(t));
}

/** Lê o banco local e monta a cópia de leitura (sem nuvem, sem segredos). */
export async function buildReadSnapshot(): Promise<ReadSnapshot> {
  const db = getDb();
  const tables: ReadSnapshotTable[] = [];
  for (const t of readSnapshotTables()) {
    try {
      const rows = await db.select<Record<string, unknown>[]>(`SELECT * FROM ${t}`);
      tables.push({ table: t, rows: stripSensitive(rows) });
    } catch {
      // tabela ainda não migrada neste banco: fica de fora desta rodada
    }
  }
  return {
    format: READ_SNAPSHOT_FORMAT,
    version: READ_SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    tables,
  };
}

// ── Adaptador Supabase ──────────────────────────────────────────────────────

export async function isReadSnapshotEnabled(): Promise<boolean> {
  try {
    const rows = await getDb().select<{ value: string | null }[]>(
      "SELECT value FROM app_settings WHERE key = 'read_snapshot.enabled'"
    );
    return rows[0]?.value !== "0"; // padrão: ligado
  } catch {
    return true;
  }
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Hash do último envio por "uid:tabela". Em memória: ao reabrir o app, o
// primeiro sync reenvia tudo uma vez (barato) e depois só o que mudou.
const lastSent = new Map<string, string>();

/** Sobe a cópia de leitura para public.read_snapshot. Best-effort no chamador. */
export async function pushReadSnapshot(): Promise<{ sent: number; skipped: number }> {
  if (!(await isReadSnapshotEnabled())) return { sent: 0, skipped: 0 };
  const user = await currentUser();
  if (!user) throw new Error("Não autenticado no Supabase.");
  const uid = user.id;

  const snap = await buildReadSnapshot();
  let sent = 0;
  let skipped = 0;
  for (const { table, rows } of snap.tables) {
    const json = JSON.stringify(rows);
    const hash = await sha256(json);
    const key = `${uid}:${table}`;
    if (lastSent.get(key) === hash) {
      skipped++;
      continue;
    }
    const { error } = await supabase.from("read_snapshot").upsert(
      {
        user_id: uid,
        table_name: table,
        format_version: snap.version,
        row_count: rows.length,
        rows,
        content_hash: hash,
        exported_at: snap.exportedAt,
      },
      { onConflict: "user_id,table_name" }
    );
    if (error) throw error;
    lastSent.set(key, hash);
    sent++;
  }
  // Tabelas que deixaram de existir no documento somem da cópia.
  const names = snap.tables.map((t) => t.table);
  if (names.length) {
    const { error } = await supabase
      .from("read_snapshot")
      .delete()
      .eq("user_id", uid)
      .not("table_name", "in", `(${names.join(",")})`);
    if (error) throw error;
  }
  return { sent, skipped };
}
