import { useEffect, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
import { onEnterSave } from "@/lib/formEnter";
import { DEFAULT_NAV } from "@/lib/nav";
import { pickFile, saveAttachment, baseName } from "@/lib/uploads";
import type { DashData } from "./data";
import {
  COUNTDOWN_TARGETS,
  COUNTDOWN_TARGET_LABEL,
  KIND_LABEL,
  type CountdownTarget,
  type DashCard,
  type DashCardConfig,
  type DashCardKind,
} from "./layout";

/** Tipos cuja configuração é obrigatória pro card dizer alguma coisa. */
const CONFIGURABLE: DashCardKind[] = ["countdown", "link", "titulo", "tarefa", "foto"];

export function needsConfig(kind: DashCardKind): boolean {
  return CONFIGURABLE.includes(kind);
}

/**
 * Configuração do card no Dashboard. Um diálogo só, com o corpo trocando por
 * tipo — cinco diálogos quase iguais seriam cinco lugares pra esquecer de
 * aplicar a política de salvamento (`onEnterSave`, fechar sem perder).
 */
export function CardConfigDialog({
  card,
  data,
  onClose,
  onSave,
}: {
  card: DashCard | null;
  data: DashData;
  onClose: () => void;
  onSave: (patch: { config: DashCardConfig }) => void;
}) {
  const [cfg, setCfg] = useState<DashCardConfig>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCfg(card?.config ?? (card?.kind === "countdown" ? { mode: "proximo", target: "gig" } : {}));
  }, [card]);

  if (!card) return null;
  const kind = card.kind;

  function set<K extends keyof DashCardConfig>(key: K, value: DashCardConfig[K]) {
    setCfg((c) => ({ ...c, [key]: value }));
  }

  async function choosePhoto() {
    try {
      const src = await pickFile({
        title: "Escolher foto",
        extensions: ["jpg", "jpeg", "png", "webp", "gif"],
        filterName: "Imagens",
      });
      if (!src) return;
      setSaving(true);
      // Copia pra pasta de uploads do documento: um caminho solto no HD
      // quebraria ao mover a foto, e o .vistage leva a cópia junto.
      const stored = await saveAttachment(src, "dashboard");
      setCfg((c) => ({ ...c, photoPath: stored, label: c.label || baseName(src) }));
    } catch (e) {
      toast.error(`Erro ao copiar a foto: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  }

  function save() {
    if (kind === "link" && !cfg.to) {
      toast.error("Escolha a página do link");
      return;
    }
    if (kind === "tarefa" && !cfg.taskId) {
      toast.error("Escolha a tarefa");
      return;
    }
    if (kind === "countdown" && cfg.mode === "data" && !cfg.date) {
      toast.error("Escolha a data");
      return;
    }
    onSave({ config: cfg });
  }

  const openTasks = data.tasks
    .filter((t) => t.status !== "Concluída" && t.status !== "Cancelada")
    .slice(0, 100);

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md" onKeyDown={onEnterSave(save)}>
        <DialogHeader>
          <DialogTitle>{KIND_LABEL[kind]}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {kind === "countdown" && (
            <>
              <div className="space-y-1">
                <Label className="text-xs">O que contar</Label>
                <Select
                  value={cfg.mode ?? "proximo"}
                  onValueChange={(v) => set("mode", v as "proximo" | "data")}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="proximo">O próximo…</SelectItem>
                    <SelectItem value="data">Uma data específica</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {(cfg.mode ?? "proximo") === "proximo" ? (
                <div className="space-y-1">
                  <Label className="text-xs">Tipo</Label>
                  <Select
                    value={cfg.target ?? "gig"}
                    onValueChange={(v) => set("target", v as CountdownTarget)}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {COUNTDOWN_TARGETS.map((t) => (
                        <SelectItem key={t} value={t}>
                          {COUNTDOWN_TARGET_LABEL[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Segue sozinho: ao passar a data, o card pula pro próximo.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Data</Label>
                    <Input
                      type="date"
                      value={cfg.date ?? ""}
                      onChange={(e) => set("date", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Nome do evento</Label>
                    <Input
                      value={cfg.label ?? ""}
                      onChange={(e) => set("label", e.target.value)}
                      placeholder="Ex.: Aniversário do Caliente"
                    />
                  </div>
                </>
              )}
            </>
          )}

          {kind === "link" && (
            <>
              <div className="space-y-1">
                <Label className="text-xs">Página</Label>
                <Select value={cfg.to ?? ""} onValueChange={(v) => set("to", v)}>
                  <SelectTrigger><SelectValue placeholder="Escolha a página" /></SelectTrigger>
                  <SelectContent>
                    {DEFAULT_NAV.map((i) => (
                      <SelectItem key={i.to} value={i.to}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Rótulo (opcional)</Label>
                <Input
                  value={cfg.label ?? ""}
                  onChange={(e) => set("label", e.target.value)}
                  placeholder="Padrão: o nome da página"
                />
              </div>
            </>
          )}

          {kind === "titulo" && (
            <div className="space-y-1">
              <Label className="text-xs">Texto</Label>
              <Input
                value={cfg.label ?? ""}
                onChange={(e) => set("label", e.target.value)}
                placeholder="Ex.: Produção"
                autoFocus
              />
            </div>
          )}

          {kind === "tarefa" && (
            <div className="space-y-1">
              <Label className="text-xs">Tarefa</Label>
              <Select
                value={cfg.taskId ? String(cfg.taskId) : ""}
                onValueChange={(v) => set("taskId", Number(v))}
              >
                <SelectTrigger><SelectValue placeholder="Escolha a tarefa" /></SelectTrigger>
                <SelectContent>
                  {openTasks.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>
                      {t.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {openTasks.length === 0 && (
                <p className="text-[11px] text-muted-foreground">Nenhuma tarefa em aberto.</p>
              )}
            </div>
          )}

          {kind === "foto" && (
            <>
              <Button variant="outline" onClick={() => void choosePhoto()} disabled={saving}>
                <ImageIcon className="h-4 w-4" />
                {cfg.photoPath ? "Trocar foto" : "Escolher foto"}
              </Button>
              {cfg.photoPath && (
                <p className="truncate text-[11px] text-muted-foreground" title={cfg.photoPath}>
                  {baseName(cfg.photoPath)}
                </p>
              )}
              <div className="space-y-1">
                <Label className="text-xs">Legenda (opcional)</Label>
                <Input value={cfg.label ?? ""} onChange={(e) => set("label", e.target.value)} />
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
