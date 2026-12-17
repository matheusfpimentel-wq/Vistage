import { persistDocSetting } from "@/lib/docSettings";

/**
 * Layout do Dashboard: quais cards, em que ordem, de que largura e altura.
 *
 * Antes a visão geral era uma pilha fixa escrita no JSX — KPIs em cima, quatro
 * painéis em duas colunas, semana, financeiro, gráficos. Mudar a ordem ou o
 * tamanho de um card exigia editar o arquivo. Agora o arranjo é DADO: uma
 * grade de N colunas e uma lista de cards com `span` (largura em colunas) e
 * `h` (altura em linhas).
 *
 * Persistência: `vistage.cols.dashboard.layout` em document_settings. Prefixo
 * `vistage.cols.` = chave PORTÁTIL (viaja no .vistage e volta ao abrir o
 * documento noutra máquina), igual às colunas das tabelas. Chave/valor, então
 * NÃO precisa de migration.
 */

// ============================================================
// Tipos
// ============================================================

/** Cards que vêm dos dados do app (não têm configuração). */
export const BUILT_IN_KINDS = [
  "receita",
  "gigsMes",
  "emExecucao",
  "gigs",
  "musica",
  "conteudo",
  "festas",
  "semana",
  "financeiro",
  "graficos",
  "rituais",
  "proximasTarefas",
  "proximosCompromissos",
  "ideias",
] as const;

/** Cards que o usuário adiciona e configura. */
export const CUSTOM_KINDS = [
  "countdown",
  "link",
  "titulo",
  "separador",
  "tarefa",
  "foto",
] as const;

export type DashCardKind = (typeof BUILT_IN_KINDS)[number] | (typeof CUSTOM_KINDS)[number];

/** Alvo de um countdown "próximo X" — a data sai do próximo item do tipo. */
export const COUNTDOWN_TARGETS = ["gig", "festa", "aula", "conteudo", "tarefa"] as const;
export type CountdownTarget = (typeof COUNTDOWN_TARGETS)[number];

export const COUNTDOWN_TARGET_LABEL: Record<CountdownTarget, string> = {
  gig: "Próxima GIG",
  festa: "Próxima festa",
  aula: "Próxima aula",
  conteudo: "Próxima publicação",
  tarefa: "Próxima tarefa",
};

export type DashCardConfig = {
  /** countdown: "proximo" segue o próximo item do tipo; "data" é fixo. */
  mode?: "proximo" | "data";
  target?: CountdownTarget;
  /** countdown em modo "data" (YYYY-MM-DD) e o rótulo do evento. */
  date?: string;
  /** link/título/countdown/foto: texto exibido. */
  label?: string;
  /** link: rota interna (ex.: "/gigs"). */
  to?: string;
  /** tarefa: id da tarefa específica. */
  taskId?: number;
  /** foto: caminho do arquivo no HD (uploads). */
  photoPath?: string;
};

export type DashCard = {
  /** id estável da instância (um mesmo tipo pode aparecer duas vezes). */
  id: string;
  kind: DashCardKind;
  /** largura em colunas da grade (1..cols). */
  span: number;
  /** altura em linhas da grade (1..4). */
  h?: number;
  config?: DashCardConfig;
};

export type DashLayout = {
  cols: number;
  /** Altura de UMA linha da grade, em rem. Card com `h: 2` ocupa duas + o gap. */
  rowH?: number;
  cards: DashCard[];
};

/** Larguras de grade oferecidas no menu. 6 é o padrão pedido. */
export const GRID_COLS = [3, 4, 6, 12] as const;

/**
 * Alturas de linha oferecidas no menu, em rem. A linha é FIXA: antes era
 * `minmax(7.5rem, auto)`, e esse `auto` fazia a linha inteira crescer por causa
 * do card de conteúdo mais alto — então a mesma linha mudava de tamanho
 * conforme quantos cards você punha nela. Com medida fixa, `h: 1` é sempre a
 * mesma altura e quem tem conteúdo demais rola dentro do próprio card.
 */
export const ROW_HEIGHTS = [
  { rem: 6, label: "Compacta" },
  { rem: 7.5, label: "Padrão" },
  { rem: 10, label: "Alta" },
  { rem: 13, label: "Muito alta" },
] as const;

export const DEFAULT_ROW_H = 7.5;

export const KIND_LABEL: Record<DashCardKind, string> = {
  receita: "Receita do mês",
  gigsMes: "GIGs do mês",
  emExecucao: "Em execução",
  gigs: "GIGs",
  musica: "Produção musical",
  conteudo: "Conteúdo",
  festas: "Festas",
  semana: "Semana",
  financeiro: "Financeiro",
  graficos: "Gráficos",
  rituais: "Rituais",
  proximasTarefas: "Próximas tarefas",
  proximosCompromissos: "Próximos compromissos",
  ideias: "Resumo de ideias",
  countdown: "Contagem regressiva",
  link: "Link para página",
  titulo: "Título",
  separador: "Separador",
  tarefa: "Tarefa específica",
  foto: "Foto",
};

/** Módulo de que o card depende — card de módulo oculto não é renderizado. */
export const KIND_MODULE: Partial<Record<DashCardKind, string>> = {
  gigsMes: "/gigs",
  gigs: "/gigs",
  musica: "/musica",
  conteudo: "/conteudo",
  festas: "/festas",
};

/** Largura mínima que cada tipo precisa pra não ficar ilegível. */
const MIN_SPAN: Partial<Record<DashCardKind, number>> = {
  semana: 3,
  financeiro: 3,
  graficos: 3,
  gigs: 2,
  musica: 2,
  conteudo: 2,
  festas: 2,
};

// ============================================================
// Padrão
// ============================================================

let seq = 0;
/** id de instância; o tipo entra pra facilitar a leitura do JSON salvo. */
export function newCardId(kind: DashCardKind): string {
  seq += 1;
  return `${kind}-${Date.now().toString(36)}${seq.toString(36)}`;
}

/**
 * Arranjo padrão em 6 colunas, com as larguras que o Matheus pediu: os três
 * KPIs em 2 colunas cada (uma linha), GIGs e Produção musical em 3 (meia
 * largura), e os blocos largos ocupando a linha inteira.
 */
export function defaultLayout(): DashLayout {
  const card = (kind: DashCardKind, span: number, h?: number): DashCard => ({
    id: `${kind}-0`,
    kind,
    span,
    ...(h ? { h } : {}),
  });
  return {
    cols: 6,
    cards: [
      card("rituais", 6),
      card("receita", 2),
      card("gigsMes", 2),
      card("emExecucao", 2, 2),
      card("gigs", 3, 2),
      card("musica", 3, 2),
      card("conteudo", 3, 2),
      card("festas", 3, 2),
      card("semana", 6),
      card("financeiro", 6),
      card("graficos", 6),
    ],
  };
}

// ============================================================
// Persistência
// ============================================================

export const LAYOUT_KEY = "vistage.cols.dashboard.layout";
/** Avisa as telas abertas que o arranjo mudou (ex.: link adicionado de outra página). */
export const DASH_LAYOUT_CHANGED = "vistage:dash-layout-changed";

function sanitize(raw: unknown): DashLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<DashLayout>;
  const cols = Number(obj.cols);
  if (!Number.isFinite(cols) || cols < 1 || cols > 12) return null;
  if (!Array.isArray(obj.cards)) return null;
  const known = new Set<string>([...BUILT_IN_KINDS, ...CUSTOM_KINDS]);
  const cards: DashCard[] = [];
  for (const c of obj.cards) {
    // Card de um tipo que não existe mais (versão antiga do app) é descartado
    // em silêncio — melhor um card a menos que a tela inteira em branco.
    if (!c || typeof c !== "object") continue;
    const kind = (c as DashCard).kind;
    if (!known.has(kind)) continue;
    const span = Number((c as DashCard).span);
    const h = Number((c as DashCard).h);
    cards.push({
      id: typeof (c as DashCard).id === "string" ? (c as DashCard).id : newCardId(kind),
      kind,
      span: Number.isFinite(span) ? Math.min(Math.max(1, span), cols) : cols,
      h: Number.isFinite(h) ? Math.min(Math.max(1, h), 4) : undefined,
      config: (c as DashCard).config ?? undefined,
    });
  }
  if (cards.length === 0) return null;
  const rawRowH = Number((raw as DashLayout).rowH);
  const rowH = ROW_HEIGHTS.some((r) => r.rem === rawRowH) ? rawRowH : undefined;
  return { cols, rowH, cards };
}

/** Lê o arranjo salvo (cache síncrono do localStorage) ou o padrão. */
export function loadLayout(): DashLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return defaultLayout();
    return sanitize(JSON.parse(raw)) ?? defaultLayout();
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(layout: DashLayout): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    /* cota cheia: o documento ainda guarda a versão boa */
  }
  void persistDocSetting(LAYOUT_KEY, JSON.stringify(layout));
  window.dispatchEvent(new CustomEvent(DASH_LAYOUT_CHANGED));
}

// ============================================================
// Operações (puras — a página só troca o estado pelo retorno)
// ============================================================

export function clampSpan(kind: DashCardKind, span: number, cols: number): number {
  const min = Math.min(MIN_SPAN[kind] ?? 1, cols);
  return Math.min(Math.max(min, span), cols);
}

export function addCard(
  layout: DashLayout,
  kind: DashCardKind,
  config?: DashCardConfig
): DashLayout {
  const span = clampSpan(kind, kind === "separador" || kind === "titulo" ? layout.cols : 2, layout.cols);
  const card: DashCard = { id: newCardId(kind), kind, span, config };
  return { ...layout, cards: [...layout.cards, card] };
}

export function removeCard(layout: DashLayout, id: string): DashLayout {
  return { ...layout, cards: layout.cards.filter((c) => c.id !== id) };
}

export function updateCard(layout: DashLayout, id: string, patch: Partial<DashCard>): DashLayout {
  return {
    ...layout,
    cards: layout.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)),
  };
}

export function moveCard(layout: DashLayout, fromId: string, toId: string): DashLayout {
  const from = layout.cards.findIndex((c) => c.id === fromId);
  const to = layout.cards.findIndex((c) => c.id === toId);
  if (from < 0 || to < 0 || from === to) return layout;
  const cards = [...layout.cards];
  cards.splice(to, 0, ...cards.splice(from, 1));
  return { ...layout, cards };
}

/** Troca a altura da linha da grade (vale pra grade toda). */
export function setRowH(layout: DashLayout, rem: number): DashLayout {
  return { ...layout, rowH: rem };
}

/** Troca o número de colunas, encolhendo quem passou a não caber. */
export function setCols(layout: DashLayout, cols: number): DashLayout {
  return {
    ...layout,
    cols,
    cards: layout.cards.map((c) => ({ ...c, span: clampSpan(c.kind, c.span, cols) })),
  };
}

/**
 * Adiciona um card de LINK para uma rota. Chamado pelo botão direito em
 * qualquer página ("Adicionar link na página inicial"), então é idempotente:
 * pedir duas vezes a mesma página não cria dois cards.
 */
export function addLinkToDashboard(to: string, label: string): "added" | "exists" {
  const layout = loadLayout();
  const already = layout.cards.some((c) => c.kind === "link" && c.config?.to === to);
  if (already) return "exists";
  saveLayout(addCard(layout, "link", { to, label }));
  return "added";
}
