import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Building2, LayoutGrid, List, Loader2, Map, Plus, Repeat } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { SeriesView } from "./views/SeriesView";

const VenueMap = lazy(() =>
  import("./VenueMap").then((m) => ({ default: m.VenueMap }))
);
import { confirmDialog } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
import { VenueForm } from "./forms/VenueForm";
import { VenueDetail } from "./forms/VenueDetail";
import {
  countActiveVenueFilters,
  deleteVenue,
  getVenue,
  listVenues,
  reorderVenues,
  updateVenue,
  type VenueFilters,
} from "./api";
import {
  VENUE_GROUP_BY_LABEL,
  VENUE_GROUP_BYS,
  VENUE_PRIORITIES,
  VENUE_TYPES,
  type Venue,
  type VenueGroupBy,
} from "./types";
import { VenueCardsView, venueDisplayOrder } from "./views/VenueCardsView";
import { VenueList } from "./views/VenueList";
import { useNewItemShortcut } from "@/lib/shortcuts";
import { useModuleView } from "@/lib/moduleView";
import { persistDocSetting } from "@/lib/docSettings";
import { PendingTasksProvider } from "@/modules/tasks/components/PendingTasksContext";
import { cn } from "@/lib/utils";
import { ModuleToolbar } from "@/components/shared/ModuleToolbar";
import { ViewToggle } from "@/components/shared/ViewToggle";

type ViewMode = "cards" | "list" | "map" | "festas";

// Prefixo `vistage.cols.` = chave PORTÁTIL: o agrupamento escolhido viaja no
// .vistage e volta ao abrir o documento noutra máquina.
const GROUP_BY_KEY = "vistage.cols.groupBy.venues";

function readGroupBy(): VenueGroupBy | null {
  try {
    const v = localStorage.getItem(GROUP_BY_KEY);
    return v && (VENUE_GROUP_BYS as readonly string[]).includes(v)
      ? (v as VenueGroupBy)
      : null;
  } catch {
    return null;
  }
}

/**
 * Filtro de várias escolhas em fichas. Nenhuma marcada = filtro DESLIGADO (todos
 * passam), não "nenhum serve" — desmarcar a última ficha tem que voltar ao
 * normal, não esvaziar a tela.
 */
function FilterChips({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: readonly string[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => {
          const on = selected.includes(o);
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(o)}
              className={cn(
                "rounded-full border px-2 py-0.5 text-xs transition-colors",
                on
                  ? "border-primary bg-primary/15 text-foreground"
                  : "text-muted-foreground hover:bg-accent"
              )}
            >
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function VenuesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<VenueFilters>({
    city: "",
    search: "",
    state: "",
    venueTypes: [],
    priorities: [],
    minCapacity: null,
    maxCapacity: null,
  });
  const [view, setView] = useModuleView<ViewMode>("venues", "cards");
  // A escolha do agrupamento viaja no .vistage: o prefixo `vistage.cols.` é
  // portátil, então abrir o documento noutra máquina mantém a visão.
  const [groupBy, setGroupBy] = useState<VenueGroupBy>(
    () => readGroupBy() ?? "venue_type"
  );

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Venue | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);

  // Frozen card order — only rebuilt when a full fetch happens
  const cardOrderRef = useRef<Venue[]>([]);

  // O estado JÁ é o shape que a consulta usa — manter duas formas do mesmo
  // filtro foi o que fez a cidade sumir da busca em versões anteriores.
  const queryFilters: VenueFilters = filters;

  /** Liga/desliga um valor num filtro de lista (tipos, prioridades). */
  function toggleInList(key: "venueTypes" | "priorities", value: string) {
    setFilters((f) => {
      const cur = f[key] ?? [];
      return {
        ...f,
        [key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value],
      };
    });
  }

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listVenues(queryFilters);
      setVenues(data);
      cardOrderRef.current = [...data].sort(venueDisplayOrder);
    } finally {
      setLoading(false);
    }
  }, [queryFilters]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const openId = searchParams.get("open");
    if (!openId) return;
    const id = Number(openId);
    void getVenue(id).then((venue) => {
      if (venue) {
        setDetailId(venue.id);
        setDetailOpen(true);
      }
    });
    setSearchParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function cyclePriority(v: Venue) {
    const priorities: Array<Venue["priority"]> = [null, "Alta", "Média", "Baixa"];
    const idx = priorities.indexOf(v.priority);
    const next = priorities[(idx + 1) % priorities.length];
    // Optimistic badge update without reordering cards
    setVenues((prev) => prev.map((x) => (x.id === v.id ? { ...x, priority: next } : x)));
    cardOrderRef.current = cardOrderRef.current.map((x) => (x.id === v.id ? { ...x, priority: next } : x));
    try {
      await updateVenue({ id: v.id, priority: next });
    } catch (e) {
      toast.error(`Erro: ${String(e)}`);
      await refresh();
    }
  }

  const cardVenues = cardOrderRef.current.length > 0 ? cardOrderRef.current : [...venues];

  function changeGroupBy(next: VenueGroupBy) {
    setGroupBy(next);
    void persistDocSetting(GROUP_BY_KEY, next);
  }

  /** Move o venue pra outra categoria do agrupamento atual. */
  async function reassignGroup(v: Venue, groupKey: string) {
    const patch: Partial<Venue> =
      groupBy === "venue_type"
        ? { venue_type: groupKey === "__none__" ? null : (groupKey as Venue["venue_type"]) }
        : groupBy === "priority"
          ? { priority: groupKey === "__none__" ? null : (groupKey as Venue["priority"]) }
          : groupBy === "accepts_events"
            ? { accepts_events: groupKey === "yes" ? 1 : 0 }
            : {};
    if (Object.keys(patch).length === 0) return;
    try {
      await updateVenue({ id: v.id, ...patch });
    } catch (e) {
      toast.error(`Erro: ${String(e)}`);
    }
  }

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  useNewItemShortcut(openCreate);

  function openEdit(v: Venue) {
    setEditing(v);
    setFormOpen(true);
  }

  function openDetail(v: Venue) {
    setDetailId(v.id);
    setDetailOpen(true);
  }

  async function handleDelete(v: Venue) {
    const ok = await confirmDialog({
      title: "Excluir",
      description: `Excluir "${v.name}"? GIGs vinculadas vão perder a referência mas preservam o nome do venue como texto.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteVenue(v.id);
      toast.success("Venue excluído");
      await refresh();
    } catch (e) {
      toast.error(`Erro: ${String(e)}`);
    }
  }

  async function handleDeleteMany(vs: Venue[]) {
    if (vs.length === 0) return;
    const ok = await confirmDialog({
      title: "Excluir venues",
      description: `Excluir ${vs.length} venues selecionados? GIGs vinculadas vão perder a referência mas preservam o nome como texto.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    try {
      await Promise.all(vs.map((v) => deleteVenue(v.id)));
      toast.success(`${vs.length} venues excluídos`);
      await refresh();
    } catch (e) {
      toast.error(`Erro: ${String(e)}`);
      await refresh();
    }
  }

  return (
    <div className="space-y-4">
      <ModuleToolbar
        primaryAction={
          view === "festas" ? undefined : { label: "Novo venue", icon: Plus, onClick: openCreate }
        }
        search={
          view === "festas"
            ? undefined
            : {
                value: filters.search ?? "",
                onChange: (v) => setFilters((f) => ({ ...f, search: v })),
                placeholder: "Buscar venue, dono, notas…",
              }
        }
        filtersActiveCount={view === "festas" ? 0 : countActiveVenueFilters(filters)}
        filters={
          view === "festas" ? undefined : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Cidade</label>
                <Input
                  placeholder="Cidade"
                  value={filters.city ?? ""}
                  onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Estado</label>
                <Input
                  placeholder="UF"
                  value={filters.state ?? ""}
                  onChange={(e) => setFilters((f) => ({ ...f, state: e.target.value }))}
                />
              </div>
            </div>

            <FilterChips
              label="Tipo"
              options={VENUE_TYPES as readonly string[]}
              selected={filters.venueTypes ?? []}
              onToggle={(v) => toggleInList("venueTypes", v)}
            />
            <FilterChips
              label="Prioridade"
              options={VENUE_PRIORITIES as readonly string[]}
              selected={filters.priorities ?? []}
              onToggle={(v) => toggleInList("priorities", v)}
            />

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Capacidade mín.
                </label>
                <Input
                  type="number"
                  inputMode="numeric"
                  placeholder="—"
                  value={filters.minCapacity ?? ""}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      minCapacity: e.target.value === "" ? null : Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Capacidade máx.
                </label>
                <Input
                  type="number"
                  inputMode="numeric"
                  placeholder="—"
                  value={filters.maxCapacity ?? ""}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      maxCapacity: e.target.value === "" ? null : Number(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Aceita eventos
                </label>
                <Select
                  value={
                    filters.acceptsEvents === undefined
                      ? "all"
                      : filters.acceptsEvents
                        ? "yes"
                        : "no"
                  }
                  onValueChange={(v) =>
                    setFilters((f) => ({
                      ...f,
                      acceptsEvents: v === "all" ? undefined : v === "yes",
                    }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tanto faz</SelectItem>
                    <SelectItem value="yes">Só os que aceitam</SelectItem>
                    <SelectItem value="no">Só os que não aceitam</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Situação</label>
                <Select
                  value={filters.closed ?? "all"}
                  onValueChange={(v) =>
                    setFilters((f) => ({
                      ...f,
                      closed: v === "all" ? undefined : (v as "open" | "closed"),
                    }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Abertos e fechados</SelectItem>
                    <SelectItem value="open">Só abertos</SelectItem>
                    <SelectItem value="closed">Só fechados</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </>
          )
        }
        leftControls={
          <>
          {view === "cards" && (
            <Select value={groupBy} onValueChange={(v) => changeGroupBy(v as VenueGroupBy)}>
              <SelectTrigger className="h-9 w-auto gap-1 px-2 text-xs">
                <span className="text-muted-foreground">Agrupar:</span>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {VENUE_GROUP_BYS.map((g) => (
                  <SelectItem key={g} value={g}>
                    {VENUE_GROUP_BY_LABEL[g]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <ViewToggle
            options={[
              { value: "cards", label: "Cards", icon: LayoutGrid },
              { value: "list", label: "Lista", icon: List },
              { value: "map", label: "Mapa", icon: Map },
              { value: "festas", label: "Festas", icon: Repeat },
            ]}
            value={view}
            onChange={setView}
          />
          </>
        }
        resultCount={view === "festas" ? undefined : venues.length}
        resultLabel="venues"
      />

      {view === "festas" ? (
        <SeriesView venues={venues} />
      ) : view === "map" ? (
        <Suspense
          fallback={
            <div className="flex h-64 items-center justify-center text-muted-foreground gap-2">
              <Loader2 className="h-5 w-5 animate-spin" /> Carregando mapa…
            </div>
          }
        >
          <VenueMap
            venues={venues}
            onOpenDetail={openDetail}
            onRefresh={() => void refresh()}
          />
        </Suspense>
      ) : loading ? (
        <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">Carregando…</div>
      ) : venues.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="Nenhum venue cadastrado ainda."
        />
      ) : view === "cards" ? (
        <PendingTasksProvider entityType="venue">
          <VenueCardsView
            venues={cardVenues}
            groupBy={groupBy}
            onOpen={openDetail}
            onEdit={openEdit}
            onDelete={(v) => void handleDelete(v)}
            onCyclePriority={(v) => void cyclePriority(v)}
            onReassign={reassignGroup}
            onReorder={async (ids) => {
              try {
                await reorderVenues(ids);
              } catch (e) {
                toast.error(`Erro ao salvar a ordem: ${String(e)}`);
              }
              await refresh();
            }}
          />
        </PendingTasksProvider>
      ) : (
        <PendingTasksProvider entityType="venue">
          <VenueList
            venues={cardVenues}
            onOpenDetail={openDetail}
            onEdit={openEdit}
            onDelete={(v) => void handleDelete(v)}
            onDeleteMany={(vs) => void handleDeleteMany(vs)}
            onCyclePriority={(v) => void cyclePriority(v)}
            onInlineSave={async (venue, patch) => {
              // updateVenue é quem propaga nome/cidade/endereço pras GIGs
              // vinculadas; UPDATE cru deixaria a GIG com o nome velho.
              await updateVenue({ id: venue.id, ...patch });
              await refresh();
            }}
            onReorder={async (ids) => {
              try {
                await reorderVenues(ids);
              } catch (e) {
                toast.error(`Erro ao salvar a ordem: ${String(e)}`);
              }
              await refresh();
            }}
          />
        </PendingTasksProvider>
      )}

      <VenueForm
        open={formOpen}
        onOpenChange={setFormOpen}
        venue={editing}
        onSaved={() => void refresh()}
      />

      <VenueDetail
        open={detailOpen}
        onOpenChange={setDetailOpen}
        venueId={detailId}
        onEdit={(v) => {
          setDetailOpen(false);
          openEdit(v);
        }}
      />
    </div>
  );
}
