import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  CalendarRange,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Film,
  GraduationCap,
  MessagesSquare,
  PartyPopper,
  Plus,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
import { persistDocSetting } from "@/lib/docSettings";
import { DATA_CHANGED } from "@/lib/events";
import { cn } from "@/lib/utils";
import {
  CALENDAR_CREATE_ROUTE,
  CALENDAR_SOURCES,
  CALENDAR_SOURCE_DOT,
  CALENDAR_SOURCE_LABEL,
  listCalendarEvents,
  type CalendarEvent,
  type CalendarSource,
} from "./api";

/**
 * Calendário AUTÔNOMO: a agenda de tudo que tem data, num lugar só.
 *
 * Antes só existia dentro de GIGs, mostrando GIGs. Aqui entram também festas,
 * aulas, reuniões, tarefas, publicações e etapas de conteúdo, prazo de OKR e
 * lançamentos do Financeiro — cada fonte ligável e desligável, porque ver tudo
 * ao mesmo tempo num mês cheio não ajuda ninguém.
 *
 * O botão direito num dia cria qualquer tipo de item JÁ com aquela data: leva
 * ao módulo com `?new=1&data=<dia>`, que é a convenção de `?new=1` que GIGs,
 * Festas, Aulas, Conteúdo e Músicas já usavam, agora com a data junto.
 */

const HIDDEN_KEY = "vistage.cols.hidden.calendar";

/** Ícone de cada tipo no menu de criar. */
const CREATE_ICON: Partial<Record<CalendarSource, typeof Plus>> = {
  gig: CalendarRange,
  party: PartyPopper,
  class: GraduationCap,
  meeting: MessagesSquare,
  task: CheckSquare,
  content: Film,
  finance: Wallet,
};

/** No singular, que é como o item aparece no menu ("Nova GIG"). */
const CREATE_LABEL: Partial<Record<CalendarSource, string>> = {
  gig: "Nova GIG",
  party: "Nova festa",
  class: "Nova aula",
  meeting: "Nova reunião",
  task: "Nova tarefa",
  content: "Novo conteúdo",
  finance: "Novo lançamento",
};

function loadHidden(): Set<CalendarSource> {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? (arr as CalendarSource[]) : []);
  } catch {
    return new Set();
  }
}

export function CalendarPage() {
  const navigate = useNavigate();
  const [cursor, setCursor] = useState(() => new Date());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  // Guarda o que está OCULTO, não o visível: fonte nova numa versão futura
  // nasce aparecendo, em vez de sumir pra quem já tinha preferência salva.
  const [hidden, setHidden] = useState<Set<CalendarSource>>(loadHidden);
  const [selected, setSelected] = useState<string | null>(null);
  const menu = useContextMenu();

  const { days, monthLabel, from, to } = useMemo(() => {
    const monthStart = startOfMonth(cursor);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    const gridEnd = endOfWeek(endOfMonth(cursor), { weekStartsOn: 0 });
    return {
      days: eachDayOfInterval({ start: gridStart, end: gridEnd }),
      monthLabel: format(cursor, "LLLL yyyy", { locale: ptBR }),
      from: format(gridStart, "yyyy-MM-dd"),
      to: format(gridEnd, "yyyy-MM-dd"),
    };
  }, [cursor]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      // A busca cobre a GRADE inteira, não só o mês: as primeiras e últimas
      // casas são do mês vizinho e também mostram compromisso.
      setEvents(await listCalendarEvents(from, to));
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Criar um item noutro módulo e voltar tem que atualizar a agenda.
  useEffect(() => {
    const h = () => void refresh();
    window.addEventListener(DATA_CHANGED, h);
    return () => window.removeEventListener(DATA_CHANGED, h);
  }, [refresh]);

  function toggleSource(s: CalendarSource) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      persistDocSetting(HIDDEN_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      if (hidden.has(e.source)) continue;
      const arr = map.get(e.date);
      if (arr) arr.push(e);
      else map.set(e.date, [e]);
    }
    // Dentro do dia, a ordem segue a das fontes — assim GIG vem antes de
    // lançamento financeiro todo dia, em vez de alternar a cada busca.
    const rank = new Map(CALENDAR_SOURCES.map((s, i) => [s, i]));
    for (const arr of map.values()) {
      arr.sort(
        (a, b) =>
          (rank.get(a.source) ?? 99) - (rank.get(b.source) ?? 99) ||
          a.title.localeCompare(b.title)
      );
    }
    return map;
  }, [events, hidden]);

  function openCreateMenu(e: React.MouseEvent, isoDate: string) {
    const pretty = format(new Date(`${isoDate}T12:00:00`), "dd/MM", { locale: ptBR });
    const entries: ContextMenuEntry[] = [
      {
        kind: "node",
        render: () => (
          <div className="px-2 pb-1 pt-1 text-xs text-muted-foreground">
            Criar em {pretty}
          </div>
        ),
      },
    ];
    for (const s of CALENDAR_SOURCES) {
      const route = CALENDAR_CREATE_ROUTE[s];
      const label = CREATE_LABEL[s];
      if (!route || !label) continue; // OKR e etapas não se criam por data
      entries.push({
        label,
        icon: CREATE_ICON[s],
        onSelect: () => navigate(`${route}?new=1&data=${isoDate}`),
      });
    }
    menu.open(e, entries);
  }

  const selectedEvents = selected ? byDay.get(selected) ?? [] : [];
  const weekdayLabels = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-lg font-medium capitalize">{monthLabel}</div>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setCursor(subMonths(cursor, 1))}
            aria-label="Mês anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCursor(new Date())}>
            Hoje
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setCursor(addMonths(cursor, 1))}
            aria-label="Próximo mês"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        {CALENDAR_SOURCES.map((s) => {
          const on = !hidden.has(s);
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              onClick={() => toggleSource(s)}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-colors",
                on ? "text-foreground" : "text-muted-foreground/60"
              )}
              title={on ? `Esconder ${CALENDAR_SOURCE_LABEL[s]}` : `Mostrar ${CALENDAR_SOURCE_LABEL[s]}`}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  CALENDAR_SOURCE_DOT[s],
                  !on && "opacity-30"
                )}
              />
              {CALENDAR_SOURCE_LABEL[s]}
              {on && <Check className="h-3 w-3 opacity-50" />}
            </button>
          );
        })}
      </div>

      <p className="text-[11px] text-muted-foreground">
        Clique num dia pra ver tudo dele · botão direito pra criar qualquer item
        com essa data
      </p>

      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-md border bg-border text-sm">
        {weekdayLabels.map((w) => (
          <div
            key={w}
            className="bg-muted/50 px-2 py-1 text-xs uppercase tracking-wide text-muted-foreground"
          >
            {w}
          </div>
        ))}

        {days.map((d) => {
          const key = format(d, "yyyy-MM-dd");
          const list = byDay.get(key) ?? [];
          const inMonth = isSameMonth(d, cursor);
          const today = isSameDay(d, new Date());
          return (
            <div
              key={key}
              role="button"
              tabIndex={0}
              onClick={() => setSelected(key)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelected(key);
                }
              }}
              onContextMenu={(e) => openCreateMenu(e, key)}
              className={cn(
                "min-h-[104px] bg-background p-1.5 text-left outline-none transition-colors",
                !inMonth && "opacity-40",
                selected === key && "ring-1 ring-inset ring-primary",
                "hover:bg-muted/40 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[hsl(var(--ring))]"
              )}
            >
              <div
                className={cn(
                  "mb-1 text-xs tabular-nums",
                  today
                    ? "inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary font-medium text-primary-foreground"
                    : "text-muted-foreground"
                )}
              >
                {format(d, "d")}
              </div>
              <div className="space-y-0.5">
                {list.slice(0, 4).map((e) => (
                  <button
                    key={e.key}
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      navigate(e.href);
                    }}
                    className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] transition hover:bg-accent"
                    title={`${CALENDAR_SOURCE_LABEL[e.source]} · ${e.title}${
                      e.detail ? ` · ${e.detail}` : ""
                    }`}
                  >
                    <span
                      className={cn("h-1.5 w-1.5 shrink-0 rounded-full", CALENDAR_SOURCE_DOT[e.source])}
                    />
                    <span className={cn("truncate", e.done && "line-through opacity-60")}>
                      {e.title}
                    </span>
                  </button>
                ))}
                {list.length > 4 && (
                  <div className="px-1 text-[10px] text-muted-foreground">
                    +{list.length - 4}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {selected && (
        <div className="rounded-md border p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium capitalize">
              {format(new Date(`${selected}T12:00:00`), "EEEE, d 'de' LLLL", { locale: ptBR })}
            </h3>
            <Button
              size="sm"
              variant="outline"
              onClick={(e) => openCreateMenu(e, selected)}
              title="Criar um item nesta data"
            >
              <Plus className="h-4 w-4" /> Criar
            </Button>
          </div>
          {selectedEvents.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              Nada nesta data{hidden.size > 0 ? " entre as fontes ligadas" : ""}.
            </p>
          ) : (
            <ul className="divide-y text-sm">
              {selectedEvents.map((e) => (
                <li key={e.key}>
                  <button
                    type="button"
                    onClick={() => navigate(e.href)}
                    className="flex w-full items-center gap-2 py-1.5 text-left hover:text-primary"
                  >
                    <span
                      className={cn("h-2 w-2 shrink-0 rounded-full", CALENDAR_SOURCE_DOT[e.source])}
                    />
                    <span className={cn("min-w-0 flex-1 truncate", e.done && "line-through opacity-60")}>
                      {e.title}
                    </span>
                    {e.detail && (
                      <span className="shrink-0 text-xs text-muted-foreground">{e.detail}</span>
                    )}
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {CALENDAR_SOURCE_LABEL[e.source]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {loading && events.length === 0 && (
        <p className="text-center text-sm text-muted-foreground">Carregando a agenda…</p>
      )}
      {menu.element}
    </div>
  );
}
