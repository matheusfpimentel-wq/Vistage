import { useEffect, useState } from "react";
import { persistDocSetting } from "./docSettings";
import { ACCENTS, type Accent } from "./theme";

/**
 * Cor de destaque por módulo do menu.
 *
 * Reusa a paleta de ACENTOS que já existe (13 cores) em vez de inventar outra:
 * são as mesmas cores que o app já sabe desenhar, já têm rótulo em português e
 * já foram escolhidas pra funcionar nos dois temas. Uma paleta paralela só pro
 * menu seria mais um lugar pra desencontrar.
 *
 * Guardado como `vistage.profile.navHighlights` — o prefixo `vistage.profile.`
 * já é reconhecido como preferência portátil em `docSettings.ts`, então a cor
 * viaja no `.vistage` e NÃO conta como "documento com dados" (senão só pintar
 * um menu num arquivo em branco já dispararia o aviso de alterações não
 * salvas). Chave/valor em document_settings: sem migration.
 *
 * ID do módulo = a rota (`/gigs`, `/festas`…), igual em nav, busca e
 * visibilidade.
 */

const KEY = "vistage.profile.navHighlights";
const EVENT = "vistage:nav-highlight-changed";

export type NavHighlights = Record<string, Accent>;

const VALID = new Set<string>(ACCENTS.map((a) => a.id));

/** Leitura SÍNCRONA (cache local), pra o menu pintar sem piscar. */
export function getNavHighlights(): NavHighlights {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: NavHighlights = {};
    for (const [id, color] of Object.entries(parsed as Record<string, unknown>)) {
      // Descarta cor desconhecida (paleta mudou, arquivo de outra versão) em
      // vez de deixar passar e virar `hsl(undefined)` na tela.
      if (typeof color === "string" && VALID.has(color)) out[id] = color as Accent;
    }
    return out;
  } catch {
    return {};
  }
}

/** Define (ou remove, com `null`) a cor de um módulo. */
export function setNavHighlight(moduleId: string, color: Accent | null): void {
  const all = getNavHighlights();
  if (color) all[moduleId] = color;
  else delete all[moduleId];
  persistDocSetting(KEY, JSON.stringify(all));
  window.dispatchEvent(new CustomEvent(EVENT));
}

/** O swatch HSL da cor de um módulo, ou null. Pronto pra `hsl(...)`. */
export function highlightSwatch(
  moduleId: string,
  highlights: NavHighlights
): string | null {
  const id = highlights[moduleId];
  if (!id) return null;
  return ACCENTS.find((a) => a.id === id)?.swatch ?? null;
}

/** Hook reativo — re-renderiza quando a cor muda ou o documento é hidratado. */
export function useNavHighlights(): NavHighlights {
  const [highlights, setHighlights] = useState<NavHighlights>(getNavHighlights);
  useEffect(() => {
    const refresh = () => setHighlights(getNavHighlights());
    window.addEventListener(EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return highlights;
}
