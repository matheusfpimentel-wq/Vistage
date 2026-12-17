import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Marca do Vistage: o anel tracejado (o "palco") com uma WAVEFORM dentro.
 *
 * Antes o miolo era o V de duas pontas, o mesmo desenho do ícone do app — e um
 * V solto, fora do contexto do ícone, lia mais como letra do que como marca. A
 * waveform diz "áudio" sem precisar de legenda.
 *
 * É SVG inline, não o arquivo do ícone: o ícone do app é um PNG/ICO com fundo
 * próprio, que num menu de 32px viraria um borrão com moldura. Aqui o traço
 * segue os tokens de cor do tema (`--primary` → `--primary-glow`), então a marca
 * acompanha o tema claro/escuro em vez de carregar as cores cozidas do ícone.
 *
 * Barras simétricas de propósito: a marca antiga era simétrica (o V), e uma
 * waveform "de verdade", assimétrica, lida como um gráfico qualquer.
 */
export function BrandMark({ className }: { className?: string }) {
  // Um id por instância: dois gradientes com o mesmo id no documento fazem o
  // segundo herdar o primeiro (acontece com a marca repetida em menu + diálogo).
  const gid = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 100 100"
      className={cn("h-8 w-8 shrink-0", className)}
      fill="none"
      role="img"
      aria-label="Vistage"
    >
      <defs>
        {/* `userSpaceOnUse` NÃO é detalhe: no padrão (objectBoundingBox) cada
            barra é uma linha VERTICAL, de caixa com largura zero — o gradiente
            degenera e o traço simplesmente não pinta. Em coordenadas do viewBox
            ele atravessa da primeira barra à última, que é o efeito desejado. */}
        <linearGradient
          id={`bm-${gid}`}
          gradientUnits="userSpaceOnUse"
          x1="28"
          y1="0"
          x2="72"
          y2="0"
        >
          <stop offset="0%" stopColor="hsl(var(--primary))" />
          <stop offset="100%" stopColor="hsl(var(--primary-glow))" />
        </linearGradient>
      </defs>
      <circle
        cx="50"
        cy="50"
        r="44"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeDasharray="5.5 4.5"
        className="text-muted-foreground/40"
      />
      {/* Alturas crescendo até o centro; a maior cabe dentro do anel com folga
          (no x mais externo o anel só permite meia-altura de ~33). */}
      <g stroke={`url(#bm-${gid})`} strokeWidth="5" strokeLinecap="round">
        <path d="M28 41 L28 59" />
        <path d="M39 32 L39 68" />
        <path d="M50 24 L50 76" />
        <path d="M61 32 L61 68" />
        <path d="M72 41 L72 59" />
      </g>
    </svg>
  );
}
