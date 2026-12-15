import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  GraduationCap,
  Handshake,
  Heart,
  Lightbulb,
  ListPlus,
  MapPin,
  Megaphone,
  Mic2,
  Music2,
  PartyPopper,
  Star,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/format";
import type { WrappedData } from "./careerWrapped";

/**
 * Catálogo dos indicadores de "Carreira em números".
 *
 * Antes cada número estava escrito à mão no JSX E de novo no exportador de PDF
 * — dois lugares pra esquecer. Aqui vira dado: a tela percorre esta lista, o
 * painel de "Indicadores" percorre esta lista, e o PDF percorre esta lista com
 * o MESMO conjunto de ocultos, então o papel sai igual à tela.
 *
 * `value` devolve null quando não houve nada no período. Indicador sem valor
 * não aparece (nem ocupa espaço, nem vira "0" desanimador) e não conta pra
 * decidir se o período está vazio.
 */

export type WrappedGroupId =
  | "shows"
  | "financeiro"
  | "ensino"
  | "relacionamento"
  | "eventos"
  | "producao"
  | "tarefas";

export const WRAPPED_GROUPS: { id: WrappedGroupId; label: string; icon: LucideIcon }[] = [
  { id: "shows", label: "Shows", icon: Mic2 },
  { id: "financeiro", label: "Financeiro", icon: TrendingUp },
  { id: "ensino", label: "Ensino", icon: GraduationCap },
  { id: "relacionamento", label: "Relacionamento", icon: Users },
  { id: "eventos", label: "Eventos & Conteúdo", icon: PartyPopper },
  { id: "producao", label: "Produção & Foco", icon: Music2 },
  { id: "tarefas", label: "Tarefas", icon: CheckCircle2 },
];

export type WrappedIndicator = {
  /** Id estável — é o que vai pro document_settings, então NÃO renomear. */
  id: string;
  label: string;
  group: WrappedGroupId;
  icon: LucideIcon;
  /** Valor formatado, ou null quando não houve nada no período. */
  value: (d: WrappedData) => string | null;
  /** Linha de apoio sob o número. */
  sub?: (d: WrappedData) => string | null;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const WRAPPED_INDICATORS: WrappedIndicator[] = [
  // ── Shows ────────────────────────────────────────────────────────────────
  {
    id: "totalGigs",
    label: "Shows realizados",
    group: "shows",
    icon: Mic2,
    value: (d) => (d.totalGigs > 0 ? String(d.totalGigs) : null),
    sub: (d) => (d.uniqueCities > 0 ? plural(d.uniqueCities, "cidade", "cidades") : null),
  },
  {
    id: "uniqueCities",
    label: "Cidades diferentes",
    group: "shows",
    icon: MapPin,
    value: (d) => (d.uniqueCities > 0 ? String(d.uniqueCities) : null),
  },
  {
    id: "topCity",
    label: "Cidade mais visitada",
    group: "shows",
    icon: MapPin,
    value: (d) => d.topCity,
    sub: (d) => (d.topCity ? plural(d.topCityCount, "show", "shows") : null),
  },
  {
    id: "topMonth",
    label: "Mês mais agitado",
    group: "shows",
    icon: Calendar,
    value: (d) => d.topMonth,
    sub: (d) => (d.topMonth ? plural(d.topMonthCount, "show", "shows") : null),
  },
  {
    id: "avgRating",
    label: "Nota dos contratantes",
    group: "shows",
    icon: Star,
    value: (d) => (d.avgRating != null ? `${d.avgRating.toFixed(1)} / 5` : null),
  },

  // ── Financeiro ───────────────────────────────────────────────────────────
  {
    id: "totalRevenue",
    label: "Receita de shows",
    group: "financeiro",
    icon: Wallet,
    value: (d) => (d.totalRevenue > 0 ? formatCurrency(d.totalRevenue) : null),
    sub: () => "somente GIGs concluídas",
  },
  {
    id: "avgCache",
    label: "Cachê médio",
    group: "financeiro",
    icon: Award,
    value: (d) => (d.avgCache > 0 ? formatCurrency(d.avgCache) : null),
  },
  {
    id: "bestGig",
    label: "Maior cachê",
    group: "financeiro",
    icon: Star,
    value: (d) => (d.bestGig ? formatCurrency(d.bestGig.cache) : null),
    sub: (d) => (d.bestGig ? `${d.bestGig.name} · ${formatDate(d.bestGig.date)}` : null),
  },

  // ── Ensino ───────────────────────────────────────────────────────────────
  {
    id: "aulasGiven",
    label: "Aulas dadas",
    group: "ensino",
    icon: GraduationCap,
    value: (d) => (d.aulasGiven > 0 ? String(d.aulasGiven) : null),
  },
  {
    id: "activeStudents",
    label: "Alunos atendidos",
    group: "ensino",
    icon: Users,
    value: (d) => (d.activeStudents > 0 ? String(d.activeStudents) : null),
  },
  {
    id: "teachingRevenue",
    label: "Receita com aulas",
    group: "ensino",
    icon: Wallet,
    value: (d) => (d.teachingRevenue > 0 ? formatCurrency(d.teachingRevenue) : null),
  },

  // ── Relacionamento ───────────────────────────────────────────────────────
  {
    id: "topContractor",
    label: "Contratante do período",
    group: "relacionamento",
    icon: Handshake,
    value: (d) => d.topContractor,
    sub: (d) => (d.topContractor ? formatCurrency(d.topContractorRevenue) : null),
  },
  {
    id: "newFans",
    label: "Novos fãs",
    group: "relacionamento",
    icon: Heart,
    value: (d) => (d.newFans > 0 ? String(d.newFans) : null),
  },

  // ── Eventos & Conteúdo ───────────────────────────────────────────────────
  {
    id: "partiesRealized",
    label: "Festas realizadas",
    group: "eventos",
    icon: PartyPopper,
    value: (d) => (d.partiesRealized > 0 ? String(d.partiesRealized) : null),
  },
  {
    id: "contentPublished",
    label: "Conteúdos publicados",
    group: "eventos",
    icon: Megaphone,
    value: (d) => (d.contentPublished > 0 ? String(d.contentPublished) : null),
  },
  {
    id: "ideasCaptured",
    label: "Ideias capturadas",
    group: "eventos",
    icon: Lightbulb,
    value: (d) => (d.ideasCaptured > 0 ? String(d.ideasCaptured) : null),
  },

  // ── Produção & Foco ──────────────────────────────────────────────────────
  {
    id: "newTracks",
    label: "Músicas iniciadas",
    group: "producao",
    icon: Music2,
    value: (d) => (d.newTracks > 0 ? String(d.newTracks) : null),
  },
  {
    id: "focusSessionCount",
    label: "Sessões de foco",
    group: "producao",
    icon: Flame,
    value: (d) => (d.focusSessionCount > 0 ? String(d.focusSessionCount) : null),
  },
  {
    id: "focusHours",
    label: "Horas em foco",
    group: "producao",
    icon: Clock,
    value: (d) => (d.focusHours > 0 ? `${d.focusHours}h` : null),
  },

  // ── Tarefas ──────────────────────────────────────────────────────────────
  {
    id: "tasksCompleted",
    label: "Tarefas concluídas",
    group: "tarefas",
    icon: CheckCircle2,
    value: (d) => (d.tasksCompleted > 0 ? String(d.tasksCompleted) : null),
  },
  {
    id: "tasksCreated",
    label: "Tarefas criadas",
    group: "tarefas",
    icon: ListPlus,
    value: (d) => (d.tasksCreated > 0 ? String(d.tasksCreated) : null),
  },
];

/**
 * Os indicadores no formato que `useColumnVisibility` entende — é o MESMO hook
 * do "Ver" das tabelas, com a mesma chave portátil (`vistage.cols.hidden.*`),
 * o mesmo "guarda os ocultos" e o mesmo write-through pro documento. Nenhum é
 * `locked`: aqui esconder tudo é uma escolha legítima.
 */
export const WRAPPED_VISIBILITY_COLUMNS = WRAPPED_INDICATORS.map((i) => ({
  id: i.id,
  label: i.label,
}));

/** O número grande da capa — o primeiro visível com valor, na ordem do catálogo. */
export function wrappedHeadline(
  data: WrappedData,
  hidden: Set<string>
): { indicator: WrappedIndicator; value: string } | null {
  for (const ind of WRAPPED_INDICATORS) {
    if (hidden.has(ind.id)) continue;
    const v = ind.value(data);
    if (v != null) return { indicator: ind, value: v };
  }
  return null;
}
