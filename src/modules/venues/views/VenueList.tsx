import { useMemo, type ReactNode } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EMPTY_VALUE } from "@/lib/format";
import { cn } from "@/lib/utils";
import { INTERACTIVE_ROW_CLASS, interactiveRowProps } from "@/lib/interactiveRow";
import { useTableSort } from "@/lib/useTableSort";
import { ColResizer, useResizableColumns } from "@/lib/resizableColumns";
import {
  OrderableHeader,
  SortableTh,
  SortLabel,
  useOrderableColumns,
} from "@/lib/orderableColumns";
import { useColumnVisibility } from "@/lib/columnVisibility";
import { useColumnMenu } from "@/lib/columnMenu";
import { useRowMenu } from "@/lib/rowMenu";
import { SelectionBar, useRowSelection } from "@/lib/rowSelection";
import { parseDecimalBR, useInlineEdit, type InlineEditor } from "@/lib/inlineEdit";
import { VenuePriorityBadge } from "../components/VenueStar";
import { VENUE_PRIORITIES, VENUE_TYPES, type Venue } from "../types";

/**
 * Lista de venues como TABELA, com o mesmo contrato das outras quatro
 * (UI_GUIDELINES §11): colunas que se escondem, redimensionam e reordenam,
 * menu de contexto no cabeçalho e na linha, clique duplo editando a célula.
 *
 * O que ela tem a mais: a ALÇA de arrastar, que define a ordem de exibição à
 * mão. A alça só funciona sem ordenação por coluna ligada — com "Nome" ou
 * "Capacidade" ordenando, a posição manual não teria efeito nenhum e arrastar
 * seria um gesto que não faz nada.
 */

type VenueCol = {
  id: string;
  locked?: boolean;
  sortKey?: keyof Venue;
  header: string;
  thClassName: string;
  tdClassName: string;
  resizable?: boolean;
  cell: (v: Venue) => ReactNode;
  edit?: InlineEditor<Venue>;
};

type Props = {
  venues: Venue[];
  onOpenDetail: (v: Venue) => void;
  onEdit: (v: Venue) => void;
  onDelete: (v: Venue) => void;
  /** Exclusão em lote da multi-seleção. Omita pra não oferecer. */
  onDeleteMany?: (vs: Venue[]) => void;
  onCyclePriority: (v: Venue) => void;
  /** Grava um campo editado direto na célula (clique duplo). */
  onInlineSave?: (v: Venue, patch: Record<string, unknown>) => Promise<void>;
  /** Grava a ordem manual (a posição de cada id vira o sort_order). */
  onReorder: (orderedIds: number[]) => Promise<void>;
};

export function VenueList({
  venues,
  onOpenDetail,
  onEdit,
  onDelete,
  onDeleteMany,
  onCyclePriority,
  onInlineSave,
  onReorder,
}: Props) {
  const { sorted, sortKey, sortDir, handleSort } = useTableSort(venues);
  const cols = useResizableColumns("venues", [
    { id: "grip", width: 36, min: 36 },
    { id: "priority", width: 120, min: 90 },
    { id: "name", width: 240, min: 150 },
    { id: "venue_type", width: 150, min: 100 },
    { id: "city", width: 170, min: 110 },
    { id: "capacity", width: 120, min: 90 },
    { id: "accepts_events", width: 130, min: 100 },
    { id: "owner_name", width: 170, min: 110 },
    { id: "actions", width: 110, min: 90 },
  ]);

  const colDefs: Record<string, VenueCol> = {
    grip: {
      id: "grip",
      locked: true,
      header: "",
      thClassName: "px-1 py-2",
      tdClassName: "px-1 py-2",
      // A alça em si é desenhada na linha (precisa dos listeners do arrasto),
      // então aqui a célula é vazia de propósito.
      cell: () => null,
    },
    priority: {
      id: "priority",
      sortKey: "priority",
      header: "Prioridade",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2",
      resizable: true,
      cell: (v) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCyclePriority(v);
          }}
          title="Clique para mudar prioridade"
        >
          {v.priority ? (
            <VenuePriorityBadge priority={v.priority} />
          ) : (
            <span className="text-xs text-muted-foreground/40 transition hover:text-muted-foreground">
              + prioridade
            </span>
          )}
        </button>
      ),
      edit: onInlineSave && {
        kind: "select",
        label: "Prioridade",
        clearable: true,
        options: VENUE_PRIORITIES.map((p) => ({ value: p, label: p })),
        get: (v) => v.priority ?? "",
        save: (v, value) => onInlineSave(v, { priority: value || null }),
      },
    },
    name: {
      id: "name",
      locked: true,
      sortKey: "name",
      header: "Nome",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 font-medium",
      resizable: true,
      cell: (v) => (
        <span className="flex items-center gap-2">
          <span className="truncate">{v.name}</span>
          {v.founded_year && (
            <span className="shrink-0 text-xs font-normal text-muted-foreground">
              desde {v.founded_year}
            </span>
          )}
          {v.is_closed === 1 && (
            <Badge variant="destructive" className="shrink-0 text-xs">
              Fechado
            </Badge>
          )}
        </span>
      ),
      edit: onInlineSave && {
        kind: "text",
        label: "Nome",
        get: (v) => v.name,
        // Nome vazio deixaria a linha sem como se identificar; nesse caso o
        // save não chega a acontecer e o valor antigo fica.
        save: (v, raw) =>
          raw.trim()
            ? onInlineSave(v, { name: raw.trim() })
            : Promise.reject(new Error("o nome não pode ficar vazio")),
      },
    },
    venue_type: {
      id: "venue_type",
      sortKey: "venue_type",
      header: "Tipo",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 text-muted-foreground",
      resizable: true,
      cell: (v) => v.venue_type ?? EMPTY_VALUE,
      edit: onInlineSave && {
        kind: "select",
        label: "Tipo",
        clearable: true,
        options: VENUE_TYPES.map((t) => ({ value: t, label: t })),
        get: (v) => v.venue_type ?? "",
        save: (v, value) => onInlineSave(v, { venue_type: value || null }),
      },
    },
    city: {
      id: "city",
      sortKey: "city",
      header: "Cidade",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 text-muted-foreground",
      resizable: true,
      cell: (v) => [v.city, v.state].filter(Boolean).join(" / ") || EMPTY_VALUE,
      edit: onInlineSave && {
        kind: "text",
        label: "Cidade",
        get: (v) => v.city ?? "",
        save: (v, raw) => onInlineSave(v, { city: raw.trim() || null }),
      },
    },
    capacity: {
      id: "capacity",
      sortKey: "capacity",
      header: "Capacidade",
      thClassName: "px-3 py-2 text-right hover:text-foreground",
      tdClassName: "px-3 py-2 text-right tabular-nums",
      resizable: true,
      cell: (v) => (v.capacity ? <Badge variant="outline">{v.capacity}</Badge> : EMPTY_VALUE),
      edit: onInlineSave && {
        kind: "number",
        label: "Capacidade",
        get: (v) => v.capacity?.toString() ?? "",
        save: (v, raw) => onInlineSave(v, { capacity: parseDecimalBR(raw) ?? null }),
      },
    },
    accepts_events: {
      id: "accepts_events",
      sortKey: "accepts_events",
      header: "Aceita eventos",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 text-muted-foreground",
      resizable: true,
      cell: (v) =>
        v.accepts_events === 1 ? (
          <span className="truncate" title={v.partnership_type ?? undefined}>
            {v.partnership_type?.trim() || "Sim"}
          </span>
        ) : (
          EMPTY_VALUE
        ),
      edit: onInlineSave && {
        kind: "select",
        label: "Aceita eventos",
        options: [
          { value: "1", label: "Sim" },
          { value: "0", label: "Não" },
        ],
        get: (v) => String(v.accepts_events ?? 0),
        save: (v, value) => onInlineSave(v, { accepts_events: value === "1" ? 1 : 0 }),
      },
    },
    owner_name: {
      id: "owner_name",
      sortKey: "owner_name",
      header: "Dono",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 text-muted-foreground truncate",
      resizable: true,
      cell: (v) => v.owner_name ?? EMPTY_VALUE,
      edit: onInlineSave && {
        kind: "text",
        label: "Dono",
        get: (v) => v.owner_name ?? "",
        save: (v, raw) => onInlineSave(v, { owner_name: raw.trim() || null }),
      },
    },
    actions: {
      id: "actions",
      locked: true,
      header: "Ações",
      thClassName: "px-3 py-2 text-right",
      tdClassName: "px-3 py-2",
      cell: (v) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="icon" variant="ghost" onClick={() => onEdit(v)} aria-label="Editar">
            <Pencil className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={() => onDelete(v)} aria-label="Excluir">
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    },
  };

  const oc = useOrderableColumns(
    "venues",
    cols.defs.map((c) => ({ id: c.id, locked: colDefs[c.id].locked }))
  );
  const vis = useColumnVisibility(
    "venues",
    cols.defs.map((c) => ({
      id: c.id,
      label: colDefs[c.id].header || (c.id === "grip" ? "Alça" : c.id),
      locked: colDefs[c.id].locked,
    }))
  );
  const colMenu = useColumnMenu({ vis, onResetWidths: cols.resetAll });

  // UMA lista alimenta <colgroup>, cabeçalho e corpo — filtrar aqui é o que
  // impede os três de dessincronizarem ao ocultar uma coluna.
  const shownOrder = vis.filterVisible(oc.order);
  const ie = useInlineEdit<Venue>((v) => v.id);
  const sel = useRowSelection(sorted, (v: Venue) => v.id);
  const rowMenu = useRowMenu<Venue>({
    onEdit,
    onDelete,
    selection: { api: sel, onDeleteMany, noun: ["venue", "venues"] },
    card: (row) => ({
      title: row.name,
      fields: oc.order
        .filter((id) => id !== "actions" && colDefs[id].header)
        .map((id) => ({ label: colDefs[id].header, value: colDefs[id].cell(row) })),
    }),
  });

  const tableWidth = shownOrder.reduce((s, id) => s + cols.widths[id], 0);

  // Arrastar só reordena quando NÃO há ordenação por coluna: com "Nome"
  // ordenando, a posição manual não apareceria e a alça seria um gesto morto.
  const canReorder = sortKey == null;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
  const rowIds = useMemo(() => sorted.map((v) => String(v.id)), [sorted]);

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = rowIds.indexOf(String(active.id));
    const to = rowIds.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = [...rowIds];
    next.splice(to, 0, ...next.splice(from, 1));
    void onReorder(next.map(Number));
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <div className="overflow-x-auto rounded-md border">
        <SelectionBar sel={sel} total={sorted.length} noun={["venue", "venues"]} onDelete={onDeleteMany} />
        <table className="table-fixed text-sm" style={{ width: tableWidth }}>
          <colgroup>
            {shownOrder.map((id) => (
              <col key={id} style={cols.colStyle(id)} />
            ))}
          </colgroup>
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <OrderableHeader oc={oc}>
              <tr>
                {shownOrder.map((id) => {
                  const c = colDefs[id];
                  const active = !!c.sortKey && sortKey === c.sortKey;
                  return (
                    <SortableTh
                      key={id}
                      id={id}
                      locked={c.locked}
                      className={cn(c.thClassName, c.sortKey && "cursor-pointer")}
                      onClick={c.sortKey ? () => handleSort(c.sortKey!) : undefined}
                      onContextMenu={(e) => colMenu.openFor(e, id)}
                      title={
                        c.locked
                          ? "Botão direito: escolher colunas"
                          : "Clique pra ordenar · arraste pra reposicionar · botão direito pra escolher colunas"
                      }
                    >
                      {c.sortKey ? (
                        <SortLabel label={c.header} active={active} dir={active ? sortDir : null} />
                      ) : (
                        c.header
                      )}
                      {c.resizable && <ColResizer {...cols.resizer(id)} />}
                    </SortableTh>
                  );
                })}
              </tr>
            </OrderableHeader>
          </thead>
          <SortableContext items={rowIds} strategy={verticalListSortingStrategy}>
            <tbody>
              {sorted.map((v) => (
                <VenueRow
                  key={v.id}
                  venue={v}
                  shownOrder={shownOrder}
                  colDefs={colDefs}
                  ie={ie}
                  canReorder={canReorder}
                  selClass={sel.rowClass(v)}
                  selProps={sel.rowProps(v)}
                  onOpenDetail={() => onOpenDetail(v)}
                  onContextMenu={(e) => rowMenu.openFor(e, v)}
                />
              ))}
            </tbody>
          </SortableContext>
        </table>
        {colMenu.element}
        {rowMenu.element}
        {ie.element}
      </div>
      {!canReorder && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          Ordenado por coluna. Clique no cabeçalho até tirar a ordenação pra
          poder arrastar as linhas.
        </p>
      )}
    </DndContext>
  );
}

function VenueRow({
  venue: v,
  shownOrder,
  colDefs,
  ie,
  canReorder,
  selClass,
  selProps,
  onOpenDetail,
  onContextMenu,
}: {
  venue: Venue;
  shownOrder: string[];
  colDefs: Record<string, VenueCol>;
  ie: ReturnType<typeof useInlineEdit<Venue>>;
  canReorder: boolean;
  selClass: string;
  selProps: React.ComponentProps<"tr">;
  onOpenDetail: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: String(v.id), disabled: !canReorder });
  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "cursor-pointer border-t transition-colors hover:bg-muted/40",
        INTERACTIVE_ROW_CLASS,
        v.is_closed === 1 && "opacity-60",
        isDragging && "opacity-30",
        selClass
      )}
      {...interactiveRowProps(onOpenDetail, "double")}
      {...selProps}
      onContextMenu={onContextMenu}
      title="Clique duplo pra editar · botão direito pra mais opções"
    >
      {shownOrder.map((id) => {
        const c = colDefs[id];
        if (id === "grip") {
          return (
            <td key={id} className={c.tdClassName}>
              {/* Só a alça carrega os listeners do arrasto: a linha inteira
                  arrastável brigaria com o clique duplo e com o menu. */}
              <button
                type="button"
                ref={setActivatorNodeRef}
                {...attributes}
                {...listeners}
                disabled={!canReorder}
                aria-label="Arrastar pra reordenar"
                title={
                  canReorder
                    ? "Arraste pra mudar a ordem"
                    : "Tire a ordenação por coluna pra poder arrastar"
                }
                className={cn(
                  "flex h-6 w-6 touch-none items-center justify-center rounded text-muted-foreground/50",
                  canReorder
                    ? "cursor-grab hover:bg-accent hover:text-muted-foreground active:cursor-grabbing"
                    : "cursor-not-allowed opacity-30"
                )}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <GripVertical className="h-4 w-4" />
              </button>
            </td>
          );
        }
        return (
          <td key={id} className={c.tdClassName} {...ie.cellProps(v, id, c.edit)}>
            {c.edit && ie.isEditing(v, id) ? ie.field(v, c.edit) : c.cell(v)}
          </td>
        );
      })}
    </tr>
  );
}
