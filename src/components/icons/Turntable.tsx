import * as React from "react";

/**
 * Toca-discos: prato + eixo + braço com a agulha pousada no disco.
 *
 * Por que um ícone próprio: a lucide não tem toca-discos. `CalendarRange`, que
 * era o ícone das GIGs, dizia "agenda" e não "tocar" — e agenda já é o item
 * Calendário, logo acima no menu. `Disc`/`Disc3` seriam um CD sem braço.
 *
 * Desenhado no contrato da lucide (24×24, traço 2, pontas redondas) pra ficar
 * igual aos vizinhos: o `strokeWidth` vem de fora quando preciso, e `className`
 * controla o tamanho como em qualquer ícone do menu.
 */
export const Turntable = React.forwardRef<
  SVGSVGElement,
  React.SVGProps<SVGSVGElement>
>(({ className, strokeWidth = 2, ...props }, ref) => (
  <svg
    ref={ref}
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
    {...props}
  >
    {/* prato */}
    <circle cx="10" cy="14" r="6" />
    {/* eixo */}
    <circle cx="10" cy="14" r="1.2" />
    {/* braço: pivô no canto e a agulha pousada no disco. Medidas escolhidas
        olhando o ícone renderizado a 16px e 18px (o tamanho real no menu):
        braço curto virava "alvo com rabinho", e o cotovelo de um braço em dois
        segmentos virava borrão nesse tamanho. */}
    <circle cx="20.2" cy="4.3" r="1.1" />
    <path d="M19.4 5.1 11.5 12.6" />
  </svg>
));
Turntable.displayName = "Turntable";
