import { useEffect, useMemo, useState } from "react";
import { Award, FileDown, Loader2, SlidersHorizontal, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
import { useColumnVisibility } from "@/lib/columnVisibility";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import { MONTH_NAMES, loadWrapped, type Period, type WrappedData } from "./careerWrapped";
import {
  WRAPPED_GROUPS,
  WRAPPED_INDICATORS,
  WRAPPED_VISIBILITY_COLUMNS,
  wrappedHeadline,
  type WrappedIndicator,
} from "./wrappedIndicators";

/**
 * Carreira em números — a tela de EXIBIR.
 *
 * Diferente do resto do app, que é ferramenta de trabalho, esta aqui é pra
 * olhar e mostrar: capa com um número grande, números em tipografia de pôster
 * e nada de moldura de card em volta de cada dado. Por isso a licença estética
 * (degradê, sulcos de vinil, versalete) fica confinada a este arquivo — não
 * vira padrão do app (UI_GUIDELINES §1).
 *
 * Os indicadores vêm do catálogo em `wrappedIndicators.tsx`, e quais aparecem
 * sai do mesmo `useColumnVisibility` do "Ver" das tabelas: a escolha viaja no
 * .vistage e o PDF sai igual ao que está na tela.
 */

/** Sulcos de vinil atrás da capa. Decorativo puro — fora da árvore acessível. */
function VinylGrooves() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute -right-20 top-1/2 h-[22rem] w-[22rem] -translate-y-1/2 opacity-20"
      viewBox="0 0 200 200"
      fill="none"
    >
      {Array.from({ length: 9 }, (_, i) => (
        <circle
          key={i}
          cx="100"
          cy="100"
          r={14 + i * 9.5}
          stroke="currentColor"
          strokeWidth="0.7"
        />
      ))}
      <circle cx="100" cy="100" r="6" fill="currentColor" opacity="0.5" />
    </svg>
  );
}

async function exportWrappedPdf(
  data: WrappedData,
  visible: WrappedIndicator[]
): Promise<void> {
  const kit = await import("@/lib/pdfKit");
  const { savePdfDoc } = await import("@/lib/savePdf");
  const doc = await kit.createPdf();
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const mx = kit.PDF_MARGIN, cr = W - mx;
  const accent = kit.accentRgb();

  let y = kit.pdfHeader(doc, { kicker: "Carreira em números", title: data.periodLabel, accent });

  const h2 = (t: string) => {
    if (y + 30 > H - kit.PDF_BOTTOM) { doc.addPage(); y = 64; }
    y = kit.pdfSection(doc, y, t, accent);
  };
  const kv = (label: string, value: string) => {
    if (y + 18 > H - kit.PDF_BOTTOM) { doc.addPage(); y = 64; }
    doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(...kit.SOFT);
    doc.text(label, mx, y);
    doc.setFont("helvetica", "bold"); doc.setTextColor(...kit.INK);
    doc.text(value, cr, y, { align: "right" });
    y += 17;
  };

  // Mesma ordem e mesmo recorte da tela — quem exporta espera o que está vendo.
  for (const g of WRAPPED_GROUPS) {
    const rows = visible
      .filter((i) => i.group === g.id)
      .map((i) => ({ ind: i, value: i.value(data) }))
      .filter((r): r is { ind: WrappedIndicator; value: string } => r.value != null);
    if (rows.length === 0) continue;
    h2(g.label);
    y -= 4;
    for (const r of rows) {
      const sub = r.ind.sub?.(data);
      kv(sub ? `${r.ind.label} (${sub})` : r.ind.label, r.value);
    }
    y += 10;
  }

  if (data.highlights.length > 0) {
    y += 10;
    h2("Destaques"); y -= 4;
    for (const h of data.highlights) {
      if (y + 16 > H - kit.PDF_BOTTOM) { doc.addPage(); y = 64; }
      kit.drawBullet(doc, mx + 3, y, accent);
      doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(55, 65, 81);
      doc.text(h.title, mx + 14, y);
      doc.setTextColor(...kit.FAINT);
      doc.text(h.date, cr, y, { align: "right" });
      y += 16;
    }
  }

  kit.pdfFooter(doc);
  await savePdfDoc(doc, `carreira-${data.periodSlug}`);
}

/** Um número, em tipografia de pôster: filete em cima, rótulo miúdo, valor grande. */
function Figure({
  indicator,
  value,
  sub,
}: {
  indicator: WrappedIndicator;
  value: string;
  sub?: string | null;
}) {
  const Icon = indicator.icon;
  // Nome próprio (cidade, contratante, mês) não cabe em 3rem — encolhe o corpo
  // conforme o texto cresce, em vez de estourar a coluna.
  const long = value.length > 14;
  return (
    <div className="border-t border-border/70 pt-3">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
        <Icon className="h-3 w-3" aria-hidden="true" />
        {indicator.label}
      </div>
      <div
        className={cn(
          "mt-1 font-semibold leading-none tabular-nums",
          long ? "text-xl" : "text-[2.1rem]"
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-1.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

export function CareerWrappedPage() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState<number | "all">(currentYear);
  const [month, setMonth] = useState<number | "all">("all");
  const [data, setData] = useState<WrappedData | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const vis = useColumnVisibility("wrapped", WRAPPED_VISIBILITY_COLUMNS);

  const period = useMemo<Period>(() => {
    if (year === "all") return { prefix: "", label: "Todos os anos", slug: "todos", year };
    if (month === "all") return { prefix: String(year), label: String(year), slug: String(year), year };
    const mm = String(month).padStart(2, "0");
    return {
      prefix: `${year}-${mm}`,
      label: `${MONTH_NAMES[month - 1]} de ${year}`,
      slug: `${year}-${mm}`,
      year,
    };
  }, [year, month]);

  useEffect(() => {
    setLoading(true);
    void loadWrapped(period)
      .then(setData)
      .catch((e) => toast.error(`Erro ao carregar os números: ${String(e)}`))
      .finally(() => setLoading(false));
  }, [period]);

  const years = Array.from({ length: 6 }, (_, i) => currentYear - i);

  function onYearChange(v: string) {
    if (v === "all") {
      setYear("all");
      setMonth("all"); // mês não faz sentido sem ano
    } else {
      setYear(Number(v));
    }
  }

  const visible = useMemo(
    () => WRAPPED_INDICATORS.filter((i) => !vis.isHidden(i.id)),
    [vis.hidden] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const headline = useMemo(
    () => (data ? wrappedHeadline(data, vis.hidden) : null),
    [data, vis.hidden]
  );

  /**
   * Grupos que têm pelo menos um indicador visível COM valor no período. O
   * indicador que virou capa sai da grade — vê-lo de novo três centímetros
   * abaixo, em corpo menor, só faz a capa parecer enfeite.
   */
  const sections = useMemo(() => {
    if (!data) return [];
    return WRAPPED_GROUPS.map((g) => ({
      group: g,
      figures: visible
        .filter((i) => i.group === g.id && i.id !== headline?.indicator.id)
        .map((i) => ({ indicator: i, value: i.value(data), sub: i.sub?.(data) }))
        .filter((f): f is { indicator: WrappedIndicator; value: string; sub: string | null | undefined } =>
          f.value != null
        ),
    })).filter((s) => s.figures.length > 0);
  }, [data, visible, headline]);

  async function handleExport() {
    if (!data) return;
    setExporting(true);
    try {
      await exportWrappedPdf(data, visible);
      toast.success("Relatório exportado em PDF");
    } catch {
      toast.error("Erro ao exportar PDF");
    } finally {
      setExporting(false);
    }
  }

  // "Vazio" é não ter NENHUM número pra mostrar — seja porque nada aconteceu no
  // período, seja porque todo indicador foi desligado. A mensagem muda de acordo.
  const isEmpty = !headline && sections.length === 0 && data?.highlights.length === 0;
  const allOff = visible.length === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-primary" />
          <h1 className="text-xl font-bold">Carreira em Números</h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={String(year)} onValueChange={onYearChange}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os anos</SelectItem>
              {years.map((y) => (
                <SelectItem key={y} value={String(y)}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {year !== "all" && (
            <Select value={String(month)} onValueChange={(v) => setMonth(v === "all" ? "all" : Number(v))}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Ano todo</SelectItem>
                {MONTH_NAMES.map((m, i) => (
                  <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button variant="outline" onClick={() => setPickerOpen(true)}>
            <SlidersHorizontal className="h-4 w-4" />
            Indicadores
            {vis.hiddenCount > 0 && (
              <Badge variant="secondary" className="ml-1 px-1.5 text-[10px]">
                {visible.length}/{WRAPPED_INDICATORS.length}
              </Badge>
            )}
          </Button>
          <Button variant="outline" onClick={() => void handleExport()} disabled={!data || exporting}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
            Exportar PDF
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-24 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando…
        </div>
      ) : !data || isEmpty ? (
        <div className="rounded-md border border-dashed p-16 text-center text-sm text-muted-foreground">
          <Award className="mx-auto mb-2 h-8 w-8 opacity-30" />
          {allOff
            ? "Todos os indicadores estão desligados. Ligue algum em “Indicadores”."
            : `Nada registrado em ${data?.periodLabel ?? period.label}.`}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Capa */}
          {headline && (
            <div className="relative overflow-hidden rounded-xl bg-primary-gradient px-8 py-12 text-primary-foreground">
              <VinylGrooves />
              <div className="relative">
                <div className="text-[11px] uppercase tracking-[0.2em] opacity-80">
                  {data.periodLabel}
                </div>
                <div className="mt-3 text-6xl font-extrabold leading-none tabular-nums sm:text-7xl">
                  {headline.value}
                </div>
                <div className="mt-3 text-sm opacity-90">
                  {headline.indicator.label.toLowerCase()}
                  {headline.indicator.sub?.(data) ? ` · ${headline.indicator.sub(data)}` : ""}
                </div>
              </div>
            </div>
          )}

          {/* Seções */}
          {sections.map(({ group, figures }) => {
            const Icon = group.icon;
            return (
              <section key={group.id}>
                <h2 className="mb-4 flex items-center gap-2">
                  <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span className="text-sm font-semibold uppercase tracking-[0.14em]">
                    {group.label}
                  </span>
                  <span className="h-px flex-1 bg-border" />
                </h2>
                <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
                  {figures.map((f) => (
                    <Figure
                      key={f.indicator.id}
                      indicator={f.indicator}
                      value={f.value}
                      sub={f.sub}
                    />
                  ))}
                </div>
              </section>
            );
          })}

          {/* GIGs por status — contexto do funil, não indicador */}
          {Object.keys(data.gigsByStatus).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {Object.entries(data.gigsByStatus).map(([status, count]) => (
                <Badge key={status} variant="outline" className="gap-1 text-xs">
                  {status} <span className="font-bold">{count}</span>
                </Badge>
              ))}
            </div>
          )}

          {/* Destaques */}
          {data.highlights.length > 0 && (
            <section>
              <h2 className="mb-4 flex items-center gap-2">
                <Star className="h-4 w-4 text-star" aria-hidden="true" />
                <span className="text-sm font-semibold uppercase tracking-[0.14em]">Destaques</span>
                <span className="h-px flex-1 bg-border" />
              </h2>
              <ol className="space-y-px">
                {data.highlights.map((h, i) => (
                  <li
                    key={i}
                    className="flex items-baseline gap-4 border-t border-border/70 py-2.5 text-sm"
                  >
                    <span className="w-6 shrink-0 text-xs tabular-nums text-muted-foreground">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="flex-1 font-medium">{h.title}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {formatDate(h.date)}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {/* Escolha dos indicadores. Cada clique já grava — não há o que perder ao
          fechar, então o diálogo não precisa de guarda de alterações (§UI). */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Indicadores</DialogTitle>
            <DialogDescription>
              Desmarque o que não quer ver. A escolha vale pra tela e pro PDF, e
              acompanha o arquivo.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {WRAPPED_GROUPS.map((g) => {
              const items = WRAPPED_INDICATORS.filter((i) => i.group === g.id);
              if (items.length === 0) return null;
              return (
                <div key={g.id}>
                  <div className="mb-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
                    {g.label}
                  </div>
                  <ul className="space-y-0.5">
                    {items.map((i) => (
                      <li key={i.id}>
                        <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[hsl(var(--primary))]"
                            checked={!vis.isHidden(i.id)}
                            onChange={() => vis.toggle(i.id)}
                          />
                          <span>{i.label}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="outline" size="sm" onClick={vis.showAll} disabled={vis.hiddenCount === 0}>
              Mostrar todos
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
