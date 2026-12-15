import { useCallback, useMemo, useState } from "react";
import { persistDocSetting } from "./docSettings";

/**
 * Quais colunas de uma tabela estão VISÍVEIS.
 *
 * Completa a trinca que já existia: largura (`useResizableColumns`) e ordem
 * (`useOrderableColumns`) já eram guardadas e já viajavam no `.vistage`.
 * Faltava poder sumir com a coluna que não interessa.
 *
 * Guardado em `vistage.cols.hidden.<key>` — o prefixo `vistage.cols.` já é
 * tratado como preferência portátil em `docSettings`, então a escolha
 * acompanha o arquivo e NÃO conta como "documento com dados" (senão esconder
 * uma coluna num arquivo em branco dispararia o aviso de alterações não
 * salvas). Chave/valor: sem migration.
 *
 * Guarda o que está OCULTO, não o que está visível, de propósito: coluna nova
 * que entrar numa versão futura nasce aparecendo, em vez de sumir pra quem já
 * tinha a preferência salva.
 */

export type VisibilityColumn = {
  id: string;
  /** Nome que aparece na lista do menu "Ver". */
  label: string;
  /** Coluna que nunca some (a principal, a de ações). */
  locked?: boolean;
};

function load(storageKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? (arr as string[]) : []);
  } catch {
    return new Set();
  }
}

export function useColumnVisibility(key: string, columns: VisibilityColumn[]) {
  const storageKey = `vistage.cols.hidden.${key}`;
  const [hidden, setHidden] = useState<Set<string>>(() => load(storageKey));

  const lockedIds = useMemo(
    () => new Set(columns.filter((c) => c.locked).map((c) => c.id)),
    [columns]
  );

  const persist = useCallback(
    (next: Set<string>) => {
      // Coluna travada nunca entra no conjunto, mesmo que um arquivo antigo (ou
      // uma versão futura que destrave outra coluna) tente.
      const clean = [...next].filter((id) => !lockedIds.has(id));
      persistDocSetting(storageKey, JSON.stringify(clean));
    },
    [storageKey, lockedIds]
  );

  const toggle = useCallback(
    (id: string) => {
      if (lockedIds.has(id)) return;
      setHidden((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        persist(next);
        return next;
      });
    },
    [lockedIds, persist]
  );

  const hide = useCallback(
    (id: string) => {
      if (lockedIds.has(id)) return;
      setHidden((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        persist(next);
        return next;
      });
    },
    [lockedIds, persist]
  );

  const showAll = useCallback(() => {
    setHidden(() => {
      const next = new Set<string>();
      persist(next);
      return next;
    });
  }, [persist]);

  /**
   * Filtra uma lista de ids pela visibilidade. É por aqui que a tabela aplica:
   * o mesmo array alimenta `<colgroup>`, cabeçalho e corpo, então filtrar num
   * lugar só impede de eles dessincronizarem.
   */
  const filterVisible = useCallback(
    (order: string[]) => order.filter((id) => !hidden.has(id)),
    [hidden]
  );

  return {
    hidden,
    isHidden: (id: string) => hidden.has(id),
    toggle,
    hide,
    showAll,
    filterVisible,
    columns,
    hiddenCount: hidden.size,
  };
}

export type ColumnVisibilityApi = ReturnType<typeof useColumnVisibility>;
