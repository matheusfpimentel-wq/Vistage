import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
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
 * Genérico de propósito. Vai servir também pras tabelas (ver/ocultar coluna,
 * editar, exibir card), que é o próximo uso previsto.
 */

export type ContextMenuEntry =
  | {
      kind?: "action";
      label: string;
      icon?: LucideIcon;
      onSelect: () => void;
      destructive?: boolean;
      disabled?: boolean;
    }
  | { kind: "separator" }
  /** Linha livre (ex.: a paleta de cores). `close` fecha o menu. */
  | { kind: "node"; render: (close: () => void) => ReactNode };

type OpenState = { x: number; y: number; entries: ContextMenuEntry[] };

/** Folga da borda da janela, pra o menu nunca encostar. */
const EDGE = 8;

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
    // Rolar ou redimensionar deixa o menu "solto" longe do que o abriu.
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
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
          className="fixed z-[70] min-w-[11rem] overflow-hidden rounded-md border bg-popover p-1 shadow-md"
          onContextMenu={(e) => e.preventDefault()}
        >
          {state.entries.map((entry, i) => {
            if ("kind" in entry && entry.kind === "separator") {
              return <div key={`sep-${i}`} className="my-1 h-px bg-border" role="separator" />;
            }
            if ("kind" in entry && entry.kind === "node") {
              return <div key={`node-${i}`}>{entry.render(close)}</div>;
            }
            const a = entry as Extract<ContextMenuEntry, { kind?: "action" }>;
            return (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                disabled={a.disabled}
                onClick={() => {
                  close();
                  a.onSelect();
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors",
                  a.disabled
                    ? "pointer-events-none opacity-50"
                    : a.destructive
                      ? "text-destructive hover:bg-destructive/10"
                      : "hover:bg-accent hover:text-accent-foreground"
                )}
              >
                {a.icon && <a.icon className="h-4 w-4 shrink-0" />}
                {a.label}
              </button>
            );
          })}
        </div>,
        document.body
      )
    : null;

  return { open, close, element, isOpen: state != null };
}
