import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import {
  importSeriesFromName,
  seriesImportCandidates,
  type SeriesCandidate,
} from "@/modules/parties/api";

// Importar marcas que já existem como festas avulsas (ou como nome guardado no
// autocomplete antigo). Importar JUNTA as edições de mesmo nome sob uma série —
// é a parte que valeria horas de digitação.

export function SeriesImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImported: () => void;
}) {
  const [candidates, setCandidates] = useState<SeriesCandidate[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setPicked(new Set());
    void seriesImportCandidates()
      .then((c) => {
        if (active) setCandidates(c);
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
  }, [open]);

  function toggle(name: string) {
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  async function handleImport() {
    if (picked.size === 0) return;
    setSaving(true);
    let ok = 0;
    try {
      for (const name of picked) {
        try {
          await importSeriesFromName(name);
          ok++;
        } catch (e) {
          toast.error(`"${name}": ${String(e)}`);
        }
      }
      if (ok > 0) {
        toast.success(`${ok} festa(s) importada(s) — as edições vieram junto.`);
        onImported();
        onOpenChange(false);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar festas que já existem</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Procurando…
          </div>
        ) : candidates.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nada a importar: tudo que se repete já virou festa recorrente.
          </p>
        ) : (
          <div className="space-y-1">
            {candidates.map((c) => (
              <button
                key={c.name}
                onClick={() => toggle(c.name)}
                className={cn(
                  "flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition-colors",
                  picked.has(c.name) ? "border-primary bg-accent" : "hover:bg-accent/50"
                )}
              >
                <span className="truncate">{c.name}</span>
                <span className="shrink-0 pl-2 text-xs text-muted-foreground">
                  {c.editions === 0
                    ? "só o nome"
                    : `${c.editions} ${c.editions === 1 ? "festa" : "edições"}`}
                </span>
              </button>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void handleImport()} disabled={saving || picked.size === 0}>
            Importar {picked.size > 0 ? `(${picked.size})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
