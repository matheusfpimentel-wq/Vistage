import { useEffect, useState } from "react";
import { persistDocSetting } from "./docSettings";

/**
 * Visibilidade de módulos (Perfil). O usuário pode OCULTAR os módulos do grupo
 * CRIAÇÃO — sem apagar dado: ocultar é um filtro de superfície (menu, "+", busca,
 * alertas/insights, contribuição no Dashboard). Religar restaura tudo intacto.
 *
 * Persistência: `vistage.profile.hiddenModules` em document_settings (portátil —
 * viaja no .vistage, hidratado pro localStorage ao abrir). Leitura é SÍNCRONA
 * (cache do localStorage) pra nav/busca/dashboard filtrarem sem flicker.
 *
 * ID canônico do módulo = a rota (`/gigs`, `/festas`, …), igual em nav/rotas/busca.
 */

export const CRIACAO_MODULE_IDS = [
  "/gigs",
  "/musica",
  "/festas",
  "/aulas",
  "/conteudo",
] as const;
export type CriacaoModuleId = (typeof CRIACAO_MODULE_IDS)[number];

export const MODULE_LABELS: Record<CriacaoModuleId, string> = {
  "/gigs": "GIGs",
  "/musica": "Produção Musical",
  "/festas": "Produção de Festas",
  "/aulas": "Aulas",
  "/conteudo": "Conteúdo",
};

/**
 * O que NUNCA some, por mais que se peça: sem o Dashboard não há de onde
 * chegar em nada, e ocultá-lo deixaria o app sem porta de entrada.
 */
const NEVER_HIDDEN = new Set(["/"]);

const KEY = "vistage.profile.hiddenModules";
const VIS_EVENT = "vistage:visibility-changed";

/** Conjunto de módulos ocultos (leitura síncrona do cache local). */
export function getHiddenModules(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? (arr as string[]) : []);
  } catch {
    return new Set();
  }
}

/** Um módulo está visível? (Módulos fora de CRIAÇÃO são sempre visíveis.) */
export function isModuleVisible(moduleId: string): boolean {
  return !getHiddenModules().has(moduleId);
}

function persistHidden(hidden: Set<string>): void {
  // Antes só ids de CRIAÇÃO podiam ser ocultados. Agora qualquer módulo pode,
  // porque o menu passou a oferecer "Ocultar" em todos — menos os que
  // deixariam o app sem saída.
  const clean = [...hidden].filter((id) => !NEVER_HIDDEN.has(id));
  persistDocSetting(KEY, JSON.stringify(clean));
  window.dispatchEvent(new CustomEvent(VIS_EVENT));
}

/**
 * Liga/desliga um módulo individual. Aceita qualquer rota de módulo (não só as
 * de CRIAÇÃO); `persistHidden` recusa as que não podem sumir.
 */
export function setModuleHidden(moduleId: string, hidden: boolean): void {
  const set = getHiddenModules();
  if (hidden) set.add(moduleId);
  else set.delete(moduleId);
  persistHidden(set);
}

/**
 * Mostra tudo de novo. É a saída de emergência do "Ocultar": a tela de Perfil
 * só lista os módulos de CRIAÇÃO, então um módulo de outro grupo ocultado pelo
 * menu não teria onde ser religado.
 */
export function unhideAllModules(): void {
  persistHidden(new Set());
}

/** Hook reativo: re-renderiza quando a visibilidade muda (toggle/hidratação). */
export function useHiddenModules(): Set<string> {
  const [hidden, setHidden] = useState<Set<string>>(getHiddenModules);
  useEffect(() => {
    const refresh = () => setHidden(getHiddenModules());
    window.addEventListener(VIS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(VIS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return hidden;
}
