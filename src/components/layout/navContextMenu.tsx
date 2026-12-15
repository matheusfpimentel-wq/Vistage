import { ArrowUpDown, Eye, EyeOff } from "lucide-react";
import {
  useContextMenu,
  type ContextMenuEntry,
} from "@/components/ui/context-menu";
import { ACCENTS, useThemeStore, type Accent } from "@/lib/theme";
import {
  setModuleHidden,
  unhideAllModules,
  useHiddenModules,
} from "@/lib/moduleVisibility";
import {
  getNavHighlights,
  setNavHighlight,
  useNavHighlights,
} from "@/lib/navHighlight";
import { requestNavReorder, type NavItem } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Menu de contexto dos itens do menu de navegação: destacar com cor,
 * reordenar, ocultar.
 *
 * Mora aqui, e não dentro de cada componente, porque os três modos visíveis
 * (clássico, rail, dock) precisam das MESMAS opções — duplicar daria três
 * lugares pra esquecer de atualizar quando entrar uma opção nova.
 */

/** Paleta de destaque — uma linha de bolinhas, igual à de acento. */
function Palette({
  moduleId,
  close,
}: {
  moduleId: string;
  close: () => void;
}) {
  // Lê direto em vez de hook: o menu vive um instante e some.
  const current = getNavHighlights()[moduleId] ?? null;
  return (
    <div className="px-2 py-1.5">
      <div className="mb-1.5 text-xs text-muted-foreground">Destacar</div>
      <div className="flex flex-wrap gap-1">
        {ACCENTS.map((a) => (
          <button
            key={a.id}
            type="button"
            title={a.label}
            aria-label={a.label}
            aria-pressed={current === a.id}
            onClick={() => {
              setNavHighlight(moduleId, a.id as Accent);
              close();
            }}
            className={cn(
              "h-5 w-5 rounded-full border-2 transition",
              current === a.id
                ? "border-foreground"
                : "border-transparent hover:border-muted-foreground/40"
            )}
            style={{ backgroundColor: `hsl(${a.swatch})` }}
          />
        ))}
        {/* Tirar o destaque precisa ser tão fácil quanto pôr. */}
        <button
          type="button"
          title="Sem destaque"
          aria-label="Sem destaque"
          onClick={() => {
            setNavHighlight(moduleId, null);
            close();
          }}
          className={cn(
            "flex h-5 w-5 items-center justify-center rounded-full border-2 text-[10px] leading-none text-muted-foreground transition",
            current == null
              ? "border-foreground"
              : "border-dashed border-muted-foreground/40 hover:border-muted-foreground"
          )}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

export function useNavContextMenu({ compact }: { compact: boolean }) {
  const ctx = useContextMenu();
  const setSidebarLayout = useThemeStore((s) => s.setSidebarLayout);
  const hidden = useHiddenModules();
  // Assinatura reativa: sem isso o menu reabriria com a cor velha marcada.
  useNavHighlights();

  function openFor(
    e: { preventDefault: () => void; clientX: number; clientY: number },
    item: NavItem
  ) {
    const entries: ContextMenuEntry[] = [
      { kind: "node", render: (close) => <Palette moduleId={item.to} close={close} /> },
      { kind: "separator" },
      {
        label: "Reordenar menu",
        icon: ArrowUpDown,
        onSelect: () => {
          // Arrastar só existe no menu clássico (é o único com alça e rótulo
          // pra agarrar), então quem pede do rail ou do dock vai pra lá antes.
          if (compact) setSidebarLayout("classic");
          requestNavReorder();
        },
      },
    ];

    // O Dashboard não pode sumir: sem ele o app fica sem porta de entrada.
    if (!item.fixed) {
      entries.push({
        label: "Ocultar",
        icon: EyeOff,
        onSelect: () => setModuleHidden(item.to, true),
      });
    }

    // Saída de emergência: a tela de Perfil só lista os módulos de CRIAÇÃO,
    // então um módulo de outro grupo ocultado por aqui não teria como voltar.
    if (hidden.size > 0) {
      entries.push({
        label: `Mostrar ocultos (${hidden.size})`,
        icon: Eye,
        onSelect: unhideAllModules,
      });
    }

    ctx.open(e, entries);
  }

  return { openFor, element: ctx.element };
}
