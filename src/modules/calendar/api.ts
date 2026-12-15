import { getDb } from "@/lib/db";

/**
 * Agenda única: lê a DATA de cada módulo que tem uma e devolve tudo numa lista
 * só, pro calendário autônomo.
 *
 * Consulta direta por fonte, em vez de chamar a `list*` de cada módulo: aqui só
 * interessam id, data, título e status de um MÊS. As `list*` trazem a linha
 * inteira (roteiro, lineup, notas) e, no Financeiro, anos de lançamentos —
 * carregaria megabytes pra desenhar 30 quadradinhos.
 */

export const CALENDAR_SOURCES = [
  "gig",
  "party",
  "class",
  "meeting",
  "task",
  "content",
  "content_stage",
  "okr",
  "finance",
] as const;
export type CalendarSource = (typeof CALENDAR_SOURCES)[number];

export const CALENDAR_SOURCE_LABEL: Record<CalendarSource, string> = {
  gig: "GIGs",
  party: "Festas",
  class: "Aulas",
  meeting: "Reuniões",
  task: "Tarefas",
  content: "Publicações",
  content_stage: "Etapas de conteúdo",
  okr: "OKRs",
  finance: "Financeiro",
};

/** Cor da marca de cada fonte. Tokens do tema, não hex solto (UI_GUIDELINES §5). */
export const CALENDAR_SOURCE_DOT: Record<CalendarSource, string> = {
  gig: "bg-primary",
  party: "bg-fuchsia-500",
  class: "bg-sky-500",
  meeting: "bg-amber-500",
  task: "bg-emerald-500",
  content: "bg-violet-500",
  content_stage: "bg-violet-400",
  okr: "bg-rose-500",
  finance: "bg-teal-500",
};

/** Pra onde o módulo de cada fonte cria um item novo, com a data já escolhida. */
export const CALENDAR_CREATE_ROUTE: Partial<Record<CalendarSource, string>> = {
  gig: "/gigs",
  party: "/festas",
  class: "/aulas",
  meeting: "/reunioes",
  task: "/tarefas",
  content: "/conteudo",
  finance: "/financeiro",
};

export type CalendarEvent = {
  /** Único no calendário: a mesma linha pode render dois eventos (etapas). */
  key: string;
  source: CalendarSource;
  entityId: number;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  /** Linha de apoio: venue, aluno, valor… */
  detail?: string | null;
  status?: string | null;
  /** Risca o título: tarefa concluída, conteúdo publicado. */
  done?: boolean;
  /** Rota que abre o item no módulo dele. */
  href: string;
};

type Row = Record<string, unknown>;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

function day(v: unknown): string | null {
  const s = str(v);
  return s ? s.slice(0, 10) : null;
}

/**
 * Último dia do trimestre de um OKR ("2026-Q1", "2026-T1" ou "2026-1").
 * É a data que o OKR tem: o prazo. Sem isso ele não apareceria no calendário.
 */
export function okrQuarterEnd(quarter: string): string | null {
  const m = /(\d{4}).*?([1-4])/.exec(quarter);
  if (!m) return null;
  const year = m[1];
  const endMonth = Number(m[2]) * 3;
  const lastDay = new Date(Number(year), endMonth, 0).getDate();
  return `${year}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}

function money(v: unknown): string {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n)
    ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "";
}

/** Eventos de todas as fontes entre duas datas (YYYY-MM-DD), inclusive. */
export async function listCalendarEvents(from: string, to: string): Promise<CalendarEvent[]> {
  const db = getDb();
  const out: CalendarEvent[] = [];
  const range = [from, to];

  const push = (e: CalendarEvent) => {
    if (e.date >= from && e.date <= to) out.push(e);
  };

  // Cada fonte falha sozinha: uma tabela que ainda não existe (documento antigo
  // antes de uma migration) não pode apagar o calendário inteiro.
  async function source(fn: () => Promise<void>) {
    try {
      await fn();
    } catch {
      /* fonte indisponível neste documento */
    }
  }

  await source(async () => {
    const rows = await db.select<Row[]>(
      `SELECT id, date, event_name, venue_name, status FROM gigs
       WHERE date BETWEEN $1 AND $2`,
      range
    );
    for (const r of rows) {
      const d = day(r.date);
      if (!d) continue;
      push({
        key: `gig:${r.id}`,
        source: "gig",
        entityId: Number(r.id),
        date: d,
        title: str(r.event_name) ?? str(r.venue_name) ?? "GIG",
        detail: str(r.event_name) ? str(r.venue_name) : null,
        status: str(r.status),
        done: r.status === "Concluída",
        href: `/gigs?open=${r.id}`,
      });
    }
  });

  await source(async () => {
    const rows = await db.select<Row[]>(
      `SELECT id, date, title, venue_name, status FROM parties
       WHERE date BETWEEN $1 AND $2`,
      range
    );
    for (const r of rows) {
      const d = day(r.date);
      if (!d) continue;
      push({
        key: `party:${r.id}`,
        source: "party",
        entityId: Number(r.id),
        date: d,
        title: str(r.title) ?? "Festa",
        detail: str(r.venue_name),
        status: str(r.status),
        done: r.status === "Realizada",
        href: `/festas?open=${r.id}`,
      });
    }
  });

  await source(async () => {
    const rows = await db.select<Row[]>(
      `SELECT c.id, c.date, c.title, c.subject, c.status, s.name AS student_name
       FROM classes c LEFT JOIN students s ON s.id = c.student_id
       WHERE c.date BETWEEN $1 AND $2`,
      range
    );
    for (const r of rows) {
      const d = day(r.date);
      if (!d) continue;
      push({
        key: `class:${r.id}`,
        source: "class",
        entityId: Number(r.id),
        date: d,
        title: str(r.title) ?? str(r.subject) ?? "Aula",
        detail: str(r.student_name),
        status: str(r.status),
        done: r.status === "Realizada",
        href: `/aulas?open=${r.id}`,
      });
    }
  });

  await source(async () => {
    const rows = await db.select<Row[]>(
      `SELECT id, date, title, status FROM meetings WHERE date BETWEEN $1 AND $2`,
      range
    );
    for (const r of rows) {
      const d = day(r.date);
      if (!d) continue;
      push({
        key: `meeting:${r.id}`,
        source: "meeting",
        entityId: Number(r.id),
        date: d,
        title: str(r.title) ?? "Reunião",
        status: str(r.status),
        done: r.status === "Realizada",
        href: `/reunioes?open=${r.id}`,
      });
    }
  });

  await source(async () => {
    const rows = await db.select<Row[]>(
      `SELECT id, due_date, title, status, priority FROM tasks
       WHERE due_date BETWEEN $1 AND $2`,
      range
    );
    for (const r of rows) {
      const d = day(r.due_date);
      if (!d) continue;
      push({
        key: `task:${r.id}`,
        source: "task",
        entityId: Number(r.id),
        date: d,
        title: str(r.title) ?? "Tarefa",
        detail: str(r.priority),
        status: str(r.status),
        done: r.status === "Concluída" || r.status === "Cancelada",
        href: `/tarefas?open=${r.id}`,
      });
    }
  });

  await source(async () => {
    const rows = await db.select<Row[]>(
      `SELECT id, title, status, publish_date, date_roteiro, date_gravacao, date_edicao
       FROM content
       WHERE publish_date BETWEEN $1 AND $2
          OR date_roteiro BETWEEN $1 AND $2
          OR date_gravacao BETWEEN $1 AND $2
          OR date_edicao BETWEEN $1 AND $2`,
      range
    );
    for (const r of rows) {
      const title = str(r.title) ?? "Conteúdo";
      const href = `/conteudo?open=${r.id}`;
      const pub = day(r.publish_date);
      if (pub) {
        push({
          key: `content:${r.id}`,
          source: "content",
          entityId: Number(r.id),
          date: pub,
          title,
          detail: "publicação",
          status: str(r.status),
          done: r.status === "Publicado",
          href,
        });
      }
      // As etapas são fonte SEPARADA: três marcas por conteúdo lotariam o mês
      // de quem só quer ver o que vai ao ar, e separar deixa desligar.
      for (const [field, label] of [
        ["date_roteiro", "roteiro"],
        ["date_gravacao", "gravação"],
        ["date_edicao", "edição"],
      ] as const) {
        const d = day(r[field]);
        if (!d) continue;
        push({
          key: `content_stage:${r.id}:${field}`,
          source: "content_stage",
          entityId: Number(r.id),
          date: d,
          title,
          detail: label,
          status: str(r.status),
          href,
        });
      }
    }
  });

  await source(async () => {
    const rows = await db.select<Row[]>(`SELECT id, quarter, objective FROM okrs`);
    for (const r of rows) {
      const d = okrQuarterEnd(str(r.quarter) ?? "");
      if (!d) continue;
      push({
        key: `okr:${r.id}`,
        source: "okr",
        entityId: Number(r.id),
        date: d,
        title: str(r.objective) ?? "OKR",
        detail: `prazo ${str(r.quarter) ?? ""}`.trim(),
        href: `/objetivos`,
      });
    }
  });

  await source(async () => {
    const rows = await db.select<Row[]>(
      `SELECT id, date, description, amount, kind, status FROM finance_transactions
       WHERE date BETWEEN $1 AND $2`,
      range
    );
    for (const r of rows) {
      const d = day(r.date);
      if (!d) continue;
      const sign = r.kind === "income" ? "+" : "−";
      push({
        key: `finance:${r.id}`,
        source: "finance",
        entityId: Number(r.id),
        date: d,
        title: str(r.description) ?? (r.kind === "income" ? "Receita" : "Despesa"),
        detail: `${sign} ${money(r.amount)}`.trim(),
        status: str(r.status),
        done: r.status === "Recebido" || r.status === "Pago",
        href: `/financeiro?tab=transactions`,
      });
    }
  });

  return out;
}
