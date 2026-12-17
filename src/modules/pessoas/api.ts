import { getDb } from "@/lib/db";
import { emitDataChanged } from "@/lib/events";

/**
 * Referência a uma pessoa da aba: ou um contato, ou um fornecedor puro (sem
 * contato vinculado). A lista unifica os dois, então a ordem manual também
 * precisa falar as duas línguas.
 */
export type PersonRef = { kind: "contact" | "supplier"; id: number };

/**
 * Grava a ordem MANUAL das pessoas: a posição de cada uma vira o sort_order,
 * começando em 1 (0 fica reservado pra "nunca foi posicionado"), igual ao que
 * reorderVenues faz.
 *
 * Tudo num lote só: meia dúzia de UPDATEs soltos deixaria a lista numa ordem
 * inválida se um deles falhasse no meio. Contatos e fornecedores compartilham a
 * mesma numeração porque compartilham a mesma lista.
 */
export async function reorderPeople(ordered: PersonRef[]): Promise<void> {
  if (ordered.length === 0) return;
  const db = getDb();
  await db.executeBatch(
    ordered.map((ref, i) => ({
      sql:
        ref.kind === "contact"
          ? "UPDATE contacts SET sort_order = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2"
          : "UPDATE suppliers SET sort_order = $1, updated_at = datetime('now') WHERE id = $2",
      params: [i + 1, ref.id],
    }))
  );
  emitDataChanged();
}
