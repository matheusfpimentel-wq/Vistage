import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronsLeftRight,
  ChevronsUpDown,
  Columns3,
  GripVertical,
  LayoutGrid,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmDialog } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toaster";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";
import { setCardShape, useCardShape } from "@/lib/cardShape";
import type { DashData } from "./data";
import {
  BUILT_IN_KINDS,
  CUSTOM_KINDS,
  DASH_LAYOUT_CHANGED,
  GRID_COLS,
  KIND_LABEL,
  KIND_MODULE,
  addCard,
  clampSpan,
  defaultLayout,
  loadLayout,
  moveCard,
  removeCard,
  saveLayout,
  setCols,
  updateCard,
  type DashCard,
  type DashCardKind,
  type DashLayout,
} from "./layout";
import { CardConfigDialog, needsConfig } from "./CardConfigDialog";
import {
  CountdownCard,
  IdeasSummaryCard,
  LinkCard,
  PhotoCard,
  SeparatorCard,
  TaskCard,
  TitleCard,
  UpcomingAgendaCard,
  UpcomingTasksCard,
} from "./cards/ExtraCards";

/**
 * A visão geral do Dashboard como GRADE CONFIGURÁVEL.
 *
 * Antes era uma pilha fixa no JSX: KPIs, quatro painéis em duas colunas,
 * semana, financeiro, gráficos — nessa ordem, nesses tamanhos, pra sempre.
 * Agora o arranjo é dado (`layout.ts`): grade de N colunas, cada card com
 * largura e altura próprias, arrastáveis, removíveis, e tipos novos que o
 * usuário adiciona.
 *
 * O modo de EDIÇÃO é explícito (botão direito → "Editar dashboard"): fora dele
 * a tela é só leitura e o clique vai pros links dos cards, como sempre foi.
 * Arrastar e remover atrás de um modo evita o acidente de reorganizar o painel
 * ao tentar clicar num número.
 */

type Props = {
  data: DashData;
  hidden: Set<string>;
  /** Desenha os cards que vêm da própria página (KPIs, painéis, gráficos). */
  renderBuiltIn: (kind: DashCardKind) => ReactNode | null;
};

/** Altura de uma linha da grade. Card com `h: 2` ocupa duas + o gap. */
const ROW = "7.5rem";

export function DashboardGrid({ data, hidden, renderBuiltIn }: Props) {
  const [layout, setLayout] = useState<DashLayout>(loadLayout);
  const [editing, setEditing] = useState(false);
  const [configuring, setConfiguring] = useState<DashCard | null>(null);
  const shape = useCardShape();
  const menu = useContextMenu();

  // Link adicionado de outra página (ou de outra janela) entra sem F5.
  useEffect(() => {
    const onChanged = () => setLayout(loadLayout());
    window.addEventListener(DASH_LAYOUT_CHANGED, onChanged);
    return () => window.removeEventListener(DASH_LAYOUT_CHANGED, onChanged);
  }, []);

  const apply = useCallback((next: DashLayout) => {
    setLayout(next);
    saveLayout(next);
  }, []);

  /** Cards de módulo oculto não entram — o Perfil manda aqui também. */
  const visible = useMemo(
    () =>
      layout.cards.filter((c) => {
        const mod = KIND_MODULE[c.kind];
        return !mod || !hidden.has(mod);
      }),
    [layout.cards, hidden]
  );

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    apply(moveCard(layout, String(active.id), String(over.id)));
  }

  function addAndConfigure(kind: DashCardKind) {
    const next = addCard(layout, kind);
    apply(next);
    const created = next.cards[next.cards.length - 1];
    // Tipo que não faz sentido sem configuração (link, foto, título, tarefa)
    // abre o diálogo na hora: um card vazio na tela não explica o que falta.
    if (needsConfig(kind)) setConfiguring(created);
    if (!editing) setEditing(true);
  }

  async function resetLayout() {
    const ok = await confirmDialog({
      title: "Restaurar o dashboard",
      description:
        "Volta ao arranjo padrão de 6 colunas. Os cards que você adicionou (links, fotos, contagens) são perdidos.",
      confirmLabel: "Restaurar",
      destructive: true,
    });
    if (!ok) return;
    apply(defaultLayout());
    toast.success("Dashboard restaurado");
  }

  // ── Menu do fundo (botão direito em qualquer vão da grade) ───────────────
  function boardEntries(): ContextMenuEntry[] {
    const addEntries = (kinds: readonly DashCardKind[]): ContextMenuEntry[] =>
      kinds.map((k) => ({
        label: KIND_LABEL[k],
        onSelect: () => addAndConfigure(k),
      }));
    return [
      {
        label: editing ? "Concluir edição" : "Editar dashboard",
        icon: editing ? Square : Pencil,
        onSelect: () => setEditing((v) => !v),
      },
      { kind: "separator" },
      {
        kind: "submenu",
        label: "Adicionar card",
        icon: Plus,
        entries: [
          ...addEntries(CUSTOM_KINDS),
          { kind: "separator" },
          ...addEntries(BUILT_IN_KINDS),
        ],
      },
      {
        kind: "submenu",
        label: "Colunas",
        icon: Columns3,
        hint: `${layout.cols}`,
        entries: GRID_COLS.map((n) => ({
          label: `${n} colunas`,
          checked: layout.cols === n,
          onSelect: () => apply(setCols(layout, n)),
        })),
      },
      {
        // Vale pro app inteiro, não só pro Dashboard: quem decide o contorno é
        // o componente `Card`. É o que permite "testar no dash" e, se agradar,
        // já estar ligado em todo lugar.
        kind: "submenu",
        label: "Formato dos cards",
        icon: LayoutGrid,
        hint: shape === "ponta" ? "Ponta" : "Padrão",
        entries: [
          {
            label: "Padrão (cantos redondos)",
            checked: shape !== "ponta",
            onSelect: () => setCardShape("padrao"),
          },
          {
            label: "Ponta (linhas curvas, canto à vista)",
            checked: shape === "ponta",
            onSelect: () => setCardShape("ponta"),
          },
        ],
      },
      { kind: "separator" },
      { label: "Restaurar padrão", icon: RotateCcw, onSelect: () => void resetLayout() },
    ];
  }

  function cardEntries(card: DashCard): ContextMenuEntry[] {
    const out: ContextMenuEntry[] = [];
    if (needsConfig(card.kind))
      out.push({ label: "Configurar", icon: Settings2, onSelect: () => setConfiguring(card) });
    out.push(
      {
        kind: "submenu",
        label: "Largura",
        icon: ChevronsLeftRight,
        hint: `${card.span}/${layout.cols}`,
        entries: Array.from({ length: layout.cols }, (_, i) => i + 1).map((n) => ({
          label: n === layout.cols ? "Linha inteira" : `${n} de ${layout.cols}`,
          checked: card.span === n,
          disabled: clampSpan(card.kind, n, layout.cols) !== n,
          onSelect: () => apply(updateCard(layout, card.id, { span: n })),
        })),
      },
      {
        kind: "submenu",
        label: "Altura",
        icon: ChevronsUpDown,
        hint: `${card.h ?? 1}`,
        entries: [1, 2, 3, 4].map((n) => ({
          label: `${n} linha${n > 1 ? "s" : ""}`,
          checked: (card.h ?? 1) === n,
          onSelect: () => apply(updateCard(layout, card.id, { h: n })),
        })),
      },
      { kind: "separator" },
      {
        label: "Remover do dashboard",
        icon: Trash2,
        destructive: true,
        onSelect: () => apply(removeCard(layout, card.id)),
      }
    );
    return out;
  }

  return (
    <div
      onContextMenu={(e) => {
        // Só o vão: card e conteúdo têm menu próprio e já chamaram
        // preventDefault antes de o evento chegar aqui.
        if (e.defaultPrevented) return;
        menu.open(e, boardEntries());
      }}
      className={cn("min-h-[12rem]", editing && "rounded-lg outline-dashed outline-1 outline-border p-2")}
    >
      {editing && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Pencil className="h-3.5 w-3.5" />
          Modo edição: arraste pela alça, use o botão direito num card pra largura, altura ou
          remover.
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setEditing(false)}>
            Concluir
          </Button>
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={visible.map((c) => c.id)} strategy={rectSortingStrategy}>
          <div
            className="grid grid-cols-1 gap-4 md:[grid-template-columns:repeat(var(--dash-cols),minmax(0,1fr))]"
            style={
              {
                "--dash-cols": layout.cols,
                gridAutoRows: `minmax(${ROW}, auto)`,
              } as React.CSSProperties
            }
          >
            {visible.map((card) => (
              <GridCard
                key={card.id}
                card={card}
                cols={layout.cols}
                editing={editing}
                onContextMenu={(e) => menu.open(e, cardEntries(card))}
              >
                {renderCardBody(card, data, hidden, renderBuiltIn)}
              </GridCard>
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {visible.length === 0 && (
        <div className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
          Dashboard vazio. Botão direito aqui → Adicionar card.
        </div>
      )}

      {menu.element}
      <CardConfigDialog
        card={configuring}
        data={data}
        onClose={() => setConfiguring(null)}
        onSave={(patch) => {
          if (configuring) apply(updateCard(layout, configuring.id, patch));
          setConfiguring(null);
        }}
      />
    </div>
  );
}

/** Tipos desenhados "nus" — sem moldura de card. */
const BARE: DashCardKind[] = ["titulo", "separador"];

/**
 * Tipos cuja moldura é desenhada AQUI. Os demais built-in (GIGs, Financeiro,
 * Gráficos…) já trazem o próprio `<Card>` de quando a visão geral era uma
 * pilha fixa — embrulhar de novo daria card dentro de card.
 */
const SHELLED = new Set<DashCardKind>([
  "countdown",
  "link",
  "tarefa",
  "foto",
  "proximasTarefas",
  "proximosCompromissos",
  "ideias",
]);

function renderCardBody(
  card: DashCard,
  data: DashData,
  hidden: Set<string>,
  renderBuiltIn: (kind: DashCardKind) => ReactNode | null
): ReactNode {
  switch (card.kind) {
    case "countdown":
      return <CountdownCard data={data} config={card.config} />;
    case "link":
      return <LinkCard config={card.config} />;
    case "titulo":
      return <TitleCard config={card.config} />;
    case "separador":
      return <SeparatorCard />;
    case "foto":
      return <PhotoCard config={card.config} />;
    case "tarefa":
      return <TaskCard data={data} config={card.config} />;
    case "proximasTarefas":
      return <UpcomingTasksCard data={data} />;
    case "proximosCompromissos":
      return <UpcomingAgendaCard data={data} hidden={hidden} />;
    case "ideias":
      return <IdeasSummaryCard data={data} />;
    default:
      return renderBuiltIn(card.kind);
  }
}

function GridCard({
  card,
  cols,
  editing,
  onContextMenu,
  children,
}: {
  card: DashCard;
  cols: number;
  editing: boolean;
  onContextMenu: (e: React.MouseEvent) => void;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: card.id, disabled: !editing });


  return (
    <div
      ref={setNodeRef}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e);
      }}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        // `span N` sem linha de início deixa a grade empacotar sozinha: card
        // removido no meio não abre buraco, os de baixo sobem.
        gridColumn: `span ${Math.min(card.span, cols)}`,
        gridRow: card.h && card.h > 1 ? `span ${card.h}` : undefined,
      }}
      className={cn("relative min-w-0", isDragging && "z-10 opacity-40")}
    >
      {BARE.includes(card.kind) ? (
        <div className="h-full">{children}</div>
      ) : SHELLED.has(card.kind) ? (
        <Card className="h-full overflow-hidden">{children}</Card>
      ) : (
        // Built-in antigo: traz o próprio Card. O seletor de filho estica esse
        // card até a altura da célula sem tocar em nenhum dos componentes.
        <div className="h-full [&>*]:h-full">{children}</div>
      )}

      {editing && (
        <>
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Mover ${KIND_LABEL[card.kind]}`}
            title="Arraste pra mover"
            className="absolute left-1 top-1 z-20 flex h-6 w-6 cursor-grab touch-none items-center justify-center rounded bg-background/80 text-muted-foreground shadow-sm backdrop-blur active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <span className="pointer-events-none absolute left-8 top-1 z-20 rounded bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground shadow-sm backdrop-blur">
            {KIND_LABEL[card.kind]} · {card.span}×{card.h ?? 1}
          </span>
          <button
            type="button"
            onClick={(e) => {
              // Reusa o menu do card: uma porta só pra remover, largura e altura.
              e.preventDefault();
              onContextMenu(e);
            }}
            aria-label={`Opções de ${KIND_LABEL[card.kind]}`}
            className="absolute right-1 top-1 z-20 flex h-6 w-6 items-center justify-center rounded bg-background/80 text-muted-foreground shadow-sm backdrop-blur transition hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </>
      )}
    </div>
  );
}
