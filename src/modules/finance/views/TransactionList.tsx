import { useRef, type CSSProperties, type ReactNode } from "react";
import { ArrowDownCircle, ArrowUpCircle, Pencil, Trash2, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EMPTY_VALUE, formatCurrency, formatDate, formatMoney } from "@/lib/format";
import { TRANSACTION_STATUSES, type FinanceTransactionWithCategory } from "../types";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/shared/EmptyState";
import { useTableSort } from "@/lib/useTableSort";
import { OrderableHeader, SortableTh, SortLabel, useOrderableColumns } from "@/lib/orderableColumns";
import { useColumnVisibility } from "@/lib/columnVisibility";
import { useColumnMenu } from "@/lib/columnMenu";
import { useRowMenu } from "@/lib/rowMenu";
import { SelectionBar, useRowSelection } from "@/lib/rowSelection";
import { parseDecimalBR, useInlineEdit, type InlineEditor } from "@/lib/inlineEdit";

type Props = {
  transactions: FinanceTransactionWithCategory[];
  onEdit: (t: FinanceTransactionWithCategory) => void;
  onDelete: (t: FinanceTransactionWithCategory) => void;
  /** Exclusão em lote da multi-seleção. Omita pra não oferecer. */
  onDeleteMany?: (ts: FinanceTransactionWithCategory[]) => void;
  /**
   * Grava um campo editado direto na célula (clique duplo). Omita pra deixar a
   * tabela só de leitura.
   */
  onInlineSave?: (
    t: FinanceTransactionWithCategory,
    patch: Record<string, unknown>
  ) => Promise<void>;
};

const COL_COUNT = 7;

// Cabeçalho e corpo dirigidos pela mesma ORDEM. A virtualização é VERTICAL
// (linhas); reordenar colunas é HORIZONTAL — ortogonal, não toca no medidor de
// linhas nem nas linhas de padding. "kind" (marcador), "description" (principal)
// e "actions" ficam travadas; data/status/valor/categoria reordenam.
type TxCol = {
  id: string;
  locked?: boolean;
  sortKey?: keyof FinanceTransactionWithCategory;
  header: string;
  /** largura do <col> (undefined = flexível, preenche o resto — a descrição). */
  width?: number;
  thClassName: string;
  tdClassName?: string;
  cell: (t: FinanceTransactionWithCategory, onEdit: Props["onEdit"], onDelete: Props["onDelete"]) => ReactNode;
  /** Edição inline por clique duplo. Ausente = coluna só de leitura. */
  edit?: InlineEditor<FinanceTransactionWithCategory>;
};

export function TransactionList({ transactions, onEdit, onDelete, onDeleteMany, onInlineSave }: Props) {
  const { sorted, sortKey, sortDir, handleSort } = useTableSort(transactions);
  const parentRef = useRef<HTMLDivElement>(null);

  const colDefs: Record<string, TxCol> = {
    kind: {
      id: "kind",
      locked: true,
      sortKey: "kind",
      header: "",
      width: 44,
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2",
      cell: (t) =>
        t.kind === "income" ? (
          <ArrowUpCircle className="h-4 w-4 text-ok" />
        ) : (
          <ArrowDownCircle className="h-4 w-4 text-destructive" />
        ),
    },
    date: {
      id: "date",
      sortKey: "date",
      header: "Data",
      width: 112,
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 whitespace-nowrap tabular-nums",
      cell: (t) => formatDate(t.date, "dd/MM/yyyy"),
      edit: onInlineSave && {
        kind: "date",
        label: "Data",
        get: (t) => t.date,
        save: (t, raw) => onInlineSave(t, { date: raw.trim() || t.date }),
      },
    },
    description: {
      id: "description",
      locked: true,
      sortKey: "description",
      header: "Descrição",
      width: undefined, // flexível: preenche o espaço restante
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2",
      cell: (t) => {
        const hasLinks = t.gig_id || t.class_id || t.student_package_id || t.track_id || t.party_id;
        return (
          <>
            <div className={cn("break-words", t.description ? "" : "text-muted-foreground")}>
              {t.description ?? EMPTY_VALUE}
            </div>
            {(hasLinks || t.expense_type === "Fixa" || t.tax_relevant === 1) && (
              <div className="mt-0.5 flex flex-wrap gap-1">
                {t.gig_id && (
                  <Link to={`/gigs?open=${t.gig_id}`} onClick={(e) => e.stopPropagation()}>
                    <Badge variant="outline" className="text-xs hover:bg-muted cursor-pointer">GIG ↗</Badge>
                  </Link>
                )}
                {t.class_id && (
                  <Link to={`/aulas?open=${t.class_id}`} onClick={(e) => e.stopPropagation()}>
                    <Badge variant="outline" className="text-xs hover:bg-muted cursor-pointer">Aula ↗</Badge>
                  </Link>
                )}
                {t.student_package_id && (
                  <Link to={`/aulas?open=${t.student_package_id}`} onClick={(e) => e.stopPropagation()}>
                    <Badge variant="outline" className="text-xs hover:bg-muted cursor-pointer">Pacote ↗</Badge>
                  </Link>
                )}
                {t.track_id && (
                  <Link to={`/musica?open=${t.track_id}`} onClick={(e) => e.stopPropagation()}>
                    <Badge variant="outline" className="text-xs hover:bg-muted cursor-pointer">Música ↗</Badge>
                  </Link>
                )}
                {t.party_id && (
                  <Link to={`/festas?open=${t.party_id}`} onClick={(e) => e.stopPropagation()}>
                    <Badge variant="outline" className="text-xs hover:bg-muted cursor-pointer">Festa ↗</Badge>
                  </Link>
                )}
                {t.expense_type === "Fixa" && <Badge variant="outline" className="text-xs">Fixa</Badge>}
                {t.tax_relevant === 1 && <Badge variant="outline" className="text-xs">imposto</Badge>}
              </div>
            )}
          </>
        );
      },
      edit: onInlineSave && {
        kind: "text",
        label: "Descrição",
        get: (t) => t.description ?? "",
        save: (t, raw) => onInlineSave(t, { description: raw.trim() || null }),
      },
    },
    status: {
      id: "status",
      sortKey: "status",
      header: "Status",
      width: 116,
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2",
      cell: (t) => (
        <Badge variant={t.status === "Recebido" || t.status === "Pago" ? "success" : "warning"}>
          {t.status}
        </Badge>
      ),
      edit: onInlineSave && {
        kind: "select",
        label: "Status",
        options: TRANSACTION_STATUSES.map((v) => ({ value: v, label: v })),
        get: (t) => t.status,
        save: (t, v) => onInlineSave(t, { status: v }),
      },
    },
    amount: {
      id: "amount",
      sortKey: "amount",
      header: "Valor",
      width: 140,
      thClassName: "px-3 py-2 text-right hover:text-foreground",
      tdClassName: "px-3 py-2 text-right tabular-nums font-medium",
      cell: (t) => {
        const isIncome = t.kind === "income";
        return (
          <span className={isIncome ? "text-ok" : "text-destructive"}>
            {isIncome ? "+" : "−"} {formatCurrency(t.amount)}
            {t.currency && t.currency !== "BRL" && t.original_amount != null && (
              <div className="text-[11px] font-normal text-muted-foreground">
                {formatMoney(t.original_amount, t.currency)}
                {t.exchange_rate ? ` · ${t.exchange_rate.toLocaleString("pt-BR")}` : ""}
              </div>
            )}
          </span>
        );
      },
      edit: onInlineSave && {
        kind: "number",
        label: "Valor",
        // Guarda o valor SEM sinal: quem dá o sinal é o tipo (receita/despesa).
        // Em outra moeda o valor em reais é derivado do original pela cotação —
        // editar só o convertido deixaria os dois divergentes.
        get: (t) => t.amount.toString(),
        save: (t, raw) => {
          if (t.currency && t.currency !== "BRL") {
            throw new Error("lançamento em outra moeda; edite pelo formulário");
          }
          const n = parseDecimalBR(raw);
          return onInlineSave(t, { amount: n == null ? t.amount : Math.abs(n) });
        },
      },
    },
    category: {
      id: "category",
      sortKey: "category_name",
      header: "Categoria",
      width: 168,
      thClassName: "px-3 py-2 text-left hover:text-foreground",
      tdClassName: "px-3 py-2 text-muted-foreground truncate",
      cell: (t) => t.category_name ?? EMPTY_VALUE,
    },
    actions: {
      id: "actions",
      locked: true,
      header: "Ações",
      width: 96,
      thClassName: "px-3 py-2 text-right",
      tdClassName: "px-3 py-2",
      cell: (t, edit, del) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="icon" variant="ghost" onClick={() => edit(t)} aria-label="Editar">
            <Pencil className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={() => del(t)} aria-label="Excluir">
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    },
  };

  const oc = useOrderableColumns(
    "finance",
    ["kind", "date", "description", "status", "amount", "category", "actions"].map((id) => ({
      id,
      locked: colDefs[id].locked,
    }))
  );
  // Quais colunas aparecem. Mesma lista alimenta <colgroup>, cabeçalho e
  // corpo: filtrar num lugar só é o que impede os três de dessincronizarem.
  const vis = useColumnVisibility(
    "finance",
    ["kind", "date", "description", "status", "amount", "category", "actions"].map((id) => ({
      id,
      label: colDefs[id].header || id,
      locked: colDefs[id].locked,
    }))
  );
  const colMenu = useColumnMenu({ vis });
  const shownOrder = vis.filterVisible(oc.order);
  const ie = useInlineEdit<FinanceTransactionWithCategory>((t) => t.id);

  // Card montado a partir das PRÓPRIAS colunas da tabela: mesmos rótulos,
  // mesmos renderizadores. Coluna nova aparece no card sozinha.
  const sel = useRowSelection(sorted, (t: FinanceTransactionWithCategory) => t.id);
  const rowMenu = useRowMenu({
    onEdit,
    onDelete,
    selection: { api: sel, onDeleteMany, noun: ["transação", "transações"] },
    card: (row: FinanceTransactionWithCategory) => ({
      title: row.description ?? EMPTY_VALUE,
      fields: oc.order
        .filter((id) => id !== "actions" && colDefs[id].header)
        .map((id) => ({
          label: colDefs[id].header,
          value: colDefs[id].cell(row, onEdit, onDelete),
        })),
    }),
  });


  // Virtualização: o extrato pode ter milhares de linhas (anos de lançamentos).
  // Renderizamos só a janela visível + overscan; measureElement corrige a altura
  // das linhas que têm a 2ª linha de selos (GIG/Aula/Fixa/imposto…).
  const rowVirtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 49,
    overscan: 12,
    getItemKey: (i) => sorted[i].id,
  });

  if (sorted.length === 0) {
    return <EmptyState icon={Wallet} title="Nenhuma transação encontrada." />;
  }

  const virtualItems = rowVirtualizer.getVirtualItems();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0
      ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;

  return (
    <div className="rounded-md border">
      <SelectionBar sel={sel} total={sorted.length} noun={["transação", "transações"]} onDelete={onDeleteMany} />
      <div ref={parentRef} className="max-h-[70vh] overflow-auto">
      {/* table-fixed + colgroup fixam as larguras: como só uma janela de linhas
          existe no DOM, sem isso as colunas “pulariam” conforme se rola. */}
      <table className="w-full table-fixed text-sm">
        <colgroup>
          {shownOrder.map((id) => {
            const w = colDefs[id].width;
            const style: CSSProperties | undefined = w != null ? { width: w } : undefined;
            return <col key={id} style={style} />;
          })}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-muted text-xs uppercase tracking-wide text-muted-foreground">
          <OrderableHeader oc={oc}>
            <tr>
              {shownOrder.map((id) => {
                const c = colDefs[id];
                const active = !!c.sortKey && sortKey === c.sortKey;
                return (
                  <SortableTh
                    key={id}
                    id={id}
                    locked={c.locked}
                    className={cn(c.thClassName, c.sortKey && "cursor-pointer")}
                    onClick={c.sortKey ? () => handleSort(c.sortKey!) : undefined}
                    onContextMenu={(e) => colMenu.openFor(e, id)}
                    title={
                      c.locked
                        ? "Botão direito: escolher colunas"
                        : "Clique pra ordenar · arraste pra reposicionar · botão direito pra escolher colunas"
                    }
                  >
                    {c.sortKey ? (
                      <SortLabel label={c.header} active={active} dir={active ? sortDir : null} />
                    ) : (
                      c.header
                    )}
                  </SortableTh>
                );
              })}
            </tr>
          </OrderableHeader>
        </thead>
        <tbody>
          {paddingTop > 0 && (
            <tr aria-hidden="true">
              <td colSpan={COL_COUNT} style={{ height: paddingTop, padding: 0 }} />
            </tr>
          )}
          {virtualItems.map((vi) => {
            const t = sorted[vi.index];
            return (
              <tr
                key={t.id}
                data-index={vi.index}
                ref={rowVirtualizer.measureElement}
                className={cn("cursor-pointer border-t transition-colors hover:bg-muted/40", sel.rowClass(t))}
                onDoubleClick={() => onEdit(t)}
                {...sel.rowProps(t)}
                onContextMenu={(e) => rowMenu.openFor(e, t)}
                title="Clique duplo pra editar · botão direito pra mais opções"
              >
                {shownOrder.map((id) => {
                  const c = colDefs[id];
                  return (
                    <td key={id} className={c.tdClassName} {...ie.cellProps(t, id, c.edit)}>
                      {c.edit && ie.isEditing(t, id)
                        ? ie.field(t, c.edit)
                        : c.cell(t, onEdit, onDelete)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {paddingBottom > 0 && (
            <tr aria-hidden="true">
              <td colSpan={COL_COUNT} style={{ height: paddingBottom, padding: 0 }} />
            </tr>
          )}
        </tbody>
      </table>
      </div>
      {colMenu.element}
      {rowMenu.element}
      {ie.element}
    </div>
  );
}
