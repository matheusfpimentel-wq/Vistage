import { getDb } from "@/lib/db";
import { formatDateBR, toLocalISODate, toLocalYearMonth } from "@/lib/format";
import { emitDataChanged } from "@/lib/events";

import type {
  Equipment,
  EquipmentCreateInput,
  EquipmentUpdateInput,
  EquipmentWish,
  EquipmentWishCreateInput,
  EquipmentWishUpdateInput,
  FinanceCategory,
  FinanceRecurring,
  FinanceRecurringCreateInput,
  FinanceTransactionCreateInput,
  FinanceTransactionUpdateInput,
  FinanceTransactionWithCategory,
  TransactionKind,
  TransactionStatus,
} from "./types";

const TX_COLUMNS = `t.id, t.kind, t.amount, t.currency, t.original_amount, t.exchange_rate,
  t.date, t.description, t.category_id,
  t.gig_id, t.contact_id, t.class_id, t.student_package_id, t.track_id, t.party_id,
  t.music_cost_id, t.gig_sync, t.class_sync, t.status, t.payment_method, t.expense_type,
  t.receipt_file_path, t.tax_relevant, t.recurring_id, t.created_at, t.updated_at,
  c.name as category_name`;

const TX_FROM = `FROM finance_transactions t
                 LEFT JOIN finance_categories c ON c.id = t.category_id`;

// ============================================================
// Categorias
// ============================================================

export async function listCategories(
  kind?: TransactionKind
): Promise<FinanceCategory[]> {
  const db = getDb();
  const sql = kind
    ? `SELECT * FROM finance_categories WHERE kind = $1 ORDER BY is_default DESC, name COLLATE NOCASE ASC`
    : `SELECT * FROM finance_categories ORDER BY kind, is_default DESC, name COLLATE NOCASE ASC`;
  return db.select<FinanceCategory[]>(sql, kind ? [kind] : []);
}

export async function createCategory(
  name: string,
  kind: TransactionKind
): Promise<number> {
  const db = getDb();
  const res = await db.execute(
    `INSERT INTO finance_categories (name, kind, is_default) VALUES ($1, $2, 0)`,
    [name.trim(), kind]
  );
  emitDataChanged();
  return Number(res.lastInsertId);
}

export async function renameCategory(id: number, name: string): Promise<void> {
  const db = getDb();
  await db.execute("UPDATE finance_categories SET name = $1 WHERE id = $2", [
    name.trim(),
    id,
  ]);
  emitDataChanged();
}

export async function deleteCategory(id: number): Promise<void> {
  const db = getDb();
  const rows = await db.select<{ is_protected: number }[]>(
    "SELECT is_protected FROM finance_categories WHERE id = $1",
    [id]
  );
  if (rows[0]?.is_protected === 1) {
    throw new Error("Categoria fixa: não pode ser excluída.");
  }
  await db.execute("DELETE FROM finance_categories WHERE id = $1", [id]);
  emitDataChanged();
}

export async function countTransactionsForCategory(
  categoryId: number
): Promise<number> {
  const db = getDb();
  const rows = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) as n FROM finance_transactions WHERE category_id = $1`,
    [categoryId]
  );
  return rows[0]?.n ?? 0;
}

// ============================================================
// Transações
// ============================================================

export type TransactionFilters = {
  kind?: TransactionKind | "all";
  categoryId?: number;
  status?: TransactionStatus | "all";
  month?: string; // YYYY-MM
  fromDate?: string;
  toDate?: string;
  search?: string;
};

export async function listTransactions(
  filters: TransactionFilters = {}
): Promise<FinanceTransactionWithCategory[]> {
  const db = getDb();
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.kind && filters.kind !== "all") {
    params.push(filters.kind);
    where.push(`t.kind = $${params.length}`);
  }
  if (filters.categoryId) {
    params.push(filters.categoryId);
    where.push(`t.category_id = $${params.length}`);
  }
  if (filters.status && filters.status !== "all") {
    params.push(filters.status);
    where.push(`t.status = $${params.length}`);
  }
  if (filters.month) {
    params.push(`${filters.month}-01`, `${filters.month}-31`);
    where.push(
      `t.date BETWEEN $${params.length - 1} AND $${params.length}`
    );
  }
  if (filters.fromDate) {
    params.push(filters.fromDate);
    where.push(`t.date >= $${params.length}`);
  }
  if (filters.toDate) {
    params.push(filters.toDate);
    where.push(`t.date <= $${params.length}`);
  }
  if (filters.search && filters.search.trim().length > 0) {
    const q = `%${filters.search.trim()}%`;
    params.push(q, q);
    const i = params.length;
    where.push(`(t.description LIKE $${i - 1} OR c.name LIKE $${i})`);
  }

  const sql =
    `SELECT ${TX_COLUMNS} ${TX_FROM}` +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    " ORDER BY t.date DESC, t.id DESC";
  return db.select<FinanceTransactionWithCategory[]>(sql, params);
}

/** Despesas (não-sincronizadas) vinculadas a uma GIG, para o editor de custos no formulário. */
export async function listGigExpenses(
  gigId: number
): Promise<FinanceTransactionWithCategory[]> {
  const db = getDb();
  return db.select<FinanceTransactionWithCategory[]>(
    `SELECT ${TX_COLUMNS} ${TX_FROM}
      WHERE t.gig_id = $1 AND t.kind = 'expense'
      ORDER BY t.date DESC, t.id DESC`,
    [gigId]
  );
}

/**
 * Um lançamento pelo id, SEM filtros. Já existia pro espelhamento do
 * Patrimônio; virou exportada porque o deep-link precisa dela: a tela carrega
 * por MÊS, então procurar o registro na lista abriria nada sempre que ele
 * fosse de outro mês — o caso comum vindo da busca global.
 */
export async function getTransaction(
  id: number
): Promise<FinanceTransactionWithCategory | null> {
  const db = getDb();
  const rows = await db.select<FinanceTransactionWithCategory[]>(
    `SELECT ${TX_COLUMNS} ${TX_FROM} WHERE t.id = $1`,
    [id]
  );
  return rows[0] ?? null;
}

export async function createTransaction(
  input: FinanceTransactionCreateInput,
  opts?: {
    /**
     * Item de Patrimônio que JÁ EXISTE e é o dono desta despesa (cadastro
     * vindo do Patrimônio). Sem isso, `syncEquipmentForTransaction` não acha
     * item vinculado a uma transação recém-criada e CRIA UM SEGUNDO — o item
     * apareceria duplicado em Patrimônio a cada cadastro.
     *
     * Não é coluna: é só um aviso pro sync desta chamada. O vínculo
     * persistido continua sendo `equipment.transaction_id`, que é
     * muitos-pra-um (três itens na mesma nota fiscal) — uma coluna
     * `finance_transactions.equipment_id` seria uma segunda representação do
     * mesmo link, 1:1, menos expressiva, e com duas fontes de verdade.
     */
    adoptEquipmentId?: number;
  }
): Promise<number> {
  const db = getDb();
  const cols = Object.keys(input);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const values = cols.map((k) => (input as Record<string, unknown>)[k]);
  const res = await db.execute(
    `INSERT INTO finance_transactions (${cols.join(", ")}) VALUES (${placeholders})`,
    values
  );
  const newId = Number(res.lastInsertId);
  await syncEquipmentForTransaction(newId, opts?.adoptEquipmentId);
  emitDataChanged();
  return newId;
}

export async function updateTransaction(
  input: FinanceTransactionUpdateInput
): Promise<void> {
  const db = getDb();
  const { id, ...rest } = input;
  const existingSync = await db.select<{ gig_sync: number; class_sync: number }[]>(
    'SELECT gig_sync, class_sync FROM finance_transactions WHERE id = $1', [id]
  );
  const isGigSynced = existingSync[0]?.gig_sync === 1;
  const isClassSynced = existingSync[0]?.class_sync === 1;
  if (isGigSynced || isClassSynced) {
    // Strip locked fields — these come from the linked module
    delete (rest as Record<string, unknown>).description;
    delete (rest as Record<string, unknown>).date;
    delete (rest as Record<string, unknown>).amount;
    delete (rest as Record<string, unknown>).contact_id;
    delete (rest as Record<string, unknown>).kind;
    delete (rest as Record<string, unknown>).status;
  }
  const cols = Object.keys(rest);
  if (cols.length === 0) return;
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(", ");
  const values = cols.map((k) => (rest as Record<string, unknown>)[k]);
  values.push(id);
  await db.execute(
    `UPDATE finance_transactions SET ${sets}, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length}`,
    values
  );
  await syncEquipmentForTransaction(id);
  emitDataChanged();
}

export async function deleteTransaction(id: number): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM finance_transactions WHERE id = $1", [id]);
  emitDataChanged();
}

/**
 * Garante que existe um item de Patrimônio espelhando essa transação
 * quando ela for uma despesa da categoria "Equipamentos". Se a transação
 * já tiver um item linkado, atualiza o valor/data; senão cria.
 */
async function syncEquipmentForTransaction(
  transactionId: number,
  adoptEquipmentId?: number
): Promise<void> {
  const db = getDb();
  // Vínculo DITO pelo chamador: só grava e sai. O item de Patrimônio é a
  // origem do dado aqui, então não há nome/valor a espelhar de volta nem
  // desvínculo por categoria a decidir — e, sobretudo, nada a inserir.
  if (adoptEquipmentId != null) {
    await db.execute(
      "UPDATE equipment SET transaction_id = $1 WHERE id = $2",
      [transactionId, adoptEquipmentId]
    );
    return;
  }
  const tx = await getTransaction(transactionId);
  if (!tx) return;
  const isEquipment =
    tx.kind === "expense" && tx.category_name === "Equipamentos";
  const existing = await db.select<Equipment[]>(
    "SELECT * FROM equipment WHERE transaction_id = $1",
    [transactionId]
  );
  if (!isEquipment) {
    // se mudou de categoria, desvincula (mantém o item de patrimônio)
    if (existing.length > 0) {
      await db.execute(
        "UPDATE equipment SET transaction_id = NULL WHERE transaction_id = $1",
        [transactionId]
      );
    }
    return;
  }
  if (existing.length === 0) {
    await db.execute(
      `INSERT INTO equipment (transaction_id, name, purchase_date, purchase_value, state)
       VALUES ($1, $2, $3, $4, 'Em uso')`,
      [transactionId, tx.description ?? "Equipamento", tx.date, tx.amount]
    );
  } else {
    await db.execute(
      `UPDATE equipment SET purchase_date = $1, purchase_value = $2 WHERE id = $3`,
      [tx.date, tx.amount, existing[0].id]
    );
  }
}

/**
 * Sincroniza a receita financeira de uma GIG com o estado de pagamento dela.
 *
 * - `paid = true` e `amount > 0`: garante uma entrada de receita "DJ"
 *   vinculada à GIG, criando ou atualizando valor/data/descrição.
 * - caso contrário: remove qualquer receita vinculada (pagamento revertido,
 *   cachê zerado etc.) pra não deixar lançamento fantasma no financeiro.
 *
 * Mantém o app integrado: mudou no GIG, reflete no Financeiro.
 */
export async function syncGigPaymentTransaction(
  gigId: number,
  paid: boolean,
  amount: number,
  date: string,
  description: string,
  _cachePaidPct?: number | null,
  contactId?: number | null,
  paymentMethod?: string | null,
  hasDueDate?: boolean,
  gigEventDate?: string | null,
): Promise<void> {
  const db = getDb();
  const existing = await db.select<{ id: number }[]>(
    `SELECT id FROM finance_transactions WHERE gig_id = $1 AND kind = 'income' AND gig_sync = 1`,
    [gigId]
  );

  const wantPrevista = !paid && (amount > 0) && !!hasDueDate;
  const eventDate = gigEventDate ?? date;
  const descWithDate = `${description} (${formatDateBR(eventDate)})`;

  if (!paid && !wantPrevista) {
    if (existing.length > 0) {
      await db.execute(
        `DELETE FROM finance_transactions WHERE gig_id = $1 AND kind = 'income' AND gig_sync = 1`,
        [gigId]
      );
      emitDataChanged();
    }
    return;
  }

  if (!(amount > 0)) {
    if (existing.length > 0) {
      await db.execute(
        `DELETE FROM finance_transactions WHERE gig_id = $1 AND kind = 'income' AND gig_sync = 1`,
        [gigId]
      );
      emitDataChanged();
    }
    return;
  }

  const status = paid ? 'Recebido' : 'Previsto';

  if (existing.length > 0) {
    await db.execute(
      `UPDATE finance_transactions
          SET amount = $1, date = $2, description = $3, status = $4,
              contact_id = $5, payment_method = $6, updated_at = CURRENT_TIMESTAMP
        WHERE id = $7 AND gig_sync = 1`,
      [amount, date, descWithDate, status, contactId ?? null, paymentMethod ?? null, existing[0].id]
    );
    emitDataChanged();
    return;
  }

  const cat = await db.select<{ id: number }[]>(
    `SELECT id FROM finance_categories WHERE kind = 'income' AND name = 'DJ' LIMIT 1`
  );
  const categoryId = cat[0]?.id ?? null;

  await db.execute(
    `INSERT INTO finance_transactions
       (kind, amount, date, description, category_id, gig_id, contact_id, payment_method, status, gig_sync)
     VALUES ('income', $1, $2, $3, $4, $5, $6, $7, $8, 1)`,
    [amount, date, descWithDate, categoryId, gigId, contactId ?? null, paymentMethod ?? null, status]
  );
  emitDataChanged();
}

/**
 * Sincroniza a despesa de um custo de produção musical com o Financeiro.
 * Cria/atualiza um lançamento de despesa vinculado via music_cost_id, ou
 * remove se o custo não existir mais / tiver valor <= 0.
 */
export async function syncMusicCostTransaction(costId: number): Promise<void> {
  const db = getDb();
  const rows = await db.select<
    {
      id: number;
      amount: number | null;
      date: string | null;
      description: string | null;
      category: string | null;
      track_title: string | null;
    }[]
  >(
    `SELECT mpc.id, mpc.amount, mpc.date, mpc.description, mpc.category, t.title_working AS track_title
       FROM music_project_costs mpc
       LEFT JOIN tracks t ON t.id = mpc.track_id
      WHERE mpc.id = $1`,
    [costId]
  );
  const cost = rows[0];
  const existing = await db.select<{ id: number }[]>(
    `SELECT id FROM finance_transactions WHERE music_cost_id = $1`,
    [costId]
  );

  if (!cost || !((cost.amount ?? 0) > 0)) {
    if (existing.length > 0) {
      await db.execute(
        `DELETE FROM finance_transactions WHERE music_cost_id = $1`,
        [costId]
      );
    }
    return;
  }

  const what = cost.description?.trim() || cost.category?.trim() || "custo";
  const where = cost.track_title?.trim() || "projeto";
  const desc = `Produção: ${what} (${where})`;
  const dateStr = cost.date ?? toLocalISODate();

  if (existing.length > 0) {
    await db.execute(
      `UPDATE finance_transactions
          SET amount = $1, date = $2, description = $3, status = 'Pago',
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $4`,
      [cost.amount, dateStr, desc, existing[0].id]
    );
    return;
  }

  const cat = await db.select<{ id: number }[]>(
    `SELECT id FROM finance_categories
      WHERE kind = 'expense'
        AND (name LIKE '%Produção%' OR name LIKE '%Música%' OR name LIKE '%Music%')
      LIMIT 1`
  );
  const categoryId = cat[0]?.id ?? null;

  await db.execute(
    `INSERT INTO finance_transactions
       (kind, amount, date, description, category_id, music_cost_id, status, expense_type)
     VALUES ('expense', $1, $2, $3, $4, $5, 'Pago', 'Variável')`,
    [cost.amount, dateStr, desc, categoryId, costId]
  );
}

/** Remove a transação vinculada a um custo de produção musical. */
export async function deleteTransactionsForMusicCost(
  costId: number
): Promise<void> {
  const db = getDb();
  await db.execute(
    "DELETE FROM finance_transactions WHERE music_cost_id = $1",
    [costId]
  );
}

/**
 * Sincroniza receita (ingressos) e despesa (custos do orçamento) de uma festa
 * com o Financeiro. Cria, atualiza ou remove os lançamentos conforme os valores.
 */
export async function syncPartyTransactions(partyId: number): Promise<void> {
  const db = getDb();

  const partyRows = await db.select<{ title: string; date: string | null; sponsors: string | null }[]>(
    "SELECT title, date, sponsors FROM parties WHERE id = $1",
    [partyId]
  );
  const party = partyRows[0];
  if (!party) return;

  const incomeRows = await db.select<{ income: number }[]>(
    "SELECT COALESCE(SUM(price * quantity_sold), 0) as income FROM party_tickets WHERE party_id = $1",
    [partyId]
  );
  // kind='receita' é dinheiro ENTRANDO (mesmo padrão do P&L em pnl.ts) — exclui
  // daqui, senão uma receita lançada no Orçamento (ex.: bar, patrocínio migrado)
  // vira uma despesa fantasma na transação sincronizada com o Financeiro.
  const expenseRows = await db.select<{ expense: number }[]>(
    "SELECT COALESCE(SUM(actual_amount), 0) as expense FROM party_budget_items WHERE party_id = $1 AND (kind IS NULL OR kind <> 'receita')",
    [partyId]
  );

  // Patrocínio (parties.sponsors JSON) também é RECEITA — soma na mesma linha de
  // income da festa (mantém a dedup por party_id+kind simples e idempotente).
  let sponsorIncome = 0;
  try {
    const arr = JSON.parse(party.sponsors ?? "[]") as { amount_cents?: number }[];
    if (Array.isArray(arr)) {
      sponsorIncome = arr.reduce((s, sp) => s + (Number(sp?.amount_cents) || 0), 0) / 100;
    }
  } catch {
    /* sponsors inválido — ignora */
  }
  const income = Number(incomeRows[0]?.income ?? 0) + sponsorIncome;
  const incomeDesc = sponsorIncome > 0 ? `Receita: ${party.title}` : `Ingressos: ${party.title}`;
  const expense = Number(expenseRows[0]?.expense ?? 0);
  const dateStr = party.date ?? toLocalISODate();

  // --- income transaction ---
  const existingIncome = await db.select<{ id: number }[]>(
    "SELECT id FROM finance_transactions WHERE party_id = $1 AND kind = 'income'",
    [partyId]
  );
  if (income > 0) {
    const catRows = await db.select<{ id: number }[]>(
      `SELECT id FROM finance_categories WHERE kind = 'income' AND (name LIKE '%Festa%' OR name LIKE '%Event%') LIMIT 1`
    );
    const categoryId = catRows[0]?.id ?? null;
    if (existingIncome.length > 0) {
      await db.execute(
        `UPDATE finance_transactions SET amount=$1, date=$2, description=$3, status='Recebido', updated_at=CURRENT_TIMESTAMP WHERE id=$4`,
        [income, dateStr, incomeDesc, existingIncome[0].id]
      );
    } else {
      await db.execute(
        `INSERT INTO finance_transactions (kind, amount, date, description, category_id, party_id, status, expense_type) VALUES ('income', $1, $2, $3, $4, $5, 'Recebido', NULL)`,
        [income, dateStr, incomeDesc, categoryId, partyId]
      );
    }
  } else if (existingIncome.length > 0) {
    await db.execute(
      "DELETE FROM finance_transactions WHERE party_id = $1 AND kind = 'income'",
      [partyId]
    );
  }

  // --- expense transaction ---
  const existingExpense = await db.select<{ id: number }[]>(
    "SELECT id FROM finance_transactions WHERE party_id = $1 AND kind = 'expense'",
    [partyId]
  );
  if (expense > 0) {
    if (existingExpense.length > 0) {
      await db.execute(
        `UPDATE finance_transactions SET amount=$1, date=$2, description=$3, status='Pago', updated_at=CURRENT_TIMESTAMP WHERE id=$4`,
        [expense, dateStr, `Custos: ${party.title}`, existingExpense[0].id]
      );
    } else {
      await db.execute(
        `INSERT INTO finance_transactions (kind, amount, date, description, category_id, party_id, status, expense_type) VALUES ('expense', $1, $2, $3, NULL, $4, 'Pago', 'Variável')`,
        [expense, dateStr, `Custos: ${party.title}`, partyId]
      );
    }
  } else if (existingExpense.length > 0) {
    await db.execute(
      "DELETE FROM finance_transactions WHERE party_id = $1 AND kind = 'expense'",
      [partyId]
    );
  }
}

// ============================================================
// Integração com Aulas (receita)
// ============================================================

let classIncomeCategoryIdCache: number | null | undefined;
async function classIncomeCategoryId(): Promise<number | null> {
  if (classIncomeCategoryIdCache !== undefined) return classIncomeCategoryIdCache;
  const db = getDb();
  const cat = await db.select<{ id: number }[]>(
    `SELECT id FROM finance_categories WHERE kind = 'income' AND name = 'Aulas / Mentorias' LIMIT 1`
  );
  classIncomeCategoryIdCache = cat[0]?.id ?? null;
  return classIncomeCategoryIdCache;
}

/**
 * Sincroniza a receita de uma AULA com o Financeiro.
 * Gera receita quando a aula está "Realizada" e tem valor (`amount > 0`).
 * Aulas de pacote normalmente têm `amount = null` (a receita vem da venda do
 * pacote), então não há duplicidade; mas se o usuário definir um valor na aula,
 * ela conta. Senão, remove o lançamento.
 */
export async function syncClassTransaction(classId: number): Promise<void> {
  const db = getDb();
  const rows = await db.select<
    {
      amount: number | null;
      status: string;
      date: string;
      subject: string | null;
      student_name: string | null;
      class_number: number;
      student_package_id: number | null;
      paid: number | null;
    }[]
  >(
    `SELECT c.amount, c.status, c.date, c.subject, c.student_package_id, c.paid, s.name AS student_name,
  (SELECT COUNT(*) FROM classes c2
   WHERE c2.student_id = c.student_id
     AND (c2.date < c.date OR (c2.date = c.date AND c2.id <= c.id))) as class_number
FROM classes c LEFT JOIN students s ON s.id = c.student_id
WHERE c.id = $1`,
    [classId]
  );
  const c = rows[0];
  const existing = await db.select<{ id: number }[]>(
    `SELECT id FROM finance_transactions WHERE class_id = $1`,
    [classId]
  );

  // Aulas de pacote NÃO geram receita por aula — a receita vem da venda do
  // pacote (syncStudentPackageTransaction). Senão a grana seria contada 2x.
  const shouldHave =
    !!c && c.status === "Realizada" && (c.amount ?? 0) > 0 && !c.student_package_id;

  if (!shouldHave) {
    if (existing.length > 0) {
      await db.execute(`DELETE FROM finance_transactions WHERE class_id = $1`, [classId]);
    }
    return;
  }

  const num = c.class_number ?? 1;
  const desc = `Aula ${num}: ${c.student_name ?? "Aluno"} (${formatDateBR(c.date)})`;
  // §2 — recebido? null (legado) e 1 = Recebido; só 0 explícito (dada mas não
  // paga, marcado no celular) fica Previsto. Assim nenhuma aula antiga muda.
  const payStatus = c.paid === 0 ? "Previsto" : "Recebido";
  if (existing.length > 0) {
    await db.execute(
      `UPDATE finance_transactions
          SET amount = $1, date = $2, description = $3, status = $4,
              class_sync = 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $5`,
      [c.amount, c.date, desc, payStatus, existing[0].id]
    );
    return;
  }
  const categoryId = await classIncomeCategoryId();
  await db.execute(
    `INSERT INTO finance_transactions (kind, amount, date, description, category_id, class_id, class_sync, status)
     VALUES ('income', $1, $2, $3, $4, $5, 1, $6)`,
    [c.amount, c.date, desc, categoryId, classId, payStatus]
  );
}

/**
 * Sincroniza a receita da VENDA DE UM PACOTE com o Financeiro.
 * Usa o preço do template do pacote; sem preço, não gera lançamento.
 */
export async function syncStudentPackageTransaction(
  studentPackageId: number
): Promise<void> {
  const db = getDb();
  const rows = await db.select<
    {
      purchased_at: string;
      status: string;
      price: number | null;
      pkg_name: string | null;
      student_name: string | null;
    }[]
  >(
    `SELECT sp.purchased_at, sp.status, cp.price, cp.name AS pkg_name, s.name AS student_name
       FROM student_packages sp
       LEFT JOIN class_packages cp ON cp.id = sp.package_id
       LEFT JOIN students s ON s.id = sp.student_id
      WHERE sp.id = $1`,
    [studentPackageId]
  );
  const p = rows[0];
  const existing = await db.select<{ id: number }[]>(
    `SELECT id FROM finance_transactions WHERE student_package_id = $1`,
    [studentPackageId]
  );

  const shouldHave = !!p && p.status !== "Cancelado" && (p.price ?? 0) > 0;
  if (!shouldHave) {
    if (existing.length > 0) {
      await db.execute(
        `DELETE FROM finance_transactions WHERE student_package_id = $1`,
        [studentPackageId]
      );
    }
    return;
  }

  const pkgLabel = p.pkg_name?.trim() ? p.pkg_name.trim() : "Pacote";
  const desc = `${pkgLabel}: ${p.student_name ?? "Aluno"}`;
  if (existing.length > 0) {
    await db.execute(
      `UPDATE finance_transactions
          SET amount = $1, date = $2, description = $3, status = 'Recebido',
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $4`,
      [p.price, p.purchased_at, desc, existing[0].id]
    );
    return;
  }
  const categoryId = await classIncomeCategoryId();
  await db.execute(
    `INSERT INTO finance_transactions (kind, amount, date, description, category_id, student_package_id, status)
     VALUES ('income', $1, $2, $3, $4, $5, 'Recebido')`,
    [p.price, p.purchased_at, desc, categoryId, studentPackageId]
  );
}

export async function deleteTransactionsForClass(classId: number): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM finance_transactions WHERE class_id = $1", [classId]);
}

export async function deleteTransactionsForStudentPackage(
  studentPackageId: number
): Promise<void> {
  const db = getDb();
  await db.execute(
    "DELETE FROM finance_transactions WHERE student_package_id = $1",
    [studentPackageId]
  );
}

// ============================================================
// Recorrentes
// ============================================================

export async function listRecurring(): Promise<FinanceRecurring[]> {
  const db = getDb();
  return db.select<FinanceRecurring[]>(
    "SELECT * FROM finance_recurring ORDER BY active DESC, kind, description"
  );
}

export async function createRecurring(
  input: FinanceRecurringCreateInput
): Promise<number> {
  const db = getDb();
  const cols = Object.keys(input);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const values = cols.map((k) => (input as Record<string, unknown>)[k]);
  const res = await db.execute(
    `INSERT INTO finance_recurring (${cols.join(", ")}) VALUES (${placeholders})`,
    values
  );
  emitDataChanged();
  return Number(res.lastInsertId);
}

export async function deleteRecurring(id: number): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM finance_recurring WHERE id = $1", [id]);
  emitDataChanged();
}

export async function setRecurringActive(
  id: number,
  active: boolean
): Promise<void> {
  const db = getDb();
  await db.execute("UPDATE finance_recurring SET active = $1 WHERE id = $2", [
    active ? 1 : 0,
    id,
  ]);
  emitDataChanged();
}

/**
 * Gera lançamentos do mês para todos os recorrentes ativos que
 * ainda não geraram para esse mês. Retorna nº de transações criadas.
 */
export async function generateRecurringForMonth(yearMonth: string): Promise<number> {
  const db = getDb();
  const recs = await db.select<FinanceRecurring[]>(
    "SELECT * FROM finance_recurring WHERE active = 1"
  );
  let created = 0;
  const monthStart = `${yearMonth}-01`;
  const monthEnd = `${yearMonth}-31`;

  for (const r of recs) {
    const existing = await db.select<{ id: number }[]>(
      `SELECT id FROM finance_transactions
        WHERE recurring_id = $1 AND date BETWEEN $2 AND $3`,
      [r.id, monthStart, monthEnd]
    );
    if (existing.length > 0) continue;

    const day = Math.min(r.day_of_month ?? 1, 28);
    const date = `${yearMonth}-${day.toString().padStart(2, "0")}`;
    await db.execute(
      `INSERT INTO finance_transactions
        (kind, amount, date, description, category_id, status, expense_type, recurring_id)
       VALUES ($1, $2, $3, $4, $5, 'Previsto', $6, $7)`,
      [
        r.kind,
        r.amount,
        date,
        r.description,
        r.category_id,
        r.kind === "expense" ? "Fixa" : null,
        r.id,
      ]
    );
    created += 1;
  }
  if (created > 0) emitDataChanged();
  return created;
}

/**
 * Gera automaticamente os recorrentes para todos os meses entre o último
 * mês registrado (last_recurring_gen em app_settings) e o mês atual.
 * Deve ser chamado no boot do app, fire-and-forget.
 */
export async function autoGenerateRecurringUpToNow(): Promise<void> {
  const db = getDb();
  const currentYM = toLocalYearMonth(); // fuso LOCAL — não gerar recorrências um mês cedo à noite (BR)

  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM app_settings WHERE key = 'last_recurring_gen'"
  );
  const lastGen = rows[0]?.value ?? null;

  const months: string[] = [];
  if (!lastGen) {
    months.push(currentYM);
  } else {
    // Enumerate months from lastGen (exclusive) up to currentYM (inclusive)
    const [ly, lm] = lastGen.split("-").map(Number);
    const [cy, cm] = currentYM.split("-").map(Number);
    let y = ly;
    let m = lm + 1;
    while (y < cy || (y === cy && m <= cm)) {
      months.push(`${y}-${String(m).padStart(2, "0")}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  for (const ym of months) {
    await generateRecurringForMonth(ym);
  }

  await db.execute(
    "INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = $2",
    ["last_recurring_gen", currentYM]
  );
}

// ============================================================
// Patrimônio
// ============================================================

export async function listEquipment(): Promise<Equipment[]> {
  const db = getDb();
  return db.select<Equipment[]>(
    "SELECT * FROM equipment ORDER BY state, name COLLATE NOCASE ASC"
  );
}

export async function createEquipment(
  input: EquipmentCreateInput
): Promise<number> {
  const db = getDb();
  const cols = Object.keys(input);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const values = cols.map((k) => (input as Record<string, unknown>)[k]);
  const res = await db.execute(
    `INSERT INTO equipment (${cols.join(", ")}) VALUES (${placeholders})`,
    values
  );
  emitDataChanged();
  return Number(res.lastInsertId);
}

export async function updateEquipment(
  input: EquipmentUpdateInput
): Promise<void> {
  const db = getDb();
  const { id, ...rest } = input;
  const cols = Object.keys(rest);
  if (cols.length === 0) return;
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(", ");
  const values = cols.map((k) => (rest as Record<string, unknown>)[k]);
  values.push(id);
  await db.execute(
    `UPDATE equipment SET ${sets} WHERE id = $${values.length}`,
    values
  );

  // Item com despesa vinculada: valor e data mudam NOS DOIS lugares, senão o
  // Financeiro ficaria dizendo que o CDJ custou 4200 enquanto o Patrimônio diz
  // 3900. É SQL cru de propósito: passar por `updateTransaction` reentraria em
  // `syncEquipmentForTransaction`, que escreveria o mesmo valor de volta no
  // item. Com SQL cru não há ida e volta — e os dois lados convergem no mesmo
  // número na primeira passada.
  const touchesMoney = "purchase_value" in rest || "purchase_date" in rest;
  if (!touchesMoney) return;
  const linked = await db.select<{ transaction_id: number | null }[]>(
    "SELECT transaction_id FROM equipment WHERE id = $1",
    [id]
  );
  const txId = linked[0]?.transaction_id ?? null;
  if (txId == null) return;
  const row = await db.select<{ purchase_value: number | null; purchase_date: string | null }[]>(
    "SELECT purchase_value, purchase_date FROM equipment WHERE id = $1",
    [id]
  );
  const eq = row[0];
  if (!eq) return;
  await db.execute(
    `UPDATE finance_transactions
        SET amount = COALESCE($1, amount),
            date = COALESCE($2, date),
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $3`,
    [eq.purchase_value, eq.purchase_date, txId]
  );
  emitDataChanged();
}

export async function deleteEquipment(id: number): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM equipment WHERE id = $1", [id]);
  emitDataChanged();
}

/** Nome da categoria que o espelhamento Financeiro ↔ Patrimônio observa. */
export const EQUIPMENT_CATEGORY = "Equipamentos";

/**
 * Id da categoria "Equipamentos" (despesa). Ela vem do seed da v2, mas NÃO é
 * protegida: pode ter sido excluída. Nesse caso recria, porque é o gatilho do
 * espelhamento — sem ela a despesa nasceria fora do vínculo. Recriar é reparo,
 * não invenção.
 */
export async function ensureEquipmentCategoryId(): Promise<number> {
  const db = getDb();
  const found = await db.select<{ id: number }[]>(
    "SELECT id FROM finance_categories WHERE name = $1 AND kind = 'expense'",
    [EQUIPMENT_CATEGORY]
  );
  if (found[0]) return found[0].id;
  const res = await db.execute(
    "INSERT INTO finance_categories (name, kind, is_default, is_protected) VALUES ($1, 'expense', 0, 0)",
    [EQUIPMENT_CATEGORY]
  );
  return Number(res.lastInsertId);
}

export type ExpenseCandidate = {
  id: number;
  date: string;
  description: string | null;
  amount: number;
  category_name: string | null;
};

/**
 * Despesas que PODEM ser a compra deste item, pra não lançar em dobro o que já
 * está no Financeiro. O filtro é valor igual OU descrição parecida, sempre
 * dentro de ±7 dias da data de aquisição, e só despesas que ainda não têm item
 * de Patrimônio vinculado.
 *
 * Valor igual é o sinal forte; a descrição entra porque centavos de frete fazem
 * o valor divergir ("4199,90" contra "4200") e aí só o nome casa.
 */
export async function findExpenseCandidates(opts: {
  name: string;
  value: number | null;
  date: string;
}): Promise<ExpenseCandidate[]> {
  const db = getDb();
  // Primeiro token com 4+ caracteres: "CDJ-3000 (par)" → "CDJ-3000". Tokens
  // curtos ("par", "de") casariam com qualquer coisa.
  const token = opts.name
    .split(/[\s(),/]+/)
    .find((w) => w.length >= 4);
  return db.select<ExpenseCandidate[]>(
    `SELECT ${TX_COLUMNS} ${TX_FROM}
      WHERE t.kind = 'expense'
        AND t.date BETWEEN date($1, '-7 days') AND date($1, '+7 days')
        AND NOT EXISTS (SELECT 1 FROM equipment e WHERE e.transaction_id = t.id)
        AND (
          ($2 IS NOT NULL AND t.amount = $2)
          OR ($3 IS NOT NULL AND t.description LIKE '%' || $3 || '%')
        )
      ORDER BY ABS(julianday(t.date) - julianday($1)), t.id DESC
      LIMIT 10`,
    [opts.date, opts.value, token ?? null]
  );
}

/** Liga um item de Patrimônio a uma despesa que já existia. */
export async function linkEquipmentExpense(
  equipmentId: number,
  transactionId: number
): Promise<void> {
  const db = getDb();
  await db.execute("UPDATE equipment SET transaction_id = $1 WHERE id = $2", [
    transactionId,
    equipmentId,
  ]);
  emitDataChanged();
}

/**
 * Cria a despesa da compra deste item, COM A DATA DA AQUISIÇÃO (o ponto do
 * item 10: a despesa é retroativa, não entra no mês em que o item foi
 * cadastrado). Valor integral — o Financeiro não tem parcelamento.
 */
export async function createEquipmentExpense(eq: {
  id: number;
  name: string;
  purchase_date: string;
  purchase_value: number;
}): Promise<number> {
  const categoryId = await ensureEquipmentCategoryId();
  return createTransaction(
    {
      kind: "expense",
      amount: eq.purchase_value,
      date: eq.purchase_date,
      description: eq.name,
      category_id: categoryId,
      gig_id: null,
      contact_id: null,
      class_id: null,
      student_package_id: null,
      track_id: null,
      party_id: null,
      music_cost_id: null,
      gig_sync: 0,
      class_sync: 0,
      status: "Pago",
      payment_method: null,
      expense_type: "Variável",
      receipt_file_path: null,
      tax_relevant: 0,
      recurring_id: null,
    },
    { adoptEquipmentId: eq.id }
  );
}

/** Item de Patrimônio que esta despesa comprou (pro link inverso). */
export async function equipmentForTransaction(
  transactionId: number
): Promise<{ id: number; name: string } | null> {
  const db = getDb();
  const rows = await db.select<{ id: number; name: string }[]>(
    "SELECT id, name FROM equipment WHERE transaction_id = $1 ORDER BY id LIMIT 1",
    [transactionId]
  );
  return rows[0] ?? null;
}

/**
 * Itens com data de aquisição e SEM despesa vinculada — a fila do backfill.
 * Nada é criado por esta função: ela só lista pra a tela de pré-visualização.
 */
export async function equipmentMissingExpense(): Promise<Equipment[]> {
  const db = getDb();
  return db.select<Equipment[]>(
    `SELECT * FROM equipment
      WHERE purchase_date IS NOT NULL
        AND purchase_value IS NOT NULL
        AND transaction_id IS NULL
      ORDER BY purchase_date DESC`
  );
}

// ============================================================
// Patrimônio - Desejos (lista de compra)
// ============================================================

export async function listWishes(): Promise<EquipmentWish[]> {
  const db = getDb();
  // Ordem: o que ainda está na fila primeiro, depois prioridade, depois prazo.
  // CASE em vez de ORDER BY priority: alfabeticamente 'Alta' < 'Baixa' < 'Média'
  // colocaria Baixa no meio.
  return db.select<EquipmentWish[]>(`
    SELECT * FROM equipment_wishlist
    ORDER BY
      CASE status WHEN 'Desejado' THEN 0 WHEN 'Comprado' THEN 1 ELSE 2 END,
      CASE priority WHEN 'Alta' THEN 0 WHEN 'Média' THEN 1 ELSE 2 END,
      target_date IS NULL, target_date ASC,
      name COLLATE NOCASE ASC
  `);
}

export async function createWish(input: EquipmentWishCreateInput): Promise<number> {
  const db = getDb();
  const cols = Object.keys(input);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const values = cols.map((k) => (input as Record<string, unknown>)[k]);
  const res = await db.execute(
    `INSERT INTO equipment_wishlist (${cols.join(", ")}) VALUES (${placeholders})`,
    values
  );
  emitDataChanged();
  return Number(res.lastInsertId);
}

export async function updateWish(input: EquipmentWishUpdateInput): Promise<void> {
  const db = getDb();
  const { id, ...rest } = input;
  const cols = Object.keys(rest);
  if (cols.length === 0) return;
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(", ");
  const values = cols.map((k) => (rest as Record<string, unknown>)[k]);
  values.push(id);
  await db.execute(
    `UPDATE equipment_wishlist SET ${sets} WHERE id = $${values.length}`,
    values
  );
  emitDataChanged();
}

export async function deleteWish(id: number): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM equipment_wishlist WHERE id = $1", [id]);
  emitDataChanged();
}

/**
 * Fecha o desejo apontando pro item de Patrimônio que nasceu dele. Idempotente:
 * chamar duas vezes com o mesmo par não duplica nada (é só UPDATE por id).
 */
export async function markWishPurchased(
  wishId: number,
  equipmentId: number | null
): Promise<void> {
  await updateWish({
    id: wishId,
    status: "Comprado",
    equipment_id: equipmentId,
    purchased_at: new Date().toISOString().slice(0, 10),
  });
}

// ============================================================
// Dashboard / Aggregates
// ============================================================

export type FinanceInsights = {
  monthIncome: number;
  monthExpense: number;
  monthBalance: number;
  yearIncome: number;
  yearExpense: number;
  yearBalance: number;
  /** Totais do período selecionado (igual ao mês atual quando period é vazio). */
  periodIncome: number;
  periodExpense: number;
  periodBalance: number;
  monthly: {
    month: string;
    income: number;
    expense: number;
    balance: number;
  }[]; // últimos 12 meses
  byIncomeCategory: { name: string; value: number }[];
  byExpenseCategory: { name: string; value: number }[];
  topGigs: {
    gig_id: number;
    event_name: string | null;
    venue_name: string;
    date: string;
    revenue: number;
  }[];
  fixedMonthlyExpenses: number;
  next30Receivable: number;
  next30Payable: number;
  /** Receita agrupada por fonte: GIG, Festa, Aulas, Outros (período selecionado). */
  incomeBySource: { name: string; value: number }[];
};

function currentMonth(): string {
  return toLocalYearMonth();
}

function currentYear(): string {
  return String(new Date().getFullYear());
}

function isoNDaysFromNow(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return toLocalISODate(d);
}

function isoToday(): string {
  return toLocalISODate();
}

function monthsAgo(n: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return toLocalYearMonth(d);
}

/** Último dia do mês "YYYY-MM" como "YYYY-MM-DD" (lida com fev, 30/31 dias). */
function monthEnd(yyyymm: string): string {
  const [y, m] = yyyymm.split("-").map(Number);
  const day = new Date(y, m, 0).getDate(); // dia 0 do mês seguinte = último dia deste
  return `${yyyymm}-${String(day).padStart(2, "0")}`;
}

function periodToDateFilter(period?: string): { fromDate?: string; toDate?: string } {
  if (!period || period === "all") return {};
  // Datas no fuso LOCAL (não UTC) — senão "este mês"/"este ano" pulam a virada à noite no BR.
  if (period === "last12") {
    const d = new Date();
    d.setDate(d.getDate() - 365);
    return { fromDate: toLocalISODate(d) };
  }
  if (period === "thismonth") {
    const m = toLocalYearMonth();
    return { fromDate: `${m}-01`, toDate: monthEnd(m) };
  }
  if (period === "thisyear") {
    const y = toLocalYearMonth().slice(0, 4);
    return { fromDate: `${y}-01-01`, toDate: `${y}-12-31` };
  }
  if (/^\d{4}-\d{2}$/.test(period)) {
    return { fromDate: `${period}-01`, toDate: monthEnd(period) };
  }
  return {};
}

export async function loadFinanceInsights(period?: string): Promise<FinanceInsights> {
  const db = getDb();
  const month = currentMonth();
  const year = currentYear();
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-31`;
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const today = isoToday();
  const in30 = isoNDaysFromNow(30);

  const isAllTime = !period || period === "all";
  const pf = periodToDateFilter(period);
  const periodWhere = isAllTime
    ? "1=1"
    : pf.fromDate && pf.toDate
    ? `date BETWEEN '${pf.fromDate}' AND '${pf.toDate}'`
    : pf.fromDate
    ? `date >= '${pf.fromDate}'`
    : pf.toDate
    ? `date <= '${pf.toDate}'`
    : `date BETWEEN '${monthStart}' AND '${monthEnd}'`;

  // KPIs do mês
  const monthRows = await db.select<{ kind: string; total: number }[]>(
    `SELECT kind, COALESCE(SUM(amount), 0) as total
       FROM finance_transactions
      WHERE date BETWEEN $1 AND $2
      GROUP BY kind`,
    [monthStart, monthEnd]
  );
  const monthIncome = monthRows.find((r) => r.kind === "income")?.total ?? 0;
  const monthExpense = monthRows.find((r) => r.kind === "expense")?.total ?? 0;

  const yearRows = await db.select<{ kind: string; total: number }[]>(
    `SELECT kind, COALESCE(SUM(amount), 0) as total
       FROM finance_transactions
      WHERE date BETWEEN $1 AND $2
      GROUP BY kind`,
    [yearStart, yearEnd]
  );
  const yearIncome = yearRows.find((r) => r.kind === "income")?.total ?? 0;
  const yearExpense = yearRows.find((r) => r.kind === "expense")?.total ?? 0;

  // Mensal — últimos 12 meses
  const months: string[] = [];
  for (let i = 11; i >= 0; i--) months.push(monthsAgo(i));
  const monthlyRows = await db.select<
    { month: string; kind: string; total: number }[]
  >(
    `SELECT substr(date, 1, 7) as month, kind, COALESCE(SUM(amount), 0) as total
       FROM finance_transactions
      WHERE date >= $1
      GROUP BY substr(date, 1, 7), kind`,
    [`${months[0]}-01`]
  );
  const monthly = months.map((m) => {
    const i = monthlyRows.find((r) => r.month === m && r.kind === "income")?.total ?? 0;
    const e = monthlyRows.find((r) => r.month === m && r.kind === "expense")?.total ?? 0;
    return { month: m, income: i, expense: e, balance: i - e };
  });

  // Totais do período selecionado.
  const periodRows = await db.select<{ kind: string; total: number }[]>(
    `SELECT kind, COALESCE(SUM(amount), 0) as total
       FROM finance_transactions
      WHERE ${periodWhere}
      GROUP BY kind`
  );
  const periodIncome = periodRows.find((r) => r.kind === "income")?.total ?? 0;
  const periodExpense = periodRows.find((r) => r.kind === "expense")?.total ?? 0;

  // Por categoria — filtrado pelo período selecionado
  const catPeriod = periodWhere.replace(/\bdate\b/g, "t.date");
  const incomeByCat = await db.select<{ name: string; value: number }[]>(
    `SELECT COALESCE(c.name, 'Sem categoria') as name, COALESCE(SUM(t.amount), 0) as value
       FROM finance_transactions t
       LEFT JOIN finance_categories c ON c.id = t.category_id
      WHERE t.kind = 'income' AND ${catPeriod}
      GROUP BY t.category_id
      ORDER BY value DESC`
  );
  const expenseByCat = await db.select<{ name: string; value: number }[]>(
    `SELECT COALESCE(c.name, 'Sem categoria') as name, COALESCE(SUM(t.amount), 0) as value
       FROM finance_transactions t
       LEFT JOIN finance_categories c ON c.id = t.category_id
      WHERE t.kind = 'expense' AND ${catPeriod}
      GROUP BY t.category_id
      ORDER BY value DESC`
  );

  // Top GIGs (todas as receitas vinculadas a GIG)
  const topGigs = await db.select<
    { gig_id: number; event_name: string | null; venue_name: string; date: string; revenue: number }[]
  >(
    `SELECT t.gig_id, g.event_name, g.venue_name, g.date, SUM(t.amount) as revenue
       FROM finance_transactions t
       JOIN gigs g ON g.id = t.gig_id
      WHERE t.kind = 'income' AND t.gig_id IS NOT NULL
      GROUP BY t.gig_id
      ORDER BY revenue DESC
      LIMIT 5`
  );

  const fixedRows = await db.select<{ total: number }[]>(
    `SELECT COALESCE(SUM(amount), 0) as total FROM finance_transactions
      WHERE kind = 'expense' AND expense_type = 'Fixa'
        AND date BETWEEN $1 AND $2`,
    [monthStart, monthEnd]
  );
  const fixedMonthlyExpenses = fixedRows[0]?.total ?? 0;

  const next30 = await db.select<{ kind: string; total: number }[]>(
    `SELECT kind, COALESCE(SUM(amount), 0) as total
       FROM finance_transactions
      WHERE status = 'Previsto' AND date BETWEEN $1 AND $2
      GROUP BY kind`,
    [today, in30]
  );
  const next30Receivable = next30.find((r) => r.kind === "income")?.total ?? 0;
  const next30Payable = next30.find((r) => r.kind === "expense")?.total ?? 0;

  // Receita por fonte (GIG / Festa / Aulas / Outros) no período selecionado
  const sourceWhere = `kind = 'income' AND ${periodWhere}`;
  const sourceRows = await db.select<{ source: string; total: number }[]>(
    `SELECT
       CASE
         WHEN gig_id IS NOT NULL THEN 'GIG'
         WHEN party_id IS NOT NULL THEN 'Festa'
         WHEN class_id IS NOT NULL OR student_package_id IS NOT NULL THEN 'Aulas'
         ELSE 'Outros'
       END AS source,
       COALESCE(SUM(amount), 0) AS total
     FROM finance_transactions
     WHERE ${sourceWhere}
     GROUP BY source
     ORDER BY total DESC`
  );
  const incomeBySource = sourceRows.map((r) => ({ name: r.source, value: r.total }));

  return {
    monthIncome,
    monthExpense,
    monthBalance: monthIncome - monthExpense,
    yearIncome,
    yearExpense,
    yearBalance: yearIncome - yearExpense,
    periodIncome,
    periodExpense,
    periodBalance: periodIncome - periodExpense,
    monthly,
    byIncomeCategory: incomeByCat,
    byExpenseCategory: expenseByCat,
    topGigs,
    fixedMonthlyExpenses,
    next30Receivable,
    next30Payable,
    incomeBySource,
  };
}

// ============================================================
// Lucro por projeto (GIGs e festas)
// ============================================================

export type ProjectProfit = {
  kind: "gig" | "party" | "student" | "track";
  id: number;
  name: string;
  date: string | null;
  income: number;
  expense: number;
  profit: number;
};

/**
 * Lucro consolidado por projeto:
 *  - GIGs: receitas e despesas vinculadas via gig_id.
 *  - Festas: bilheteria (price × quantity_sold) e custos do orçamento.
 *  - Alunos: soma de aulas realizadas com valor + pacotes vendidos.
 */
export async function loadProjectProfit(): Promise<ProjectProfit[]> {
  const db = getDb();

  const [gigRows, partyRows, studentRows, trackRows] = await Promise.all([
    db.select<
      { id: number; name: string; date: string; income: number; expense: number }[]
    >(
      `SELECT t.gig_id AS id,
              COALESCE(NULLIF(g.event_name,''), g.venue_name) AS name,
              g.date AS date,
              COALESCE(SUM(CASE WHEN t.kind='income' THEN t.amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN t.kind='expense' THEN t.amount END), 0) AS expense
         FROM finance_transactions t
         JOIN gigs g ON g.id = t.gig_id
        WHERE t.gig_id IS NOT NULL
        GROUP BY t.gig_id
        ORDER BY (income - expense) DESC`
    ),
    db.select<
      { id: number; name: string; date: string | null; income: number; expense: number }[]
    >(
      `SELECT p.id AS id,
              p.title AS name,
              p.date AS date,
              (SELECT COALESCE(SUM(price * quantity_sold), 0) FROM party_tickets WHERE party_id = p.id) AS income,
              (SELECT COALESCE(SUM(actual_amount), 0) FROM party_budget_items WHERE party_id = p.id) AS expense
         FROM parties p`
    ),
    db.select<{ id: number; name: string; income: number }[]>(
      `SELECT s.id, s.name, COALESCE(SUM(t.amount), 0) AS income
         FROM students s
         JOIN finance_transactions t ON t.kind = 'income' AND (
           EXISTS (SELECT 1 FROM classes c WHERE c.id = t.class_id AND c.student_id = s.id)
           OR EXISTS (SELECT 1 FROM student_packages sp WHERE sp.id = t.student_package_id AND sp.student_id = s.id)
         )
        GROUP BY s.id, s.name
        HAVING income > 0
        ORDER BY income DESC`
    ),
    db.select<{ id: number; name: string; income: number; expense: number }[]>(
      `SELECT tr.id AS id,
              COALESCE(NULLIF(tr.title_working,''), 'Faixa sem título') AS name,
              COALESCE((SELECT SUM(ft.amount) FROM finance_transactions ft
                          WHERE ft.track_id = tr.id AND ft.kind='income'), 0) AS income,
              COALESCE((SELECT SUM(ft.amount) FROM finance_transactions ft
                          WHERE ft.track_id = tr.id AND ft.kind='expense'), 0)
                + COALESCE((SELECT SUM(mpc.amount) FROM music_project_costs mpc
                              WHERE mpc.track_id = tr.id), 0) AS expense
         FROM tracks tr`
    ),
  ]);

  const gigs: ProjectProfit[] = gigRows.map((r) => ({
    kind: "gig",
    id: r.id,
    name: r.name,
    date: r.date,
    income: r.income,
    expense: r.expense,
    profit: r.income - r.expense,
  }));

  const parties: ProjectProfit[] = partyRows
    .map((r) => ({
      kind: "party" as const,
      id: r.id,
      name: r.name,
      date: r.date,
      income: r.income,
      expense: r.expense,
      profit: r.income - r.expense,
    }))
    .filter((p) => p.income !== 0 || p.expense !== 0)
    .sort((a, b) => b.profit - a.profit);

  const students: ProjectProfit[] = studentRows.map((r) => ({
    kind: "student",
    id: r.id,
    name: r.name,
    date: null,
    income: r.income,
    expense: 0,
    profit: r.income,
  }));

  // Música: cada faixa = um projeto. Receita = transações com track_id
  // (royalties); custo = despesas com track_id + custos de produção.
  const tracks: ProjectProfit[] = trackRows
    .map((r) => ({
      kind: "track" as const,
      id: r.id,
      name: r.name,
      date: null,
      income: r.income,
      expense: r.expense,
      profit: r.income - r.expense,
    }))
    .filter((t) => t.income !== 0 || t.expense !== 0)
    .sort((a, b) => b.profit - a.profit);

  return [...gigs, ...parties, ...students, ...tracks];
}

/**
 * Re-sincroniza todos os lançamentos vinculados (GIG, aula, festa, custo de produção)
 * para aplicar o padrão atual de descrição, data e campos bloqueados.
 * Chamado uma vez na inicialização do app após migrações.
 */
export async function retroactiveSyncAllLinked(): Promise<void> {
  const db = getDb();
  // Reconciliação cara (N+1 sobre GIGs/aulas/festas/custos). Era rodada a CADA
  // boot. Agora no máx. 1×/dia: as sincronizações por mutação mantêm o financeiro
  // em dia no uso normal; este backfill é só rede de segurança.
  const today = toLocalISODate();
  const lastRows = await db
    .select<{ value: string }[]>("SELECT value FROM app_settings WHERE key = 'last_retro_sync'")
    .catch(() => [] as { value: string }[]);
  if (lastRows[0]?.value === today) return;
  // Só carimba o dia como reconciliado se TUDO sincronizar. Se algo falhar
  // (ex.: erro transitório), não carimba → tenta de novo no próximo boot, pra
  // uma transação que faltou não ficar invisível até amanhã. As sincronizações
  // são upserts idempotentes, então repetir é seguro.
  let allOk = true;
  try {
    // GIGs
    const gigs = await db.select<{
      id: number; cache_amount: number | null; payment_status: string | null;
      payment_due_date: string | null; date: string | null;
      event_name: string | null; venue_name: string; recurring_event_name: string | null;
      promoter_contact_id: number | null; payment_method: string | null;
      cache_paid_pct: number | null;
    }[]>(
      `SELECT id, cache_amount, payment_status, payment_due_date, date,
              event_name, venue_name, recurring_event_name,
              promoter_contact_id, payment_method, cache_paid_pct
         FROM gigs WHERE cache_amount > 0`
    );
    for (const g of gigs) {
      try {
        const paid = ["Pago integralmente", "Pago parcialmente"].includes(g.payment_status ?? "");
        const cache = g.cache_amount ?? 0;
        const pct = paid && g.cache_paid_pct ? g.cache_paid_pct / 100 : 1;
        const amount = cache * pct;
        const baseName = g.recurring_event_name?.trim()
          ? g.event_name?.trim()
            ? `${g.recurring_event_name.trim()} - ${g.event_name.trim()}`
            : g.recurring_event_name.trim()
          : g.event_name?.trim() || g.venue_name?.trim() || "GIG";
        const label = `Cachê: ${baseName}`;
        const txDate = g.payment_due_date ?? g.date ?? toLocalISODate();
        await syncGigPaymentTransaction(
          g.id, paid, amount, txDate, label, null,
          g.promoter_contact_id, g.payment_method, !!g.payment_due_date
        );
      } catch { allOk = false; }
    }
  } catch { allOk = false; }

  try {
    // Aulas
    const classes = await db.select<{ id: number }[]>(
      `SELECT id FROM classes WHERE status = 'Realizada' AND amount > 0`
    );
    for (const c of classes) {
      try { await syncClassTransaction(c.id); } catch { allOk = false; }
    }
  } catch { allOk = false; }

  try {
    // Festas
    const parties = await db.select<{ id: number }[]>("SELECT id FROM parties");
    for (const p of parties) {
      try { await syncPartyTransactions(p.id); } catch { allOk = false; }
    }
  } catch { allOk = false; }

  try {
    // Custos de produção musical
    const costs = await db.select<{ id: number }[]>(
      "SELECT id FROM music_project_costs WHERE amount > 0"
    );
    for (const c of costs) {
      try { await syncMusicCostTransaction(c.id); } catch { allOk = false; }
    }
  } catch { allOk = false; }
  // Carimba o dia como reconciliado SÓ se tudo sincronizou. Se algo falhou,
  // deixa sem carimbo → tenta de novo no próximo boot (em vez de só amanhã).
  if (allOk) {
    await db
      .execute(
        "INSERT INTO app_settings (key, value) VALUES ('last_retro_sync', $1) ON CONFLICT(key) DO UPDATE SET value = $1",
        [today]
      )
      .catch(() => {});
  }
}
