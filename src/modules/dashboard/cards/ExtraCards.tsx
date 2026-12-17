import { Link } from "react-router-dom";
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Film,
  Flame,
  ImageOff,
  Lightbulb,
  Music,
  PartyPopper,
  Timer,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EMPTY_VALUE, formatDate, todayISO } from "@/lib/format";
import { useImageUrl } from "@/lib/uploads";
import { DEFAULT_NAV } from "@/lib/nav";
import { urgencyLevel } from "@/lib/urgency";
import { gigDisplayName } from "@/modules/gigs/displayName";
import type { DashData } from "../data";
import {
  COUNTDOWN_TARGET_LABEL,
  type CountdownTarget,
  type DashCardConfig,
} from "../layout";

/**
 * Cards que o usuário ADICIONA no Dashboard (os built-in moram na página).
 *
 * Todos recebem o mesmo pacote de dados já carregado pela página: abrir uma
 * consulta por card faria a tela disparar uma dúzia de SELECTs no mesmo
 * instante, e os dados já estão todos na mão.
 */

// ============================================================
// Contagem regressiva
// ============================================================

/** Próximo item futuro de cada tipo, com data e nome. */
function nextOf(data: DashData, target: CountdownTarget): { date: string; label: string } | null {
  const today = todayISO();
  const pick = <T,>(rows: T[], date: (r: T) => string | null, label: (r: T) => string) => {
    const future = rows
      .map((r) => ({ d: (date(r) ?? "").slice(0, 10), label: label(r) }))
      .filter((x) => x.d >= today)
      .sort((a, b) => a.d.localeCompare(b.d));
    return future[0] ? { date: future[0].d, label: future[0].label } : null;
  };
  if (target === "gig")
    return pick(
      data.gigs.filter((g) => g.status !== "Cancelada"),
      (g) => g.date,
      (g) => gigDisplayName(g)
    );
  if (target === "festa")
    return pick(
      data.parties.filter((p) => p.status !== "Cancelada"),
      (p) => p.date,
      (p) => p.title
    );
  if (target === "aula")
    return pick(
      data.classes.filter((c) => c.status === "Agendada"),
      (c) => c.date,
      (c) => c.title || c.subject || "Aula"
    );
  if (target === "conteudo")
    return pick(
      data.content.filter((c) => c.status !== "Publicado"),
      (c) => c.publish_date ?? c.due_date,
      (c) => c.title
    );
  return pick(
    data.tasks.filter((t) => t.status !== "Concluída" && t.status !== "Cancelada"),
    (t) => t.due_date,
    (t) => t.title
  );
}

function daysBetweenToday(iso: string): number {
  const a = new Date(todayISO() + "T12:00:00");
  const b = new Date(iso.slice(0, 10) + "T12:00:00");
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function CountdownCard({ data, config }: { data: DashData; config?: DashCardConfig }) {
  const mode = config?.mode ?? "proximo";
  const target = (config?.target ?? "gig") as CountdownTarget;

  const resolved =
    mode === "data"
      ? config?.date
        ? { date: config.date, label: config.label || "Evento" }
        : null
      : nextOf(data, target);

  const title =
    mode === "data" ? config?.label || "Contagem regressiva" : COUNTDOWN_TARGET_LABEL[target];

  if (!resolved) {
    return (
      <CardShell title={title} icon={Timer}>
        <p className="text-sm text-muted-foreground">
          {mode === "data" ? "Escolha uma data no botão direito → Configurar." : "Nada marcado."}
        </p>
      </CardShell>
    );
  }

  const days = daysBetweenToday(resolved.date);
  const big = days === 0 ? "hoje" : days < 0 ? `${Math.abs(days)}` : `${days}`;
  const unit = days === 0 ? "" : Math.abs(days) === 1 ? "dia" : "dias";

  return (
    <CardShell title={title} icon={Timer}>
      <div className="flex items-baseline gap-2">
        <span
          className={cn(
            "text-4xl font-semibold tabular-nums leading-none",
            days < 0 ? "text-muted-foreground" : days <= 3 ? "text-warn" : "text-primary"
          )}
        >
          {big}
        </span>
        {unit && (
          <span className="text-sm text-muted-foreground">
            {days < 0 ? `${unit} atrás` : unit}
          </span>
        )}
      </div>
      <p className="mt-1 truncate text-sm font-medium" title={resolved.label}>
        {resolved.label}
      </p>
      <p className="text-xs text-muted-foreground">{formatDate(resolved.date, "dd MMM yyyy")}</p>
    </CardShell>
  );
}

// ============================================================
// Link, título, separador, foto
// ============================================================

export function LinkCard({ config }: { config?: DashCardConfig }) {
  const to = config?.to ?? "/";
  // Ícone e rótulo saem do próprio menu: link pra GIGs mostra o ícone de GIGs,
  // sem precisar escolher nada ao adicionar.
  const navItem = DEFAULT_NAV.find((i) => i.to === to);
  const Icon = navItem?.icon ?? CalendarClock;
  const label = config?.label || navItem?.label || to;
  return (
    <Link
      to={to}
      className="flex h-full items-center gap-3 px-3 py-3 transition hover:text-primary"
    >
      <Icon className="h-5 w-5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{to}</span>
      </span>
    </Link>
  );
}

export function TitleCard({ config }: { config?: DashCardConfig }) {
  return (
    <div className="flex h-full items-end px-1 pb-1 pt-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {config?.label || "Título"}
      </h2>
    </div>
  );
}

export function SeparatorCard() {
  return (
    <div className="flex h-full items-center px-1">
      <div className="h-px w-full bg-border" />
    </div>
  );
}

export function PhotoCard({ config }: { config?: DashCardConfig }) {
  const url = useImageUrl(config?.photoPath ?? null);
  if (!url) {
    return (
      <div className="flex h-full min-h-[8rem] flex-col items-center justify-center gap-1 text-muted-foreground">
        <ImageOff className="h-5 w-5" />
        <span className="text-xs">Botão direito → Configurar</span>
      </div>
    );
  }
  return (
    <figure className="h-full">
      <img
        src={url}
        alt={config?.label || "Foto"}
        className="h-full min-h-[8rem] w-full object-cover"
      />
      {config?.label && (
        <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 py-1.5 text-xs text-white">
          {config.label}
        </figcaption>
      )}
    </figure>
  );
}

// ============================================================
// Tarefas e compromissos
// ============================================================

/** Moldura comum: título pequeno + ícone, corpo livre. */
function CardShell({
  title,
  icon: Icon,
  to,
  children,
}: {
  title: string;
  icon: React.ElementType;
  to?: string;
  children: React.ReactNode;
}) {
  const head = (
    <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
      <Icon className="h-3.5 w-3.5" />
      {title}
    </div>
  );
  return (
    <div className="h-full px-3 py-2.5">
      {to ? (
        <Link to={to} className="block transition hover:text-primary">
          {head}
        </Link>
      ) : (
        head
      )}
      {children}
    </div>
  );
}

export function TaskCard({ data, config }: { data: DashData; config?: DashCardConfig }) {
  const task = data.tasks.find((t) => t.id === config?.taskId);
  if (!task) {
    return (
      <CardShell title="Tarefa" icon={CheckSquare}>
        <p className="text-sm text-muted-foreground">
          {config?.taskId ? "Tarefa não encontrada (excluída?)." : "Botão direito → Configurar."}
        </p>
      </CardShell>
    );
  }
  const done = task.status === "Concluída";
  const level = urgencyLevel(task.due_date, "deadline");
  return (
    <CardShell title={task.category ?? "Tarefa"} icon={CheckSquare} to="/tarefas">
      <p className={cn("text-sm font-medium leading-snug", done && "line-through opacity-60")}>
        {task.title}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{task.status}</span>
        {task.due_date && (
          <span className={cn(level === "overdue" && "text-bad", level === "soon" && "text-warn")}>
            {formatDate(task.due_date, "dd MMM")}
          </span>
        )}
      </div>
    </CardShell>
  );
}

export function UpcomingTasksCard({ data }: { data: DashData }) {
  const rows = data.weekTasks
    .filter((t) => t.status !== "Concluída" && t.status !== "Cancelada")
    .slice(0, 6);
  return (
    <CardShell title="Próximas tarefas" icon={CheckSquare} to="/tarefas">
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nada vencendo nos próximos 7 dias.</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((t) => {
            const level = urgencyLevel(t.due_date, "deadline");
            return (
              <li key={t.id} className="flex items-center gap-2 text-xs">
                <CheckCircle2 className="h-3 w-3 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums text-muted-foreground",
                    level === "overdue" && "text-bad",
                    level === "soon" && "text-warn"
                  )}
                >
                  {t.due_date ? formatDate(t.due_date, "dd/MM") : EMPTY_VALUE}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </CardShell>
  );
}

type AgendaType = "gig" | "aula" | "tarefa" | "conteudo" | "festa";

const AGENDA_META: Record<AgendaType, { icon: React.ElementType; cls: string; route: string }> = {
  gig: { icon: Music, cls: "text-fuchsia-400", route: "/gigs" },
  aula: { icon: BookOpen, cls: "text-sky-400", route: "/aulas" },
  tarefa: { icon: CheckCircle2, cls: "text-emerald-400", route: "/tarefas" },
  conteudo: { icon: Film, cls: "text-amber-400", route: "/conteudo" },
  festa: { icon: PartyPopper, cls: "text-violet-400", route: "/festas" },
};

/**
 * Próximos compromissos — mesma leitura da tela Hoje do celular: tudo que tem
 * data, de qualquer módulo, numa lista só em ordem de data.
 */
export function UpcomingAgendaCard({
  data,
  hidden,
}: {
  data: DashData;
  hidden: Set<string>;
}) {
  const today = todayISO();
  const items: { key: string; type: AgendaType; title: string; date: string }[] = [];

  if (!hidden.has("/gigs"))
    for (const g of data.gigs)
      if (g.date.slice(0, 10) >= today && g.status !== "Cancelada")
        items.push({ key: `g${g.id}`, type: "gig", title: gigDisplayName(g), date: g.date.slice(0, 10) });
  if (!hidden.has("/aulas"))
    for (const c of data.classes)
      if (c.date >= today && c.status === "Agendada")
        items.push({
          key: `c${c.id}`,
          type: "aula",
          title: c.title || c.subject || "Aula",
          date: c.date,
        });
  if (!hidden.has("/festas"))
    for (const p of data.parties)
      if (p.date && p.date.slice(0, 10) >= today && p.status !== "Cancelada")
        items.push({ key: `p${p.id}`, type: "festa", title: p.title, date: p.date.slice(0, 10) });
  if (!hidden.has("/conteudo"))
    for (const c of data.content) {
      const d = (c.publish_date ?? c.due_date ?? "").slice(0, 10);
      if (d >= today && c.status !== "Publicado")
        items.push({ key: `ct${c.id}`, type: "conteudo", title: c.title, date: d });
    }

  items.sort((a, b) => a.date.localeCompare(b.date));
  const rows = items.slice(0, 7);

  return (
    <CardShell title="Próximos compromissos" icon={CalendarClock} to="/calendario">
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Agenda livre.</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((it) => {
            const meta = AGENDA_META[it.type];
            const Icon = meta.icon;
            return (
              <li key={it.key}>
                <Link
                  to={meta.route}
                  className="flex items-center gap-2 rounded px-1 py-0.5 text-xs transition hover:bg-accent"
                >
                  <Icon className={cn("h-3 w-3 shrink-0", meta.cls)} />
                  <span className="min-w-0 flex-1 truncate">{it.title}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {formatDate(it.date, "dd/MM")}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </CardShell>
  );
}

// ============================================================
// Resumo de ideias
// ============================================================

export function IdeasSummaryCard({ data }: { data: DashData }) {
  const open = data.ideas.filter((i) => !i.converted_to);
  // "Quente" usa o calor EFETIVO quando ele veio calculado (decai com o tempo);
  // sem ele, o calor cru. Contar só o cru mostraria como quente uma ideia
  // parada há meses.
  const hot = open.filter((i) => {
    const heat = (i as { effective_heat?: string }).effective_heat ?? i.heat;
    return heat === "Quente";
  });
  const recent = [...open]
    .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
    .slice(0, 4);

  return (
    <CardShell title="Resumo de ideias" icon={Lightbulb} to="/ideias">
      <div className="mb-1.5 flex items-baseline gap-3">
        <span className="text-2xl font-semibold tabular-nums text-primary">{open.length}</span>
        <span className="text-xs text-muted-foreground">em aberto</span>
        {hot.length > 0 && (
          <span className="flex items-center gap-1 text-xs text-warn">
            <Flame className="h-3 w-3" />
            {hot.length} quente{hot.length > 1 ? "s" : ""}
          </span>
        )}
      </div>
      <ul className="space-y-0.5">
        {recent.map((i) => (
          <li key={i.id} className="truncate text-xs text-muted-foreground">
            · {i.title}
          </li>
        ))}
      </ul>
    </CardShell>
  );
}
