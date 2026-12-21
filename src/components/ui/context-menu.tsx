import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Menu de contexto (botão direito).
 *
 * Por que existe: o app NÃO tinha nenhum. Clicar com o botão direito mostrava o
 * menu nativo do WebView — "Salvar como", "Compartilhar", "Inspecionar" —, que
 * não tem relação com o Vistage e confunde mais do que ajuda. Suprimir aquele
 * menu e não oferecer nada no lugar seria pior; então este componente é as duas
 * coisas: o `preventDefault` e o menu que entra no lugar.
 *
 * Genérico de propósito: serve ao menu da linha e do cabeçalho das tabelas, ao
 * seletor de opção da edição inline e ao menu de Filtros — este último é o que
 * trouxe os SUBMENUS e os itens MARCÁVEIS. Um filtro é "campo → valores", e
 * campo com valores é exatamente um submenu; sem isso, Pessoas precisava de uma
 * janela de filtros só pra caber três listas.
 */

export type ContextMenuEntry =
  | {
      kind?: "action";
      label: string;
      icon?: LucideIcon;
      onSelect: () => void;
      destructive?: boolean;
      disabled?: boolean;
      /**
       * Marca de seleção à esquerda. `undefined` = item comum (sem coluna de
       * marca); `false` = marcável e desmarcado, que reserva o espaço pra lista
       * não dançar ao ligar/desligar.
       */
      checked?: boolean;
      /** false mantém o menu aberto depois do clique — pra marcar vários. */
      closeOnSelect?: boolean;
      /** Texto discreto à direita: contagem, valor atual, atalho. */
      hint?: string;
    }
  | { kind: "separator" }
  /** Campo com valores: abre ao lado, como submenu de verdade. */
  | {
      kind: "submenu";
      label: string;
      icon?: LucideIcon;
      /** Resumo à direita ("2 marcados"), pra ler o estado sem abrir. */
      hint?: string;
      entries: ContextMenuEntry[];
    }
  /** Linha livre (ex.: a paleta de cores). `close` fecha o menu. */
  | { kind: "node"; render: (close: () => void) => ReactNode };

type OpenState = { x: number; y: number; entries: ContextMenuEntry[] };

/** Folga da borda da janela, pra o menu nunca encostar. */
const EDGE = 8;
/** Largura fixa do painel de submenu (w-56), usada pra decidir o lado. */
const SUB_WIDTH = 224;

const ITEM_CLASS =
  "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors";

/** Um item de ação, com marca opcional. */
function ActionItem({
  entry,
  close,
}: {
  entry: Extract<ContextMenuEntry, { kind?: "action" }>;
  close: () => void;
}) {
  return (
    <button
      type="button"
      role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={entry.checked === undefined ? undefined : entry.checked}
      disabled={entry.disabled}
      onClick={() => {
        // closeOnSelect false: marcar um papel não deve custar reabrir o menu
        // pra marcar o próximo.
        if (entry.closeOnSelect !== false) close();
        entry.onSelect();
      }}
      className={cn(
        ITEM_CLASS,
        entry.disabled
          ? "pointer-events-none opacity-50"
          : entry.destructive
            ? "text-destructive hover:bg-destructive/10"
            : "hover:bg-accent hover:text-accent-foreground"
      )}
    >
      {entry.checked !== undefined && (
        <Check className={cn("h-4 w-4 shrink-0", entry.checked ? "opacity-100" : "opacity-0")} />
      )}
      {entry.icon && <entry.icon className="h-4 w-4 shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      {entry.hint && (
        <span className="shrink-0 text-xs text-muted-foreground">{entry.hint}</span>
      )}
    </button>
  );
}

/** Item que abre um painel ao lado. Vira pro outro lado perto da borda. */
function SubmenuItem({
  entry,
  close,
  depth,
}: {
  entry: Extract<ContextMenuEntry, { kind: "submenu" }>;
  close: () => void;
  depth: number;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<"right" | "left">("right");
  const [shiftUp, setShiftUp] = useState(0);

  // Mede DEPOIS de abrir: perto da borda direita o painel vai pra esquerda, e
  // perto do rodapé sobe o tanto que passaria da tela.
  useLayoutEffect(() => {
    if (!open) return;
    const wrap = wrapRef.current;
    const panel = panelRef.current;
    if (!wrap) return;
    const r = wrap.getBoundingClientRect();
    setSide(r.right + SUB_WIDTH > window.innerWidth - EDGE ? "left" : "right");
    const h = panel?.getBoundingClientRect().height ?? 0;
    const overflow = r.top + h - (window.innerHeight - EDGE);
    setShiftUp(overflow > 0 ? overflow : 0);
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(ITEM_CLASS, "hover:bg-accent hover:text-accent-foreground", open && "bg-accent")}
      >
        {entry.icon && <entry.icon className="h-4 w-4 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{entry.label}</span>
        {entry.hint && (
          <span className="shrink-0 text-xs text-muted-foreground">{entry.hint}</span>
        )}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <div
          ref={panelRef}
          role="menu"
          style={{ marginTop: -shiftUp }}
          className={cn(
            "absolute top-0 z-10 max-h-[60vh] w-56 overflow-y-auto rounded-md border bg-popover p-1 shadow-md",
            side === "right" ? "left-full ml-0.5" : "right-full mr-0.5"
          )}
        >
          <MenuItems entries={entry.entries} close={close} depth={depth + 1} />
        </div>
      )}
    </div>
  );
}

/** Renderiza as entradas — a mesma função serve ao menu e aos submenus. */
function MenuItems({
  entries,
  close,
  depth,
}: {
  entries: ContextMenuEntry[];
  close: () => void;
  depth: number;
}) {
  return (
    <>
      {entries.map((entry, i) => {
        if ("kind" in entry && entry.kind === "separator") {
          return <div key={`sep-${i}`} className="my-1 h-px bg-border" role="separator" />;
        }
        if ("kind" in entry && entry.kind === "node") {
          return <div key={`node-${i}`}>{entry.render(close)}</div>;
        }
        if ("kind" in entry && entry.kind === "submenu") {
          return (
            <SubmenuItem key={`sub-${entry.label}`} entry={entry} close={close} depth={depth} />
          );
        }
        const a = entry as Extract<ContextMenuEntry, { kind?: "action" }>;
        return <ActionItem key={a.label} entry={a} close={close} />;
      })}
    </>
  );
}

export function useContextMenu() {
  const [state, setState] = useState<OpenState | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const close = useCallback(() => {
    setState(null);
    setPos(null);
  }, []);

  const open = useCallback((e: { preventDefault: () => void; clientX: number; clientY: number }, entries: ContextMenuEntry[]) => {
    // É isto que tira o menu nativo do WebView do caminho.
    e.preventDefault();
    if (entries.length === 0) return;
    setState({ x: e.clientX, y: e.clientY, entries });
    setPos(null);
  }, []);

  // Posiciona DEPOIS de medir: aberto perto da borda, o menu vira pro outro
  // lado em vez de sair da tela. useLayoutEffect pra não piscar na posição
  // errada antes de corrigir.
  useLayoutEffect(() => {
    if (!state) return;
    const el = menuRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = state.x;
    let top = state.y;
    if (left + r.width > vw - EDGE) left = Math.max(EDGE, state.x - r.width);
    if (top + r.height > vh - EDGE) top = Math.max(EDGE, state.y - r.height);
    setPos({ left, top });
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) close();
    };
    // Rolar a PÁGINA deixa o menu "solto" longe do que o abriu, então fecha.
    // Rolar DENTRO do menu, não: submenu alto (o "Adicionar card" do Dashboard
    // tem uma lista que passa dos 60vh) rola em si mesmo, e o listener em modo
    // de captura via esse scroll e fechava o menu antes de dar pra ler a lista.
    const onScroll = (e: Event) => {
      const t = e.target;
      if (t instanceof Node && menuRef.current?.contains(t)) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [state, close]);

  const element = state
    ? createPortal(
        <div
          ref={menuRef}
          role="menu"
          style={{
            left: pos?.left ?? state.x,
            top: pos?.top ?? state.y,
            // Invisível até medir, pra não aparecer no lugar errado por um quadro.
            visibility: pos ? "visible" : "hidden",
          }}
          className="fixed z-[70] max-h-[80vh] min-w-[11rem] overflow-y-auto rounded-md border bg-popover p-1 shadow-md"
          onContextMenu={(e) => e.preventDefault()}
        >
          <MenuItems entries={state.entries} close={close} depth={0} />
        </div>,
        document.body
      )
    : null;

  return { open, close, element, isOpen: state != null };
}
