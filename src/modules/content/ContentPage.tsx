import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Film, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { confirmDialog } from "@/components/ui/confirm";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { toast } from "@/components/ui/toaster";
import { ContentForm } from "./forms/ContentForm";
import { ContentList } from "./views/ContentList";
import { ContentKanban } from "./views/ContentKanban";
import { ContentCalendar } from "./views/ContentCalendar";
import { ContentRawMediaView } from "./views/ContentRawMediaView";
import {
  countRawMediaNovo,
  deleteContent,
  getContent,
  listContent,
  updateContent,
  type ContentFilters,
} from "./api";
import { updateTask } from "@/modules/tasks/api";
import {
  CONTENT_FORMATS,
  CONTENT_NETWORKS,
  CONTENT_STATUSES,
  type Content,
  type ContentFormat,
  type ContentNetwork,
  type ContentStatus,
} from "./types";
import { loadIdentity } from "@/modules/identity/api";
import { useNewItemShortcut } from "@/lib/shortcuts";
import { ModuleToolbar } from "@/components/shared/ModuleToolbar";
import { useModuleView } from "@/lib/moduleView";
import { ListDensityToggle, useListDensity } from "@/components/shared/ListDensityToggle";

type StatusFilter = ContentStatus | "Todos";
type FormatFilter = ContentFormat | "Todos";
type NetworkFilter = ContentNetwork | "Todas";

export function ContentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<Content[]>([]);
  const [rawCount, setRawCount] = useState(0);
  const [filters, setFilters] = useState<{
    status: StatusFilter;
    format: FormatFilter;
    network: NetworkFilter;
    search: string;
  }>({ status: "Todos", format: "Todos", network: "Todas", search: "" });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Content | null>(null);
  const [formDefaults, setFormDefaults] = useState<{ title?: string; track_id?: number | null; publish_date?: string | null } | null>(null);
  const [networkOptions, setNetworkOptions] = useState<string[]>([
    ...CONTENT_NETWORKS,
  ]);

  const queryFilters: ContentFilters = useMemo(
    () => ({
      status: filters.status,
      format: filters.format,
      network: filters.network,
      search: filters.search,
    }),
    [filters]
  );

  const refresh = useCallback(async () => {
    try {
      const [data, rc] = await Promise.all([
        listContent(queryFilters),
        countRawMediaNovo(),
      ]);
      setItems(data);
      setRawCount(rc);
    } catch (e) {
      toast.error(`Erro ao carregar conteúdos: ${String(e)}`);
    }
  }, [queryFilters]);

  const refreshRawCount = useCallback(async () => {
    try {
      setRawCount(await countRawMediaNovo());
    } catch {
      /* mantém o número anterior */
    }
  }, []);

  async function handlePromoted(contentId: number) {
    setView("list");
    const list = await listContent(queryFilters);
    setItems(list);
    const c = list.find((x) => x.id === contentId);
    if (c) openEdit(c);
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Pre-fill form when navigated with ?title=... (ou ?new=1 vindo de um alerta).
  useEffect(() => {
    // ?new=1 (alerta "Nenhum conteúdo sendo produzido") → abre form em branco.
    if (searchParams.get("new")) {
      // ?data=AAAA-MM-DD vem do calendário: já nasce com a data de publicação.
      const data = searchParams.get("data");
      if (data) setFormDefaults({ publish_date: data });
      setEditing(null);
      setFormOpen(true);
      setSearchParams({}, { replace: true });
      return;
    }
    const prefillTitle = searchParams.get("title");
    const prefillTrackId = searchParams.get("track_id");
    if (prefillTitle || prefillTrackId) {
      const defaults: { title?: string; track_id?: number | null } = {};
      if (prefillTitle) defaults.title = prefillTitle;
      if (prefillTrackId && !Number.isNaN(Number(prefillTrackId)))
        defaults.track_id = Number(prefillTrackId);
      setFormDefaults(defaults);
      setEditing(null);
      setFormOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, []);

  // ?open=<id> — calendário, linha do tempo e busca global abrem o conteúdo
  // aqui. Depende de `items` porque a lista chega depois do primeiro render.
  useEffect(() => {
    const openId = searchParams.get("open");
    if (!openId) return;
    // Busca na lista da tela primeiro, mas NÃO desiste se não achar: `items`
    // vem filtrada (status, formato, rede, mês), e sem o fallback o link da
    // busca global abria nada toda vez que o registro estava fora do filtro.
    const inList = items.find((x) => x.id === Number(openId));
    if (inList) {
      openEdit(inList);
      setSearchParams({}, { replace: true });
      return;
    }
    void getContent(Number(openId)).then((c) => {
      if (c) {
        openEdit(c);
        setSearchParams({}, { replace: true });
      }
    });
  }, [searchParams, items]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void loadIdentity().then((identity) => {
      const fromIdentity = Array.from(
        new Set(identity.socials.map((s) => s.network).filter(Boolean))
      );
      if (fromIdentity.length > 0) setNetworkOptions(fromIdentity);
    });
  }, []);

  function openCreate() {
    setEditing(null);
    setFormDefaults(null);
    setFormOpen(true);
  }

  useNewItemShortcut(openCreate);

  function openEdit(c: Content) {
    setEditing(c);
    setFormOpen(true);
  }

  async function handleMove(id: number, status: ContentStatus) {
    await updateContent({ id, status });
    // Quando publica, conclui a tarefa vinculada ao conteúdo.
    if (status === "Publicado") {
      const moved = items.find((c) => c.id === id);
      if (moved?.task_id) {
        await updateTask({ id: moved.task_id, status: "Concluída" });
      }
    }
    await refresh();
  }

  async function handleDelete(c: Content) {
    if (!(await confirmDialog({ title: "Excluir", description: `Excluir "${c.title}"?`, confirmLabel: "Excluir", destructive: true }))) return;
    await deleteContent(c.id);
    toast.success("Conteúdo excluído");
    await refresh();
  }

  const [view, setView] = useModuleView<string>("content", "list");
  const [density, setDensity] = useListDensity("content");

  return (
    <div className="space-y-4">
      <ModuleToolbar
        primaryAction={{ label: "Novo conteúdo", icon: Plus, onClick: openCreate }}
        search={{
          value: filters.search,
          onChange: (v) => setFilters((f) => ({ ...f, search: v })),
          placeholder: "Buscar título, finalidade, roteiro…",
        }}
        resultCount={items.length}
        resultLabel="conteúdos"
        filtersActiveCount={
          (filters.status !== "Todos" ? 1 : 0) +
          (filters.format !== "Todos" ? 1 : 0) +
          (filters.network !== "Todas" ? 1 : 0)
        }
        filters={
          <>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Status</label>
              <Select
                value={filters.status}
                onValueChange={(v) => setFilters((f) => ({ ...f, status: v as StatusFilter }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todos">Todos os status</SelectItem>
                  {CONTENT_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Formato</label>
              <Select
                value={filters.format}
                onValueChange={(v) => setFilters((f) => ({ ...f, format: v as FormatFilter }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todos">Todos formatos</SelectItem>
                  {CONTENT_FORMATS.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Rede</label>
              <Select
                value={filters.network}
                onValueChange={(v) => setFilters((f) => ({ ...f, network: v as NetworkFilter }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todas">Todas redes</SelectItem>
                  {networkOptions.map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        }
      />

      {items.length === 0 && rawCount === 0 && (
        <EmptyState
          icon={Film}
          title="Nenhum conteúdo ainda."
          action={
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Novo conteúdo
            </Button>
          }
        />
      )}

      {(items.length > 0 || rawCount > 0) && (
        <Tabs value={view} onValueChange={setView}>
          <div className="flex items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="list">Lista</TabsTrigger>
              <TabsTrigger value="calendar">Calendário editorial</TabsTrigger>
              <TabsTrigger value="kanban">Kanban</TabsTrigger>
              <TabsTrigger value="raw">
                Matéria-prima{rawCount > 0 ? ` (${rawCount})` : ""}
              </TabsTrigger>
            </TabsList>
            {view === "list" && (
              <ListDensityToggle value={density} onChange={setDensity} />
            )}
          </div>

          <TabsContent value="list">
            {items.length > 0 ? (
              <ContentList
                items={items}
                onEdit={openEdit}
                onDelete={handleDelete}
                density={density}
              />
            ) : (
              <EmptyState
                icon={Film}
                title="Nenhum conteúdo ainda."
                action={
                  <Button size="sm" onClick={openCreate}>
                    <Plus className="h-4 w-4" /> Novo conteúdo
                  </Button>
                }
              />
            )}
          </TabsContent>

          <TabsContent value="calendar">
            <ContentCalendar items={items} onEdit={openEdit} />
          </TabsContent>

          <TabsContent value="kanban">
            <ContentKanban items={items} onEdit={openEdit} onMove={handleMove} />
          </TabsContent>

          <TabsContent value="raw">
            <ContentRawMediaView onPromoted={handlePromoted} onChanged={refreshRawCount} />
          </TabsContent>
        </Tabs>
      )}

      <ContentForm
        open={formOpen}
        onOpenChange={(v) => { setFormOpen(v); if (!v) setFormDefaults(null); }}
        content={editing}
        defaults={formDefaults ?? undefined}
        onSaved={() => void refresh()}
      />
    </div>
  );
}

