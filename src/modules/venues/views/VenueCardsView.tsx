import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Building2, Pencil, Trash2, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EMPTY_VALUE } from "@/lib/format";
import { useImageUrl } from "@/lib/uploads";
import { cn } from "@/lib/utils";
import { PendingTasksBadge } from "@/modules/tasks/components/PendingTasksBadge";
import { VenuePriorityBadge, prioritySortWeight } from "../components/VenueStar";
import {
  VENUE_PRIORITIES,
  VENUE_REASSIGNABLE_GROUPS,
  VENUE_TYPES,
  type Venue,
  type VenueGroupBy,
} from "../types";

/**
 * Visão de cards dos venues, agrupada pelo campo escolhido em "Agrupar por".
 *
 * Arrastar faz DUAS coisas, dependendo de onde o card cai:
 * - noutra categoria → reatribui o campo do agrupamento (o tipo, a prioridade);
 * - dentro da mesma → só muda a posição, gravada em venues.sort_order.
 *
 * Reatribuir só vale nos agrupamentos em que o campo é uma escolha fechada
 * (`VENUE_REASSIGNABLE_GROUPS`). Agrupado por cidade o arrasto apenas reordena:
 * cidade é texto livre, e um venue não muda de cidade porque o card foi parar
 * noutra pilha.
 */

/** Chave e rótulo do grupo a que um venue pertence, no agrupamento atual. */
const NO_GROUP = "__none__";

function groupKeyOf(v: Venue, by: VenueGroupBy): string {
  switch (by) {
    case "venue_type":
      return v.venue_type ?? NO_GROUP;
    case "priority":
      return v.priority ?? NO_GROUP;
    case "city":
      return v.city?.trim() || NO_GROUP;
    case "accepts_events":
      return v.accepts_events === 1 ? "yes" : "no";
    case "none":
      return "all";
  }
}

function groupLabelOf(key: string, by: VenueGroupBy): string {
  if (by === "none") return "Todos";
  if (by === "accepts_events") return key === "yes" ? "Aceita eventos" : "Não aceita eventos";
  if (key === NO_GROUP) {
    return by === "venue_type" ? "Sem tipo" : by === "priority" ? "Sem prioridade" : "Sem cidade";
  }
  if (by === "venue_type") {
    return (
      {
        Club: "Clubs",
        Bar: "Bares",
        "Espaço para eventos": "Espaços para eventos",
        Festival: "Festivais",
        Teatro: "Teatros",
      } as Record<string, string>
    )[key] ?? key;
  }
  return key;
}

/**
 * As categorias FIXAS de cada agrupamento, na ordem em que aparecem. Fixas
 * porque uma categoria vazia precisa continuar na tela pra ter onde soltar o
 * card — se ela sumisse ao esvaziar, não daria pra devolver nada pra ela.
 */
function fixedKeys(by: VenueGroupBy): string[] | null {
  if (by === "venue_type") return [...VENUE_TYPES, NO_GROUP];
  if (by === "priority") return [...VENUE_PRIORITIES, NO_GROUP];
  if (by === "accepts_events") return ["yes", "no"];
  if (by === "none") return ["all"];
  return null; // cidade: as categorias saem dos dados
}

/**
 * Posição de exibição: quem foi posicionado à mão vem primeiro, na sua ordem;
 * o resto segue o desempate de sempre (prioridade e depois nome).
 *
 * Quem ordena é a PÁGINA, uma vez por busca, não esta view a cada render — é o
 * que impede o card de teleportar enquanto se clica na prioridade pra passar de
 * Alta a Média a Baixa, que é um gesto de três cliques no mesmo lugar.
 */
export function venueDisplayOrder(a: Venue, b: Venue): number {
  const ao = a.sort_order > 0 ? a.sort_order : Number.MAX_SAFE_INTEGER;
  const bo = b.sort_order > 0 ? b.sort_order : Number.MAX_SAFE_INTEGER;
  if (ao !== bo) return ao - bo;
  const w = prioritySortWeight(a.priority) - prioritySortWeight(b.priority);
  return w !== 0 ? w : a.name.localeCompare(b.name);
}

type Props = {
  venues: Venue[];
  groupBy: VenueGroupBy;
  onOpen: (v: Venue) => void;
  onEdit: (v: Venue) => void;
  onDelete: (v: Venue) => void;
  onCyclePriority: (v: Venue) => void;
  /** Grava a ordem manual (a posição de cada id vira o sort_order). */
  onReorder: (orderedIds: number[]) => Promise<void>;
  /** Move o venue pra outra categoria do agrupamento atual. */
  onReassign: (v: Venue, groupKey: string) => Promise<void>;
};

export function VenueCardsView({
  venues,
  groupBy,
  onOpen,
  onEdit,
  onDelete,
  onCyclePriority,
  onReorder,
  onReassign,
}: Props) {
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const sensors = useSensors(
    // 5px de folga: sem isso um clique simples no card já contaria como arrasto
    // e o card nunca abriria.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const groups = useMemo(() => {
    const byKey = new Map<string, Venue[]>();
    for (const v of venues) {
      const k = groupKeyOf(v, groupBy);
      const arr = byKey.get(k);
      if (arr) arr.push(v);
      else byKey.set(k, [v]);
    }
    const keys =
      fixedKeys(groupBy) ??
      [...byKey.keys()].sort((a, b) =>
        a === NO_GROUP ? 1 : b === NO_GROUP ? -1 : a.localeCompare(b)
      );
    return keys.map((key) => ({
      key,
      label: groupLabelOf(key, groupBy),
      // Sem reordenar: `venues` já chega na ordem de exibição.
      items: byKey.get(key) ?? [],
    }));
  }, [venues, groupBy]);

  const canReassign = VENUE_REASSIGNABLE_GROUPS.includes(groupBy);
  const dragging = draggingId != null ? venues.find((v) => v.id === draggingId) ?? null : null;

  function onDragStart(e: DragStartEvent) {
    setDraggingId(Number(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setDraggingId(null);
    const { active, over } = e;
    if (!over) return;
    const id = Number(active.id);
    const v = venues.find((x) => x.id === id);
    if (!v) return;

    // O alvo pode ser a própria área do grupo (solto no vazio) ou outro card.
    const overId = String(over.id);
    const targetKey = overId.startsWith("group:")
      ? overId.slice(6)
      : groupKeyOf(venues.find((x) => x.id === Number(overId)) ?? v, groupBy);

    const target = groups.find((g) => g.key === targetKey);
    const ids = (target?.items ?? []).filter((x) => x.id !== id).map((x) => x.id);
    const overIdx = overId.startsWith("group:") ? -1 : ids.indexOf(Number(overId));
    ids.splice(overIdx >= 0 ? overIdx : ids.length, 0, id);

    const movedGroup = groupKeyOf(v, groupBy) !== targetKey;
    if (movedGroup && !canReassign) return; // cidade: arrasto entre pilhas não vale
    void (async () => {
      if (movedGroup) await onReassign(v, targetKey);
      await onReorder(ids);
    })();
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDraggingId(null)}
    >
      <p className="mb-2 text-[11px] text-muted-foreground">
        {canReassign
          ? "Arraste um card pra mudar a ordem, ou pra outra categoria pra reclassificar."
          : "Arraste um card pra mudar a ordem."}
      </p>
      <div className="space-y-6">
        {groups.map((group) => (
          <GroupDropZone key={group.key} id={group.key} empty={group.items.length === 0}>
            <div className="mb-2 flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {group.label}
              </h3>
              <Badge variant="outline" className="text-xs">
                {group.items.length}
              </Badge>
            </div>
            <SortableContext
              items={group.items.map((v) => String(v.id))}
              strategy={rectSortingStrategy}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {group.items.map((v) => (
                  <SortableVenueCard
                    key={v.id}
                    venue={v}
                    onOpen={() => onOpen(v)}
                    onEdit={() => onEdit(v)}
                    onDelete={() => onDelete(v)}
                    onCyclePriority={() => onCyclePriority(v)}
                  />
                ))}
              </div>
            </SortableContext>
            {group.items.length === 0 && (
              <p className="py-3 text-center text-xs text-muted-foreground">
                {canReassign ? "Arraste venues pra cá." : "Nada aqui."}
              </p>
            )}
          </GroupDropZone>
        ))}
      </div>
      <DragOverlay>
        {dragging ? (
          <div className="rounded-lg border bg-background px-3 py-2 text-sm shadow-lg">
            {dragging.name}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function GroupDropZone({
  id,
  empty,
  children,
}: {
  id: string;
  empty: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `group:${id}` });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "rounded-lg transition-colors",
        isOver && "bg-primary/5 ring-1 ring-inset ring-primary/30",
        empty && "border border-dashed p-2"
      )}
    >
      {children}
    </div>
  );
}

function SortableVenueCard({
  venue: v,
  onOpen,
  onEdit,
  onDelete,
  onCyclePriority,
}: {
  venue: Venue;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCyclePriority: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: String(v.id),
  });
  const photoUrl = useImageUrl(v.photo_path);
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") onOpen();
      }}
      className={cn(
        "group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-card text-left transition hover:border-primary hover:shadow-md",
        "touch-none",
        v.is_closed === 1 && "opacity-50",
        isDragging && "opacity-30"
      )}
    >
      {v.priority && (
        <div className="absolute left-2 top-2 z-10">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onCyclePriority();
            }}
            title="Clique para mudar prioridade"
          >
            <VenuePriorityBadge priority={v.priority} />
          </button>
        </div>
      )}
      <div className="absolute right-2 top-2 z-10 flex gap-1 opacity-0 transition group-hover:opacity-100">
        <Button
          size="icon"
          variant="secondary"
          className="h-7 w-7 shadow-sm"
          aria-label="Editar"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          size="icon"
          variant="secondary"
          className="h-7 w-7 shadow-sm"
          aria-label="Excluir"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <Trash2 className="h-3.5 w-3.5 text-destructive" />
        </Button>
      </div>
      <div className="h-32 w-full bg-muted">
        {photoUrl ? (
          <img
            src={photoUrl}
            alt={v.name}
            className="h-full w-full object-cover transition group-hover:scale-105"
            draggable={false}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <Building2 className="h-8 w-8" />
          </div>
        )}
      </div>
      <div className="space-y-1.5 p-3">
        <div className="flex items-center gap-2 leading-tight">
          <span className="font-medium">{v.name}</span>
          {v.is_closed === 1 && (
            <Badge variant="destructive" className="text-xs">
              Fechado
            </Badge>
          )}
          <PendingTasksBadge entityType="venue" entityId={v.id} className="ml-auto" />
        </div>
        <div className="text-xs text-muted-foreground">
          {[v.city, v.state].filter(Boolean).join(" / ") || EMPTY_VALUE}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {v.capacity && (
            <Badge variant="outline" className="gap-1">
              <Users className="h-3 w-3" />
              {v.capacity}
            </Badge>
          )}
          {v.accepts_events === 1 && (
            <Badge variant="outline" className="text-xs">
              aceita eventos
            </Badge>
          )}
          {v.founded_year && <span className="tabular-nums">desde {v.founded_year}</span>}
          {!v.priority && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onCyclePriority();
              }}
              className="text-xs text-muted-foreground/40 transition hover:text-muted-foreground"
              title="Definir prioridade"
            >
              + prioridade
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
