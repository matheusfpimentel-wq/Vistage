import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Seleção de VÁRIAS linhas numa tabela.
 *
 * Como se entra, e por quê:
 *  - **Botão direito → "Selecionar"**: é o começo explícito. Sem isso não dá
 *    pra marcar a primeira linha sem atalho de teclado, porque o clique simples
 *    aqui não seleciona nada enquanto não houver seleção (§11: clique simples
 *    não faz nada, clique duplo edita).
 *  - **Shift + clique**: estende da última linha tocada (a âncora) até esta, na
 *    ORDEM EM QUE A TABELA ESTÁ — ordenada e filtrada, não a ordem do banco.
 *    É o que o usuário vê, então é o que o intervalo tem que seguir.
 *  - **Ctrl/⌘ + clique**: liga e desliga uma linha avulsa.
 *
 * Com seleção ativa, o clique simples passa a trocar a seleção pela linha
 * clicada, e clicar fora (ou Esc) limpa. Isso é de propósito: enquanto não há
 * seleção o clique continua inerte, e assim o modo nunca liga sozinho.
 *
 * Nada disto é persistido: seleção é estado de momento, não preferência.
 */

export type RowSelectionApi<T> = {
  count: number;
  isSelected: (row: T) => boolean;
  /** Linhas selecionadas, na ordem em que a tabela está. */
  selectedRows: T[];
  /** Entra no modo com UMA linha — o "Selecionar" do menu de contexto. */
  selectOnly: (row: T) => void;
  /** Liga/desliga uma linha avulsa (o checkbox, onde a tabela tem um). */
  toggle: (row: T) => void;
  clear: () => void;
  selectAll: () => void;
  /**
   * Props do `<tr>`: clique com os modificadores + estado visual. Espalhe DEPOIS
   * de `interactiveRowProps`, que também devolve `onClick`/`onDoubleClick`.
   */
  rowProps: (row: T) => {
    onClick: (e: MouseEvent) => void;
    "data-selected"?: "true";
    "aria-selected": boolean;
  };
  /** Classe de fundo da linha selecionada, pra somar na className do `<tr>`. */
  rowClass: (row: T) => string;
};

export function useRowSelection<T>(
  rows: T[],
  rowKey: (row: T) => string | number
): RowSelectionApi<T> {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null);
  const keyFnRef = useRef(rowKey);
  keyFnRef.current = rowKey;
  const keyOf = useCallback((row: T) => String(keyFnRef.current(row)), []);

  const keys = useMemo(() => rows.map(keyOf), [rows, keyOf]);

  // Linha que sumiu (filtro mudou, item excluído) não pode continuar "selecionada"
  // de forma invisível: a barra contaria 3 e a tela mostraria 2.
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const alive = new Set(keys);
      const next = new Set([...prev].filter((k) => alive.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [keys]);

  const clear = useCallback(() => {
    anchorRef.current = null;
    setSelected((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);

  const selectOnly = useCallback((row: T) => {
    const k = keyOf(row);
    anchorRef.current = k;
    setSelected(new Set([k]));
  }, [keyOf]);

  const selectAll = useCallback(() => {
    setSelected(new Set(keys));
  }, [keys]);

  const toggle = useCallback((row: T) => {
    const k = keyOf(row);
    anchorRef.current = k;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }, [keyOf]);

  // Esc limpa — só quando há seleção, pra não roubar o Esc de diálogo nenhum.
  useEffect(() => {
    if (selected.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected.size, clear]);

  const rowProps = useCallback(
    (row: T) => {
      const k = keyOf(row);
      return {
        onClick: (e: MouseEvent) => {
          // Clique num botão/checkbox DENTRO da linha é dele, não da seleção.
          if (
            (e.target as HTMLElement | null)?.closest(
              'button, input, select, textarea, a, [role="button"]'
            )
          ) {
            return;
          }
          const multi = e.ctrlKey || e.metaKey;
          if (e.shiftKey) {
            // Impede que o arrasto do shift vire seleção de TEXTO da tabela.
            window.getSelection()?.removeAllRanges();
            const from = anchorRef.current ?? k;
            const a = keys.indexOf(from);
            const b = keys.indexOf(k);
            if (a === -1 || b === -1) return;
            const [lo, hi] = a <= b ? [a, b] : [b, a];
            setSelected(new Set(keys.slice(lo, hi + 1)));
            anchorRef.current = from;
            return;
          }
          if (multi) {
            anchorRef.current = k;
            setSelected((prev) => {
              const next = new Set(prev);
              if (next.has(k)) next.delete(k);
              else next.add(k);
              return next;
            });
            return;
          }
          // Clique limpo: só faz sentido quando o modo já está ligado.
          setSelected((prev) => {
            if (prev.size === 0) return prev;
            anchorRef.current = k;
            return new Set([k]);
          });
        },
        ...(selected.has(k) ? { "data-selected": "true" as const } : {}),
        "aria-selected": selected.has(k),
      };
    },
    [keys, keyOf, selected]
  );

  const selectedRows = useMemo(
    () => rows.filter((r) => selected.has(keyOf(r))),
    [rows, keyOf, selected]
  );

  return {
    count: selected.size,
    isSelected: (row: T) => selected.has(keyOf(row)),
    selectedRows,
    selectOnly,
    toggle,
    clear,
    selectAll,
    rowProps,
    rowClass: (row: T) =>
      selected.has(keyOf(row)) ? "bg-primary/10 hover:bg-primary/15" : "",
  };
}

/**
 * Barra que aparece sobre a tabela enquanto há seleção: quantos, o que dá pra
 * fazer com eles, e como sair. Fica FORA do `<table>` (uma linha extra dentro
 * do tbody quebraria a contagem de colunas ao esconder uma).
 */
export function SelectionBar<T>({
  sel,
  total,
  noun,
  onDelete,
  actions,
}: {
  sel: RowSelectionApi<T>;
  /** Quantas linhas a tabela mostra agora — pro "selecionar todas". */
  total: number;
  /** Singular e plural do item ("festa"/"festas"). */
  noun: [string, string];
  /** Exclusão em lote. Sem isso a barra não mostra o botão de excluir. */
  onDelete?: (rows: T[]) => void;
  /** Ações em lote além do excluir. */
  actions?: ReactNode;
}) {
  if (sel.count === 0) return null;
  const label = sel.count === 1 ? noun[0] : noun[1];
  return (
    <div className="flex flex-wrap items-center gap-2 border-b bg-primary/5 px-3 py-2 text-sm">
      <span className="font-medium tabular-nums">
        {sel.count} {label} {sel.count === 1 ? "selecionada" : "selecionadas"}
      </span>
      {sel.count < total && (
        <Button variant="ghost" size="sm" className="h-7" onClick={sel.selectAll}>
          Selecionar todas ({total})
        </Button>
      )}
      <div className="ml-auto flex items-center gap-1">
        {actions}
        {onDelete && (
          <Button
            size="sm"
            variant="destructive"
            className="h-7 gap-1.5 text-xs"
            onClick={() => onDelete(sel.selectedRows)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Excluir
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={sel.clear}
          title="Limpar seleção (Esc)"
          aria-label="Limpar seleção"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
