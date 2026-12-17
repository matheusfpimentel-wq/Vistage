import { useEffect, useState } from "react";
import { persistDocSetting } from "./docSettings";

/**
 * Formato dos cards do app: "padrao" (cantos arredondados, o de sempre) ou
 * "ponta" (as linhas curvam, o canto continua sendo um canto).
 *
 * Mora aqui, e não no layout do Dashboard, porque quem decide é o componente
 * `Card`: assim o teste vale pros cards que JÁ existem — os painéis da visão
 * geral, os KPIs — sem reescrever nenhum deles. Se o formato agradar, basta
 * ligá-lo e ele vale no app inteiro; é por isso que a chave é de perfil e não
 * do módulo.
 *
 * Persistência: `vistage.profile.cardShape` em document_settings (portátil).
 * Leitura SÍNCRONA do cache do localStorage pra não piscar no primeiro render.
 */

export type CardShape = "padrao" | "ponta";

const KEY = "vistage.profile.cardShape";
const EVENT = "vistage:card-shape-changed";

export function getCardShape(): CardShape {
  try {
    return localStorage.getItem(KEY) === "ponta" ? "ponta" : "padrao";
  } catch {
    return "padrao";
  }
}

export function setCardShape(shape: CardShape): void {
  try {
    localStorage.setItem(KEY, shape);
  } catch {
    /* cota cheia: o documento ainda guarda */
  }
  void persistDocSetting(KEY, shape);
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function useCardShape(): CardShape {
  const [shape, setShape] = useState<CardShape>(getCardShape);
  useEffect(() => {
    const onChange = () => setShape(getCardShape());
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);
  return shape;
}
