import { getDb } from "@/lib/db";
import { toLocalISODate } from "@/lib/format";
import { emitDataChanged } from "@/lib/events";
import type { Gig, GigCreateInput, GigUpdateInput, GigStatus } from "./types";
import { averageRating } from "./types";
import { parsePrepState, prepProgress } from "./prep";
import { gigDisplayName } from "./displayName";

const GIG_COLUMNS = [
  "id",
  "date",
  "start_time",
  "end_time",
  "time_slots",
  "event_name",
  "venue_name",
  "venue_city",
  "venue_address",
  "venue_id",
  "fans_present",
  "promoter_contact_id",
  "promoter_name_manual",
  "day_contact_name",
  "day_contact_phone",
  "estimated_audience",
  "cache_amount",
  "cache_paid_pct",
  "script_file_path",
  "banner_file_path",
  "briefing_file_path",
  "extra_flyer_paths",
  "opportunities",
  "briefing",
  "set_concept",
  "concrete_goals",
  "targets",
  "status",
  "transport",
  "departure_time",
  "equipment_provided",
  "equipment_to_bring",
  "related_expenses",
  "payment_method",
  "payment_status",
  "payment_due_date",
  "invoice_file_path",
  "general_notes",
  "gig_research",
  "debrief_strengths",
  "debrief_weaknesses",
  "debrief_learnings",
  "debrief_opportunities_used",
  "debrief_future_opportunities",
  "debrief_promoter_feedback",
  "debrief_technical_notes",
  "debrief_media_content",
  "rating_charisma",
  "rating_charisma_note",
  "rating_technique",
  "rating_technique_note",
  "rating_repertoire",
  "rating_repertoire_note",
  "debrief_completed_at",
  "debrief_pending",
  "prep_pct_at_debrief",
  "gcal_event_id",
  "gcal_synced_at",
  "main_goal",
  "prep_state",
  "prep_notes",
  "main_goal_task_id",
  "prep_task_id",
  "gig_equipment",
  "set_plan",
  "event_category",
  "recurring_event_name",
  "rating_contractor",
  "rating_floor",
  "rating_floor_note",
  "is_special",
  "created_at",
  "updated_at",
] as const;

// Colunas REALMENTE graváveis: exclui as chaves geridas pelo banco
// (id/created_at/updated_at) e campos DERIVADOS como promoter_contact_name, que
// vêm de JOIN no listGigs e NÃO existem na tabela `gigs`. Sem este filtro, salvar
// uma GIG que veio da lista jogaria promoter_contact_name no INSERT/UPDATE →
// "no such column: promoter_contact_name".
const WRITABLE_GIG_COLUMNS = new Set<string>(
  GIG_COLUMNS.filter((c) => c !== "id" && c !== "created_at" && c !== "updated_at")
);

const SELECT_ALL = `SELECT ${GIG_COLUMNS.join(", ")} FROM gigs`;

export type GigFilters = {
  status?: GigStatus | "Todas";
  fromDate?: string;
  toDate?: string;
  search?: string;
  promoterContactId?: number;
  eventCategory?: string;
  recurringEventName?: string;
  /** Só GIGs marcadas como especiais (is_special = 1). */
  specialOnly?: boolean;
};

export async function listGigs(filters: GigFilters = {}): Promise<Gig[]> {
  const db = getDb();
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.status && filters.status !== "Todas") {
    params.push(filters.status);
    where.push(`g.status = $${params.length}`);
  }
  if (filters.fromDate) {
    params.push(filters.fromDate);
    where.push(`g.date >= $${params.length}`);
  }
  if (filters.toDate) {
    params.push(filters.toDate);
    where.push(`g.date <= $${params.length}`);
  }
  if (filters.promoterContactId) {
    params.push(filters.promoterContactId);
    where.push(`g.promoter_contact_id = $${params.length}`);
  }
  if (filters.eventCategory && filters.eventCategory.trim().length > 0) {
    params.push(filters.eventCategory);
    where.push(`g.event_category = $${params.length}`);
  }
  if (filters.recurringEventName && filters.recurringEventName.trim().length > 0) {
    params.push(filters.recurringEventName);
    where.push(`g.recurring_event_name = $${params.length}`);
  }
  if (filters.specialOnly) {
    where.push(`g.is_special = 1`);
  }
  if (filters.search && filters.search.trim().length > 0) {
    const q = `%${filters.search.trim()}%`;
    params.push(q, q, q, q, q, q, q, q, q, q, q, q);
    const i = params.length;
    where.push(
      `(g.venue_name LIKE $${i - 11} OR g.venue_city LIKE $${i - 10} OR g.briefing LIKE $${i - 9} OR g.event_name LIKE $${i - 8} OR g.recurring_event_name LIKE $${i - 7} OR g.event_category LIKE $${i - 6} OR g.targets LIKE $${i - 5} OR g.concrete_goals LIKE $${i - 4} OR g.opportunities LIKE $${i - 3} OR g.set_concept LIKE $${i - 2} OR g.day_contact_name LIKE $${i - 1} OR g.general_notes LIKE $${i})`
    );
  }

  // Resolve o nome do contratante (promoter_contact_id) num LEFT JOIN: as views
  // de Lista e Planilha mostram a coluna "Contratante" sem N+1 nem mapa extra.
  // Colunas da GIG ficam qualificadas com `g.` pra não colidir com `contacts`.
  const sql =
    `SELECT ${GIG_COLUMNS.map((c) => `g.${c}`).join(", ")}, COALESCE(c.name, g.promoter_name_manual) AS promoter_contact_name` +
    ` FROM gigs g LEFT JOIN contacts c ON c.id = g.promoter_contact_id` +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    " ORDER BY g.date DESC, g.start_time DESC";
  return db.select<Gig[]>(sql, params);
}

export async function getGig(id: number): Promise<Gig | null> {
  const db = getDb();
  const rows = await db.select<Gig[]>(`${SELECT_ALL} WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/**
 * Próxima GIG futura que NÃO é "Evento Social": a de MENOR `date` >= hoje cuja
 * categoria não seja social. Usada pela sugestão "convidar pro próximo show"
 * (vencimento da tarefa) e pra rotular "{nome da próxima GIG}". Retorna o nome já
 * resolvido (event_name → venue_name) ou null se não houver nenhuma à frente.
 */
export async function nextNonSocialGig(): Promise<{ id: number; name: string; date: string } | null> {
  const db = getDb();
  const today = toLocalISODate(); // data LOCAL (à noite no Brasil o UTC pularia 1 dia)
  const rows = await db
    .select<{ id: number; name: string | null; date: string }[]>(
      `SELECT id,
              COALESCE(NULLIF(event_name, ''), venue_name) AS name,
              date
         FROM gigs
        WHERE date >= $1
          AND (event_category IS NULL OR event_category <> 'Evento Social')
        ORDER BY date ASC, start_time ASC
        LIMIT 1`,
      [today]
    )
    .catch(() => [] as { id: number; name: string | null; date: string }[]);
  const g = rows[0];
  if (!g) return null;
  return { id: g.id, name: g.name?.trim() || "Próximo show", date: g.date };
}

export async function createGig(input: GigCreateInput): Promise<number> {
  const db = getDb();
  const cols = Object.keys(input).filter((c) => WRITABLE_GIG_COLUMNS.has(c));
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const values = cols.map((k) => (input as Record<string, unknown>)[k]);
  const res = await db.execute(
    `INSERT INTO gigs (${cols.join(", ")}) VALUES (${placeholders})`,
    values
  );
  const id = Number(res.lastInsertId);
  emitDataChanged();
  return id;
}

/**
 * Campos da GIG que o lançamento no Financeiro deriva. Mudar qualquer um deles
 * exige re-sincronizar a receita: pagamento e cachê definem o VALOR, os nomes
 * definem a DESCRIÇÃO e as datas definem o DIA do lançamento.
 */
const FINANCE_RELEVANT_FIELDS = [
  "payment_status",
  "cache_amount",
  "cache_paid_pct",
  "event_name",
  "venue_name",
  "recurring_event_name",
  "date",
  "payment_due_date",
] as const;

export async function updateGig(input: GigUpdateInput): Promise<void> {
  const db = getDb();
  const { id, ...rest } = input;
  const cols = Object.keys(rest).filter((c) => WRITABLE_GIG_COLUMNS.has(c));
  if (cols.length === 0) return;
  // Status ANTERIOR — pra rodar os efeitos colaterais de mudança de status só na
  // TRANSIÇÃO, e não toda vez que uma GIG já concluída é salva de novo (o que
  // re-fechava tarefas recém-criadas no debrief e re-disparava o resto).
  let prevStatus: string | null = null;
  if ("status" in rest) {
    const prow = await db.select<{ status: string }[]>(
      "SELECT status FROM gigs WHERE id = $1",
      [id]
    );
    prevStatus = prow[0]?.status ?? null;
  }
  const statusChangedTo = (s: string) => "status" in rest && rest.status === s && prevStatus !== s;
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(", ");
  const values = cols.map((k) => (rest as Record<string, unknown>)[k]);
  values.push(id);
  await db.execute(
    `UPDATE gigs SET ${sets}, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length}`,
    values
  );
  // Auto-complete prep task when GIG is concluded (só na transição PARA Concluída)
  if (statusChangedTo("Concluída")) {
    // Marca debrief como pendente se as avaliações não estiverem todas preenchidas
    // (a menos que o debrief já tenha sido finalizado).
    try {
      const rrows = await db.select<{ rating_charisma: number | null; rating_technique: number | null; rating_repertoire: number | null; rating_floor: number | null; debrief_completed_at: string | null }[]>(
        "SELECT rating_charisma, rating_technique, rating_repertoire, rating_floor, debrief_completed_at FROM gigs WHERE id = $1", [id]
      );
      const r = rrows[0];
      if (r && !r.debrief_completed_at) {
        // Eixos obrigatórios do debrief: carisma/técnica/repertório/pista
        // (contratante é opcional). Espelha isComplete() no DebriefForm.
        const ratingsComplete =
          r.rating_charisma != null && r.rating_technique != null &&
          r.rating_repertoire != null && r.rating_floor != null;
        await db.execute("UPDATE gigs SET debrief_pending = $1 WHERE id = $2", [ratingsComplete ? 0 : 1, id]);
      }
    } catch { /* não interrompe */ }
    const rows = await db.select<{ prep_task_id: number | null; debrief_task_id: number | null; event_name: string | null; venue_name: string | null; date: string | null }[]>(
      "SELECT prep_task_id, debrief_task_id, event_name, venue_name, date FROM gigs WHERE id = $1", [id]
    );
    const prepTaskId = rows[0]?.prep_task_id;
    if (prepTaskId) {
      await db.execute(
        `UPDATE tasks SET status='Concluída', completed_at=COALESCE(completed_at, date('now','localtime')), updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND status<>'Concluída'`,
        [prepTaskId]
      ).catch(() => {});
    }
    // Espelhamento: conclui as demais tarefas de preparação vinculadas à GIG,
    // exceto a de cobrança (sobrevive até o cachê entrar) e os OBJETIVOS da GIG
    // (metas a perseguir — ficam abertas mesmo depois do show).
    await syncGigLinkedTasksStatus(id, "Concluída", { keepPaymentTask: true, keepObjectiveTasks: true }).catch(() => {});
    // Auto-create debrief task (idempotent)
    try {
      const gigRow = rows[0];
      if (gigRow && !gigRow.debrief_task_id) {
        const label = gigRow.event_name?.trim() || gigRow.venue_name?.trim() || "GIG";
        let debriefDue: string | null = null;
        if (gigRow.date) {
          const d = new Date(`${gigRow.date}T00:00:00`);
          d.setDate(d.getDate() + 2);
          debriefDue = d.toISOString().slice(0, 10);
        }
        const { createTask } = await import("@/modules/tasks/api");
        const debriefTaskId = await createTask({
          title: `Debrief: ${label}`,
          description: "Avaliar performance, cachê, relacionamento com promotor e equipe",
          category: "Pessoal",
          priority: "Média",
          status: "A fazer",
          due_date: debriefDue,
          gig_id: null,
          contact_id: null,
          tags: ["debrief", "gig"],
        });
        await db.execute(
          "UPDATE gigs SET debrief_task_id = $1 WHERE id = $2",
          [debriefTaskId, id]
        );
      }
    } catch {
      // never crash the main update
    }
  }
  // Espelhamento: GIG cancelada → cancela todas as tarefas vinculadas ainda abertas.
  if (statusChangedTo("Cancelada")) {
    await syncGigLinkedTasksStatus(id, "Cancelada").catch(() => {});
  }
  // Saiu de "Concluída" (ex.: voltou pra Confirmada por engano): o debrief deixa
  // de fazer sentido. Limpa a pendência pra não competir com a "Preparação" na
  // lista nem aparecer como debrief pendente no dashboard. O histórico já
  // preenchido (debrief_completed_at) é preservado.
  if ("status" in rest && rest.status !== "Concluída" && prevStatus === "Concluída") {
    await db
      .execute("UPDATE gigs SET debrief_pending = 0 WHERE id = $1 AND debrief_pending = 1", [id])
      .catch(() => {});
    // Remove a tarefa de debrief auto-criada — sem isso ela fica "órfã" na lista
    // de tarefas como se a GIG ainda estivesse concluída. (Os campos já
    // preenchidos do debrief, se houver, continuam na GIG.)
    try {
      const drow = await db.select<{ debrief_task_id: number | null }[]>(
        "SELECT debrief_task_id FROM gigs WHERE id = $1",
        [id]
      );
      const dtid = drow[0]?.debrief_task_id;
      if (dtid) {
        const { deleteTask } = await import("@/modules/tasks/api");
        await deleteTask(dtid).catch(() => {});
        await db.execute("UPDATE gigs SET debrief_task_id = NULL WHERE id = $1", [id]).catch(() => {});
      }
    } catch { /* não interrompe */ }
  }
  // Debrief finalizado → conclui a tarefa "Debrief: ..." (não faz sentido ela
  // continuar aberta depois que o debrief foi preenchido).
  if ("debrief_completed_at" in rest && rest.debrief_completed_at) {
    try {
      const drow = await db.select<{ debrief_task_id: number | null }[]>(
        "SELECT debrief_task_id FROM gigs WHERE id = $1",
        [id]
      );
      const dtid = drow[0]?.debrief_task_id;
      if (dtid) {
        await db
          .execute(
            "UPDATE tasks SET status='Concluída', completed_at=COALESCE(completed_at, date('now','localtime')), updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND status<>'Concluída'",
            [dtid]
          )
          .catch(() => {});
      }
    } catch { /* não interrompe */ }
  }
  // Mantém o Financeiro sincronizado quando payment_status ou cache_amount mudam.
  // Só sincroniza se o payment_status ficou num estado de pagamento real, ou se
  // já existia sincronização (para refletir mudanças no valor do cachê).
  // Evita duplicatas: sempre usa upsert por gig_id+gig_sync=1 em syncGigPaymentTransaction.
  //
  // Os campos de NOME e DATA entram na lista porque a descrição e a data do
  // lançamento são derivadas deles (`label` e `txDate` logo abaixo). Antes a
  // condição só olhava pagamento/cachê, então renomear a GIG ou mudar a data
  // deixava a receita com o texto e o dia antigos até o backfill diário
  // (retroactiveSyncAllLinked) passar — até um dia de descompasso.
  // Não cria lançamento à toa: sem pagamento e sem linha sincronizada,
  // syncGigPaymentTransaction não insere nada.
  if (
    FINANCE_RELEVANT_FIELDS.some((f) => f in rest)
  ) {
    try {
      const row = await db.select<{ payment_status: string | null; cache_amount: number | null; cache_paid_pct: number | null; event_name: string | null; venue_name: string | null; recurring_event_name: string | null; date: string | null; payment_due_date: string | null; promoter_contact_id: number | null; payment_method: string | null; payment_task_id: number | null }[]>(
        "SELECT payment_status, cache_amount, cache_paid_pct, event_name, venue_name, recurring_event_name, date, payment_due_date, promoter_contact_id, payment_method, payment_task_id FROM gigs WHERE id = $1", [id]
      );
      const g = row[0];
      if (g) {
        const paid =
          g.payment_status === "Pago integralmente" ||
          g.payment_status === "Pago parcialmente";
        const fullyPaid = g.payment_status === "Pago integralmente";
        const cache = g.cache_amount ?? 0;
        let pct: number;
        if (g.cache_paid_pct !== null && g.cache_paid_pct !== undefined) {
          pct = g.cache_paid_pct / 100;
        } else {
          pct = 1;
        }
        const received = cache * pct;
        const baseName = g.recurring_event_name?.trim()
          ? g.event_name?.trim()
            ? `${g.recurring_event_name.trim()} - ${g.event_name.trim()}`
            : g.recurring_event_name.trim()
          : g.event_name?.trim() || g.venue_name?.trim() || "GIG";
        const label = `Cachê: ${baseName}`;
        const txDate = g.payment_due_date ?? g.date ?? toLocalISODate();
        const { syncGigPaymentTransaction } = await import("@/modules/finance/api");
        await syncGigPaymentTransaction(id, paid, received, txDate, label, null, g.promoter_contact_id, g.payment_method ?? null, !!g.payment_due_date, g.date ?? null);

        // ── Tarefa de cobrança ───────────────────────────────────────
        // Só nasce quando o pagamento já está ATRASADO (previsão no passado e
        // ainda não recebido) — nada de lembrete antecipado enquanto o
        // vencimento ainda não chegou. A varredura de boot (syncOverduePaymentTasks)
        // cobre o caso da data vencer sem nenhuma edição na GIG nesse meio-tempo.
        try {
          const { createTask } = await import("@/modules/tasks/api");
          const overdue = !!g.payment_due_date && g.payment_due_date < toLocalISODate();
          const wantTask = !fullyPaid && cache > 0 && overdue;
          if (wantTask && !g.payment_task_id) {
            const taskId = await createTask({
              title: `Cobrar cachê: ${baseName}`,
              description: g.promoter_contact_id
                ? "Confirmar recebimento do cachê com o contratante."
                : "Confirmar recebimento do cachê.",
              category: "GIG",
              gig_id: id,
              contact_id: g.promoter_contact_id,
              priority: "Alta",
              status: "A fazer",
              due_date: g.payment_due_date,
              tags: ["gig", "cobrança"],
            });
            await db.execute("UPDATE gigs SET payment_task_id = $1 WHERE id = $2", [taskId, id]);
          } else if (g.payment_task_id) {
            if (fullyPaid) {
              await db.execute(
                `UPDATE tasks SET status='Concluída', completed_at=COALESCE(completed_at, date('now','localtime')), updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND status<>'Concluída'`,
                [g.payment_task_id]
              );
            } else if (wantTask) {
              // mantém a data de vencimento da cobrança sincronizada
              await db.execute(
                `UPDATE tasks SET due_date=$1, updated_at=CURRENT_TIMESTAMP WHERE id=$2`,
                [g.payment_due_date, g.payment_task_id]
              );
            } else {
              // Vencimento foi adiado pro futuro (ou removido) — não está mais
              // atrasado, então o lembrete deixa de fazer sentido.
              const { deleteTask } = await import("@/modules/tasks/api");
              await deleteTask(g.payment_task_id).catch(() => {});
              await db.execute("UPDATE gigs SET payment_task_id = NULL WHERE id = $1", [id]);
            }
          }
        } catch { /* não interrompe */ }
      }
    } catch { /* não interrompe */ }
  }
  // Sync prep task due_date when gig date changes, and title when the gig is renamed.
  // `recurring_event_name` entra na condição porque ele faz parte do NOME da GIG
  // em todo o resto do app (gigDisplayName, usado na lista, no calendário e no
  // evento do Google) — sem ele, trocar a marca recorrente não renomeava a tarefa.
  if (
    "date" in rest ||
    "event_name" in rest ||
    "venue_name" in rest ||
    "recurring_event_name" in rest
  ) {
    const rows = await db.select<{ prep_task_id: number | null; date: string | null; event_name: string | null; venue_name: string | null; recurring_event_name: string | null }[]>(
      "SELECT prep_task_id, date, event_name, venue_name, recurring_event_name FROM gigs WHERE id = $1", [id]
    );
    const prepTaskId = rows[0]?.prep_task_id;
    if (prepTaskId) {
      const { updateTask } = await import("@/modules/tasks/api");
      const taskUpdate: Parameters<typeof updateTask>[0] = { id: prepTaskId };
      if ("date" in rest) {
        const gigDate = rest.date as string | null;
        let prepDue: string | null = gigDate;
        if (gigDate) {
          const d = new Date(`${gigDate}T00:00:00`);
          d.setDate(d.getDate() - 2);
          prepDue = d.toISOString().slice(0, 10);
        }
        taskUpdate.due_date = prepDue;
      }
      if ("event_name" in rest || "venue_name" in rest || "recurring_event_name" in rest) {
        const venueName = ("venue_name" in rest ? rest.venue_name as string : rows[0]?.venue_name) ?? "";
        // Mesma resolução de nome do resto do app, em vez de uma segunda regra
        // só pra tarefa: antes, uma GIG recorrente SEM event_name virava
        // "Preparação - GIG 2026-08-02" enquanto o evento no Google se chamava
        // "Caliente". O padrão "Preparação - <nome>" não muda; o que melhora é
        // de onde <nome> vem.
        const name = gigDisplayName({
          event_name: ("event_name" in rest ? rest.event_name as string | null : rows[0]?.event_name) ?? null,
          venue_name: venueName,
          recurring_event_name:
            ("recurring_event_name" in rest
              ? (rest.recurring_event_name as string | null)
              : rows[0]?.recurring_event_name) ?? null,
        });
        taskUpdate.title = name
          ? `Preparação - ${name}`
          : `Preparação - GIG ${("date" in rest ? rest.date as string | null : rows[0]?.date) ?? "sem data"}`;
        taskUpdate.description = venueName || null;
      }
      await updateTask(taskUpdate);
    }
  }
  emitDataChanged();
}

/**
 * Cria a tarefa "Cobrar cachê" para GIGs cujo vencimento já passou sem o
 * cachê ter sido recebido. Rodada no boot (mesmo padrão de syncBirthdayTasks):
 * a passagem da data sozinha não dispara updateGig, então sem essa varredura
 * a tarefa só nasceria se o usuário reabrisse a GIG depois do vencimento.
 * Idempotente via payment_task_id (não recria se já existe).
 */
export async function syncOverduePaymentTasks(): Promise<void> {
  try {
    const db = getDb();
    const today = toLocalISODate();
    const rows = await db.select<{
      id: number;
      event_name: string | null;
      venue_name: string | null;
      recurring_event_name: string | null;
      payment_due_date: string | null;
      promoter_contact_id: number | null;
    }[]>(
      `SELECT id, event_name, venue_name, recurring_event_name, payment_due_date, promoter_contact_id
         FROM gigs
        WHERE payment_task_id IS NULL
          AND payment_due_date IS NOT NULL
          AND payment_due_date < $1
          AND cache_amount > 0
          AND (payment_status IS NULL OR payment_status <> 'Pago integralmente')`,
      [today]
    );
    if (rows.length === 0) return;
    const { createTask } = await import("@/modules/tasks/api");
    for (const g of rows) {
      const baseName = g.recurring_event_name?.trim()
        ? g.event_name?.trim()
          ? `${g.recurring_event_name.trim()} - ${g.event_name.trim()}`
          : g.recurring_event_name.trim()
        : g.event_name?.trim() || g.venue_name?.trim() || "GIG";
      const taskId = await createTask({
        title: `Cobrar cachê: ${baseName}`,
        description: g.promoter_contact_id
          ? "Confirmar recebimento do cachê com o contratante."
          : "Confirmar recebimento do cachê.",
        category: "GIG",
        gig_id: g.id,
        contact_id: g.promoter_contact_id,
        priority: "Alta",
        status: "A fazer",
        due_date: g.payment_due_date,
        tags: ["gig", "cobrança"],
      });
      await db.execute("UPDATE gigs SET payment_task_id = $1 WHERE id = $2", [taskId, g.id]);
    }
  } catch {
    // ação automática de boot não pode quebrar o carregamento do app
  }
}

/**
 * Espelha o estado da GIG nas tarefas vinculadas por gig_id.
 * Só mexe em tarefas ainda abertas — não ressuscita concluídas/canceladas.
 * Com `keepPaymentTask`, preserva a tarefa de cobrança (payment_task_id),
 * que precisa continuar aberta até o cachê ser efetivamente recebido.
 */
async function syncGigLinkedTasksStatus(
  gigId: number,
  status: "Concluída" | "Cancelada",
  opts?: { keepPaymentTask?: boolean; keepObjectiveTasks?: boolean }
): Promise<void> {
  const db = getDb();
  let exceptId: number | null = null;
  if (opts?.keepPaymentTask) {
    const rows = await db.select<{ payment_task_id: number | null }[]>(
      "SELECT payment_task_id FROM gigs WHERE id = $1",
      [gigId]
    );
    exceptId = rows[0]?.payment_task_id ?? null;
  }
  // Objetivos da GIG (principal + concretos, tag "objetivo-gig") são METAS a
  // perseguir — não chores de preparação. NÃO se concluem só porque a GIG
  // aconteceu: continuam abertas pra o usuário tocar depois. Só preparação,
  // logística e afins entram no espelhamento de conclusão.
  const objectiveClause = opts?.keepObjectiveTasks
    ? " AND (tags IS NULL OR tags NOT LIKE '%objetivo-gig%')"
    : "";
  await db.execute(
    `UPDATE tasks SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE gig_id = $2
         AND status NOT IN ('Concluída', 'Cancelada')
         AND ($3 IS NULL OR id <> $3)${objectiveClause}`,
    [status, gigId, exceptId]
  );
  emitDataChanged();
}

export async function deleteGig(id: number): Promise<void> {
  const db = getDb();
  // Busca prep_task_id antes de deletar
  const gigRows = await db.select<{ prep_task_id: number | null }[]>(
    "SELECT prep_task_id FROM gigs WHERE id = $1",
    [id]
  );
  const prepTaskId = gigRows[0]?.prep_task_id ?? null;
  // mantém o financeiro integrado: ao excluir a GIG, apaga também a receita
  // vinculada (senão vira lançamento fantasma com gig_id nulo).
  await db.execute(
    "DELETE FROM finance_transactions WHERE gig_id = $1",
    [id]
  );
  // Apaga as tarefas vinculadas ROTEANDO POR `deleteTask`, não com DELETE cru.
  // O DELETE cru pulava a lápide do Todoist, então a tarefa voltava da nuvem na
  // sync seguinte como se fosse nova — e aí sem GIG nenhuma pra se vincular.
  // `deleteTask` já resolve isso (e tem fallback se a lápide falhar antes de
  // ser gravada), então aqui é só não contornar o caminho certo.
  const taskRows = await db.select<{ id: number }[]>(
    "SELECT id FROM tasks WHERE gig_id = $1",
    [id]
  );
  const taskIds = new Set(taskRows.map((r) => r.id));
  if (prepTaskId) taskIds.add(prepTaskId); // pode não ter gig_id preenchido
  const { deleteTask } = await import("@/modules/tasks/api");
  for (const taskId of taskIds) {
    await deleteTask(taskId).catch(() => {
      // Falha numa tarefa não pode impedir a exclusão da GIG; o pior caso é
      // uma tarefa órfã, visível e removível à mão.
    });
  }
  await db.execute("DELETE FROM gigs WHERE id = $1", [id]);
  emitDataChanged();
}

// ============================================================
// Debrief — rascunhos autosalvos
// ============================================================

export async function loadDebriefDraft(
  gigId: number
): Promise<Record<string, unknown> | null> {
  const db = getDb();
  const rows = await db.select<{ payload: string }[]>(
    "SELECT payload FROM gig_debrief_drafts WHERE gig_id = $1",
    [gigId]
  );
  if (rows.length === 0) return null;
  try {
    return JSON.parse(rows[0].payload);
  } catch {
    return null;
  }
}

export async function saveDebriefDraft(
  gigId: number,
  payload: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.execute(
    `INSERT INTO gig_debrief_drafts (gig_id, payload, updated_at)
     VALUES ($1, $2, CURRENT_TIMESTAMP)
     ON CONFLICT(gig_id) DO UPDATE SET
       payload = excluded.payload,
       updated_at = CURRENT_TIMESTAMP`,
    [gigId, JSON.stringify(payload)]
  );
  emitDataChanged();
}

export async function clearDebriefDraft(gigId: number): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM gig_debrief_drafts WHERE gig_id = $1", [gigId]);
}

// ============================================================
// Aggregates / Insights
// ============================================================

export type GigInsights = {
  totalCount: number;
  totalCache: number;
  averageCache: number | null;
  averageRating: number | null;
  pendingDebriefs: number;
  byStatus: Record<GigStatus, number>;
  byMonth: { month: string; count: number; revenue: number; avgRating: number | null }[];
  topVenues: { venue_name: string; gigs: number; avg_rating: number | null }[];
  /**
   * Avaliação média por faixa de preparação (leitura, não causa). Amostra por
   * faixa; o consumidor só mostra faixas com sample >= 3.
   */
  ratingByPrepBand: { band: "low" | "mid" | "full"; sample: number; avgRating: number | null }[];
};

export async function loadInsights(opts: { specialOnly?: boolean } = {}): Promise<GigInsights> {
  const db = getDb();
  const rawAll = await db.select<Gig[]>(SELECT_ALL);
  const all = opts.specialOnly ? rawAll.filter((g) => g.is_special === 1) : rawAll;

  const byStatus: Record<GigStatus, number> = {
    Proposta: 0,
    Confirmada: 0,
    Concluída: 0,
    Cancelada: 0,
  };
  let totalCache = 0;
  let cacheCount = 0;
  const ratings: number[] = [];
  let pendingDebriefs = 0;
  const monthBuckets = new Map<
    string,
    { count: number; revenue: number; ratings: number[] }
  >();
  const venueBuckets = new Map<string, { gigs: number; ratings: number[] }>();
  // Faixas de preparação (leitura prep×nota): usa o % congelado no debrief ou,
  // na falta, o % ao vivo do checklist. Só entram GIGs com avaliação e prep.
  const prepBands: Record<"low" | "mid" | "full", number[]> = { low: [], mid: [], full: [] };

  for (const g of all) {
    byStatus[g.status] = (byStatus[g.status] ?? 0) + 1;

    if (typeof g.cache_amount === "number") {
      totalCache += g.cache_amount;
      cacheCount += 1;
    }

    // Média por GIG = fonte única averageRating (eixos preenchidos, sem o termo
    // fantasma de is_special) — mesma conta da lista/detalhe.
    const avgGig = averageRating(g);
    if (avgGig !== null) {
      const prepPct =
        g.prep_pct_at_debrief != null
          ? g.prep_pct_at_debrief
          : (() => {
              const { done, total } = prepProgress(parsePrepState(g.prep_state));
              return total > 0 ? Math.round((done / total) * 100) : null;
            })();
      if (prepPct !== null) {
        const band = prepPct < 50 ? "low" : prepPct < 100 ? "mid" : "full";
        prepBands[band].push(avgGig);
      }
    }
    if (avgGig !== null) ratings.push(avgGig);

    if (g.debrief_pending === 1) pendingDebriefs += 1;

    const month = g.date.slice(0, 7); // YYYY-MM
    const mb = monthBuckets.get(month) ?? { count: 0, revenue: 0, ratings: [] };
    mb.count += 1;
    if (typeof g.cache_amount === "number") mb.revenue += g.cache_amount;
    if (avgGig !== null) mb.ratings.push(avgGig);
    monthBuckets.set(month, mb);

    const vb = venueBuckets.get(g.venue_name) ?? { gigs: 0, ratings: [] };
    vb.gigs += 1;
    if (avgGig !== null) vb.ratings.push(avgGig);
    venueBuckets.set(g.venue_name, vb);
  }

  const byMonth = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, b]) => ({
      month,
      count: b.count,
      revenue: b.revenue,
      avgRating:
        b.ratings.length > 0
          ? b.ratings.reduce((s, r) => s + r, 0) / b.ratings.length
          : null,
    }));

  const topVenues = Array.from(venueBuckets.entries())
    .map(([venue_name, b]) => ({
      venue_name,
      gigs: b.gigs,
      avg_rating:
        b.ratings.length > 0
          ? b.ratings.reduce((s, r) => s + r, 0) / b.ratings.length
          : null,
    }))
    .sort((a, b) => {
      // venues com avaliação primeiro, depois por nota desc, depois por nº de gigs desc
      const ar = a.avg_rating ?? -1;
      const br = b.avg_rating ?? -1;
      if (br !== ar) return br - ar;
      return b.gigs - a.gigs;
    })
    .slice(0, 5);

  return {
    totalCount: all.length,
    totalCache,
    averageCache: cacheCount > 0 ? totalCache / cacheCount : null,
    averageRating:
      ratings.length > 0
        ? ratings.reduce((s, r) => s + r, 0) / ratings.length
        : null,
    pendingDebriefs,
    byStatus,
    byMonth,
    topVenues,
    ratingByPrepBand: (["low", "mid", "full"] as const).map((band) => {
      const arr = prepBands[band];
      return {
        band,
        sample: arr.length,
        avgRating: arr.length > 0 ? arr.reduce((s, r) => s + r, 0) / arr.length : null,
      };
    }),
  };
}


// ============================================================
// Set list — gig_tracks (N:N)
// ============================================================

export async function listGigTracks(gigId: number): Promise<number[]> {
  const db = getDb();
  const rows = await db.select<{ track_id: number }[]>(
    "SELECT track_id FROM gig_tracks WHERE gig_id = $1",
    [gigId]
  );
  return rows.map((r) => r.track_id);
}

export async function setGigTracks(
  gigId: number,
  trackIds: number[]
): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM gig_tracks WHERE gig_id = $1", [gigId]);
  for (const tid of trackIds) {
    await db.execute(
      "INSERT OR IGNORE INTO gig_tracks (gig_id, track_id) VALUES ($1, $2)",
      [gigId, tid]
    );
  }
}

export async function createGigPrepTask(gig: Gig): Promise<number> {
  const { createTask } = await import("@/modules/tasks/api");
  // Mesma resolução de nome usada na renomeação (updateGig) e no resto do app —
  // as duas tinham que bater, senão criar e depois renomear davam títulos
  // diferentes pra mesma GIG.
  const name = gigDisplayName(gig);
  const title = name
    ? `Preparação - ${name}`
    : `Preparação - GIG ${gig.date ?? "sem data"}`;
  // A preparação vence 2 dias antes da GIG, pra não aparecer empilhada com
  // ela no mesmo dia do calendário e dar margem real de preparo.
  let prepDue = gig.date;
  if (gig.date) {
    const d = new Date(`${gig.date}T00:00:00`);
    d.setDate(d.getDate() - 2);
    prepDue = d.toISOString().slice(0, 10);
  }
  return createTask({
    title,
    description: gig.venue_name ?? null,
    category: "GIG",
    gig_id: gig.id,
    contact_id: null,
    priority: "Alta",
    status: "A fazer",
    due_date: prepDue,
    tags: ["gig", "preparação"],
  });
}


export async function updateGigCityForVenue(venueId: number, city: string | null): Promise<void> {
  const db = getDb();
  await db.execute("UPDATE gigs SET venue_city = $1 WHERE venue_id = $2", [city, venueId]);
  emitDataChanged();
}
