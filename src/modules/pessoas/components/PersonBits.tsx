import { Store, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { useImageUrl } from "@/lib/uploads";
import { EMPTY_VALUE, daysSinceISO, formatDate, formatPhoneBR } from "@/lib/format";
import { RELATIONSHIP_ICON } from "@/modules/crm/relationMeta";
import type { ContactPriority } from "@/modules/crm/types";
import type { Person, Role } from "../types";

/**
 * Pedaços compartilhados pela tabela e pelos cards de Pessoas. Viviam dentro da
 * página; saíram quando a tabela virou arquivo próprio, pra as duas visões
 * continuarem desenhando a mesma pessoa do mesmo jeito.
 */

/** Copia um valor pro clipboard e avisa. */
export async function copyValue(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copiado`);
  } catch {
    toast.error(`Não consegui copiar ${label.toLowerCase()}`);
  }
}

/** Avatar (foto do contato). Clicar abre o card — é o alvo da linha. */
export function PersonAvatar({
  person: p,
  size = "sm",
  onClick,
}: {
  person: Person;
  size?: "sm" | "lg";
  onClick?: () => void;
}) {
  const photoUrl = useImageUrl(p.contact?.photo_path ?? null);
  const initials = p.name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const dim = size === "lg" ? "h-14 w-14 text-lg" : "h-9 w-9 text-xs";
  const inner = photoUrl ? (
    <img src={photoUrl} alt={p.name} className="h-full w-full object-cover object-top" />
  ) : (
    <div className="flex h-full w-full items-center justify-center font-semibold text-muted-foreground">
      {initials || (p.contact ? <User className="h-1/2 w-1/2" /> : <Store className="h-1/2 w-1/2" />)}
    </div>
  );
  const cls = cn("relative shrink-0 overflow-hidden rounded-full bg-muted", dim);
  if (!onClick) return <div className={cls}>{inner}</div>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      title={`Abrir o card de ${p.name}`}
      aria-label={`Abrir o card de ${p.name}`}
      className={cn(cls, "transition hover:ring-2 hover:ring-primary/60")}
    >
      {inner}
    </button>
  );
}

/** Badges dos papéis — todos com ícone próprio. */
export function RoleBadges({ roles, iconOnly = false }: { roles: Role[]; iconOnly?: boolean }) {
  if (roles.length === 0) return <span className="text-xs text-muted-foreground">Pessoa</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {roles.map((r) => {
        const Icon = RELATIONSHIP_ICON[r];
        return (
          <Badge
            key={r}
            variant="outline"
            className={cn("gap-1", iconOnly && "px-1.5")}
            title={iconOnly ? r : undefined}
          >
            <Icon className="h-3 w-3" />
            {!iconOnly && r}
          </Badge>
        );
      })}
    </div>
  );
}

const PRIORITY_CLASS: Record<ContactPriority, string> = {
  Alta: "bg-bad/15 text-bad",
  "Média": "bg-warn/15 text-warn",
  Baixa: "bg-muted text-muted-foreground",
};

/** Selo compacto de prioridade da pessoa (some quando não definida). */
export function PriorityBadge({ priority }: { priority: ContactPriority | null }) {
  if (!priority) return null;
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium",
        PRIORITY_CLASS[priority]
      )}
      title={`Prioridade ${priority}`}
    >
      {priority}
    </span>
  );
}

/**
 * Contato da pessoa, clicável: um clique copia. Antes era texto morto — pra
 * pegar o telefone de alguém era preciso abrir o card, selecionar e copiar à
 * mão, três passos pra um dado que existe pra ser colado em outro lugar.
 */
export function CopyableContact({ person: p }: { person: Person }) {
  const items: { label: string; value: string; shown: string }[] = [];
  if (p.email) items.push({ label: "Email", value: p.email, shown: p.email });
  if (p.phone)
    items.push({ label: "Telefone", value: p.phone, shown: formatPhoneBR(p.phone) || p.phone });
  if (p.instagram)
    items.push({
      label: "Instagram",
      value: p.instagram,
      shown: p.instagram.startsWith("@") ? p.instagram : `@${p.instagram}`,
    });
  if (items.length === 0)
    return <span className="text-xs text-muted-foreground/40">{EMPTY_VALUE}</span>;
  const first = items[0];
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void copyValue(first.value, first.label);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      title={`Clique pra copiar · ${items.map((i) => `${i.label}: ${i.shown}`).join(" · ")}`}
      className="flex w-full min-w-0 items-center gap-1 truncate text-left text-muted-foreground transition hover:text-foreground"
    >
      <span className="truncate">{first.shown}</span>
      {items.length > 1 && (
        <span className="shrink-0 text-[10px] text-muted-foreground/60">+{items.length - 1}</span>
      )}
    </button>
  );
}

/** Data do último contato + "há N dias", com alerta pra contato muito antigo. */
export function LastContact({ person: p }: { person: Person }) {
  if (!p.lastInteraction) {
    return <span className="text-xs text-muted-foreground/40">{EMPTY_VALUE}</span>;
  }
  // 90 dias é o corte que o próprio app já usa pra "parceria parada"
  // (autoPausePartnerships usa 60 pra GIG); aqui serve só pra chamar atenção.
  const days = daysSinceISO(p.lastInteraction);
  return (
    <span
      className={cn("text-xs", days >= 90 ? "text-warn" : "text-muted-foreground")}
      title={`Último contato em ${formatDate(p.lastInteraction, "dd/MM/yyyy")}`}
    >
      {formatDate(p.lastInteraction, "dd/MM/yy")}
      {Number.isFinite(days) && <span className="ml-1 opacity-70">· {days}d</span>}
    </span>
  );
}
