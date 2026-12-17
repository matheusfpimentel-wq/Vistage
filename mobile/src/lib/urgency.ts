/**
 * Gatilhos de urgência do companion.
 *
 * ⚠️ Espelho deliberado de `src/lib/urgency.ts` (desktop). O PWA é um app Vite
 * separado (`mobile/package.json`, tsconfig que só inclui `mobile/src`) e o
 * deploy dele só dispara em mudanças sob `mobile/**`
 * (`.github/workflows/deploy-pwa.yml`) — importar o arquivo do desktop faria o
 * limiar mudar lá sem republicar o PWA, que é pior do que duplicar. A cópia é
 * pequena de propósito: **mexeu num limiar aqui, mexa no outro arquivo também.**
 *
 * Mesma escala de 3 níveis e os mesmos limiares do desktop. Antes desta
 * unificação o celular pintava evento a ≤2 dias e o desktop a ≤7: a mesma GIG
 * daqui a 5 dias era âmbar no computador e neutra no celular.
 */
export type UrgencyKind = "event" | "deadline";
export type UrgencyLevel = "overdue" | "soon" | "ok";

const SOON_HOURS: Record<UrgencyKind, number> = {
  event: 7 * 24, // algo que ACONTECE nessa data: GIG, aula, reunião
  deadline: 48, // algo que VENCE nessa data: tarefa
};

/**
 * Instante efetivo da data. Strings só-data ("YYYY-MM-DD") viram o FIM do dia
 * LOCAL: o que vence/acontece HOJE não é atraso durante o dia, e evita o parse
 * UTC que joga a data pro dia anterior (fuso BRT).
 */
function instant(date: string | Date): Date {
  if (date instanceof Date) return date;
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T23:59:59`) : new Date(date);
}

export function urgencyLevel(
  date: string | Date | null | undefined,
  kind: UrgencyKind,
  now: Date = new Date(),
): UrgencyLevel | null {
  if (!date) return null; // sem data → sem indicador
  const d = instant(date);
  if (isNaN(d.getTime())) return null;
  const diffH = (d.getTime() - now.getTime()) / 36e5;
  if (diffH < 0) return "overdue";
  if (diffH <= SOON_HOURS[kind]) return "soon";
  return "ok";
}

/** Tom do Chip/texto. `settled` = já concluído/cancelado: não sinaliza nada. */
export function urgencyTone(
  date: string | Date | null | undefined,
  kind: UrgencyKind,
  settled = false,
): "danger" | "warn" | "neutral" {
  if (settled) return "neutral";
  const level = urgencyLevel(date, kind);
  if (level === "overdue") return "danger";
  if (level === "soon") return "warn";
  return "neutral";
}
