import { getDb } from "@/lib/db";

/** Tipo de marco na linha do tempo da carreira. */
export type MilestoneKind = "gig" | "release" | "content" | "party" | "okr" | "highlight" | "task";

export type Milestone = {
  /** chave estável para o React */
  key: string;
  /** data ISO (YYYY-MM-DD) usada para ordenar e agrupar */
  date: string;
  kind: MilestoneKind;
  title: string;
  subtitle?: string | null;
  /** rota interna pra onde o clique leva */
  to: string;
};

type GigRow = {
  id: number;
  date: string;
  event_name: string | null;
  venue_name: string;
  venue_city: string | null;
  cache_amount: number | null;
};

type TrackRow = {
  id: number;
  title_working: string;
  title_final: string | null;
  updated_at: string;
  current_stage: string;
};

type ContentRow = {
  id: number;
  title: string;
  publish_date: string | null;
  published_at: string | null;
  format: string | null;
};

type PartyRow = {
  id: number;
  title: string;
  date: string | null;
  venue_name: string | null;
};

type DoneTaskRow = {
  id: number;
  title: string;
  category: string | null;
  /** completed_at (v191) quando existe; senão due_date. Ver a query. */
  happened_on: string;
  /** 1 quando a data veio do vencimento, não do carimbo de conclusão. */
  from_due: number;
};

/**
 * Agrega marcos de toda a carreira numa lista cronológica única:
 * GIGs realizadas, lançamentos musicais, conteúdos publicados e festas
 * realizadas. Read-only — pensado pro press kit e retrospectiva.
 */
export async function loadCareerTimeline(): Promise<Milestone[]> {
  const db = getDb();
  const out: Milestone[] = [];

  // ── GIGs concluídas ──────────────────────────────────────────────
  const gigs = await db.select<GigRow[]>(
    `SELECT id, date, event_name, venue_name, venue_city, cache_amount
       FROM gigs WHERE status = 'Concluída' AND date IS NOT NULL`
  );
  for (const g of gigs) {
    const name = g.event_name?.trim() || g.venue_name;
    const loc = [g.venue_name !== name ? g.venue_name : null, g.venue_city]
      .filter(Boolean)
      .join(" · ");
    out.push({
      key: `gig-${g.id}`,
      date: g.date,
      kind: "gig",
      title: name,
      subtitle: loc || null,
      to: `/gigs?open=${g.id}`,
    });
  }

  // ── Lançamentos musicais (track que chegou em Lançamento+) ────────
  const tracks = await db.select<TrackRow[]>(
    `SELECT id, title_working, title_final, updated_at, current_stage
       FROM tracks
      WHERE current_stage IN ('Lançamento', 'Pós-lançamento')`
  );
  for (const t of tracks) {
    out.push({
      key: `track-${t.id}`,
      date: (t.updated_at || "").slice(0, 10),
      kind: "release",
      title: t.title_final?.trim() || t.title_working,
      subtitle: "Lançamento musical",
      to: `/musica?open=${t.id}`,
    });
  }

  // ── Conteúdos publicados ──────────────────────────────────────────
  const contents = await db.select<ContentRow[]>(
    `SELECT id, title, publish_date, published_at, format
       FROM content WHERE status = 'Publicado'`
  );
  for (const c of contents) {
    const date = (c.published_at || c.publish_date || "").slice(0, 10);
    if (!date) continue;
    out.push({
      key: `content-${c.id}`,
      date,
      kind: "content",
      title: c.title,
      subtitle: c.format ? `Conteúdo · ${c.format}` : "Conteúdo publicado",
      to: `/conteudo?open=${c.id}`,
    });
  }

  // ── Festas realizadas ─────────────────────────────────────────────
  const parties = await db.select<PartyRow[]>(
    `SELECT id, title, date, venue_name
       FROM parties WHERE status = 'Realizada' AND date IS NOT NULL`
  );
  for (const p of parties) {
    out.push({
      key: `party-${p.id}`,
      date: (p.date || "").slice(0, 10),
      kind: "party",
      title: p.title,
      subtitle: p.venue_name ? `Festa · ${p.venue_name}` : "Festa realizada",
      to: `/festas?open=${p.id}`,
    });
  }

  // ── Tarefas concluídas ────────────────────────────────────────────
  // A data é a da conclusão de verdade (completed_at, v191). Pras tarefas
  // concluídas ANTES da v191 não existe carimbo — e pras que foram cadastradas
  // depois de já terem acontecido, o carimbo seria o dia do cadastro, não o do
  // feito. Nos dois casos cai no vencimento, que é a melhor aproximação que o
  // banco tem. from_due marca quais são aproximação, pro subtítulo dizer.
  const doneTasks = await db.select<DoneTaskRow[]>(
    `SELECT id, title, category,
            COALESCE(completed_at, due_date) AS happened_on,
            CASE WHEN completed_at IS NULL THEN 1 ELSE 0 END AS from_due
       FROM tasks
      WHERE status = 'Concluída'
        AND COALESCE(completed_at, due_date) IS NOT NULL`
  );
  for (const t of doneTasks) {
    out.push({
      key: `task-${t.id}`,
      date: t.happened_on.slice(0, 10),
      kind: "task",
      title: t.title,
      subtitle: t.from_due
        ? `Tarefa concluída · data de vencimento${t.category ? ` · ${t.category}` : ""}`
        : t.category
          ? `Tarefa concluída · ${t.category}`
          : "Tarefa concluída",
      to: `/tarefas?open=${t.id}`,
    });
  }

  // ── Highlights cumulativos ────────────────────────────────────────
  const highlights = await db.select<{ id: number; title: string; date: string; body: string | null }[]>(
    `SELECT id, title, date, body FROM highlights WHERE date IS NOT NULL`
  );
  for (const h of highlights) {
    out.push({
      key: `highlight-${h.id}`,
      date: h.date.slice(0, 10),
      kind: "highlight",
      title: h.title,
      subtitle: h.body ? h.body.slice(0, 60) + (h.body.length > 60 ? "…" : "") : null,
      to: "/foco",
    });
  }

  // Mais recente primeiro.
  out.sort((a, b) => b.date.localeCompare(a.date));
  return out.filter((m) => m.date);
}
