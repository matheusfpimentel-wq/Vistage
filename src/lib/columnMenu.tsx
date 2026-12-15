import { Check, Columns3, EyeOff, RotateCcw } from "lucide-react";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
import type { ColumnVisibilityApi } from "./columnVisibility";
import { cn } from "@/lib/utils";

/**
 * Menu de contexto do CABEÇALHO de tabela: "Ver" (quais colunas aparecem),
 * ocultar esta coluna e redefinir larguras.
 *
 * Substitui o menu nativo do WebView, que era o que mostrava "Salvar como" e
 * "Compartilhar" — opções do navegador embutido, sem relação com o Vistage.
 */

/** Lista de colunas com marca no que está visível. */
function VisibilityList({ vis }: { vis: ColumnVisibilityApi }) {
  return (
    <div className="px-1 py-1">
      <div className="px-1 pb-1 text-xs text-muted-foreground">Ver</div>
      {vis.columns.map((c) => {
        const visible = !vis.isHidden(c.id);
        return (
          <button
            key={c.id}
            type="button"
            role="menuitemcheckbox"
            aria-checked={visible}
            disabled={c.locked}
            // NÃO fecha o menu: marcar três colunas seguidas é o uso normal, e
            // fechar a cada clique obrigaria a reabrir três vezes.
            onClick={() => vis.toggle(c.id)}
            className={cn(
              "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors",
              c.locked
                ? "cursor-default opacity-50"
                : "hover:bg-accent hover:text-accent-foreground"
            )}
            title={c.locked ? "Esta coluna não pode ser ocultada" : undefined}
          >
            <Check
              className={cn("h-4 w-4 shrink-0", visible ? "opacity-100" : "opacity-0")}
            />
            {c.label}
          </button>
        );
      })}
    </div>
  );
}

export function useColumnMenu({
  vis,
  onResetWidths,
}: {
  vis: ColumnVisibilityApi;
  /** Devolve as colunas à largura padrão. Omita se a tabela não redimensiona. */
  onResetWidths?: () => void;
}) {
  const ctx = useContextMenu();

  function openFor(
    e: { preventDefault: () => void; clientX: number; clientY: number },
    columnId: string
  ) {
    const col = vis.columns.find((c) => c.id === columnId);
    const entries: ContextMenuEntry[] = [
      { kind: "node", render: () => <VisibilityList vis={vis} /> },
      { kind: "separator" },
    ];

    if (col && !col.locked) {
      entries.push({
        label: `Ocultar "${col.label}"`,
        icon: EyeOff,
        onSelect: () => vis.hide(columnId),
      });
    }

    // Só aparece quando há o que restaurar — senão é um botão que não faz nada.
    if (vis.hiddenCount > 0) {
      entries.push({
        label: `Mostrar todas (${vis.hiddenCount} oculta${vis.hiddenCount > 1 ? "s" : ""})`,
        icon: Columns3,
        onSelect: vis.showAll,
      });
    }

    if (onResetWidths) {
      entries.push({
        label: "Redefinir larguras",
        icon: RotateCcw,
        onSelect: onResetWidths,
      });
    }

    ctx.open(e, entries);
  }

  return { openFor, element: ctx.element };
}
