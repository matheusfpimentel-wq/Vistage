import { useState, type ReactNode } from "react";
import { Eye, Pencil, Trash2 } from "lucide-react";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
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
 */

export type RowCardField = { label: string; value: ReactNode };
export type RowCard = { title: string; fields: RowCardField[] };

export function useRowMenu<T>({
  onEdit,
  onDelete,
  card,
}: {
  onEdit?: (row: T) => void;
  onDelete?: (row: T) => void;
  /** Monta o card de leitura. Omita pra não oferecer "Exibir card". */
  card?: (row: T) => RowCard;
}) {
  const ctx = useContextMenu();
  const [showing, setShowing] = useState<RowCard | null>(null);

  function openFor(
    e: { preventDefault: () => void; clientX: number; clientY: number },
    row: T
  ) {
    const entries: ContextMenuEntry[] = [];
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
