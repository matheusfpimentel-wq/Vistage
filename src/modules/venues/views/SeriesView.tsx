import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  CalendarDays,
  Download,
  MapPin,
  Pencil,
  PartyPopper,
  Plus,
  Repeat,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { InfoHint } from "@/components/ui/tooltip";
import { toast } from "@/components/ui/toaster";
import { confirmDialog } from "@/components/ui/confirm";
import { useContextMenu } from "@/components/ui/context-menu";
import { formatDate, formatMoney } from "@/lib/format";
import { archivePartySeries, listSeriesOverview } from "@/modules/parties/api";
import type { SeriesOverview } from "@/modules/parties/types";
import { SeriesForm } from "../forms/SeriesForm";
import { SeriesImportDialog } from "../forms/SeriesImportDialog";
import type { Venue } from "../types";

// As FESTAS recorrentes dentro do Venues: a marca durável (Caliente, Súbete),
// não a edição. A entidade é a mesma `party_series` que a aba Festas usa — aqui
// é onde ela se cadastra e ganha os dados de casa, periodicidade e público; lá
// continuam as edições, com orçamento, runsheet e P&L.

function statusTone(status: string): string {
  if (status === "Pausada") return "bg-amber-500/15 text-amber-600 dark:text-amber-400";
  if (status === "Encerrada") return "bg-muted text-muted-foreground";
  return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";
}

export function SeriesView({ venues }: { venues: Venue[] }) {
  const navigate = useNavigate();
  const [series, setSeries] = useState<SeriesOverview[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SeriesOverview | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const menu = useContextMenu();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSeries(await listSeriesOverview());
    } catch (e) {
      toast.error(`Não consegui carregar as festas: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function archive(s: SeriesOverview) {
    const ok = await confirmDialog({
      title: `Arquivar "${s.name}"?`,
      description:
        "A marca sai desta lista, mas as edições dela continuam em Festas, com tudo que têm.",
      confirmLabel: "Arquivar",
    });
    if (!ok) return;
    await archivePartySeries(s.id);
    await refresh();
  }

  function openMenu(e: React.MouseEvent, s: SeriesOverview) {
    menu.open(e, [
      {
        label: "Editar",
        icon: Pencil,
        onSelect: () => {
          setEditing(s);
          setFormOpen(true);
        },
      },
      {
        label: `Ver edições (${s.editions_count})`,
        icon: PartyPopper,
        onSelect: () => navigate("/festas"),
      },
      { kind: "separator" },
      { label: "Arquivar", icon: Archive, onSelect: () => void archive(s) },
    ]);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> Nova festa
        </Button>
        <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
          <Download className="mr-1 h-4 w-4" /> Importar as que já existem
        </Button>
        <InfoHint>
          Aqui mora a MARCA — Caliente, Súbete —, com casa habitual, periodicidade e público
          típico. As edições de cada uma continuam em Festas, com orçamento e P&amp;L. Importar
          junta as festas avulsas de mesmo nome sob uma marca só, numerando-as por data.
        </InfoHint>
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-muted-foreground animate-pulse">Carregando…</div>
      ) : series.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title="Nenhuma festa recorrente cadastrada."
          description="Crie uma, ou importe as que já existem como festas avulsas."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {series.map((s) => (
            <Card
              key={s.id}
              className="cursor-context-menu p-4"
              onContextMenu={(e) => openMenu(e, s)}
              onDoubleClick={() => {
                setEditing(s);
                setFormOpen(true);
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="truncate font-medium">{s.name}</h3>
                <Badge className={statusTone(s.status)} variant="secondary">
                  {s.status}
                </Badge>
              </div>

              {s.conceito && (
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{s.conceito}</p>
              )}

              <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
                {s.home_venue_name && (
                  <div className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{s.home_venue_name}</span>
                  </div>
                )}
                {s.frequency && (
                  <div className="flex items-center gap-1.5">
                    <Repeat className="h-3.5 w-3.5 shrink-0" />
                    <span>{s.frequency}</span>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <PartyPopper className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {s.editions_count} {s.editions_count === 1 ? "edição" : "edições"}
                    {s.last_date ? ` · última em ${formatDate(s.last_date)}` : ""}
                  </span>
                </div>
                {s.next_date && (
                  <div className="flex items-center gap-1.5 text-foreground">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                    <span>Próxima em {formatDate(s.next_date)}</span>
                  </div>
                )}
                {(s.avg_attendance != null || s.typical_capacity != null) && (
                  <div className="flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {s.avg_attendance != null
                        ? `${Math.round(s.avg_attendance)} de público em média`
                        : `${s.typical_capacity} esperados`}
                      {s.typical_ticket != null ? ` · ${formatMoney(s.typical_ticket)}` : ""}
                    </span>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <SeriesForm
        open={formOpen}
        series={editing}
        venues={venues}
        onOpenChange={setFormOpen}
        onSaved={() => void refresh()}
      />
      <SeriesImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => void refresh()}
      />
      {menu.element}
    </div>
  );
}
