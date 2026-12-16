import { useState, type ReactNode } from "react";
import { Eye, MousePointerClick, Pencil, Trash2 } from "lucide-react";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
import type { RowSelectionApi } from "@/lib/rowSelection";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Menu de contexto de uma LINHA de tabela: editar, exibir card, excluir.
 *
 * Substitui o menu nativo do WebView — "Salvar como", "Compartilhar",
 * "Inspecionar" —, que não tem relação com o Vistage.
 *
 * O CARD é montado a partir das colunas que a própria tabela já define
 * (`header` + `cell(row)`), em vez de cada módulo escrever um visualizador
 * próprio. Assim ele mostra exatamente o que a tabela sabe mostrar, com os
 * mesmos renderizadores — e campo novo numa coluna aparece no card sozinho,
 * sem ninguém lembrar de atualizar dois lugares.
 *
 * Passando `selection`, o menu também é a PORTA de entrada da multi-seleção:
 * "Selecionar" marca esta linha, e daí shift+clique estende. Quando a linha
 * clicada faz parte de uma seleção de várias, as ações viram ações do LOTE —
 * "Editar" uma linha enquanto três estão marcadas seria ambíguo.
 */

export type RowCardField = { label: string; value: ReactNode };
export type RowCard = { title: string; fields: RowCardField[] };

export function useRowMenu<T>({
  onEdit,
  onDelete,
  card,
  extra,
  selection,
}: {
  onEdit?: (row: T) => void;
  onDelete?: (row: T) => void;
  /** Monta o card de leitura. Omita pra não oferecer "Exibir card". */
  card?: (row: T) => RowCard;
  /**
   * Entradas do módulo, entre as padrão e o "Excluir" (abrir o WhatsApp da
   * pessoa, registrar contato hoje). Ficam aqui, e não num menu próprio, pra
   * não existirem dois menus de botão direito na mesma linha.
   */
  extra?: (row: T) => ContextMenuEntry[];
  /** Multi-seleção. Omita pra tabela sem seleção. */
  selection?: {
    api: RowSelectionApi<T>;
    /** Exclusão em lote. Sem isso o menu não oferece excluir vários. */
    onDeleteMany?: (rows: T[]) => void;
    /** Ações do módulo sobre o LOTE (definir prioridade, exportar). */
    extraMany?: (rows: T[]) => ContextMenuEntry[];
    /** Singular e plural do item ("festa"/"festas"), pros rótulos do lote. */
    noun: [string, string];
  };
}) {
  const ctx = useContextMenu();
  const [showing, setShowing] = useState<RowCard | null>(null);

  function openFor(
    e: { preventDefault: () => void; clientX: number; clientY: number },
    row: T
  ) {
    const entries: ContextMenuEntry[] = [];

    // Linha clicada dentro de uma seleção de VÁRIAS: o menu fala do lote.
    const sel = selection?.api;
    if (sel && sel.count > 1 && sel.isSelected(row)) {
      const rows = sel.selectedRows;
      const n = rows.length;
      entries.push({
        label: `${n} ${selection!.noun[1]} selecionadas`,
        disabled: true,
        onSelect: () => {},
      });
      entries.push({ kind: "separator" });
      entries.push({
        label: "Limpar seleção",
        icon: MousePointerClick,
        onSelect: () => sel.clear(),
      });
      const many = selection!.extraMany?.(rows) ?? [];
      if (many.length > 0) {
        entries.push({ kind: "separator" });
        entries.push(...many);
      }
      if (selection!.onDeleteMany) {
        entries.push({ kind: "separator" });
        entries.push({
          label: `Excluir ${n} ${selection!.noun[1]}`,
          icon: Trash2,
          destructive: true,
          onSelect: () => selection!.onDeleteMany!(rows),
        });
      }
      ctx.open(e, entries);
      return;
    }

    if (sel) {
      entries.push({
        label: "Selecionar",
        icon: MousePointerClick,
        // Shift+clique daqui em diante estende a partir desta linha.
        onSelect: () => sel.selectOnly(row),
      });
      entries.push({ kind: "separator" });
    }

    if (onEdit) {
      entries.push({ label: "Editar", icon: Pencil, onSelect: () => onEdit(row) });
    }
    if (card) {
      entries.push({
        label: "Exibir card",
        icon: Eye,
        onSelect: () => setShowing(card(row)),
      });
    }
    const own = extra?.(row) ?? [];
    if (own.length > 0) {
      if (entries.length > 0) entries.push({ kind: "separator" });
      entries.push(...own);
    }
    if (onDelete) {
      if (entries.length > 0) entries.push({ kind: "separator" });
      entries.push({
        label: "Excluir",
        icon: Trash2,
        destructive: true,
        // A política (desfazer vs confirmar, §9) é de quem chama: cada módulo
        // já sabe se a exclusão dele é trivial ou cascata.
        onSelect: () => onDelete(row),
      });
    }
    ctx.open(e, entries);
  }

  const element = (
    <>
      {ctx.element}
      <Dialog open={showing != null} onOpenChange={(v) => !v && setShowing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="pr-6 break-words">{showing?.title}</DialogTitle>
          </DialogHeader>
          <dl className="divide-y text-sm">
            {showing?.fields.map((f) => (
              <div key={f.label} className="grid grid-cols-3 gap-3 py-2">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="col-span-2 min-w-0 break-words">{f.value}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );

  return { openFor, element };
}
