import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Combine, Lightbulb, Plus, Timer, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { IdeaForm } from "./forms/IdeaForm";
import { QuickCapture } from "./forms/QuickCapture";
import { IdeaList } from "./views/IdeaList";
import { IdeaKanban } from "./views/IdeaKanban";
import { IdeaBoard } from "./views/IdeaBoard";
import { IdeaResurfaceView } from "./views/IdeaResurfaceView";
import { IdeaExecutedView } from "./views/IdeaExecutedView";
import { InsightDie } from "./InsightDie";
import {
  deleteIdea,
  getIdea,
  listExecutedIdeas,
  listIdeas,
  listResurfaceIdeas,
  markIdeaAsConverted,
  reopenIdea,
  updateIdea,
  type IdeaFilters,
} from "./api";
import { IdeaCollisionDialog } from "./forms/IdeaCollisionDialog";
import { IdeaSessionDialog } from "./forms/IdeaSessionDialog";
import { TrackForm } from "@/modules/music/forms/TrackForm";
import { GigForm } from "@/modules/gigs/forms/GigForm";
import {
  IDEA_CATEGORIES,
  IDEA_HEATS,
  IDEA_HEAT_MAX,
  IDEA_HEAT_NEUTRAL,
  IDEA_MATURATIONS,
  heatLabel,
  type Idea,
  type IdeaCategory,
  type IdeaHeat,
  type IdeaMaturation,
} from "./types";
import { useNewItemShortcut } from "@/lib/shortcuts";
import { useModuleView } from "@/lib/moduleView";
import { ModuleToolbar } from "@/components/shared/ModuleToolbar";

type CategoryFilter = IdeaCategory | "Todas";
type MaturationFilter = IdeaMaturation | "Todas";
type HeatFilter = IdeaHeat | "all";

export function IdeasPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useModuleView<string>("ideas", "board");
  const [items, setItems] = useState<Idea[]>([]);
  const [resurface, setResurface] = useState<Idea[]>([]);
  const [executed, setExecuted] = useState<Idea[]>([]);
  const [filters, setFilters] = useState<{
    category: CategoryFilter;
    maturation: MaturationFilter;
    heat: HeatFilter;
    search: string;
  }>({ category: "Todas", maturation: "Todas", heat: "all", search: "" });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Idea | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [collisionOpen, setCollisionOpen] = useState(false);
  const [collisionPresetA, setCollisionPresetA] = useState<{ id: number; title: string } | null>(null);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [convertingIdea, setConvertingIdea] = useState<Idea | null>(null);
  const [trackFormOpen, setTrackFormOpen] = useState(false);
  const [gigFormOpen, setGigFormOpen] = useState(false);

  const queryFilters: IdeaFilters = useMemo(
    () => ({
      category: filters.category,
      maturation: filters.maturation,
      heat: filters.heat,
      search: filters.search,
    }),
    [filters]
  );

  const refresh = useCallback(async () => {
    const [data, res, done] = await Promise.all([
      listIdeas(queryFilters),
      listResurfaceIdeas(),
      listExecutedIdeas(filters.search),
    ]);
    setItems(data);
    setResurface(res);
    setExecuted(done);
  }, [queryFilters, filters.search]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * O MURAL não mostra o que está na fila Ressurgir. A mesma ideia dormente
   * aparecia nos dois lugares, com ações diferentes em cada um — e o ponto do
   * Ressurgir é justamente ser a fila do que saiu de vista.
   *
   * Filtrado AQUI e não no `listIdeas`: aquela query alimenta também colisão,
   * provocação e links, e sumir com ideia dormente deles seria outra coisa, que
   * ninguém pediu. Kanban e Lista seguem com tudo, que é onde você quer o
   * inventário inteiro.
   */
  const boardItems = useMemo(() => {
    if (resurface.length === 0) return items;
    const dormentes = new Set(resurface.map((i) => i.id));
    return items.filter((i) => !dormentes.has(i.id));
  }, [items, resurface]);

  // Deep-link ?open=<id> (vindo dos alertas) — abre a ideia específica assim
  // que a lista carrega.
  useEffect(() => {
    const openId = searchParams.get("open");
    if (!openId) return;
    // `items` vem filtrada (categoria, calor, busca): sem o fallback por id, o
    // link da busca global não abria nada quando a ideia estava fora do filtro.
    const inList = items.find((i) => i.id === Number(openId));
    if (inList) {
      setEditing(inList);
      setFormOpen(true);
      setSearchParams({}, { replace: true });
      return;
    }
    void getIdea(Number(openId)).then((idea) => {
      if (idea) {
        setEditing(idea);
        setFormOpen(true);
        setSearchParams({}, { replace: true });
      }
    });
  }, [searchParams, items, setSearchParams]);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  useNewItemShortcut(openCreate);

  function openConvertToTrack(i: Idea) {
    setConvertingIdea(i);
    setTrackFormOpen(true);
  }

  function openConvertToForm(i: Idea, target: "gig" | "track") {
    setConvertingIdea(i);
    if (target === "gig") setGigFormOpen(true);
    else setTrackFormOpen(true);
  }

  function openEdit(i: Idea) {
    setEditing(i);
    setFormOpen(true);
  }

  function openCollision(presetA?: { id: number; title: string } | null) {
    setCollisionPresetA(presetA ?? null);
    setCollisionOpen(true);
  }

  // Abre a ideia recém-nascida (colisão / responder-vira-ideia) pra desenvolver
  // na hora.
  async function openCreatedIdea(newId: number) {
    await refresh();
    const idea = await getIdea(newId);
    if (idea) openEdit(idea);
  }

  async function handleDelete(i: Idea) {
    if (!(await confirmDialog({ title: "Excluir", description: `Excluir "${i.title}"?`, confirmLabel: "Excluir", destructive: true }))) return;
    await deleteIdea(i.id);
    toast.success("Ideia excluída");
    await refresh();
  }

  async function handleDeleteById(id: number) {
    const idea = items.find((i) => i.id === id);
    if (
      !(await confirmDialog({
        title: "Excluir",
        description: idea ? `Excluir "${idea.title}"?` : "Excluir esta ideia?",
        confirmLabel: "Excluir",
        destructive: true,
      }))
    )
      return;
    await deleteIdea(id);
    toast.success("Ideia excluída");
    await refresh();
  }

  async function handleToggleHot(i: Idea) {
    // Marca/desmarca a ideia como quente (máx ↔ morna como padrão neutro).
    const next: IdeaHeat = i.heat === IDEA_HEAT_MAX ? IDEA_HEAT_NEUTRAL : IDEA_HEAT_MAX;
    await updateIdea({ id: i.id, heat: next });
    await refresh();
  }

  async function handleReopen(i: Idea) {
    // Desfaz o fim: a ideia volta pro backlog (sai da aba Executadas).
    await reopenIdea(i.id);
    toast.success(`"${i.title}" reaberta`);
    await refresh();
  }

  return (
    <div className="space-y-4">
      <ModuleToolbar
        primaryAction={{ label: "Nova ideia", icon: Plus, onClick: openCreate }}
        secondaryActions={[
          { label: "Captura rápida", icon: Zap, onClick: () => setQuickOpen(true) },
          { label: "Colidir", icon: Combine, onClick: () => openCollision() },
          { label: "Sessão", icon: Timer, onClick: () => setSessionOpen(true) },
        ]}
        search={{
          value: filters.search,
          onChange: (v) => setFilters((f) => ({ ...f, search: v })),
          placeholder: "Buscar título, corpo…",
        }}
        resultCount={items.length}
        resultLabel="ideias"
        filtersActiveCount={
          (filters.category !== "Todas" ? 1 : 0) +
          (filters.maturation !== "Todas" ? 1 : 0) +
          (filters.heat !== "all" ? 1 : 0)
        }
        filters={
          <>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Categoria</label>
              <Select
                value={filters.category}
                onValueChange={(v) => setFilters((f) => ({ ...f, category: v as CategoryFilter }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todas">Todas categorias</SelectItem>
                  {IDEA_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Maturação</label>
              <Select
                value={filters.maturation}
                onValueChange={(v) => setFilters((f) => ({ ...f, maturation: v as MaturationFilter }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todas">Todas maturações</SelectItem>
                  {IDEA_MATURATIONS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Calor</label>
              <Select
                value={filters.heat.toString()}
                onValueChange={(v) =>
                  setFilters((f) => ({
                    ...f,
                    heat: v === "all" ? "all" : (Number(v) as IdeaHeat),
                  }))
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Calor: todos</SelectItem>
                  {[...IDEA_HEATS].reverse().map((h) => (
                    <SelectItem key={h} value={h.toString()}>
                      {heatLabel(h)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        }
      />

      {items.length === 0 &&
      executed.length === 0 &&
      resurface.length === 0 &&
      filters.search === "" ? (
        <div className="flex flex-col items-center gap-3 rounded-md border border-dashed p-12 text-center">
          <Lightbulb className="h-9 w-9 text-muted-foreground/60" />
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Nova ideia
          </Button>
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <div className="mb-3">
            <InsightDie onCreatedIdea={(id) => void openCreatedIdea(id)} />
          </div>
          <TabsList>
            <TabsTrigger value="board">Mural</TabsTrigger>
            <TabsTrigger value="kanban">Kanban</TabsTrigger>
            <TabsTrigger value="list">Lista</TabsTrigger>
            <TabsTrigger value="ressurgir">
              Ressurgir
              {resurface.length > 0 && (
                <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">
                  {resurface.length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="executadas">
              Executadas
              {executed.length > 0 && (
                <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">
                  {executed.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="board">
            <IdeaBoard items={boardItems} onEdit={openEdit} onConvertToTrack={openConvertToTrack} onToggleHot={handleToggleHot} onDelete={(id) => void handleDeleteById(id)} onCreate={openCreate} />
          </TabsContent>

          <TabsContent value="kanban">
            <IdeaKanban items={items} onEdit={openEdit} onConvertToTrack={openConvertToTrack} onDelete={(id) => void handleDeleteById(id)} onRefresh={() => void refresh()} />
          </TabsContent>

          <TabsContent value="list">
            <IdeaList items={items} onEdit={openEdit} onDelete={handleDelete} onConvertToTrack={openConvertToTrack} />
          </TabsContent>

          <TabsContent value="ressurgir">
            <IdeaResurfaceView
              items={resurface}
              onEdit={openEdit}
              onChanged={() => void refresh()}
              onCollide={(i) => openCollision({ id: i.id, title: i.title })}
            />
          </TabsContent>

          <TabsContent value="executadas">
            <IdeaExecutedView
              items={executed}
              onEdit={openEdit}
              onReopen={(i) => void handleReopen(i)}
              onDelete={(id) => void handleDeleteById(id)}
            />
          </TabsContent>
        </Tabs>
      )}

      <IdeaForm
        open={formOpen}
        onOpenChange={setFormOpen}
        idea={editing}
        onSaved={() => void refresh()}
        onConverted={() => void refresh()}
        onConvertToEntity={openConvertToForm}
        onDelete={(id) => void handleDeleteById(id)}
      />

      <QuickCapture
        open={quickOpen}
        onOpenChange={(v) => {
          setQuickOpen(v);
          if (!v) void refresh();
        }}
      />

      <IdeaCollisionDialog
        open={collisionOpen}
        onOpenChange={setCollisionOpen}
        presetIdeaA={collisionPresetA}
        onCreated={(id) => void openCreatedIdea(id)}
      />

      <IdeaSessionDialog
        open={sessionOpen}
        onOpenChange={setSessionOpen}
        onDone={() => void refresh()}
      />

      <TrackForm
        open={trackFormOpen}
        onOpenChange={(v) => {
          setTrackFormOpen(v);
          if (!v) setConvertingIdea(null);
        }}
        track={null}
        onSaved={async (newId) => {
          if (convertingIdea) {
            await markIdeaAsConverted(convertingIdea.id, "track", newId ?? 0);
            toast.success("Ideia convertida em track");
          }
          void refresh();
          setConvertingIdea(null);
        }}
      />

      <GigForm
        open={gigFormOpen}
        onOpenChange={(v) => {
          setGigFormOpen(v);
          if (!v) setConvertingIdea(null);
        }}
        gig={null}
        onSaved={async (res) => {
          if (convertingIdea) {
            await markIdeaAsConverted(convertingIdea.id, "gig", res.id);
            toast.success("Ideia convertida em GIG");
          }
          void refresh();
          setConvertingIdea(null);
        }}
      />
    </div>
  );
}
