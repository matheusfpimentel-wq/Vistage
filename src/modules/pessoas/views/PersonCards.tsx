import { useMemo } from "react";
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
  rectSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pencil, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useRowMenu } from "@/lib/rowMenu";
import type { ContextMenuEntry } from "@/components/ui/context-menu";
import {
  CopyableContact,
  LastContact,
  PersonAvatar,
  PriorityBadge,
  RoleBadges,
} from "../components/PersonBits";
import { groupPersons, type Person, type PersonGroupBy } from "../types";

/**
 * Pessoas em cards. Ganhou o mesmo botão direito da tabela (não havia nenhum: o
 * card só respondia a clique) e a alça de arrastar, que grava a mesma ordem
 * manual — as duas visões leem o mesmo sort_order.
 */

type Props = {
  persons: Person[];
  groupBy: PersonGroupBy;
  onOpenDetail: (p: Person) => void;
  onEdit: (p: Person) => void;
  onDelete: (p: Person) => void;
  onMakeContact: (p: Person) => void;
  onReorder: (ordered: Person[]) => Promise<void>;
  rowEntries: (p: Person) => ContextMenuEntry[];
};

export function PersonCards({
  persons,
  groupBy,
  onOpenDetail,
  onEdit,
  onDelete,
  onMakeContact,
  onReorder,
  rowEntries,
}: Props) {
  const rowMenu = useRowMenu<Person>({
    onEdit,
    onDelete,
    extra: rowEntries,
    card: (p) => ({
      title: p.name,
      fields: [
        { label: "Papéis", value: p.roles.join(" · ") || "Pessoa" },
        { label: "Prioridade", value: p.priority ?? "—" },
        { label: "Cidade", value: p.city ?? "—" },
        { label: "Empresa", value: p.company ?? "—" },
        { label: "Email", value: p.email ?? "—" },
        { label: "Telefone", value: p.phone ?? "—" },
        { label: "Instagram", value: p.instagram ?? "—" },
      ],
    }),
  });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
  const keys = useMemo(() => persons.map((p) => p.key), [persons]);
  // Agrupado, arrastar não tem onde cair: a ordem manual é uma lista só.
  const canReorder = groupBy === "none";

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = keys.indexOf(String(active.id));
    const to = keys.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = [...persons];
    next.splice(to, 0, ...next.splice(from, 1));
    void onReorder(next);
  }

  const groups = useMemo(
    () => (groupBy === "none" ? null : groupPersons(persons, groupBy)),
    [persons, groupBy]
  );

  const card = (p: Person) => (
    <SortablePersonCard
      key={p.key}
      person={p}
      canReorder={canReorder}
      onOpen={() => onOpenDetail(p)}
      onEdit={() => onEdit(p)}
      onDelete={() => onDelete(p)}
      onMakeContact={() => onMakeContact(p)}
      onContextMenu={(e) => rowMenu.openFor(e, p)}
    />
  );

  const grid = (rows: Person[]) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {rows.map(card)}
    </div>
  );

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={keys} strategy={rectSortingStrategy}>
        {groups ? (
          // Agrupado: um bloco por grupo, com contagem. Mesmo recorte da
          // tabela (a função de agrupar é a mesma), pra trocar de visão não
          // trocar o que está na tela.
          <div className="space-y-4">
            {groups.map((g) => (
              <section key={g.key} className="space-y-2">
                <h3 className="flex items-baseline gap-1.5 border-b pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {g.label}
                  <span className="text-muted-foreground/60">({g.rows.length})</span>
                </h3>
                {grid(g.rows)}
              </section>
            ))}
          </div>
        ) : (
          grid(persons)
        )}
      </SortableContext>
      {rowMenu.element}
    </DndContext>
  );
}

function SortablePersonCard({
  person: p,
  canReorder,
  onOpen,
  onEdit,
  onDelete,
  onMakeContact,
  onContextMenu,
}: {
  person: Person;
  canReorder: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onMakeContact: () => void;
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
  const canBecomeContact = p.contact == null && p.supplier != null;
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") onOpen();
      }}
      className={cn(
        "group relative flex cursor-pointer items-center gap-3 overflow-hidden glass-panel p-3 text-left transition hover:border-primary hover:shadow-md",
        isDragging && "opacity-30"
      )}
      title="Clique pra abrir · botão direito pra mais opções"
    >
      <div
        className="absolute bottom-2 right-2 z-10 flex gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100"
        onClick={(e) => e.stopPropagation()}
      >
        {canBecomeContact && (
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 bg-card shadow-sm"
            aria-label="Tornar contato"
            title="Tornar também contato"
            onClick={onMakeContact}
          >
            <UserPlus className="h-4 w-4" />
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7 bg-card shadow-sm"
          aria-label="Editar"
          onClick={onEdit}
        >
          <Pencil className="h-4 w-4" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7 bg-card shadow-sm"
          aria-label="Excluir"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      </div>
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        disabled={!canReorder}
        aria-label="Arrastar pra reordenar"
        title={canReorder ? "Arraste pra mudar a ordem" : "Tire o agrupamento pra poder arrastar"}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "absolute left-1 top-1 z-10 flex h-6 w-6 touch-none items-center justify-center rounded text-muted-foreground/40 opacity-0 transition group-hover:opacity-100",
          canReorder ? "cursor-grab active:cursor-grabbing hover:text-muted-foreground" : "hidden"
        )}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <PersonAvatar person={p} size="lg" onClick={onOpen} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <span className="block truncate font-medium leading-tight">{p.name}</span>
        {p.company && (
          <span className="block truncate text-xs text-muted-foreground">{p.company}</span>
        )}
        <div className="text-[11px]">
          <CopyableContact person={p} />
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <RoleBadges roles={p.roles} iconOnly />
        <PriorityBadge priority={p.priority} />
        {/* Último contato também no card: é o dado que diz de quem cobrar
            retorno, e o card é a visão padrão. */}
        {p.lastInteraction && <LastContact person={p} />}
      </div>
    </div>
  );
}
