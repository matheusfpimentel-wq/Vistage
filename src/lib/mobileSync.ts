// Sincronização do espelho mobile (desktop ⇄ Supabase).
//
// PUSH: calcula o espelho mínimo a partir do banco LOCAL e sobe pras 4 tabelas de
//       leitura (agenda/saldo/contato/foco). Privacidade: finanças detalhadas
//       NUNCA sobem — só os números do resumo.
// PULL: lê a capture_inbox não consumida, cria os registros locais e marca como
//       consumida. RLS garante que tudo é da própria conta (user_id = auth.uid()).

import { create } from "zustand";
import { readFile } from "@tauri-apps/plugin-fs";
import { getDb, type Db } from "./db";
import { supabase, currentUser, relayDownload, relayRemove } from "./supabase";
import { emitDataChanged } from "./events";
import { toast } from "@/components/ui/toaster";
import { toLocalISODate, toLocalYearMonth } from "./format";
import { gigDisplayName } from "@/modules/gigs/displayName";
import { parsePrepState } from "@/modules/gigs/prep";
import { loadIdentity } from "@/modules/identity/api";
import { loadFocusStreak, listFocusBlocks } from "@/modules/foco/api";
import { listOkrs, okrProgress } from "@/modules/objetivos/api";
import { loadSwot } from "@/modules/dashboard/methodologies";
import { loadWrapped } from "@/modules/dashboard/careerWrapped";
import { loadWeekStats } from "@/modules/revisao/api";
import { computeAlerts, type AlertItem } from "@/modules/revisao/alerts";
import { getCoolingDays, getCoolingHeat, getDisabledRuleIds } from "@/modules/revisao/ruleConfig";
import { loadCoolingAlerts, ackCooling, loadAcks, isAcked, COOLING_RULE_ID } from "@/modules/revisao/cooling";
import { loadPartyFinanceAlerts } from "@/modules/revisao/partyFinanceAlerts";
import { getHiddenModules } from "@/lib/moduleVisibility";
import { evaluateCustomRules } from "@/modules/revisao/customRules";
import { filterDismissed, filterSnoozed } from "@/modules/revisao/snooze";
import { loadExtraStats } from "@/components/shared/NotificationBell";
import { EVERGREEN, generateRaw } from "@/modules/ideas/provocations";
import { pushReadSnapshot } from "./readSnapshot";

// ── Config (app_settings) ───────────────────────────────────────────────────
async function getSetting(key: string): Promise<string | null> {
  const rows = await getDb().select<{ value: string | null }[]>(
    "SELECT value FROM app_settings WHERE key = $1",
    [key]
  );
  return rows[0]?.value ?? null;
}
async function setSetting(key: string, value: string | null): Promise<void> {
  await getDb().execute(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  );
}

const K = {
  enabled: "mobile_sync.enabled",
  lastSyncAt: "mobile_sync.last_sync_at",
  // E-mail da conta de sync. Serve pra pré-preencher o campo ao reabrir o
  // arquivo. A chave literal é espelhada em backup.ts (backfill no open), então
  // mantenha os dois em sincronia.
  email: "mobile_sync.email",
  // Senha de sync CIFRADA (opt-in "manter login em qualquer PC"). Por padrão a
  // senha NÃO é guardada — esta chave só existe se o usuário pediu. É cifrada
  // (crypto.encryptSyncSecret) e viaja embutida em backup.session.secret pra
  // reconectar sozinho numa máquina nova. Chave também espelhada em backup.ts.
  secret: "mobile_sync.secret",
} as const;

export async function isSyncEnabled(): Promise<boolean> {
  return (await getSetting(K.enabled)) === "1";
}
export async function setSyncEnabled(on: boolean): Promise<void> {
  await setSetting(K.enabled, on ? "1" : "0");
}
export async function getLastSyncAt(): Promise<string | null> {
  return getSetting(K.lastSyncAt);
}
/** E-mail da conta de sync guardado no arquivo (pré-preenche o login). */
export async function getSyncEmail(): Promise<string | null> {
  return getSetting(K.email);
}
export async function setSyncEmail(email: string | null): Promise<void> {
  await setSetting(K.email, email && email.trim() ? email.trim() : null);
}

/** Senha de sync cifrada guardada no arquivo (opt-in). null se não guardada. */
export async function getSyncSecret(): Promise<string | null> {
  return getSetting(K.secret);
}
export async function setSyncSecret(packed: string | null): Promise<void> {
  await setSetting(K.secret, packed && packed.trim() ? packed.trim() : null);
}
/** true se o usuário optou por guardar a senha (login automático em outro PC). */
export async function hasSyncSecret(): Promise<boolean> {
  return !!(await getSetting(K.secret));
}

// ── Helpers de data ─────────────────────────────────────────────────────────
// Fuso LOCAL, não UTC: com toISOString() no Brasil (UTC-3) das 21h à meia-noite
// o "hoje"/"este mês" pulava pro dia/mês seguinte, bagunçando os buckets do sync.
function todayISO(): string {
  return toLocalISODate();
}
function monthKey(): string {
  return toLocalYearMonth(); // YYYY-MM local
}
/** Segunda-feira da semana atual (chave do foco). */
function weekStartISO(): string {
  const d = new Date();
  const day = d.getDay();
  d.setDate(d.getDate() - ((day + 6) % 7));
  return toLocalISODate(d);
}
/** Offset local ("-03:00") na data dada — pra o timestamptz do Supabase guardar
 *  o INSTANTE certo. Sem isso, "20:00" sem fuso virava UTC e o celular voltava
 *  3h a menos. Meio-dia evita pular o dia ao calcular o offset. Só usa os 10
 *  primeiros caracteres (a DATA): um valor com hora já embutida por engano
 *  (ex.: "2026-08-02T20:30:00" numa coluna que deveria ser só data) virava
 *  "...T20:30:00T12:00:00" → Invalid Date → NaN → "-NaN:NaN", rejeitado pelo
 *  Postgres ("invalid input syntax for type timestamp with time zone") e
 *  travando a sincronização inteira a cada tentativa. Fallback +00:00 se,
 *  mesmo assim, a data não for válida — nunca mais deixa vazar NaN. */
function tzOffset(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T12:00:00`);
  const mins = Number.isNaN(d.getTime()) ? 0 : -d.getTimezoneOffset();
  const sign = mins >= 0 ? "+" : "-";
  const a = Math.abs(mins);
  return `${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

/** Combina data + hora "HH:MM" num timestamp COM fuso local. Sem hora → meia-noite
 *  local (o celular trata meia-noite como "dia inteiro" na exibição). `date` só
 *  usa os 10 primeiros caracteres — tolera um valor com hora já embutida. */
function startAt(date: string, time: string | null): string {
  const pureDate = date.slice(0, 10);
  return `${pureDate}T${time ?? "00:00"}:00${tzOffset(pureDate)}`;
}

// ── Builders do espelho (lêem o banco LOCAL) ────────────────────────────────
type AgendaRow = {
  user_id: string;
  source: string;
  source_id: string;
  title: string;
  start_at: string | null;
  end_at: string | null;
  location: string | null;
  meta: Record<string, unknown>;
};

async function buildAgenda(uid: string): Promise<AgendaRow[]> {
  const db = getDb();
  const today = todayISO();
  const [gigs, classes, tasks, meetings] = await Promise.all([
    db.select<{ id: number; date: string; start_time: string | null; end_time: string | null; venue_name: string; event_name: string | null; recurring_event_name: string | null; venue_city: string | null; status: string }[]>(
      `SELECT id, date, start_time, end_time, venue_name, event_name, recurring_event_name, venue_city, status FROM gigs
        WHERE date >= $1 AND status != 'Cancelada' ORDER BY date LIMIT 100`,
      [today]
    ),
    db.select<{ id: number; date: string; start_time: string | null; subject: string | null }[]>(
      `SELECT id, date, start_time, subject FROM classes
        WHERE date >= $1 AND status = 'Agendada' ORDER BY date LIMIT 100`,
      [today]
    ),
    // Tarefas com data: inclui as ATRASADAS (due_date < hoje) — um compromisso
    // vencido continua sendo compromisso e precisa aparecer em destaque no topo
    // dos Compromissos do celular. As futuras vêm junto, ordenadas por data.
    db.select<{ id: number; title: string; due_date: string | null; priority: string | null }[]>(
      `SELECT id, title, due_date, priority FROM tasks
        WHERE status NOT IN ('Concluída','Cancelada') AND due_date IS NOT NULL
        ORDER BY due_date LIMIT 100`,
      []
    ),
    db.select<{ id: number; title: string; date: string; time: string | null; location: string | null; status: string }[]>(
      `SELECT id, title, date, time, location, status FROM meetings
        WHERE date IS NOT NULL AND date >= $1 AND status = 'Agendada' ORDER BY date, time LIMIT 100`,
      [today]
    ),
  ]);

  const rows: AgendaRow[] = [];
  for (const g of gigs)
    rows.push({ user_id: uid, source: "gig", source_id: String(g.id), title: gigDisplayName(g), start_at: startAt(g.date, g.start_time), end_at: g.end_time ? startAt(g.date, g.end_time) : null, location: g.venue_city, meta: { status: g.status } });
  for (const c of classes)
    rows.push({ user_id: uid, source: "class", source_id: String(c.id), title: c.subject ?? "Aula", start_at: startAt(c.date, c.start_time), end_at: null, location: null, meta: {} });
  for (const t of tasks)
    rows.push({ user_id: uid, source: "task", source_id: String(t.id), title: t.title, start_at: t.due_date ? startAt(t.due_date, null) : null, end_at: null, location: null, meta: { priority: t.priority } });
  for (const m of meetings)
    rows.push({ user_id: uid, source: "meeting", source_id: String(m.id), title: m.title, start_at: startAt(m.date, m.time), end_at: null, location: m.location, meta: { status: m.status } });

  // Blocos de foco da Trilha da semana → Compromissos do celular. O template
  // semanal não tem data; expande as ocorrências dos próximos 7 dias (hoje
  // incluso). Só blocos "foco" (produtivos) — tempo indisponível não é
  // compromisso. source_id = "id:data" (uma linha por ocorrência).
  try {
    const focoBlocks = (await listFocusBlocks()).filter((b) => b.kind === "foco");
    if (focoBlocks.length) {
      const hm = (min: number) =>
        `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
      const base = new Date(`${today}T12:00:00`);
      for (let d = 0; d < 7; d++) {
        const day = new Date(base);
        day.setDate(base.getDate() + d);
        const dayISO = toLocalISODate(day);
        const weekday = day.getDay();
        for (const b of focoBlocks) {
          if (b.weekday !== weekday) continue;
          const endMin = b.start_min + b.duration_min;
          rows.push({
            user_id: uid,
            source: "foco",
            source_id: `${b.id}:${dayISO}`,
            title: b.label || b.category || "Bloco de foco",
            start_at: startAt(dayISO, hm(b.start_min)),
            // Cruzou a meia-noite → sem end_at (o celular mostra só o início).
            end_at: endMin < 1440 ? startAt(dayISO, hm(endMin)) : null,
            location: null,
            meta: { category: b.category, color: b.color, plan: b.plan },
          });
        }
      }
    }
  } catch {
    /* trilha vazia/indisponível — agenda segue sem blocos */
  }
  return rows;
}

async function buildFinance(uid: string) {
  const db = getDb();
  const month = monthKey();
  const sums = await db.select<{ kind: string; total: number }[]>(
    `SELECT kind, COALESCE(SUM(amount),0) AS total FROM finance_transactions
      WHERE substr(date,1,7) = $1 GROUP BY kind`,
    [month]
  );
  let income = 0;
  let expense = 0;
  for (const s of sums) {
    if (s.kind === "income") income = s.total;
    else if (s.kind === "expense") expense = s.total;
  }
  const recv = await db.select<{ total: number }[]>(
    `SELECT COALESCE(SUM(amount),0) AS total FROM finance_transactions
      WHERE kind = 'income' AND status = 'Previsto'`,
    []
  );
  return { user_id: uid, month, balance: income - expense, to_receive: recv[0]?.total ?? 0 };
}

type CoolingRow = {
  user_id: string;
  source_id: string;
  name: string;
  reason: string;
  handle: string | null;
  due_date: string;
};

/**
 * Espelho do "Esfriando" pro mobile: tudo que o artista ALIMENTA (contatos, fãs,
 * faixas, conteúdos, ideias e tarefas) sem movimento além do tempo de
 * resfriamento configurável (mesmo `getCoolingDays()` dos alertas do desktop) —
 * fora criação já concluída (faixa em Pós-lançamento, conteúdo Publicado/
 * Arquivado, ideia Arquivada, tarefa Concluída/Cancelada). O tipo viaja no
 * prefixo do `source_id` ("contact:" / "fan:" / "track:" / "content:" / "idea:" /
 * "task:"), então o celular sabe o ícone sem coluna nova. Para não-contatos o
 * `handle` carrega a ATIVIDADE do Modo Foco a abrir (ex.: faixa → "Criação
 * musical"); para contato/fã, `handle` segue sendo o telefone (WhatsApp/ligar).
 * Cada tipo é limitado (visão de relance); os alertas do desktop cobrem o todo.
 */
/** Contato marcado com a tag "expansão" (tags é JSON de strings). */
function hasExpansaoTag(tagsJson: string | null): boolean {
  try {
    const tags = tagsJson ? (JSON.parse(tagsJson) as unknown) : [];
    if (!Array.isArray(tags)) return false;
    return tags.some((t) => typeof t === "string" && (t.toLowerCase() === "expansão" || t.toLowerCase() === "expansao"));
  } catch {
    return false;
  }
}

async function buildCooling(uid: string): Promise<CoolingRow[]> {
  const db = getDb();
  const today = toLocalISODate();
  const cut = new Date();
  cut.setDate(cut.getDate() - getCoolingDays());
  const cutoff = toLocalISODate(cut);
  const daysSince = (iso: string): number =>
    Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  // "Deixar esfriar" (ack do desktop, em app_settings) vale aqui também: item
  // aceito não volta pro celular — mesma regra do sininho/tela de Alertas do PC.
  const acks = await loadAcks();
  const out: CoolingRow[] = [];
  // MESMOS gates do desktop (loadCoolingAlerts): regra desligada ou calor 0
  // silenciam o Esfriando; módulo oculto no Perfil some do card. A rotação de
  // expansão (§4) NÃO é parte da regra — segue no fim mesmo com ela desligada.
  const heatMin = getCoolingHeat();
  const coolingOff = getDisabledRuleIds().includes(COOLING_RULE_ID) || heatMin === 0;
  const hidden = getHiddenModules();
  if (coolingOff) {
    out.push(...(await buildExpansaoWeek(uid)));
    return out;
  }

  // Contatos sem interação (os mais frios primeiro). Expansão tem card próprio
  // ("Contatos da semana"), então não repete aqui.
  if (!hidden.has("/pessoas")) {
    const contacts = await db.select<{ id: number; name: string; phone: string | null; tags: string | null; last_interaction_at: string }[]>(
      `SELECT id, name, phone, tags, last_interaction_at FROM contacts
        WHERE last_interaction_at IS NOT NULL AND substr(last_interaction_at, 1, 10) < $1
        ORDER BY last_interaction_at ASC LIMIT 24`,
      [cutoff]
    );
    let coldContacts = 0;
    for (const c of contacts) {
      if (coldContacts >= 10) break;
      if (hasExpansaoTag(c.tags)) continue;
      if (isAcked(acks, `contact:${c.id}`, c.last_interaction_at)) continue;
      out.push({
        user_id: uid, source_id: `contact:${c.id}`, name: c.name,
        reason: `Sem contato há ${daysSince(c.last_interaction_at)} dias`,
        handle: c.phone, due_date: today,
      });
      coldContacts++;
    }
  }

  // Fãs sem interação.
  if (!hidden.has("/fas")) {
    const fans = await db.select<{ id: number; name: string; phone: string | null; last_interaction_at: string }[]>(
      `SELECT id, name, phone, last_interaction_at FROM fans
        WHERE last_interaction_at IS NOT NULL AND substr(last_interaction_at, 1, 10) < $1
        ORDER BY last_interaction_at ASC LIMIT 20`,
      [cutoff]
    );
    let coldFans = 0;
    for (const f of fans) {
      if (coldFans >= 10) break;
      if (isAcked(acks, `fan:${f.id}`, f.last_interaction_at)) continue;
      coldFans++;
      out.push({
        user_id: uid, source_id: `fan:${f.id}`, name: f.name,
        reason: `Sem interação há ${daysSince(f.last_interaction_at)} dias`,
        handle: f.phone, due_date: today,
      });
    }
  }

  // Faixas em produção paradas (exclui Pós-lançamento e standby).
  if (!hidden.has("/musica")) {
    const tracks = await db.select<{ id: number; title: string | null; updated_at: string }[]>(
      `SELECT id, title_working as title, updated_at FROM tracks
        WHERE standby = 0 AND current_stage != 'Pós-lançamento'
          AND substr(updated_at, 1, 10) < $1
        ORDER BY updated_at ASC LIMIT 20`,
      [cutoff]
    );
    let coldTracks = 0;
    for (const t of tracks) {
      if (coldTracks >= 10) break;
      if (isAcked(acks, `track:${t.id}`, t.updated_at)) continue;
      coldTracks++;
      out.push({
        user_id: uid, source_id: `track:${t.id}`, name: t.title || "Sem título",
        reason: `Faixa parada há ${daysSince(t.updated_at)} dias`,
        handle: "Criação musical", due_date: today,
      });
    }
  }

  // Conteúdos parados (exclui Publicado/Arquivado).
  if (!hidden.has("/conteudo")) {
    const content = await db.select<{ id: number; title: string; updated_at: string }[]>(
      `SELECT id, title, updated_at FROM content
        WHERE status NOT IN ('Publicado','Arquivado')
          AND substr(updated_at, 1, 10) < $1
        ORDER BY updated_at ASC LIMIT 20`,
      [cutoff]
    );
    let coldContent = 0;
    for (const ct of content) {
      if (coldContent >= 10) break;
      if (isAcked(acks, `content:${ct.id}`, ct.updated_at)) continue;
      coldContent++;
      out.push({
        user_id: uid, source_id: `content:${ct.id}`, name: ct.title,
        reason: `Conteúdo parado há ${daysSince(ct.updated_at)} dias`,
        handle: "Criação de conteúdo", due_date: today,
      });
    }
  }

  // Ideias paradas (exclui Arquivadas). O relógio é o `last_touched_at` (mesmo do
  // decaimento de calor no PC), com fallback pro updated_at. A atividade de Foco
  // depende da categoria da ideia.
  const ideaFocus = (cat: string | null): string =>
    cat === "Música" ? "Criação musical"
    : cat === "Conteúdo" ? "Criação de conteúdo"
    : cat === "Aulas" ? "Aulas"
    : cat === "GIG" ? "Produção de festa"
    : "Gestão";
  const ideas = await db.select<{ id: number; title: string; category: string | null; touched: string }[]>(
    `SELECT id, title, category, COALESCE(last_touched_at, updated_at) AS touched FROM ideas
      WHERE maturation != 'Arquivada' AND heat >= $1
        AND substr(COALESCE(last_touched_at, updated_at), 1, 10) < $2
      ORDER BY touched ASC LIMIT 20`,
    [heatMin, cutoff]
  );
  let coldIdeas = 0;
  for (const i of ideas) {
    if (coldIdeas >= 10) break;
    if (isAcked(acks, `idea:${i.id}`, i.touched)) continue;
    coldIdeas++;
    out.push({
      user_id: uid, source_id: `idea:${i.id}`, name: i.title,
      reason: `Ideia parada há ${daysSince(i.touched)} dias`,
      handle: ideaFocus(i.category), due_date: today,
    });
  }

  // Tarefas abertas paradas (não Concluída/Cancelada, sem toque no período).
  if (!hidden.has("/tarefas")) {
    const coldTasks = await db.select<{ id: number; title: string; updated_at: string }[]>(
      `SELECT id, title, updated_at FROM tasks
        WHERE status NOT IN ('Concluída','Cancelada')
          AND substr(updated_at, 1, 10) < $1
        ORDER BY updated_at ASC LIMIT 20`,
      [cutoff]
    );
    let kept = 0;
    for (const t of coldTasks) {
      if (kept >= 10) break;
      if (isAcked(acks, `task:${t.id}`, t.updated_at)) continue;
      kept++;
      out.push({
        user_id: uid, source_id: `task:${t.id}`, name: t.title,
        reason: `Tarefa parada há ${daysSince(t.updated_at)} dias`,
        handle: "Gestão", due_date: today,
      });
    }
  }

  // Festas em planejamento paradas (não Realizada/Cancelada) — mesmo bloco novo
  // do Esfriando do desktop (cooling.ts), pra paridade das notificações.
  if (!hidden.has("/festas")) {
    const coldParties = await db.select<{ id: number; title: string; updated_at: string }[]>(
      `SELECT id, title, updated_at FROM parties
        WHERE status NOT IN ('Realizada','Cancelada')
          AND substr(updated_at, 1, 10) < $1
        ORDER BY updated_at ASC LIMIT 20`,
      [cutoff]
    ).catch(() => [] as { id: number; title: string; updated_at: string }[]);
    let kept = 0;
    for (const p of coldParties) {
      if (kept >= 10) break;
      if (isAcked(acks, `party:${p.id}`, p.updated_at)) continue;
      kept++;
      out.push({
        user_id: uid, source_id: `party:${p.id}`, name: p.title,
        reason: `Festa parada há ${daysSince(p.updated_at)} dias`,
        handle: "Produção de festa", due_date: today,
      });
    }
  }

  // §4 — cadência de expansão ("Contatos da semana"). Vai no mesmo espelho
  // contact_today, com prefixo expansao: pro celular separar num card próprio.
  out.push(...(await buildExpansaoWeek(uid)));

  return out;
}

/**
 * §4 — até 5 pessoas com tag "expansão" sem contato recente (7 dias), pra
 * cadência semanal de prospecção morna. A elegibilidade é do desktop; o celular
 * só exibe e envia o "feito". Rows entram no contact_today com prefixo expansao:.
 */
async function buildExpansaoWeek(uid: string): Promise<CoolingRow[]> {
  const db = getDb();
  const today = toLocalISODate();
  const cut = new Date();
  cut.setDate(cut.getDate() - 7);
  const cutoff = toLocalISODate(cut);
  // tags é JSON: filtra grosso no SQL (stem ASCII) e afina no JS.
  const rows = await db.select<{ id: number; name: string; phone: string | null; city: string | null; tags: string | null; last_interaction_at: string | null }[]>(
    `SELECT id, name, phone, city, tags, last_interaction_at FROM contacts
      WHERE tags LIKE '%xpans%'
        AND (last_interaction_at IS NULL OR substr(last_interaction_at, 1, 10) < $1)
      ORDER BY (last_interaction_at IS NULL) DESC, last_interaction_at ASC`,
    [cutoff]
  );
  const out: CoolingRow[] = [];
  for (const c of rows) {
    if (!hasExpansaoTag(c.tags)) continue;
    out.push({
      user_id: uid, source_id: `expansao:${c.id}`, name: c.name,
      reason: c.city ?? "", handle: c.phone, due_date: today,
    });
    if (out.length >= 5) break;
  }
  return out;
}

async function buildFocus(uid: string) {
  const db = getDb();
  const week = weekStartISO();
  const sessions = await db.select<{ activity_type: string; started_at: string; ended_at: string | null; energy_level: number | null; focus_level: number | null }[]>(
    `SELECT activity_type, started_at, ended_at, energy_level, focus_level FROM work_sessions
      WHERE ended_at IS NOT NULL AND started_at >= $1`,
    [week]
  );
  let totalMin = 0;
  let eSum = 0;
  let eN = 0;
  let fSum = 0;
  let fN = 0;
  const byAct: Record<string, number> = {};
  for (const s of sessions) {
    const min = (new Date(s.ended_at as string).getTime() - new Date(s.started_at).getTime()) / 60_000;
    if (min > 0) {
      totalMin += min;
      byAct[s.activity_type] = (byAct[s.activity_type] ?? 0) + min;
    }
    if (s.energy_level != null) { eSum += s.energy_level; eN++; }
    if (s.focus_level != null) { fSum += s.focus_level; fN++; }
  }
  const payload = {
    total_minutes: Math.round(totalMin),
    avg_energy: eN ? Number((eSum / eN).toFixed(1)) : null,
    avg_focus: fN ? Number((fSum / fN).toFixed(1)) : null,
    by_activity: Object.entries(byAct).map(([activity_type, minutes]) => ({ activity_type, minutes: Math.round(minutes) })),
  };
  return { user_id: uid, week, payload };
}

// ── Tarefas pendentes (modo foco → painel de Gestão no celular) ─────────────
async function buildTasks(uid: string) {
  const db = getDb();
  const rows = await db.select<
    { id: number; title: string; priority: string | null; due_date: string | null; category: string | null }[]
  >(
    `SELECT id, title, priority, due_date, category FROM tasks
      WHERE status NOT IN ('Concluída','Cancelada')
      ORDER BY (due_date IS NULL), due_date LIMIT 50`,
    []
  );
  return rows.map((t) => ({
    user_id: uid,
    source_id: String(t.id),
    title: t.title,
    priority: t.priority,
    due_date: t.due_date,
    category: t.category,
  }));
}

// ── Top 3 do dia/semana (produtividade → "Top 3 de hoje" no celular) ────────
// Espelha os itens do ritual de encerramento / revisão semanal a partir de hoje
// (dia atual + amanhã já montado à noite + semana). O celular filtra scope+data.
async function buildPriorities(uid: string) {
  const db = getDb();
  const today = toLocalISODate(new Date());
  const rows = await db.select<
    { id: number; scope: string; target_date: string; sort: number; title: string; done: number }[]
  >(
    `SELECT id, scope, target_date, sort, title, done FROM priorities
      WHERE target_date >= $1
      ORDER BY scope, target_date, sort`,
    [today]
  );
  return rows.map((p) => ({
    user_id: uid,
    source_id: String(p.id),
    scope: p.scope,
    target_date: p.target_date,
    sort: p.sort,
    title: p.title,
    done: !!p.done,
  }));
}

// ── Catálogo pesquisável (consulta no celular) ──────────────────────────────
type CatalogRow = {
  user_id: string;
  kind: string; // 'gig' | 'track' | 'contact' | 'venue' | 'task' | 'idea' | 'class' | 'party' | 'meeting'
  source_id: string;
  title: string;
  subtitle: string | null;
  search_text: string;
  meta: Record<string, unknown>;
};

function lc(...parts: (string | number | null | undefined)[]): string {
  return parts.filter((p) => p != null && p !== "").join(" ").toLowerCase();
}

/** Períodos de set (time_slots) pro espelho — alimenta o palco no modo foco. */
function parseMirrorSlots(time_slots: string | null, start: string | null, end: string | null): { start: string; end: string }[] {
  try {
    const arr = time_slots ? (JSON.parse(time_slots) as unknown) : null;
    if (Array.isArray(arr)) {
      const slots = arr
        .filter((s): s is { start?: string; end?: string } => !!s && typeof s === "object")
        .map((s) => ({ start: String(s.start ?? ""), end: String(s.end ?? "") }))
        .filter((s) => s.start || s.end);
      if (slots.length > 0) return slots;
    }
  } catch {
    /* cai no fallback */
  }
  if (start || end) return [{ start: start ?? "", end: end ?? "" }];
  return [];
}

/** Ideias de música (gig_research) pro espelho — alimenta o palco no modo foco. */
function parseMirrorIdeas(gig_research: string | null): string[] {
  try {
    const arr = gig_research ? (JSON.parse(gig_research) as unknown) : null;
    if (!Array.isArray(arr)) return [];
    return arr
      .map((r) => {
        if (r && typeof r === "object") {
          const o = r as { title?: unknown; artist?: unknown };
          const t = typeof o.title === "string" ? o.title : "";
          const a = typeof o.artist === "string" ? o.artist : "";
          return [t, a].filter(Boolean).join(" · ");
        }
        return typeof r === "string" ? r : "";
      })
      .filter((x) => x.trim().length > 0)
      .slice(0, 8);
  } catch {
    return [];
  }
}

async function buildCatalog(uid: string): Promise<CatalogRow[]> {
  const db = getDb();
  const rows: CatalogRow[] = [];

  // GIGs — inclui passadas (consulta), com contato do dia e contratante pra
  // alimentar o modo foco/palco depois. Cachê é da própria conta (RLS).
  const gigs = await db.select<{
    id: number; date: string; start_time: string | null; end_time: string | null;
    venue_name: string; event_name: string | null; recurring_event_name: string | null;
    venue_city: string | null; venue_address: string | null; status: string; cache_amount: number | null;
    payment_status: string | null; cache_paid_pct: number | null;
    day_contact_name: string | null; day_contact_phone: string | null; promoter_name: string | null;
    time_slots: string | null; gig_research: string | null; prep_state: string | null;
    main_goal: string | null; opportunities: string | null; concrete_goals: string | null; targets: string | null;
  }[]>(
    `SELECT g.id, g.date, g.start_time, g.end_time, g.venue_name, g.event_name, g.recurring_event_name,
            g.venue_city, g.venue_address, g.status, g.cache_amount, g.payment_status, g.cache_paid_pct,
            g.day_contact_name, g.day_contact_phone,
            pc.name AS promoter_name, g.time_slots, g.gig_research, g.prep_state,
            g.main_goal, g.opportunities, g.concrete_goals, g.targets
       FROM gigs g
       LEFT JOIN contacts pc ON pc.id = g.promoter_contact_id
      ORDER BY g.date DESC LIMIT 800`,
    []
  );
  // §1 — VIPs por GIG (fan_lists + membros) pro check-in no celular. Uma query só,
  // agrupada por gig_id; `arrived` vem do arrived_at (marcado na porta).
  const vipRows = await db.select<{ gig_id: number; member_id: number; name: string | null; fan_name: string | null; arrived_at: string | null }[]>(
    `SELECT fl.gig_id AS gig_id, m.id AS member_id, m.name AS name, f.name AS fan_name, m.arrived_at AS arrived_at
       FROM fan_list_members m
       JOIN fan_lists fl ON fl.id = m.list_id
       LEFT JOIN fans f ON f.id = m.fan_id
      WHERE fl.gig_id IS NOT NULL`,
    []
  );
  const vipsByGig = new Map<number, { ref_id: number; name: string; arrived: boolean }[]>();
  for (const v of vipRows) {
    const arr = vipsByGig.get(v.gig_id) ?? [];
    arr.push({ ref_id: v.member_id, name: v.name || v.fan_name || "Convidado", arrived: !!v.arrived_at });
    vipsByGig.set(v.gig_id, arr);
  }
  for (const g of gigs) {
    // Título da festa (recorrente - edição / evento), com fallback pro venue —
    // mesmo padrão do desktop (gigDisplayName). Antes ia só o venue.
    const gigTitle = gigDisplayName(g);
    rows.push({
      user_id: uid, kind: "gig", source_id: String(g.id),
      title: gigTitle,
      subtitle: [g.date, g.venue_city, g.status].filter(Boolean).join(" · "),
      search_text: lc(gigTitle, g.venue_name, g.event_name, g.recurring_event_name, g.venue_city, g.status, g.date, g.promoter_name, g.day_contact_name),
      meta: {
        date: g.date, start_time: g.start_time, end_time: g.end_time, city: g.venue_city,
        // venue_name + endereço pro Maps cair no LOCAL certo (não no nome do evento).
        venue_name: g.venue_name, address: g.venue_address,
        status: g.status, cache_amount: g.cache_amount, promoter_name: g.promoter_name,
        // §2 — pagamento do cachê, pro card "Cachê R$X · Recebido?" (passada a data).
        payment_status: g.payment_status, cache_paid_pct: g.cache_paid_pct,
        cache_pending: (g.cache_amount ?? 0) > 0 && g.payment_status !== "Pago integralmente",
        day_contact_name: g.day_contact_name, day_contact_phone: g.day_contact_phone,
        // Modo foco/palco no celular: períodos de set + ideias de música da GIG.
        set_periods: parseMirrorSlots(g.time_slots, g.start_time, g.end_time),
        ideas: parseMirrorIdeas(g.gig_research),
        // Checklist de Preparação (da aba Preparação): ids dos itens já marcados.
        // A estrutura (grupos/itens) é fixa e replicada no celular (PREP_GROUPS).
        prep_done: Object.keys(parsePrepState(g.prep_state)),
        // §1 — lista VIP pro check-in ao vivo (chegada marcada na porta).
        vips: vipsByGig.get(g.id) ?? [],
        // Objetivos da GIG (aba Briefing) pro card de objetivos no palco.
        main_goal: g.main_goal,
        opportunities: g.opportunities,
        concrete_goals: (g.concrete_goals ?? "").split("\n").map((l) => l.trim()).filter(Boolean),
        targets: (g.targets ?? "").split("\n").map((l) => l.trim()).filter(Boolean),
      },
    });
  }

  // Músicas (tracks) — título final ou de trabalho; estágio/projeto/gênero.
  const tracks = await db.select<{
    id: number; title_working: string; title_final: string | null; current_stage: string;
    bpm: number | null; key: string | null; genre_primary: string | null; project: string | null;
    concept_narrative: string | null; deadline: string | null;
  }[]>(
    `SELECT t.id, t.title_working, t.title_final, t.current_stage, t.bpm, t.key,
            t.genre_primary, mp.title AS project, t.concept_narrative, t.deadline
       FROM tracks t
       LEFT JOIN music_projects mp ON mp.id = t.project_id
      ORDER BY t.updated_at DESC LIMIT 800`,
    []
  );
  for (const t of tracks) {
    const title = (t.title_final && t.title_final.trim()) || t.title_working;
    rows.push({
      user_id: uid, kind: "track", source_id: String(t.id),
      title,
      subtitle: [t.current_stage, t.project].filter(Boolean).join(" · "),
      search_text: lc(title, t.project, t.current_stage, t.genre_primary, t.key),
      // concept: conceito da faixa pro modo foco/música no celular.
      // deadline: data de conclusão (alimenta o "O que vem" da Home).
      meta: { stage: t.current_stage, bpm: t.bpm, key: t.key, genre: t.genre_primary, project: t.project, concept: t.concept_narrative, deadline: t.deadline },
    });
  }

  // Pessoas (contatos) — diretório pesquisável.
  const contacts = await db.select<{
    id: number; name: string; city: string | null; phone: string | null; email: string | null;
    instagram: string | null; company: string | null; relationship_types: string | null;
  }[]>(
    `SELECT id, name, city, phone, email, instagram, company, relationship_types
       FROM contacts ORDER BY name LIMIT 2000`,
    []
  );
  for (const c of contacts) {
    let roles: string[] = [];
    try { roles = c.relationship_types ? (JSON.parse(c.relationship_types) as string[]) : []; } catch { roles = []; }
    rows.push({
      user_id: uid, kind: "contact", source_id: String(c.id),
      title: c.name,
      subtitle: [c.city, c.company, roles.join(", ")].filter(Boolean).join(" · ") || null,
      search_text: lc(c.name, c.city, c.company, c.phone, c.email, c.instagram, roles.join(" ")),
      meta: { city: c.city, phone: c.phone, email: c.email, instagram: c.instagram, company: c.company, roles },
    });
  }

  // Venues.
  const venues = await db.select<{ id: number; name: string; city: string | null; state: string | null; capacity: number | null }[]>(
    `SELECT id, name, city, state, capacity FROM venues ORDER BY name LIMIT 800`,
    []
  );
  for (const v of venues)
    rows.push({
      user_id: uid, kind: "venue", source_id: String(v.id),
      title: v.name,
      subtitle: [v.city, v.state].filter(Boolean).join(", ") || null,
      search_text: lc(v.name, v.city, v.state),
      meta: { city: v.city, state: v.state, capacity: v.capacity },
    });

  // Tarefas em aberto — pesquisáveis no celular (busca por tarefa). Leva também
  // o CHECKLIST (subtasks) no meta, pro Modo Foco "Gestão" do celular mostrar os
  // itens da tarefa focada. Sem coluna nova no Supabase (vai no meta do catálogo).
  const ctasks = await db.select<{ id: number; title: string; status: string; priority: string | null; due_date: string | null; category: string | null }[]>(
    `SELECT id, title, status, priority, due_date, category FROM tasks
      WHERE status NOT IN ('Concluída','Cancelada') ORDER BY due_date IS NULL, due_date LIMIT 800`,
    []
  );
  const subsByTask = new Map<number, { id: number; title: string; done: boolean }[]>();
  try {
    const csubs = await db.select<{ id: number; task_id: number; title: string; done: number }[]>(
      `SELECT s.id, s.task_id, s.title, s.done FROM subtasks s
         JOIN tasks t ON t.id = s.task_id
        WHERE t.status NOT IN ('Concluída','Cancelada')
        ORDER BY s.task_id, s.position`,
      []
    );
    for (const s of csubs) {
      const arr = subsByTask.get(s.task_id) ?? [];
      arr.push({ id: s.id, title: s.title, done: s.done === 1 });
      subsByTask.set(s.task_id, arr);
    }
  } catch {
    /* banco sem subtasks — segue sem checklist */
  }
  for (const t of ctasks) {
    const checklist = subsByTask.get(t.id) ?? [];
    rows.push({
      user_id: uid, kind: "task", source_id: String(t.id),
      title: t.title,
      subtitle: [t.category, t.priority, t.due_date].filter(Boolean).join(" · ") || null,
      search_text: lc(t.title, t.category, t.priority),
      meta: { status: t.status, priority: t.priority, due_date: t.due_date, category: t.category, ...(checklist.length ? { checklist } : {}) },
    });
  }

  // Ideias — pesquisáveis no celular (busca por ideia).
  const cideas = await db.select<{ id: number; title: string; body: string | null; category: string | null; maturation: string; heat: number }[]>(
    `SELECT id, title, body, category, maturation, heat FROM ideas ORDER BY updated_at DESC LIMIT 800`,
    []
  );
  for (const i of cideas)
    rows.push({
      user_id: uid, kind: "idea", source_id: String(i.id),
      title: i.title,
      subtitle: [i.category, i.maturation].filter(Boolean).join(" · ") || null,
      search_text: lc(i.title, i.body, i.category, i.maturation),
      meta: { body: i.body, category: i.category, maturation: i.maturation, heat: i.heat },
    });

  // Aulas — pesquisáveis no celular (busca por aula/aluno).
  const cclasses = await db.select<{ id: number; subject: string | null; date: string; start_time: string | null; status: string; amount: number | null; student_name: string | null }[]>(
    `SELECT c.id, c.subject, c.date, c.start_time, c.status, c.amount, s.name AS student_name
       FROM classes c LEFT JOIN students s ON s.id = c.student_id
      ORDER BY c.date DESC LIMIT 500`,
    []
  );
  for (const cl of cclasses)
    rows.push({
      user_id: uid, kind: "class", source_id: String(cl.id),
      title: cl.subject ?? "Aula",
      subtitle: [cl.student_name, cl.date].filter(Boolean).join(" · ") || null,
      search_text: lc(cl.subject, cl.student_name, cl.date, cl.status),
      // §2 — start_time + given pro card "Aula dada · Paga?" (passada a hora).
      meta: { date: cl.date, start_time: cl.start_time, status: cl.status, student_name: cl.student_name, given: cl.status === "Realizada", amount: cl.amount },
    });

  // §1 — Fãs pro check-in de GIG (busca rápida na porta). Nome/instagram/telefone.
  const cfans = await db.select<{ id: number; name: string; instagram: string | null; phone: string | null; city: string | null }[]>(
    `SELECT id, name, instagram, phone, city FROM fans ORDER BY name LIMIT 2000`,
    []
  );
  for (const f of cfans)
    rows.push({
      user_id: uid, kind: "fan", source_id: String(f.id),
      title: f.name,
      subtitle: [f.city, f.instagram].filter(Boolean).join(" · ") || null,
      search_text: lc(f.name, f.instagram, f.city),
      meta: { instagram: f.instagram, phone: f.phone, city: f.city },
    });

  // §7.2 — Alunos pro sync opcional com a agenda do celular (nome/telefone).
  const cstudents = await db.select<{ id: number; name: string; phone: string | null; instagram: string | null; city: string | null }[]>(
    `SELECT id, name, phone, instagram, city FROM students ORDER BY name LIMIT 2000`,
    []
  );
  for (const st of cstudents)
    rows.push({
      user_id: uid, kind: "student", source_id: String(st.id),
      title: st.name,
      subtitle: [st.city, st.instagram].filter(Boolean).join(" · ") || null,
      search_text: lc(st.name, st.instagram, st.city),
      meta: { phone: st.phone, instagram: st.instagram, city: st.city },
    });

  // Festas — pesquisáveis e fonte do "Festas em planejamento" na Home (o mobile
  // filtra por status em aberto). Sem coluna nova: status/data vão no meta.
  const cparties = await db.select<{ id: number; title: string; date: string | null; venue_name: string | null; status: string }[]>(
    `SELECT id, title, date, venue_name, status FROM parties ORDER BY date IS NULL, date DESC LIMIT 500`,
    []
  );
  for (const p of cparties)
    rows.push({
      user_id: uid, kind: "party", source_id: String(p.id),
      title: p.title,
      subtitle: [p.date, p.venue_name, p.status].filter(Boolean).join(" · ") || null,
      search_text: lc(p.title, p.venue_name, p.status, p.date),
      meta: { status: p.status, date: p.date, venue_name: p.venue_name },
    });

  // Conteúdos — pesquisáveis e fonte dos "conteúdos futuros" do VEM AÍ na Home
  // do celular (o mobile filtra por status ≠ Publicado/Arquivado + data futura).
  const ccontent = await db.select<{ id: number; title: string; status: string; format: string | null; due_date: string | null; publish_date: string | null; published_at: string | null }[]>(
    `SELECT id, title, status, format, due_date, publish_date, published_at
       FROM content ORDER BY updated_at DESC LIMIT 500`,
    []
  ).catch(() => [] as { id: number; title: string; status: string; format: string | null; due_date: string | null; publish_date: string | null; published_at: string | null }[]);
  for (const cn of ccontent)
    rows.push({
      user_id: uid, kind: "content", source_id: String(cn.id),
      title: cn.title,
      subtitle: [cn.format, cn.status].filter(Boolean).join(" · ") || null,
      search_text: lc(cn.title, cn.format, cn.status),
      meta: { status: cn.status, format: cn.format, due_date: cn.due_date, publish_date: cn.publish_date, published_at: cn.published_at },
    });

  // Reuniões — fonte do picker de "Comunicação" no Modo Foco (recentes + futuras)
  // e pesquisáveis. Encaminhamentos de uma sessão vinculada voltam pra ata.
  const cmeetings = await db.select<{ id: number; title: string; date: string | null; time: string | null; location: string | null; status: string }[]>(
    `SELECT id, title, date, time, location, status FROM meetings ORDER BY date IS NULL, date DESC LIMIT 300`,
    []
  );
  for (const mt of cmeetings)
    rows.push({
      user_id: uid, kind: "meeting", source_id: String(mt.id),
      title: mt.title,
      subtitle: [mt.date, mt.status, mt.location].filter(Boolean).join(" · ") || null,
      search_text: lc(mt.title, mt.location, mt.status, mt.date),
      meta: { date: mt.date, time: mt.time, location: mt.location, status: mt.status },
    });

  return rows;
}

/** Tema/acento do DOCUMENTO (document_settings) → espelho pro celular. */
/** Lê o isótipo do disco e devolve como data URL (base64), pra exibir no header
 *  do celular. Best-effort: arquivo grande/ilegível → null (cai no monograma). */
async function isotypeDataUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  try {
    const bytes = (await readFile(path)) as Uint8Array;
    if (!bytes || bytes.length === 0 || bytes.length > 500_000) return null;
    const ext = (path.toLowerCase().split(".").pop() ?? "").trim();
    const mime =
      ext === "png" ? "image/png"
      : ext === "svg" ? "image/svg+xml"
      : ext === "webp" ? "image/webp"
      : ext === "gif" ? "image/gif"
      : "image/jpeg";
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return `data:${mime};base64,${btoa(bin)}`;
  } catch {
    return null;
  }
}

type Preferences = {
  user_id: string;
  theme: string;
  accent: string;
  artist_name: string | null;
  isotype: string | null;
  focus_streak: number;
};

async function buildPreferences(uid: string): Promise<Preferences> {
  let theme = "dark";
  let accent = "violet";
  try {
    const rows = await getDb().select<{ key: string; value: string }[]>(
      "SELECT key, value FROM document_settings WHERE key IN ('theme','accent')"
    );
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const dt = map.get("theme");
    // "color" era um 3º tema removido — trata como claro (a base dele).
    if (dt === "dark") theme = "dark";
    else if (dt === "light" || dt === "color") theme = "light";
    if (map.get("accent")) accent = map.get("accent")!;
  } catch {
    if (typeof localStorage !== "undefined") {
      theme = localStorage.getItem("vistage.theme") === "light" ? "light" : "dark";
      accent = localStorage.getItem("vistage.accent") ?? "violet";
    }
  }

  // Identidade (nome artístico + isótipo) e streak de foco — pro header do celular.
  let artist_name: string | null = null;
  let isotype: string | null = null;
  let focus_streak = 0;
  try {
    const id = await loadIdentity();
    artist_name = id.artist_name?.trim() || null;
    isotype = await isotypeDataUrl(id.isotype_path);
  } catch {
    /* sem identidade ainda */
  }
  try {
    focus_streak = await loadFocusStreak();
  } catch {
    /* 0 */
  }

  return { user_id: uid, theme, accent, artist_name, isotype, focus_streak };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// ── Indicadores estratégicos (OKRs + Eisenhower + SWOT) → página Estratégia ──
// Payload único por conta. Cada fonte é best-effort: se uma falha, as outras
// seguem (o celular mostra o que chegou).
async function buildStrategy(uid: string): Promise<{ user_id: string; payload: Record<string, unknown> }> {
  const payload: Record<string, unknown> = {};

  try {
    const okrs = await listOkrs();
    payload.okrs = okrs.slice(0, 12).map((o) => ({
      objective: o.objective,
      quarter: o.quarter,
      progress: Math.round(okrProgress(o) * 100),
      krs: o.key_results.map((kr) => ({
        description: kr.description,
        current: kr.current,
        target: kr.target,
        unit: kr.unit,
      })),
    }));
  } catch {
    payload.okrs = [];
  }

  try {
    // Mesma classificação da matriz do desktop (quadrante salvo ou derivado de
    // prioridade + vencimento) — TaskEisenhowerView.quadrantOf.
    const today = todayISO();
    const tasks = await getDb().select<{ title: string; priority: string | null; due_date: string | null; eisenhower_quadrant: string | null }[]>(
      `SELECT title, priority, due_date, eisenhower_quadrant FROM tasks
        WHERE status NOT IN ('Concluída','Cancelada')`,
      []
    );
    const counts: Record<string, number> = { do: 0, schedule: 0, delegate: 0, eliminate: 0 };
    const doList: { title: string; due_date: string | null }[] = [];
    const scheduleList: { title: string; due_date: string | null }[] = [];
    for (const t of tasks) {
      let q = t.eisenhower_quadrant ?? "";
      if (!(q in counts)) {
        const important = t.priority === "Alta" || t.priority === "Urgente";
        const urgent = !!t.due_date && t.due_date <= today;
        q = urgent && important ? "do" : !urgent && important ? "schedule" : urgent ? "delegate" : "eliminate";
      }
      counts[q]++;
      if (q === "do") doList.push({ title: t.title, due_date: t.due_date });
      else if (q === "schedule") scheduleList.push({ title: t.title, due_date: t.due_date });
    }
    payload.eisenhower = {
      counts,
      // Destaques: o que fazer AGORA primeiro; completa com "agendar".
      top: [...doList.map((t) => ({ ...t, quadrant: "do" })), ...scheduleList.map((t) => ({ ...t, quadrant: "schedule" }))].slice(0, 6),
    };
  } catch {
    /* sem tarefas — celular mostra só OKRs/SWOT */
  }

  try {
    payload.swot = await loadSwot();
  } catch {
    /* sem SWOT ainda */
  }

  return { user_id: uid, payload };
}

// ── Carreira em números (Wrapped) → página Carreira no celular ───────────────
// Mesmos agregados da página do desktop (loadWrapped), em dois cortes: vida
// inteira e ano corrente.
async function buildCareerStats(uid: string): Promise<{ user_id: string; payload: Record<string, unknown> }> {
  const year = String(new Date().getFullYear());
  const payload: Record<string, unknown> = { year_label: year };
  try {
    payload.all_time = await loadWrapped({ prefix: "", label: "Todos os anos", slug: "todos", year: "all" });
  } catch {
    /* banco sem os módulos — celular mostra vazio */
  }
  try {
    payload.year = await loadWrapped({ prefix: year, label: year, slug: year, year: Number(year) });
  } catch {
    /* idem */
  }
  return { user_id: uid, payload };
}

// ── PUSH ────────────────────────────────────────────────────────────────────
export async function pushMirror(): Promise<void> {
  const user = await currentUser();
  if (!user) throw new Error("Não autenticado no Supabase.");
  const uid = user.id;

  const [agenda, finance, cooling, focus, catalog, tasks, priorities, alerts, provocations, strategy, career] = await Promise.all([
    buildAgenda(uid),
    buildFinance(uid),
    buildCooling(uid),
    buildFocus(uid),
    buildCatalog(uid),
    buildTasks(uid),
    buildPriorities(uid),
    buildAlerts(uid),
    buildProvocations(uid),
    buildStrategy(uid),
    buildCareerStats(uid),
  ]);

  // agenda e contato do dia: snapshot (apaga as próprias linhas e reinsere o set atual).
  await supabase.from("agenda_mirror").delete().eq("user_id", uid);
  if (agenda.length) {
    const { error } = await supabase.from("agenda_mirror").insert(agenda);
    if (error) throw error;
  }
  await supabase.from("contact_today").delete().eq("user_id", uid);
  if (cooling.length) {
    const { error } = await supabase.from("contact_today").insert(cooling);
    if (error) throw error;
  }
  // resumo e foco: 1 linha por período → upsert.
  {
    const { error } = await supabase.from("finance_summary").upsert(finance, { onConflict: "user_id,month" });
    if (error) throw error;
  }
  {
    const { error } = await supabase.from("focus_metrics").upsert(focus, { onConflict: "user_id,week" });
    if (error) throw error;
  }
  // catálogo de consulta: snapshot (apaga as próprias linhas e reinsere em lotes).
  await supabase.from("catalog_mirror").delete().eq("user_id", uid);
  for (const part of chunk(catalog, 500)) {
    const { error } = await supabase.from("catalog_mirror").insert(part);
    if (error) throw error;
  }
  // tarefas pendentes (Gestão no foco): snapshot.
  await supabase.from("tasks_mirror").delete().eq("user_id", uid);
  if (tasks.length) {
    const { error } = await supabase.from("tasks_mirror").insert(tasks);
    if (error) throw error;
  }
  // Top 3 do dia/semana (produtividade): snapshot.
  await supabase.from("priorities_mirror").delete().eq("user_id", uid);
  if (priorities.length) {
    const { error } = await supabase.from("priorities_mirror").insert(priorities);
    if (error) throw error;
  }
  // alertas (sininho = MESMOS do PC): snapshot.
  await supabase.from("alerts_mirror").delete().eq("user_id", uid);
  if (alerts.length) {
    const { error } = await supabase.from("alerts_mirror").insert(alerts);
    if (error) throw error;
  }
  // provocações (insights iguais aos do PC): snapshot.
  await supabase.from("provocations_mirror").delete().eq("user_id", uid);
  if (provocations.length) {
    for (const part of chunk(provocations, 500)) {
      const { error } = await supabase.from("provocations_mirror").insert(part);
      if (error) throw error;
    }
  }
  // indicadores estratégicos + carreira em números: 1 linha por conta → upsert.
  {
    const { error } = await supabase.from("strategy_mirror").upsert(strategy, { onConflict: "user_id" });
    if (error) throw error;
  }
  {
    const { error } = await supabase.from("career_stats").upsert(career, { onConflict: "user_id" });
    if (error) throw error;
  }
  // aparência: tema/acento do documento → 1 linha por conta.
  const prefs = await buildPreferences(uid);
  {
    const { error } = await supabase.from("user_preferences").upsert(prefs, { onConflict: "user_id" });
    if (error) throw error;
  }
}

// Alertas: exatamente os mesmos que o sininho do PC mostra (computeAlerts +
// regras próprias). Snapshot por usuário. Se algo falhar, devolve vazio (o
// celular simplesmente não mostra alarme em vez de quebrar o push inteiro).
async function buildAlerts(uid: string): Promise<
  { user_id: string; key: string; label: string; route: string | null; critical: boolean; icon: string }[]
> {
  try {
    const [stats, extra, custom, cooling, partyFin] = await Promise.all([
      loadWeekStats(),
      loadExtraStats(),
      evaluateCustomRules().catch(() => [] as AlertItem[]),
      loadCoolingAlerts().catch(() => [] as AlertItem[]),
      loadPartyFinanceAlerts().catch(() => [] as AlertItem[]),
    ]);
    // MESMA lista do sininho do PC: financeiro/festas + esfriando + núcleo + custom.
    // Antes o celular pulava o "esfriando" e o financeiro/festas — agora bate.
    const all = [
      ...partyFin,
      ...cooling,
      ...computeAlerts(stats, extra, getDisabledRuleIds(), getHiddenModules()),
      ...custom,
    ];
    // Respeita as dispensas do PC: o que foi dispensado (X "até mudar") ou adiado
    // (snooze) no desktop também some do sininho do celular.
    const items = await filterDismissed(await filterSnoozed(all));
    const seen = new Set<string>();
    const out: { user_id: string; key: string; label: string; route: string | null; critical: boolean; icon: string }[] = [];
    for (const a of items) {
      if (seen.has(a.key)) continue;
      seen.add(a.key);
      out.push({ user_id: uid, key: a.key, label: a.label, route: a.to ?? null, critical: !!a.critical, icon: a.icon });
    }
    return out;
  } catch {
    return [];
  }
}

// Provocações: as MESMAS do PC (perenes + derivadas dos dados). Sem filtrar as
// ocultas/excluídas (isso é preferência de máquina, localStorage do desktop).
async function buildProvocations(uid: string): Promise<{ user_id: string; key: string; text: string }[]> {
  const out: { user_id: string; key: string; text: string }[] = [];
  const seen = new Set<string>();
  const add = (key: string, text: string) => {
    if (seen.has(key)) return; // PK é (user_id, key) — chaves repetidas quebram o insert
    seen.add(key);
    out.push({ user_id: uid, key, text });
  };
  EVERGREEN.forEach((t, i) => add(`eg:${i}`, t));
  try {
    const raw = await generateRaw();
    for (const r of raw) add(r.key, r.text);
  } catch {
    /* dados insuficientes — fica só com as perenes */
  }
  return out;
}

// ── Capturas do celular: REVISÃO no desktop (fundir / descartar) ─────────────
// O celular insere em capture_inbox; o desktop NÃO aplica sozinho — mostra um
// aviso pra FUNDIR tudo (ingerir no banco local) ou DESCARTAR. O descartado fica
// recuperável no Backup. pending = consumed_at NULL AND discarded_at NULL.
export type PendingCapture = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  created_at: string;
};

/** Store React: capturas aguardando revisão (alimenta o diálogo global). */
export const useMobileChanges = create<{
  pending: PendingCapture[];
  setPending: (c: PendingCapture[]) => void;
  refresh: () => Promise<void>;
}>((set) => ({
  pending: [],
  setPending: (pending) => set({ pending }),
  refresh: async () => {
    try {
      // Tudo aplica sozinho no sync (ver autoApplyCaptures). O que SOBRA aqui,
      // portanto, é só o que FALHOU ao ser aplicado — `ingestCaptures` pula a
      // captura com erro e a deixa pendente. A lista deixou de ser "aguardando
      // sua revisão" e passou a ser "não consegui aplicar", que é quando o
      // diálogo de fundir/descartar ainda tem razão de aparecer.
      set({ pending: await fetchPendingCaptures() });
    } catch {
      /* sem login / offline → ignora */
    }
  },
}));

export async function fetchPendingCaptures(): Promise<PendingCapture[]> {
  const { data, error } = await supabase
    .from("capture_inbox")
    .select("id, kind, payload, created_at")
    .is("consumed_at", null)
    .is("discarded_at", null)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as PendingCapture[];
}

export async function listDiscardedCaptures(): Promise<PendingCapture[]> {
  const { data, error } = await supabase
    .from("capture_inbox")
    .select("id, kind, payload, created_at")
    .is("consumed_at", null)
    .not("discarded_at", "is", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as PendingCapture[];
}

/** Funde: ingere no banco local as capturas dadas e marca como consumidas. */
export type IngestOpts = { createGigForOrphanStage?: boolean };

/** É um debrief de palco do celular que chegou SEM GIG vinculada? (kind=session,
 *  atividade "Tempo de palco", com avaliação preenchida, e sem gig_id/contexto).
 *  Nesse caso o PC pergunta na revisão se quer criar uma GIG já Concluída. */
export function isOrphanStageDebrief(c: { kind: string; payload: Record<string, unknown> }): boolean {
  if (c.kind !== "session") return false;
  const p = c.payload ?? {};
  if (p.activity_type !== "Tempo de palco") return false;
  const hasRating = ["rating_repertoire", "rating_technique", "rating_charisma", "rating_floor"].some(
    (k) => typeof p[k] === "number"
  );
  if (!hasRating) return false;
  const linked = p.context_type === "gig" && typeof p.gig_id === "number";
  return !linked;
}

export async function ingestCaptures(ids: string[], opts?: IngestOpts): Promise<number> {
  if (!ids.length) return 0;
  const { data, error } = await supabase
    .from("capture_inbox")
    .select("id, kind, payload")
    .in("id", ids);
  if (error) throw error;
  const caps = (data ?? []) as { id: string; kind: string; payload: Record<string, unknown> }[];
  const db = getDb();
  const done: string[] = [];
  for (const c of caps) {
    try {
      await ingest(db, c.kind, c.payload, opts);
      done.push(c.id);
    } catch (e) {
      console.error("Falha ao ingerir captura", c.id, e);
    }
  }
  if (done.length) {
    const { error: upErr } = await supabase
      .from("capture_inbox")
      .update({ consumed_at: new Date().toISOString(), discarded_at: null })
      .in("id", done);
    if (upErr) throw upErr;
    // Aplicou capturas do celular no banco local → mudou o documento.
    emitDataChanged();
  }
  return done.length;
}

/** Descarta (recuperável): marca discarded_at, sem aplicar nada no banco local. */
export async function discardCaptures(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase
    .from("capture_inbox")
    .update({ discarded_at: new Date().toISOString() })
    .in("id", ids);
  if (error) throw error;
}

/** Recuperar (do Backup) = aplicar de fato o que tinha sido descartado. */
export async function recoverCaptures(ids: string[]): Promise<number> {
  return ingestCaptures(ids);
}

/** Exclui de vez (hard delete) as capturas descartadas — sem recuperação. */
export async function deleteCaptures(ids: string[]): Promise<void> {
  if (!ids.length) return;
  // §5 — antes de apagar de vez, limpa do relay os objetos de mídia órfãos
  // (gig_media descartada que nunca foi fundida). Best-effort.
  try {
    const { data } = await supabase
      .from("capture_inbox")
      .select("kind, payload")
      .in("id", ids);
    const paths = ((data ?? []) as { kind: string; payload: Record<string, unknown> | null }[])
      .filter((r) => r.kind === "gig_media")
      .map((r) => r.payload?.storage_path)
      .filter((p): p is string => typeof p === "string");
    await relayRemove(paths);
  } catch {
    /* best-effort: objeto órfão não trava a exclusão */
  }
  const { error } = await supabase.from("capture_inbox").delete().in("id", ids);
  if (error) throw error;
}

/**
 * §1 — marca um fã como presente na GIG no `gigs.fans_present` (JSON de ids), que
 * é a fonte que pré-preenche o picker de "Fãs presentes" no debrief do desktop.
 * Idempotente. O sinal de scoring vem à parte do gig_fans (addGigFan).
 */
async function addFanPresent(db: Db, gigId: number, fanId: number): Promise<void> {
  const rows = await db.select<{ fans_present: string | null }[]>(
    `SELECT fans_present FROM gigs WHERE id = $1`,
    [gigId]
  );
  let ids: number[] = [];
  try {
    const raw = rows[0]?.fans_present;
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (Array.isArray(parsed)) ids = parsed.filter((x): x is number => typeof x === "number");
  } catch {
    ids = [];
  }
  if (!ids.includes(fanId)) {
    ids.push(fanId);
    await db.execute(
      `UPDATE gigs SET fans_present = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [JSON.stringify(ids), gigId]
    );
  }
}

async function ingest(db: Db, kind: string, p: Record<string, unknown>, opts?: IngestOpts): Promise<void> {
  const s = (k: string): string | null => (typeof p[k] === "string" ? (p[k] as string) : null);
  const n = (k: string): number | null => (typeof p[k] === "number" ? (p[k] as number) : null);

  if (kind === "session") {
    const now = new Date().toISOString();
    // focus_session_id (UUID do celular) liga esta sessão aos marcadores ao vivo
    // (performance_weak_points/moments). Pode chegar antes OU depois deles — o
    // vínculo é por esse id, não pela ordem de ingestão.
    // Sessão de PALCO: o celular manda context_type='gig' + gig_id, e as avaliações
    // do set (repertório/técnica/carisma) em vez de energia/foco → vínculo + debrief.
    const gigId = n("gig_id");
    const ctxType = s("context_type");   // "gig" | "track" | "party" | "meeting" | null
    const ctxId = n("context_id");       // id do vínculo (não-palco)
    let stageGig = ctxType === "gig" ? gigId : null;
    const activity = s("activity_type") ?? "Outro";
    const isStage = activity === "Tempo de palco";
    const rep = n("rating_repertoire"), tec = n("rating_technique"), car = n("rating_charisma");
    const flr = n("rating_floor");       // Pista (eixo obrigatório do debrief no PC)
    const spc = n("is_special");         // ⭐ selo (0/1); sync só faz upgrade, nunca downgrade
    const hasRating = rep != null || tec != null || car != null || flr != null;

    // Debrief de palco que chegou SEM GIG: se o usuário pediu na revisão, cria uma
    // GIG já Concluída com as avaliações preenchidas e linka a sessão + marcadores.
    // O nome da venue é um marcador ("Palco DD/MM") para o usuário renomear depois.
    if (stageGig == null && isStage && hasRating && opts?.createGigForOrphanStage) {
      const date = (s("started_at") ?? now).slice(0, 10); // yyyy-mm-dd
      const [, mm, dd] = date.split("-");
      const venuePlaceholder = dd && mm ? `Palco ${dd}/${mm}` : "Palco";
      const res = await db.execute(
        `INSERT INTO gigs (date, venue_name, status, rating_repertoire, rating_technique, rating_charisma, rating_floor, is_special, debrief_completed_at, debrief_pending)
         VALUES ($1, $2, 'Concluída', $3, $4, $5, $6, $7, $8, 0)`,
        [date, venuePlaceholder, rep, tec, car, flr, spc === 1 ? 1 : 0, now]
      );
      stageGig = Number(res.lastInsertId);
    }

    // Contexto final: palco (GIG, incl. órfã resolvida) OU track/party/meeting.
    const linkType = stageGig != null ? "gig" : ctxType && ctxId != null ? ctxType : null;
    const linkId = stageGig != null ? stageGig : ctxType && ctxId != null ? ctxId : null;
    await db.execute(
      `INSERT INTO work_sessions (started_at, ended_at, activity_type, energy_level, focus_level, notes, planned_minutes, focus_session_id, context_type, context_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [s("started_at") ?? now, s("ended_at") ?? now, activity, n("energy_level"), n("focus_level"), s("notes"), n("planned_minutes"), s("focus_session_id"), linkType, linkId]
    );
    // Avaliações do set vão pro debrief da GIG (COALESCE não apaga nota já preenchida).
    if (stageGig != null) {
      if (hasRating) {
        await db.execute(
          `UPDATE gigs SET rating_repertoire = COALESCE($1, rating_repertoire),
                           rating_technique  = COALESCE($2, rating_technique),
                           rating_charisma   = COALESCE($3, rating_charisma),
                           rating_floor      = COALESCE($4, rating_floor),
                           is_special        = CASE WHEN $5 = 1 THEN 1 ELSE is_special END
             WHERE id = $6`,
          [rep, tec, car, flr, spc, stageGig]
        );
      }
      // Marcadores ao vivo (erro→pontos fracos / momento→pontos fortes) que já
      // chegaram sem GIG herdam a GIG agora resolvida — por focus_session_id.
      const fsid = s("focus_session_id");
      if (fsid) {
        await db.execute(
          `UPDATE performance_weak_points SET gig_id = $1 WHERE focus_session_id = $2 AND gig_id IS NULL`,
          [stageGig, fsid]
        );
        await db.execute(
          `UPDATE performance_moments SET gig_id = $1 WHERE focus_session_id = $2 AND gig_id IS NULL`,
          [stageGig, fsid]
        );
      }
    }

    // Trabalhar no Foco "alimenta" a criação vinculada (reseta o esfriamento).
    if (linkType === "track" && linkId != null)
      await db.execute(`UPDATE tracks SET updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [linkId]);
    else if (linkType === "party" && linkId != null)
      await db.execute(`UPDATE parties SET updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [linkId]);

    // Comunicação: com reunião → encaminhamentos na ata; sem reunião → vira ideia.
    if (activity === "Comunicação") {
      const cnotes = (s("notes") ?? "").trim();
      if (linkType === "meeting" && linkId != null) {
        if (cnotes)
          await db.execute(
            `UPDATE meetings SET outcomes = TRIM(COALESCE(outcomes || char(10), '') || $1), updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
            [cnotes, linkId]
          );
      } else if (cnotes) {
        const { createIdea } = await import("@/modules/ideas/api");
        await createIdea({
          title: cnotes.length > 80 ? cnotes.slice(0, 77) + "…" : cnotes,
          body: cnotes, category: null, tags: [], heat: 1, maturation: "Embrião",
          converted_to: null, converted_id: null, source: "modo_foco", source_ref_id: null,
        });
      }
    }
  } else if (kind === "highlight" || kind === "note") {
    await db.execute(
      `INSERT INTO highlights (title, date, body) VALUES ($1, $2, $3)`,
      [s("title") ?? (kind === "note" ? "Nota" : "Destaque"), s("date") ?? todayISO(), s("body") ?? s("text")]
    );
  } else if (kind === "task") {
    await db.execute(
      `INSERT INTO tasks (title, description, category, priority, status, due_date)
       VALUES ($1, $2, $3, $4, 'A fazer', $5)`,
      [s("title") ?? "Tarefa", s("description"), s("category"), s("priority") ?? "Média", s("due_date")]
    );
  } else if (kind === "contact") {
    // Nova pessoa criada no celular (aditivo).
    const { createContact } = await import("@/modules/crm/api");
    await createContact({
      name: s("name") ?? "Sem nome",
      types: [],
      relationship_types: [],
      relationship_data: {},
      phone: s("phone"),
      email: s("email"),
      instagram: s("instagram"),
      city: s("city"),
      tags: [],
      notes: s("notes"),
      rating: null,
      photo_path: null,
      follower_count: null,
      venue_id: null,
      company: s("company"),
      birthday: null,
    });
  } else if (kind === "gig") {
    // Nova GIG criada no celular (aditivo). createGig monta o INSERT só com as
    // colunas passadas; o resto usa os defaults da tabela.
    const { createGig } = await import("@/modules/gigs/api");
    await createGig({
      date: s("date") ?? todayISO(),
      venue_name: s("venue_name") ?? "GIG",
      venue_city: s("city"),
      cache_amount: n("cache_amount"),
      general_notes: s("notes"),
      status: "Proposta",
    } as unknown as Parameters<typeof createGig>[0]);
  } else if (kind === "append_note") {
    // "Anotar em" um item do catálogo (pessoa/GIG/música/venue): só ACRESCENTA.
    const targetKind = s("target_kind");
    const targetId = s("target_id");
    const text = s("text");
    const map: Record<string, { table: string; col: string }> = {
      contact: { table: "contacts", col: "notes" },
      gig: { table: "gigs", col: "general_notes" },
      track: { table: "tracks", col: "stage_notes" },
      venue: { table: "venues", col: "notes" },
    };
    const tc = targetKind ? map[targetKind] : undefined;
    if (tc && targetId && text) {
      const stamped = `[celular ${todayISO()}] ${text}`;
      await db.execute(
        `UPDATE ${tc.table}
            SET ${tc.col} = TRIM(COALESCE(${tc.col} || char(10), '') || $1)
          WHERE id = $2`,
        [stamped, Number(targetId)]
      );
    }
  } else if (kind === "idea") {
    // Ideia solta do brainstorm no celular (aditivo) — entra como Embrião/fria.
    const { createIdea } = await import("@/modules/ideas/api");
    await createIdea({
      title: s("title") ?? "Ideia",
      body: s("body"),
      category: null,
      tags: [],
      heat: 1,
      maturation: "Embrião",
      converted_to: null,
      converted_id: null,
    });
  } else if (kind === "task_done") {
    // Tarefa tickada no celular → conclui de fato no banco local, com os efeitos
    // colaterais reais (sync de derivadas, tombstone do Todoist, etc.).
    const taskId = n("task_id");
    if (taskId) {
      const { updateTask } = await import("@/modules/tasks/api");
      await updateTask({ id: taskId, status: "Concluída" });
    }
  } else if (kind === "subtask_done") {
    // Item de checklist marcado/desmarcado no celular (Modo Foco → Gestão).
    const subId = n("subtask_id");
    if (subId) {
      const { toggleSubtask } = await import("@/modules/tasks/api");
      await toggleSubtask(subId, n("done") !== 0);
    }
  } else if (kind === "identity") {
    // Edição de identidade no celular (hoje: nome artístico). Atualiza o registro
    // local; o isótipo e o resto seguem editáveis só no PC.
    const name = s("artist_name");
    if (name != null) {
      await db.execute(
        `INSERT OR IGNORE INTO artist_identity (id, socials, palette) VALUES (1, '[]', '[]')`
      );
      await db.execute(
        `UPDATE artist_identity SET artist_name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
        [name.trim()]
      );
    }
  } else if (kind === "weak_point") {
    // Ponto fraco marcado AO VIVO no Modo Foco do celular (Técnico/Repertório/
    // Postura/Outra). A descrição fica vazia — preenchida depois no PC. Ligado à
    // sessão por focus_session_id. gig_id pode vir null (palco sem GIG): nesse
    // caso herda da sessão já ingerida (incl. a GIG órfã criada na revisão).
    const gid = n("gig_id") ?? (await resolveSessionGig(db, s("focus_session_id")));
    await db.execute(
      `INSERT INTO performance_weak_points (focus_session_id, gig_id, tipo, at_ms, at, descricao)
       VALUES ($1, $2, $3, $4, $5, NULL)`,
      [s("focus_session_id"), gid, s("tipo"), n("at_ms"), s("at")]
    );
  } else if (kind === "moment") {
    // Momento marcante marcado ao vivo (o "agora!" da apresentação) — agora com
    // subtipo (técnico/repertório/postura/conexão), espelhando o ponto fraco.
    const gid = n("gig_id") ?? (await resolveSessionGig(db, s("focus_session_id")));
    await db.execute(
      `INSERT INTO performance_moments (focus_session_id, gig_id, tipo, at_ms, at, descricao)
       VALUES ($1, $2, $3, $4, $5, NULL)`,
      [s("focus_session_id"), gid, s("tipo"), n("at_ms"), s("at")]
    );
  } else if (kind === "focus_idea") {
    // 💡 marcada ao vivo. Numa sessão de PALCO (com GIG), o usuário quer a sacada
    // no campo Insights do debrief da GIG — não como ideia solta. Fora do palco
    // (sem GIG), vira ideia Embrião/fria pra descrever/desenvolver depois no PC.
    const note = s("note")?.trim() || null;
    const gigId = n("gig_id");
    if (gigId != null) {
      const at = n("at_ms");
      const stamp = at != null
        ? `${Math.floor(at / 60000)}:${String(Math.floor((at % 60000) / 1000)).padStart(2, "0")}`
        : null;
      const line = note
        ? (stamp ? `[${stamp}] ${note}` : note)
        : (stamp ? `Ideia marcada ao vivo (${stamp})` : "Ideia marcada ao vivo");
      await db.execute(
        `UPDATE gigs SET debrief_learnings = TRIM(COALESCE(debrief_learnings || char(10), '') || $1) WHERE id = $2`,
        [line, gigId]
      );
    } else {
      const { createIdea } = await import("@/modules/ideas/api");
      await createIdea({
        title: note ? (note.length > 80 ? note.slice(0, 77) + "…" : note) : "Ideia capturada no Modo Foco",
        body: note,
        category: null,
        tags: [],
        heat: 1,
        maturation: "Embrião",
        converted_to: null,
        converted_id: null,
        source: "modo_foco",
        source_ref_id: null,
      });
    }
  } else if (kind === "prep_check") {
    // Item do checklist de Preparação (aba Preparação) marcado/desmarcado no
    // celular → atualiza o JSON em gigs.prep_state (mesma estrutura do PC).
    const gigId = n("gig_id");
    const itemId = s("item_id");
    if (gigId != null && itemId) {
      const done = n("done") !== 0; // ausente = marcar
      const rows = await db.select<{ prep_state: string | null }[]>(
        `SELECT prep_state FROM gigs WHERE id = $1`,
        [gigId]
      );
      const state = parsePrepState(rows[0]?.prep_state ?? null);
      if (done) state[itemId] = 1;
      else delete state[itemId];
      await db.execute(`UPDATE gigs SET prep_state = $1 WHERE id = $2`, [JSON.stringify(state), gigId]);
    }
  } else if (kind === "prep_note") {
    // Insight de preparação (a lâmpada no Modo Foco → Preparação) vai pras
    // Observações da aba Preparação da GIG (só acrescenta).
    const gigId = n("gig_id");
    const note = s("note")?.trim();
    if (gigId != null && note) {
      const stamped = `[celular ${todayISO()}] ${note}`;
      await db.execute(
        `UPDATE gigs SET prep_notes = TRIM(COALESCE(prep_notes || char(10), '') || $1) WHERE id = $2`,
        [stamped, gigId]
      );
    }
  } else if (kind === "energy_log") {
    // §3 EMA — energia avulsa (1–5) marcada no celular no momento. Vai pra
    // energy_logs e entra no heatmap dia×hora do Modo Foco junto das sessões.
    const lvl = n("level");
    if (lvl != null) {
      await db.execute(
        `INSERT INTO energy_logs (logged_at, energy_level) VALUES ($1, $2)`,
        [s("at") ?? new Date().toISOString(), Math.max(1, Math.min(5, Math.round(lvl)))]
      );
    }
  } else if (kind === "contact_update") {
    // §7.1 — completa o telefone (que faltava pro WhatsApp) de um contato JÁ
    // existente. Só preenche se estiver vazio: nunca sobrescreve o que o PC tem
    // (fonte única preservada). source_id é o id do contato (String no espelho).
    const id = Number(s("source_id"));
    const phone = s("phone")?.trim();
    if (Number.isFinite(id) && phone) {
      await db.execute(
        `UPDATE contacts SET phone = $1 WHERE id = $2 AND (phone IS NULL OR TRIM(phone) = '')`,
        [phone, id]
      );
    }
  } else if (kind === "outreach_done") {
    // §4 — "feito" na cadência da semana: registra a interação no CRM (que já
    // atualiza last_interaction_at). Se houver KR com métrica "expansion_touches",
    // ele reconta sozinho no próximo carregamento dos OKRs.
    const pid = n("person_id");
    if (pid != null) {
      const { addInteraction } = await import("@/modules/crm/api");
      await addInteraction(pid, todayISO(), s("note")?.trim() || "Contato da semana (celular)");
    }
  } else if (kind === "payment_received") {
    // §2 — cachê confirmado como recebido no celular. updateGig já cascateia
    // pro financeiro (move o lançamento p/ Recebido) e cancela a cobrança.
    const gigId = n("gig_id");
    if (gigId != null) {
      const { updateGig } = await import("@/modules/gigs/api");
      await updateGig({ id: gigId, payment_status: "Pago integralmente", cache_paid_pct: 100 });
    }
  } else if (kind === "class_log") {
    // §2 — aula dada (e paga?) marcada no celular. updateClass já registra no
    // financeiro; paid=0 (dada, não paga) deixa o lançamento como Previsto.
    const classId = n("class_id");
    const dada = p["dada"] === true;
    const paga = p["paga"] === true;
    if (classId != null && dada) {
      const { updateClass } = await import("@/modules/classes/api");
      await updateClass({ id: classId, status: "Realizada", paid: paga ? 1 : 0 });
    }
  } else if (kind === "gig_checkin") {
    // §1 — chegada marcada na porta. vip: marca arrived_at do membro da lista (e,
    // se for fã, conta presença no scoring); fan: marca o fã presente na GIG.
    const gigId = n("gig_id");
    const refId = n("ref_id");
    const ck = s("kind");
    if (gigId != null && refId != null) {
      const { addGigFan, recomputeFanLevel } = await import("@/modules/fans/api");
      if (ck === "vip") {
        const mem = await db.select<{ fan_id: number | null }[]>(
          `SELECT fan_id FROM fan_list_members WHERE id = $1`,
          [refId]
        );
        await db.execute(
          `UPDATE fan_list_members SET arrived_at = $1 WHERE id = $2 AND arrived_at IS NULL`,
          [new Date().toISOString(), refId]
        );
        const fid = mem[0]?.fan_id ?? null;
        if (fid != null) {
          await addGigFan(gigId, fid);
          await addFanPresent(db, gigId, fid);
          await recomputeFanLevel(fid).catch(() => {});
        }
      } else {
        await addGigFan(gigId, refId); // ref_id = fan_id
        await addFanPresent(db, gigId, refId);
        await recomputeFanLevel(refId).catch(() => {});
      }
    }
  } else if (kind === "fan_quick_add") {
    // §1 — fã novo cadastrado na porta, já nasce presente na GIG de hoje.
    const gigId = n("gig_id");
    const nome = s("nome")?.trim();
    if (gigId != null && nome) {
      const { createFan, addGigFan, recomputeFanLevel } = await import("@/modules/fans/api");
      const fid = await createFan({
        name: nome,
        level: "Possível fã",
        is_ambassador: 0,
        instagram: s("instagram"),
        email: null,
        phone: null,
        city: null,
        tags: [],
        notes: null,
        photo_path: null,
        contact_id: null,
        indicated_by_fan_id: null,
        origem: "GIG (check-in)",
      });
      await addGigFan(gigId, fid);
      await addFanPresent(db, gigId, fid);
      await recomputeFanLevel(fid).catch(() => {});
    }
  } else if (kind === "gig_media") {
    // §5 — foto/clipe capturado na GIG. O binário viajou pelo relay (Storage):
    // o PC baixa, grava em uploads/ e insere a matéria-prima no Conteúdo; depois
    // apaga o objeto do relay (transporte efêmero). Se o download falhar
    // (offline / objeto sumiu), lança — a captura fica pendente e tenta de novo
    // numa próxima revisão (a ingestão é disparada pela pessoa, sem loop).
    const path = s("storage_path");
    if (!path) throw new Error("gig_media sem storage_path");
    const bytes = await relayDownload(path);
    if (!bytes) throw new Error("gig_media: falha ao baixar do relay");
    const mediaKind = s("media_kind") === "clip" ? "clip" : "photo";
    const ext = s("ext") || (mediaKind === "clip" ? "mp4" : "jpg");
    const { saveBytesToUploads } = await import("./uploads");
    const dest = await saveBytesToUploads(bytes, "content/gig-media", ext);
    const { createRawMedia } = await import("@/modules/content/api");
    await createRawMedia({
      gig_id: n("gig_id"),
      media_kind: mediaKind,
      file_path: dest,
      mime: s("mime"),
      caption: s("caption"),
      captured_at: s("captured_at"),
      origin: "mobile",
    });
    await relayRemove([path]);
  } else if (kind === "cooling_ack") {
    // "Deixar esfriar" feito no celular → aplica o MESMO ack do desktop
    // (app_settings["cooling.acked"]): o item some do Esfriando e do sininho nos
    // dois lados. Aceita `ref` único (ex.: "contact:12") ou lista `refs`.
    const ref = s("ref");
    const refs = Array.isArray(p.refs)
      ? (p.refs as unknown[]).filter((r): r is string => typeof r === "string")
      : [];
    const all = ref ? [ref, ...refs] : refs;
    if (all.length) await ackCooling(all);
  } else {
    throw new Error("Tipo de captura desconhecido: " + kind);
  }
}

/** Resolve o gig_id de uma sessão de palco já ingerida, pelo focus_session_id —
 *  para marcadores que chegaram sem GIG herdarem a GIG (inclusive a órfã criada
 *  na revisão). Retorna null se a sessão ainda não foi ingerida ou não tem GIG. */
async function resolveSessionGig(db: Db, fsid: string | null): Promise<number | null> {
  if (!fsid) return null;
  const rows = await db.select<{ context_id: number }[]>(
    `SELECT context_id FROM work_sessions
       WHERE focus_session_id = $1 AND context_type = 'gig' AND context_id IS NOT NULL
       ORDER BY id DESC LIMIT 1`,
    [fsid]
  );
  return rows.length ? Number(rows[0].context_id) : null;
}

// ── Orquestração ────────────────────────────────────────────────────────────
// Sobe o espelho e atualiza a contagem de capturas aguardando revisão — NÃO
// aplica nada sozinho: quem decide fundir/descartar é o usuário pelo diálogo.
/**
 * Tudo que vem do celular entra SOZINHO, sem passar pela revisão
 * fundir/descartar. Antes só o "deixar esfriar" fazia isso.
 *
 * Decisão do dono, e o raciocínio dele: capturar e a coisa não existir até
 * sentar no PC e aprovar uma a uma fazia a captura parecer um buraco — e o
 * pior caso de entrar sozinho é excluir depois. O custo do atrito é diário; o
 * da duplicata é ocasional e barato.
 *
 * O que isso aceita de verdade: pessoa e GIG são inseridas SEM casar com o que
 * já existe (`createContact`/`createGig` só fazem INSERT), então capturar
 * alguém que já está no CRM cria um segundo registro. É o preço escolhido.
 *
 * `createGigForOrphanStage: true` não é detalhe. Quando você avalia um tempo de
 * palco no celular sem vincular a uma GIG, as notas (repertório, técnica,
 * carisma, pista) só têm onde morar se a GIG existir — não há coluna pra elas em
 * `work_sessions`. Sem criar a GIG, elas seriam JOGADAS FORA em silêncio. Então
 * o padrão preserva o dado: uma GIG "Palco dd/mm" dá pra renomear ou excluir,
 * uma avaliação perdida não volta.
 *
 * Roda ANTES do pushMirror pra o espelho já sair sem os itens aplicados — some
 * dos dois lados no mesmo sync.
 */
let applyingCaptures = false;

async function autoApplyCaptures(): Promise<void> {
  // Sem esta trava, capturar várias coisas seguidas no celular dispara vários
  // eventos de Realtime e cada um ingeriria a MESMA lista antes de o primeiro
  // marcar as capturas como consumidas — criando duplicata de tudo. O tick de
  // 3 min sozinho não corria esse risco; com o Realtime aplicando, corre.
  if (applyingCaptures) return;
  applyingCaptures = true;
  try {
    const ids = (await fetchPendingCaptures()).map((c) => c.id);
    if (!ids.length) return;
    const n = await ingestCaptures(ids, { createGigForOrphanStage: true });
    // Entrar em silêncio tiraria justamente a chance de "excluir depois": é
    // preciso saber que entrou pra poder conferir.
    if (n > 0) toast.success(`${n} novidade(s) do celular adicionada(s)`);
  } catch {
    /* offline / sem login — tenta no próximo tick */
  } finally {
    applyingCaptures = false;
  }
}

export async function syncNow(): Promise<{ pending: number }> {
  await autoApplyCaptures();
  await pushMirror();
  // Cópia de leitura completa (readSnapshot.ts). Best-effort: uma falha aqui
  // nunca derruba o espelho mobile nem o registro do último sync.
  try {
    await pushReadSnapshot();
  } catch (e) {
    console.warn("Cópia de leitura falhou:", e);
  }
  await setSetting(K.lastSyncAt, new Date().toISOString());
  await useMobileChanges.getState().refresh();
  return { pending: useMobileChanges.getState().pending.length };
}

// ── Auto-sync (enquanto o app está aberto) ──────────────────────────────────
// Sincroniza ao abrir, a cada 3 min, e puxa NA HORA quando o celular insere uma
// captura (Supabase Realtime). Só age se houver sessão logada. Retorna a função
// de parada (para o useEffect limpar ao desmontar).
export function startAutoSync(): () => void {
  let stopped = false;
  let channel: ReturnType<typeof supabase.channel> | null = null;

  // Só assina o Realtime DEPOIS de confirmar a sessão — sem login, o app nem
  // abre conexão com a nuvem (local-first).
  const ensureRealtime = () => {
    if (channel || stopped) return;
    channel = supabase
      .channel("capture-inbox")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "capture_inbox" },
        () => {
          // Aplica NA HORA, não só lista. Antes isto só atualizava a fila, e o
          // diálogo de revisão abria na mesma hora; agora que tudo entra
          // sozinho, listar sem aplicar faria o diálogo piscar com algo que ia
          // entrar segundos depois no tick. Aplicando aqui, capturar no celular
          // aparece no PC em segundos — que é o ganho principal da mudança.
          void (async () => {
            await autoApplyCaptures();
            await useMobileChanges.getState().refresh();
          })();
        }
      )
      .subscribe();
  };

  const tick = async () => {
    if (stopped) return;
    try {
      if (!(await currentUser())) return; // sem login → nem conecta na nuvem
      ensureRealtime();
      await syncNow();
    } catch (e) {
      console.warn("Auto-sync falhou:", e);
    }
  };

  void tick();
  const interval = window.setInterval(() => void tick(), 3 * 60_000);

  return () => {
    stopped = true;
    window.clearInterval(interval);
    if (channel) void supabase.removeChannel(channel);
  };
}
