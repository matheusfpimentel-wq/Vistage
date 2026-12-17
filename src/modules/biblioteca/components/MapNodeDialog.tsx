import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { toast } from "@/components/ui/toaster";
import { onEnterSave } from "@/lib/formEnter";
import { useUnsavedConfirm } from "@/lib/dirty";
import { isEntityLinkType, loadEntityOptions, type EntityOption } from "@/lib/entityLinks";
import { allNoteTitles } from "../notesApi";
import {
  MAP_NODE_KINDS,
  MAP_NODE_KIND_LABEL,
  addNode,
  updateNode,
  type MapNode,
  type MapNodeKind,
} from "../mapsApi";

// Um diálogo só pro card do mapa: escolhe o TIPO e, conforme o tipo, aponta a
// entidade (lista do próprio módulo) ou escreve o texto. O rótulo é sempre
// editável — é ele que fica gravado no card, e é o que sobrevive se a entidade
// for apagada depois.

export function MapNodeDialog({
  open,
  mapId,
  node,
  at,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  mapId: number;
  /** Card existente (editar) ou null (criar). */
  node: MapNode | null;
  /** Onde o card nasce, quando criado pelo botão direito no vão. */
  at?: { x: number; y: number };
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<MapNodeKind>("texto");
  const [entityId, setEntityId] = useState<string>("");
  const [label, setLabel] = useState("");
  const [body, setBody] = useState("");
  const [options, setOptions] = useState<EntityOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const guard = useUnsavedConfirm(dirty);

  // Hidrata ao abrir (e só ao abrir: digitar não pode ser sobrescrito).
  useEffect(() => {
    if (!open) return;
    setKind(node?.kind ?? "texto");
    setEntityId(node?.entity_id != null ? String(node.entity_id) : "");
    setLabel(node?.label ?? "");
    setBody(node?.body ?? "");
    setDirty(false);
  }, [open, node]);

  // Lista do tipo escolhido. "texto" não tem lista; "nota" vem da Biblioteca.
  useEffect(() => {
    if (!open || kind === "texto") {
      setOptions([]);
      return;
    }
    let active = true;
    setLoading(true);
    const load = kind === "nota"
      ? allNoteTitles().then((ns) => ns.map((n) => ({ id: n.id, label: n.title || "(sem título)" })))
      : isEntityLinkType(kind)
        ? loadEntityOptions(kind)
        : Promise.resolve<EntityOption[]>([]);
    void load
      .then((o) => {
        if (active) setOptions(o);
      })
      .catch((e) => {
        if (active) toast.error(`Não consegui listar: ${String(e)}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, kind]);

  const selected = useMemo(
    () => options.find((o) => String(o.id) === entityId) ?? null,
    [options, entityId]
  );

  function pickEntity(v: string) {
    setEntityId(v);
    setDirty(true);
    // Rótulo acompanha a escolha enquanto a pessoa não escreveu o seu.
    const opt = options.find((o) => String(o.id) === v);
    if (opt && (!label.trim() || label === selected?.label)) setLabel(opt.label);
  }

  async function handleSave() {
    if (kind !== "texto" && !entityId) {
      toast.error(`Escolha ${MAP_NODE_KIND_LABEL[kind].toLowerCase()}.`);
      return;
    }
    if (kind === "texto" && !body.trim() && !label.trim()) {
      toast.error("Escreva o texto do card.");
      return;
    }
    try {
      const patch = {
        kind,
        entity_id: kind === "texto" ? null : Number(entityId),
        label: label.trim() || selected?.label || null,
        body: kind === "texto" ? body.trim() || null : body.trim() || null,
      };
      if (node) {
        await updateNode(node.id, patch);
      } else {
        await addNode(mapId, { ...patch, x: at?.x ?? 40, y: at?.y ?? 40 });
      }
      setDirty(false);
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(`Não consegui salvar o card: ${String(e)}`);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => guard(v, () => onOpenChange(v))}>
      <DialogContent className="sm:max-w-md" onKeyDown={onEnterSave(() => void handleSave())}>
        <DialogHeader>
          <DialogTitle>{node ? "Editar card" : "Adicionar card"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Tipo</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                setKind(v as MapNodeKind);
                setEntityId("");
                setDirty(true);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MAP_NODE_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {MAP_NODE_KIND_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {kind !== "texto" && (
            <div className="space-y-1.5">
              <Label>{MAP_NODE_KIND_LABEL[kind]}</Label>
              <Select value={entityId} onValueChange={pickEntity} disabled={loading || options.length === 0}>
                <SelectTrigger>
                  <SelectValue placeholder={loading ? "Carregando…" : options.length ? "Escolha…" : "Nada cadastrado"} />
                </SelectTrigger>
                <SelectContent>
                  {options.map((o) => (
                    <SelectItem key={o.id} value={String(o.id)}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Rótulo no card</Label>
            <Input
              value={label}
              onChange={(e) => {
                setLabel(e.target.value);
                setDirty(true);
              }}
              placeholder={kind === "texto" ? "Título do card (opcional)" : "Deixe em branco pra usar o nome"}
            />
          </div>

          <div className="space-y-1.5">
            <Label>{kind === "texto" ? "Texto" : "Anotação (opcional)"}</Label>
            <AutoGrowTextarea
              value={body}
              onChange={(v) => {
                setBody(v);
                setDirty(true);
              }}
              placeholder={kind === "texto" ? "O que esse card diz…" : "Por que esse card está no mapa…"}
              rows={2}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => guard(false, () => onOpenChange(false))}>
            Cancelar
          </Button>
          <Button onClick={() => void handleSave()}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
