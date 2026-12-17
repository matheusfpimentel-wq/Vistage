import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

/**
 * Painel de PONTA: retângulo cujas LINHAS curvam de leve, mas cujos cantos
 * continuam sendo cantos — o vértice fica à vista.
 *
 * É o formato que o Matheus pediu pra testar no Dashboard: "tipo um squircle,
 * mas com pontas; na maioria dos squircles não fica aparente a ponta". Num
 * squircle (e no `rounded-lg` de sempre) a curva é tangente às duas arestas e
 * engole o vértice; aqui as arestas é que arqueiam, e elas se encontram num
 * ângulo.
 *
 * Por que medir em pixels (ResizeObserver) em vez de porcentagem: o arco tem
 * que ter a MESMA profundidade nos quatro lados. Em `%` — ou num SVG com
 * `preserveAspectRatio="none"` — um card largo e baixo ganharia uma barriga
 * enorme em cima e quase nada nas laterais.
 */

/**
 * Profundidade do arco, em px, amarrada ao LADO MENOR do card.
 *
 * Fixa em 9px ficava errada nas duas pontas: num card largo e baixo as linhas
 * de cima e de baixo ganhavam barriga de almofada, e num card alto a mesma
 * curva sumia. Proporcional ao menor lado, a curvatura parece a mesma em
 * qualquer formato; os limites impedem o card miúdo de virar losango e o
 * gigante de virar barril.
 */
function bowFor(w: number, h: number): number {
  return Math.min(Math.max(Math.min(w, h) * 0.06, 4), 14);
}

function cushionPath(w: number, h: number, bow: number): string {
  // Cantos recuados em `bow` pra barriga caber dentro da caixa; cada lado é um
  // quadrático cujo controle encosta na borda do elemento.
  const b = Math.min(bow, w / 2 - 1, h / 2 - 1);
  if (!(w > 0 && h > 0) || b <= 0) return "";
  return [
    `M ${b} ${b}`,
    `Q ${w / 2} 0 ${w - b} ${b}`,
    `Q ${w} ${h / 2} ${w - b} ${h - b}`,
    `Q ${w / 2} ${h} ${b} ${h - b}`,
    `Q 0 ${h / 2} ${b} ${b}`,
    "Z",
  ].join(" ");
}

export const PointedPanel = forwardRef<
  HTMLDivElement,
  { className?: string; children?: ReactNode } & React.HTMLAttributes<HTMLDivElement>
>(function PointedPanel({ className, children, ...rest }, forwardedRef) {
  const ref = useRef<HTMLDivElement>(null);
  // O ref de fora precisa chegar ao mesmo nó que o ResizeObserver observa: o
  // `Card` do app repassa ref (Radix usa isso pra âncora de popover).
  useImperativeHandle(forwardedRef, () => ref.current as HTMLDivElement);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      // Só re-renderiza em mudança de verdade: o observer dispara em frações de
      // pixel durante animações e isso viraria um laço de render.
      setSize((prev) =>
        Math.abs(prev.w - r.width) < 0.5 && Math.abs(prev.h - r.height) < 0.5
          ? prev
          : { w: Math.round(r.width), h: Math.round(r.height) }
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const d = cushionPath(size.w, size.h, bowFor(size.w, size.h));

  return (
    <div
      ref={ref}
      className={cn("relative text-card-foreground", className)}
      // Recorta o conteúdo no mesmo contorno; sem medida ainda, não recorta
      // nada (o card aparece quadrado por um frame em vez de sumir).
      style={d ? { clipPath: `path('${d}')` } : undefined}
      {...rest}
    >
      {d && (
        <svg
          className="pointer-events-none absolute inset-0"
          width={size.w}
          height={size.h}
          aria-hidden
        >
          <path
            d={d}
            fill="hsl(var(--card))"
            stroke="hsl(var(--border))"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      <div className="relative h-full">{children}</div>
    </div>
  );
});
