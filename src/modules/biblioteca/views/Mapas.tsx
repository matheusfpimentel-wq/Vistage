import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, FileText, Map as MapIcon, Network, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoHint } from "@/components/ui/tooltip";
import { toast } from "@/components/ui/toaster";
import { confirmDialog } from "@/components/ui/confirm";
import { promptDialog } from "@/components/ui/prompt";
import { useContextMenu } from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";
import { useModuleView } from "@/lib/moduleView";
import { isEntityLinkType, recordRoute } from "@/lib/entityLinks";
import { KnowledgeMapCanvas } from "../components/KnowledgeMapCanvas";
import { MapNodeDialog } from "../components/MapNodeDialog";
import {
  addEdge,
  createMap,
  deleteMap,
  duplicateMap,
  listMaps,
  mapContent,
  refreshNodeLabels,
  removeEdge,
  removeNode,
  renameMap,
  setNodePos,
  updateEdge,
  updateNode,
  type KnowledgeMap,
  type MapContent,
  type MapEdge,
  type MapEdgeKind,
  type MapNode,
} from "../mapsApi";

// A aba "Mapa" da Biblioteca: uma LISTA de mapas, igual à de notas. O primeiro
// é o mapa automático das notas (derivado dos [[wikilinks]], sem tabela — vem
// pronto de fora, por `noteMap`); abaixo dele, os mapas montados à mão.
//
// Por que uma lista só: "mapa" é uma coisa só na cabeça de quem usa. Separar em
// duas abas obrigaria a lembrar em qual delas aquele mapa estava.

const AUTO = "auto";

export function Mapas({ noteMap }: { noteMap: ReactNode }) {
  const navigate = useNavigate();
  const [maps, setMaps] = useState<KnowledgeMap[]>([]);
  const [current, setCurrent] = useModuleView<string>("conhecimento-mapa", AUTO);
  const [content, setContent] = useState<MapContent>({ nodes: [], edges: [] });
  const [nodeDialog, setNodeDialog] = useState<
    null | { node: MapNode | null; at?: { x: number; y: number } }
  >(null);
  const listMenu = useContextMenu();

  const currentId = current === AUTO ? null : Number(current);

  const loadList = useCallback(async () => {
    try {
      setMaps(await listMaps());
    } catch (e) {
      toast.error(`Não consegui listar os mapas: ${String(e)}`);
    }
  }, []);

  const loadContent = useCallback(async () => {
    if (currentId == null) return;
    try {
      setContent(await mapContent(currentId));
    } catch (e) {
      toast.error(`Não consegui abrir o mapa: ${String(e)}`);
    }
  }, [currentId]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  // Mapa apagado em outra aba/janela: cai pro automático em vez de ficar numa
  // tela vazia apontando pra um id que não existe mais.
  useEffect(() => {
    if (currentId != null && maps.length > 0 && !maps.some((m) => m.id === currentId)) {
      setCurrent(AUTO);
    }
  }, [maps, currentId, setCurrent]);

  async function addMap() {
    const name = await promptDialog({
      title: "Novo mapa",
      placeholder: "Ex.: Plano do Caliente 2027",
      confirmLabel: "Criar",
    });
    if (name === null) return;
    try {
      const id = await createMap(name);
      await loadList();
      setCurrent(String(id));
    } catch (e) {
      toast.error(`Não consegui criar o mapa: ${String(e)}`);
    }
  }

  async function rename(map: KnowledgeMap) {
    const name = await promptDialog({
      title: "Renomear mapa",
      defaultValue: map.name,
      confirmLabel: "Salvar",
    });
    if (name === null) return;
    await renameMap(map.id, name);
    await loadList();
  }

  async function duplicate(map: KnowledgeMap) {
    try {
      const id = await duplicateMap(map.id);
      await loadList();
      setCurrent(String(id));
      toast.success("Mapa duplicado — os cards e conectores vieram junto.");
    } catch (e) {
      toast.error(`Não consegui duplicar: ${String(e)}`);
    }
  }

  async function remove(map: KnowledgeMap) {
    const ok = await confirmDialog({
      title: `Excluir "${map.name}"?`,
      description: "Os cards e conectores deste mapa somem junto. As entidades (GIGs, pessoas, notas…) não são tocadas.",
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    await deleteMap(map.id);
    if (currentId === map.id) setCurrent(AUTO);
    await loadList();
  }

  function openEntity(node: MapNode) {
    if (node.entity_id == null) return;
    // "nota" não é tipo de vínculo polimórfico (é card de mapa), mas o destino
    // é o mesmo roteador — a rota da nota mora lá junto com as outras.
    if (node.kind === "nota") {
      navigate(recordRoute("note", node.entity_id));
      return;
    }
    if (isEntityLinkType(node.kind)) navigate(recordRoute(node.kind, node.entity_id));
  }

  const currentMap = maps.find((m) => m.id === currentId) ?? null;

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[240px_1fr]">
      {/* Coluna 1: os mapas */}
      <div className="space-y-2">
        <Button size="sm" className="w-full" onClick={() => void addMap()}>
          <Plus className="mr-1 h-4 w-4" /> Novo mapa
        </Button>

        <button
          onClick={() => setCurrent(AUTO)}
          className={cn(
            "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
            current === AUTO ? "bg-accent" : "hover:bg-accent/50"
          )}
        >
          <Network className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">Mapa das notas</span>
        </button>

        {maps.map((m) => (
          <button
            key={m.id}
            onClick={() => setCurrent(String(m.id))}
            onContextMenu={(e) =>
              listMenu.open(e, [
                { label: "Renomear", icon: Pencil, onSelect: () => void rename(m) },
                { label: "Duplicar", icon: Copy, onSelect: () => void duplicate(m) },
                { kind: "separator" },
                { label: "Excluir", icon: Trash2, destructive: true, onSelect: () => void remove(m) },
              ])
            }
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
              current === String(m.id) ? "bg-accent" : "hover:bg-accent/50"
            )}
          >
            <MapIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{m.name || "Mapa sem nome"}</span>
          </button>
        ))}

        {maps.length === 0 && (
          <p className="px-2 text-xs text-muted-foreground">
            Nenhum mapa seu ainda. O de cima é montado sozinho a partir das notas.
          </p>
        )}
      </div>

      {/* Coluna 2: o mapa aberto */}
      <div className="space-y-2">
        {currentId == null ? (
          <>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">Mapa das notas</span>
              <InfoHint>
                Este se monta sozinho: cada nota é um nó e os [[wikilinks]] viram setas tracejadas.
                Arraste pra organizar; puxe pela alça pra desenhar uma ligação à mão (sólida, com "×"
                pra remover). Clique num nó pra abrir a nota.
              </InfoHint>
            </div>
            {noteMap}
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{currentMap?.name || "Mapa"}</span>
              <InfoHint>
                Botão direito no vão adiciona card; no card, edita, pinta ou remove; no conector,
                troca o tipo (seta, linha, tracejada, dupla, bloqueio), põe rótulo e cor. Puxe pela
                alça de um card até outro pra ligar. Clique duplo abre a entidade do card.
              </InfoHint>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={async () => {
                  const n = await refreshNodeLabels(currentId);
                  await loadContent();
                  toast.success(n > 0 ? `${n} nome(s) atualizado(s).` : "Os nomes já estavam em dia.");
                }}
                title="Reler os nomes das entidades"
              >
                <RefreshCw className="mr-1 h-3.5 w-3.5" /> Atualizar nomes
              </Button>
              <Button size="sm" variant="outline" onClick={() => setNodeDialog({ node: null })}>
                <Plus className="mr-1 h-3.5 w-3.5" /> Card
              </Button>
            </div>

            <KnowledgeMapCanvas
              nodes={content.nodes}
              edges={content.edges}
              onMove={(id, x, y) => void setNodePos(id, x, y)}
              onAddNode={(at) => setNodeDialog({ node: null, at })}
              onEditNode={(node) => setNodeDialog({ node })}
              onColorNode={async (id, color) => {
                await updateNode(id, { color });
                await loadContent();
              }}
              onRemoveNode={async (node) => {
                await removeNode(node.id);
                await loadContent();
              }}
              onOpenEntity={openEntity}
              onCreateEdge={async (s, t) => {
                await addEdge(currentId, s, t);
                await loadContent();
              }}
              onEditEdge={async (edge: MapEdge) => {
                const label = await promptDialog({
                  title: "Rótulo do conector",
                  defaultValue: edge.label ?? "",
                  placeholder: "Ex.: depende de, financia, bloqueia…",
                  confirmLabel: "Salvar",
                });
                if (label === null) return;
                await updateEdge(edge.id, { label: label.trim() || null });
                await loadContent();
              }}
              onColorEdge={async (id, color) => {
                await updateEdge(id, { color });
                await loadContent();
              }}
              onSetEdgeKind={async (id, kind: MapEdgeKind) => {
                await updateEdge(id, { kind });
                await loadContent();
              }}
              onRemoveEdge={async (id) => {
                await removeEdge(id);
                await loadContent();
              }}
            />

            {content.nodes.length === 0 && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <FileText className="h-3.5 w-3.5" />
                Cards podem ser GIGs, pessoas, festas, notas… ou texto livre.
              </p>
            )}
          </>
        )}
      </div>

      {nodeDialog && currentId != null && (
        <MapNodeDialog
          open
          mapId={currentId}
          node={nodeDialog.node}
          at={nodeDialog.at}
          onOpenChange={(v) => {
            if (!v) setNodeDialog(null);
          }}
          onSaved={() => void loadContent()}
        />
      )}
      {listMenu.element}
    </div>
  );
}
