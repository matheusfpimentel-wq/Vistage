import * as React from "react";
import { cn } from "@/lib/utils";
import { useCardShape } from "@/lib/cardShape";
import { PointedPanel } from "./pointed-panel";

/**
 * O card do app. O FORMATO é global (`vistage.profile.cardShape`): no padrão é
 * o painel de vidro de cantos arredondados; em "ponta", o mesmo conteúdo sai
 * num contorno de linhas curvas com o vértice à vista.
 *
 * A troca mora aqui, e não em quem usa, pra valer nos ~40 cards que já existem
 * sem reescrever nenhum — era a única forma de "testar no dashboard" sem
 * duplicar componente.
 */
export const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => {
  const shape = useCardShape();
  if (shape === "ponta") {
    return <PointedPanel ref={ref} className={className} {...props} />;
  }
  return (
    <div
      ref={ref}
      className={cn(
        "glass-panel text-card-foreground",
        className
      )}
      {...props}
    />
  );
});
Card.displayName = "Card";

export const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
));
CardHeader.displayName = "CardHeader";

export const CardTitle = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "text-2xl font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
));
CardTitle.displayName = "CardTitle";

export const CardDescription = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

export const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
));
CardContent.displayName = "CardContent";

