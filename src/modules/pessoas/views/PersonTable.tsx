import { useMemo, useState, type ReactNode } from "react";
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
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  Pencil,
  Trash2,
  UserPlus,
} from "lucide-react";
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
import { useInlineEdit, type InlineEditor } from "@/lib/inlineEdit";
import type { ContextMenuEntry } from "@/components/ui/context-menu";
import { CONTACT_PRIORITIES, CONTACT_RELATIONSHIP_TYPES } from "@/modules/crm/types";
import type { ListDensity } from "@/components/shared/ListDensityToggle";
import { groupPersons, type Person, type PersonGroupBy } from "../types";
import {
  CopyableContact,
  LastContact,
  PersonAvatar,
  PriorityBadge,
  RoleBadges,
} from "../components/PersonBits";

/**
 * Pessoas como TABELA, com o mesmo contrato das outras cinco (UI_GUIDELINES
 * §11): colunas que se escondem, redimensionam e reordenam, menu de contexto no
 * cabeçalho e na linha, multi-seleção, clique duplo editando a célula, e a alça
 * de arrastar pra ordem manual.
 *
 * Era a única tabela que tinha ficado de fora — e logo a que mais se manuseia:
 * mudar papel, prioridade ou cidade exigia abrir o card da pessoa, salvar e
 * voltar, três gestos pra trocar uma palavra.
 */

type PersonCol = {
  id: string;
  locked?: boolean;
  sortKey?: keyof Person;
  header: string;
  thClassName: string;
  tdClassName: string;
  resizable?: boolean;
  cell: (p: Person) => ReactNode;
  edit?: InlineEditor<Person>;
  /** Linhas em que a célula aceita edição (fornecedor puro não tem papéis). */
  editable?: (p: Person) => boolean;
};

type Props = {
  persons: Person[];
  density: ListDensity;
  groupBy: PersonGroupBy;
  onOpenDetail: (p: Person) => void;
  onEdit: (p: Person) => void;
  onDelete: (p: Person) => void;
  onDeleteMany?: (ps: Person[]) => void;
  onMakeContact: (p: Person) => void;
  /** Grava um campo editado direto na célula (clique duplo). */
  onInlineSave: (p: Person, patch: Record<string, unknown>) => Promise<void>;
  /** Grava os papéis (lista inteira) de um contato. */
  onSetRoles: (p: Person, roles: string[]) => Promise<void>;
  /** Grava a ordem manual (a posição de cada pessoa vira o sort_order). */
  onReorder: (ordered: Person[]) => Promise<void>;
  /** Entradas extras do botão direito (abrir WhatsApp, registrar contato…). */
  rowEntries: (p: Person) => ContextMenuEntry[];
  /** Ações sobre a multi-seleção (prioridade, papel, exportar). */
  manyEntries: (ps: Person[]) => ContextMenuEntry[];
};

export function PersonTable({
  persons,
  density,
  groupBy,
  onOpenDetail,
  onEdit,
  onDelete,
  onDeleteMany,
  onMakeContact,
  onInlineSave,
  onSetRoles,
  onReorder,
  rowEntries,
  manyEntries,
}: Props) {
  const { sorted, sortKey, sortDir, handleSort } = useTableSort(persons);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const cols = useResizableColumns("pessoas", [
    { id: "grip", width: 36, min: 36 },
    { id: "name", width: 260, min: 170 },
    { id: "roles", width: 200, min: 120 },
    { id: "priority", width: 110, min: 90 },
    { id: "city", width: 150, min: 100 },
    { id: "company", width: 160, min: 110 },
    { id: "contact", width: 200, min: 130 },
    { id: "last", width: 140, min: 110 },
    { id: "actions", width: 120, min: 100 },
  ]);

  const colDefs: Record<string, PersonCol> = {
    grip: {
      id: "grip",
      locked: true,
      header: "",
      thClassName: "px-1 py-2",
      tdClassName: "px-1 py-2",
      // A alça é desenhada na linha (precisa dos listeners do arrasto).
      cell: () => null,
    },
    name: {
      id: "name",
      locked: true,
      sortKey: "name",
      header: "Nome",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 font-medium",
      resizable: true,
      cell: (p) => (
        <span className="flex min-w-0 items-center gap-2">
          {/* A FOTO abre o card: é o alvo mais óbvio da linha e o único que
              não compete com a edição da célula. */}
          <PersonAvatar person={p} onClick={() => onOpenDetail(p)} />
          <span className="truncate">{p.name}</span>
        </span>
      ),
      edit: {
        kind: "text",
        label: "Nome",
        get: (p) => p.name,
        save: (p, raw) =>
          raw.trim()
            ? onInlineSave(p, { name: raw.trim() })
            : Promise.reject(new Error("o nome não pode ficar vazio")),
      },
    },
    roles: {
      id: "roles",
      header: "Papéis",
      thClassName: "px-3 py-2 text-left",
      tdClassName: "px-3 py-2",
      resizable: true,
      cell: (p) => <RoleBadges roles={p.roles} />,
      // "Fornecedor" não entra na lista: ele é DERIVADO do fornecedor espelho e
      // se ganha/perde pela aba Serviços, não marcando uma caixa.
      edit: {
        kind: "multi",
        label: "Papéis",
        options: CONTACT_RELATIONSHIP_TYPES.map((r) => ({ value: r, label: r })),
        get: (p) => p.contact?.relationship_types ?? [],
        save: (p, values) => onSetRoles(p, values),
      },
      editable: (p) => p.contact != null,
    },
    priority: {
      id: "priority",
      sortKey: "priorityRank",
      header: "Prioridade",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2",
      resizable: true,
      cell: (p) =>
        p.priority ? (
          <PriorityBadge priority={p.priority} />
        ) : (
          <span className="text-xs text-muted-foreground/40">{EMPTY_VALUE}</span>
        ),
      edit: {
        kind: "select",
        label: "Prioridade",
        clearable: true,
        options: CONTACT_PRIORITIES.map((p) => ({ value: p, label: p })),
        get: (p) => p.priority ?? "",
        save: (p, value) => onInlineSave(p, { priority: value || null }),
      },
    },
    city: {
      id: "city",
      sortKey: "city",
      header: "Cidade",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 text-muted-foreground",
      resizable: true,
      cell: (p) => <span className="truncate">{p.city ?? EMPTY_VALUE}</span>,
      edit: {
        kind: "text",
        label: "Cidade",
        get: (p) => p.city ?? "",
        save: (p, raw) => onInlineSave(p, { city: raw.trim() || null }),
      },
    },
    company: {
      id: "company",
      sortKey: "company",
      header: "Empresa",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 text-muted-foreground",
      resizable: true,
      cell: (p) => <span className="truncate">{p.company ?? EMPTY_VALUE}</span>,
      edit: {
        kind: "text",
        label: "Empresa",
        get: (p) => p.company ?? "",
        save: (p, raw) => onInlineSave(p, { company: raw.trim() || null }),
      },
      editable: (p) => p.contact != null,
    },
    contact: {
      id: "contact",
      header: "Contato",
      thClassName: "px-3 py-2 text-left",
      tdClassName: "px-3 py-2",
      resizable: true,
      cell: (p) => <CopyableContact person={p} />,
    },
    last: {
      id: "last",
      sortKey: "lastInteraction",
      header: "Último contato",
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2",
      resizable: true,
      cell: (p) => <LastContact person={p} />,
    },
    actions: {
      id: "actions",
      locked: true,
      header: "Ações",
      thClassName: "px-3 py-2 text-right",
      tdClassName: "px-3 py-2",
      cell: (p) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {p.contact == null && p.supplier != null && (
            <Button
              size="icon"
              variant="ghost"
              onClick={() => onMakeContact(p)}
              aria-label="Tornar contato"
              title="Tornar também contato"
            >
              <UserPlus className="h-4 w-4" />
            </Button>
          )}
          <Button size="icon" variant="ghost" onClick={() => onEdit(p)} aria-label="Editar">
            <Pencil className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={() => onDelete(p)} aria-label="Excluir">
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    },
  };

  const oc = useOrderableColumns(
    "pessoas",
    cols.defs.map((c) => ({ id: c.id, locked: colDefs[c.id].locked }))
  );
  const vis = useColumnVisibility(
    "pessoas",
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
  const ie = useInlineEdit<Person>((p) => p.key);
  const sel = useRowSelection(sorted, (p: Person) => p.key);
  const rowMenu = useRowMenu<Person>({
    onEdit,
    onDelete,
    extra: rowEntries,
    selection: {
      api: sel,
      onDeleteMany,
      extraMany: manyEntries,
      noun: ["pessoa", "pessoas"],
    },
    card: (row) => ({
      title: row.name,
      fields: oc.order
        .filter((id) => id !== "actions" && colDefs[id].header)
        .map((id) => ({ label: colDefs[id].header, value: colDefs[id].cell(row) })),
    }),
  });

  const tableWidth = shownOrder.reduce((s, id) => s + cols.widths[id], 0);

  // Arrastar só reordena na lista CORRIDA e sem ordenação por coluna: agrupada
  // ou ordenada por "Nome", a posição manual não apareceria e a alça seria um
  // gesto morto.
  const canReorder = sortKey == null && groupBy === "none";
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
  const rowKeys = useMemo(() => sorted.map((p) => p.key), [sorted]);

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = rowKeys.indexOf(String(active.id));
    const to = rowKeys.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = [...sorted];
    next.splice(to, 0, ...next.splice(from, 1));
    void onReorder(next);
  }

  // Grupos: cabeçalhos dentro do mesmo <tbody>, com contagem e colapso. A
  // tabela continua uma só — duas tabelas lado a lado perderiam as colunas
  // alinhadas, que é justamente o que faz a lista ser legível.
  const groups = useMemo(
    () => (groupBy === "none" ? null : groupPersons(sorted, groupBy)),
    [sorted, groupBy]
  );

  const compact = density === "compact";

  function renderRow(p: Person) {
    return (
      <PersonRow
        key={p.key}
        person={p}
        shownOrder={shownOrder}
        colDefs={colDefs}
        ie={ie}
        canReorder={canReorder}
        selClass={sel.rowClass(p)}
        selProps={sel.rowProps(p)}
        onOpenDetail={() => onOpenDetail(p)}
        onContextMenu={(e) => rowMenu.openFor(e, p)}
      />
    );
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <div className="overflow-x-auto rounded-md border">
        <SelectionBar
          sel={sel}
          total={sorted.length}
          noun={["pessoa", "pessoas"]}
          onDelete={onDeleteMany}
        />
        <table
          className={cn("table-fixed", compact ? "text-xs [&_td]:py-1 [&_th]:py-1" : "text-sm")}
          style={{ width: tableWidth }}
        >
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
          {groups ? (
            <tbody>
              {groups.map((g) => {
                const isClosed = collapsed.includes(g.key);
                return [
                  <tr key={`g-${g.key}`} className="border-t bg-muted/30">
                    <th colSpan={shownOrder.length} className="px-2 py-1.5 text-left">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsed((prev) =>
                            isClosed ? prev.filter((k) => k !== g.key) : [...prev, g.key]
                          )
                        }
                        className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                      >
                        {isClosed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        {g.label}
                        <span className="text-muted-foreground">({g.rows.length})</span>
                      </button>
                    </th>
                  </tr>,
                  ...(isClosed ? [] : g.rows.map(renderRow)),
                ];
              })}
            </tbody>
          ) : (
            <SortableContext items={rowKeys} strategy={verticalListSortingStrategy}>
              <tbody>{sorted.map(renderRow)}</tbody>
            </SortableContext>
          )}
        </table>
        {colMenu.element}
        {rowMenu.element}
        {ie.element}
      </div>
      {!canReorder && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          {groupBy === "none"
            ? "Ordenado por coluna. Clique no cabeçalho até tirar a ordenação pra poder arrastar as linhas."
            : "Agrupado. Tire o agrupamento (Filtros → Agrupar por) pra poder arrastar as linhas."}
        </p>
      )}
    </DndContext>
  );
}

function PersonRow({
  person: p,
  shownOrder,
  colDefs,
  ie,
  canReorder,
  selClass,
  selProps,
  onOpenDetail,
  onContextMenu,
}: {
  person: Person;
  shownOrder: string[];
  colDefs: Record<string, PersonCol>;
  ie: ReturnType<typeof useInlineEdit<Person>>;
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
  } = useSortable({ id: p.key, disabled: !canReorder });
  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "cursor-pointer border-t transition-colors hover:bg-muted/40",
        INTERACTIVE_ROW_CLASS,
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
                    : "Tire a ordenação/agrupamento pra poder arrastar"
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
        const editor = c.edit && (!c.editable || c.editable(p)) ? c.edit : undefined;
        return (
          <td key={id} className={c.tdClassName} {...ie.cellProps(p, id, editor)}>
            {editor && ie.isEditing(p, id) ? ie.field(p, editor) : c.cell(p)}
          </td>
        );
      })}
    </tr>
  );
}
