import { useEffect, useRef, useState } from "react";
import { ExternalLink, Palette, Pencil, Plus, Spline, Trash2, Type } from "lucide-react";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
import {
  MAP_EDGE_KINDS,
  MAP_EDGE_KIND_LABEL,
  MAP_NODE_KIND_LABEL,
  nodeTitle,
  type MapEdge,
  type MapEdgeKind,
  type MapNode,
} from "../mapsApi";

// Canvas do mapa montado à mão. Mesmo motor do mapa das notas (SVG + pointer
// events, sem lib de grafo), mas aqui os cards são postos pela pessoa: entidade,
// nota ou texto livre, cada um com cor, e os conectores têm tipo e rótulo.
//
// Nada de "modo edição" aqui: o mapa só existe pra ser mexido, então arrastar é
// sempre o comportamento. Quem decide o que acontece é o botão direito.

const NODE_W = 160;
const NODE_H = 52;

export const MAP_COLORS = [
  "#ef4444", "#f59e0b", "#eab308", "#22c55e", "#14b8a6",
  "#3b82f6", "#8b5cf6", "#ec4899", "#64748b",
];

type Pos = { x: number; y: number };

const HW = NODE_W / 2;
const HH = NODE_H / 2;

/**
 * Onde a reta que sai do centro do card cruza a BORDA dele, mais uma folga.
 * Cortar por um raio fixo (o que o mapa das notas faz) deixa a ponta da seta
 * DENTRO do card em pares horizontais — e como os cards são desenhados depois
 * das linhas, a seta simplesmente some. Aqui o corte acompanha o retângulo.
 */
function borderPoint(cx: number, cy: number, ang: number, gap = 5): Pos {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const tx = Math.abs(c) < 1e-6 ? Infinity : HW / Math.abs(c);
  const ty = Math.abs(s) < 1e-6 ? Infinity : HH / Math.abs(s);
  const t = Math.min(tx, ty) + gap;
  return { x: cx + c * t, y: cy + s * t };
}

function edgeStroke(kind: MapEdgeKind, color: string | null): string {
  if (color) return color;
  return kind === "bloqueio" ? "hsl(var(--destructive))" : "hsl(var(--primary))";
}

export function KnowledgeMapCanvas({
  nodes,
  edges,
  onMove,
  onAddNode,
  onEditNode,
  onColorNode,
  onRemoveNode,
  onOpenEntity,
  onCreateEdge,
  onEditEdge,
  onColorEdge,
  onSetEdgeKind,
  onRemoveEdge,
}: {
  nodes: MapNode[];
  edges: MapEdge[];
  onMove: (id: number, x: number, y: number) => void;
  onAddNode: (at: Pos) => void;
  onEditNode: (node: MapNode) => void;
  onColorNode: (id: number, color: string | null) => void;
  onRemoveNode: (node: MapNode) => void;
  onOpenEntity: (node: MapNode) => void;
  onCreateEdge: (source: number, target: number) => void;
  onEditEdge: (edge: MapEdge) => void;
  onColorEdge: (id: number, color: string | null) => void;
  onSetEdgeKind: (id: number, kind: MapEdgeKind) => void;
  onRemoveEdge: (id: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [positions, setPositions] = useState<Record<number, Pos>>({});
  const dragRef = useRef<null | { id: number; dx: number; dy: number; moved: boolean }>(null);
  const linkRef = useRef<null | { source: number }>(null);
  const [linkCursor, setLinkCursor] = useState<Pos | null>(null);
  const menu = useContextMenu();

  // Posição vem do banco; cards novos (x/y 0) caem numa grade determinística.
  // Mantém o que já foi arrastado nesta sessão pra não "pular" a cada recarga.
  useEffect(() => {
    setPositions((prev) => {
      const next: Record<number, Pos> = {};
      const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
      nodes.forEach((n, i) => {
        if (prev[n.id]) next[n.id] = prev[n.id];
        else if (n.x || n.y) next[n.id] = { x: n.x, y: n.y };
        else next[n.id] = { x: 40 + (i % cols) * 210, y: 40 + Math.floor(i / cols) * 130 };
      });
      return next;
    });
  }, [nodes]);

  function toSvg(e: { clientX: number; clientY: number }): Pos {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function nodeAt(x: number, y: number): number | null {
    for (const n of nodes) {
      const p = positions[n.id];
      if (!p) continue;
      if (x >= p.x && x <= p.x + NODE_W && y >= p.y && y <= p.y + NODE_H) return n.id;
    }
    return null;
  }

  function onNodeDown(e: React.PointerEvent, id: number) {
    if (e.button !== 0) return; // botão direito é menu, não arrasto
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = toSvg(e);
    const pos = positions[id] ?? { x: 0, y: 0 };
    dragRef.current = { id, dx: p.x - pos.x, dy: p.y - pos.y, moved: false };
  }

  function onHandleDown(e: React.PointerEvent, id: number) {
    if (e.button !== 0) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    linkRef.current = { source: id };
    setLinkCursor(toSvg(e));
  }

  function onPointerMove(e: React.PointerEvent) {
    if (dragRef.current) {
      const p = toSvg(e);
      const { id, dx, dy } = dragRef.current;
      dragRef.current.moved = true;
      setPositions((prev) => ({ ...prev, [id]: { x: p.x - dx, y: p.y - dy } }));
    } else if (linkRef.current) {
      setLinkCursor(toSvg(e));
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    if (dragRef.current) {
      const { id, dx, dy, moved } = dragRef.current;
      dragRef.current = null;
      if (moved) {
        const p = toSvg(e);
        onMove(id, Math.round(p.x - dx), Math.round(p.y - dy));
      }
    } else if (linkRef.current) {
      const { source } = linkRef.current;
      linkRef.current = null;
      setLinkCursor(null);
      const p = toSvg(e);
      const target = nodeAt(p.x, p.y);
      if (target != null && target !== source) onCreateEdge(source, target);
    }
  }

  function colorRow(apply: (c: string | null) => void): ContextMenuEntry {
    return {
      kind: "node",
      render: (close) => (
        <div className="flex flex-wrap items-center gap-1 px-2 py-1.5">
          {MAP_COLORS.map((c) => (
            <button
              key={c}
              onClick={() => {
                apply(c);
                close();
              }}
              className="h-5 w-5 rounded-full border border-border/50 transition-transform hover:scale-110"
              style={{ background: c }}
              title={c}
            />
          ))}
          <button
            onClick={() => {
              apply(null);
              close();
            }}
            className="h-5 rounded-full border px-1.5 text-[10px] text-muted-foreground"
          >
            sem cor
          </button>
        </div>
      ),
    };
  }

  function openNodeMenu(e: React.MouseEvent, node: MapNode) {
    e.stopPropagation();
    const entries: ContextMenuEntry[] = [
      { label: "Editar card", icon: Pencil, onSelect: () => onEditNode(node) },
      { kind: "submenu", label: "Cor", icon: Palette, entries: [colorRow((c) => onColorNode(node.id, c))] },
    ];
    if (node.entity_id != null && node.kind !== "texto") {
      entries.unshift({
        label: `Abrir ${MAP_NODE_KIND_LABEL[node.kind].toLowerCase()}`,
        icon: ExternalLink,
        onSelect: () => onOpenEntity(node),
      });
    }
    entries.push({ kind: "separator" });
    entries.push({ label: "Remover do mapa", icon: Trash2, destructive: true, onSelect: () => onRemoveNode(node) });
    menu.open(e, entries);
  }

  function openEdgeMenu(e: React.MouseEvent, edge: MapEdge) {
    e.stopPropagation();
    menu.open(e, [
      { label: "Rótulo do conector", icon: Type, onSelect: () => onEditEdge(edge) },
      {
        kind: "submenu",
        label: "Tipo",
        icon: Spline,
        hint: MAP_EDGE_KIND_LABEL[edge.kind],
        entries: MAP_EDGE_KINDS.map((k) => ({
          label: MAP_EDGE_KIND_LABEL[k],
          checked: edge.kind === k,
          onSelect: () => onSetEdgeKind(edge.id, k),
        })),
      },
      { kind: "submenu", label: "Cor", icon: Palette, entries: [colorRow((c) => onColorEdge(edge.id, c))] },
      { kind: "separator" },
      { label: "Remover conector", icon: Trash2, destructive: true, onSelect: () => onRemoveEdge(edge.id) },
    ]);
  }

  function openBoardMenu(e: React.MouseEvent) {
    if (e.defaultPrevented) return;
    const at = toSvg(e);
    menu.open(e, [{ label: "Adicionar card aqui", icon: Plus, onSelect: () => onAddNode(at) }]);
  }

  const width = Math.max(560, ...Object.values(positions).map((p) => p.x + NODE_W)) + 80;
  const height = Math.max(360, ...Object.values(positions).map((p) => p.y + NODE_H)) + 80;

  return (
    <div className="overflow-auto rounded-md border bg-muted/20" style={{ maxHeight: "72vh" }}>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        className="touch-none select-none"
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onContextMenu={openBoardMenu}
      >
        <defs>
          <marker id="km-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="hsl(var(--primary))" />
          </marker>
          <marker id="km-arrow-block" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="hsl(var(--destructive))" />
          </marker>
        </defs>

        {nodes.length === 0 && (
          <text x={24} y={34} fontSize={12.5} fill="hsl(var(--muted-foreground))">
            Botão direito no vão pra pôr o primeiro card.
          </text>
        )}

        {/* Conectores */}
        {edges.map((edge) => {
          const sp = positions[edge.source_node_id];
          const tp = positions[edge.target_node_id];
          if (!sp || !tp) return null;
          const sx = sp.x + NODE_W / 2;
          const sy = sp.y + NODE_H / 2;
          const tx = tp.x + NODE_W / 2;
          const ty = tp.y + NODE_H / 2;
          const ang = Math.atan2(ty - sy, tx - sx);
          const b = borderPoint(sx, sy, ang);
          const t2 = borderPoint(tx, ty, ang + Math.PI);
          const bx = b.x;
          const by = b.y;
          const ex = t2.x;
          const ey = t2.y;
          const mx = (bx + ex) / 2;
          const my = (by + ey) / 2;
          // Rótulo só cabe quando sobra linha: entre cards colados, a pastilha
          // taparia o conector inteiro e o tipo do traço ficaria invisível.
          const span = Math.hypot(ex - bx, ey - by);
          const showLabel = Boolean(edge.label) && span > 64;
          const stroke = edgeStroke(edge.kind, edge.color);
          const head = edge.kind === "bloqueio" ? "km-arrow-block" : "km-arrow";
          return (
            <g key={edge.id} className="cursor-context-menu" onContextMenu={(ev) => openEdgeMenu(ev, edge)}>
              {/* Faixa invisível e larga: acertar uma linha de 2px com o mouse é
                  sofrimento, então o alvo do clique é bem maior que o traço. */}
              <line x1={bx} y1={by} x2={ex} y2={ey} stroke="transparent" strokeWidth={14} />
              <line
                x1={bx}
                y1={by}
                x2={ex}
                y2={ey}
                stroke={stroke}
                strokeOpacity={0.9}
                strokeWidth={edge.kind === "bloqueio" ? 2.5 : 2}
                strokeDasharray={edge.kind === "tracejada" || edge.kind === "bloqueio" ? "5 4" : undefined}
                markerEnd={edge.kind === "linha" ? undefined : `url(#${head})`}
                markerStart={edge.kind === "dupla" ? `url(#${head})` : undefined}
              />
              {showLabel && edge.label && (
                <>
                  <rect
                    x={mx - Math.min(60, edge.label.length * 3.6 + 8)}
                    y={my - 9}
                    width={Math.min(120, edge.label.length * 7.2 + 16)}
                    height={18}
                    rx={6}
                    fill="hsl(var(--background))"
                    stroke={stroke}
                    strokeOpacity={0.5}
                  />
                  <text x={mx} y={my} textAnchor="middle" dominantBaseline="central" fontSize={11} fill="hsl(var(--foreground))">
                    {edge.label.length > 16 ? `${edge.label.slice(0, 15)}…` : edge.label}
                  </text>
                </>
              )}
            </g>
          );
        })}

        {/* Linha temporária enquanto se puxa um conector */}
        {linkRef.current && linkCursor && positions[linkRef.current.source] && (
          <line
            x1={positions[linkRef.current.source].x + NODE_W / 2}
            y1={positions[linkRef.current.source].y + NODE_H / 2}
            x2={linkCursor.x}
            y2={linkCursor.y}
            stroke="hsl(var(--primary))"
            strokeWidth={2}
            strokeDasharray="5 4"
          />
        )}

        {/* Cards */}
        {nodes.map((n) => {
          const p = positions[n.id];
          if (!p) return null;
          const title = nodeTitle(n);
          const short = title.length > 20 ? `${title.slice(0, 19)}…` : title;
          const openable = n.entity_id != null && n.kind !== "texto";
          return (
            <g
              key={n.id}
              transform={`translate(${p.x},${p.y})`}
              onContextMenu={(e) => openNodeMenu(e, n)}
              onDoubleClick={() => (openable ? onOpenEntity(n) : onEditNode(n))}
            >
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={10}
                fill={n.color ? n.color : "hsl(var(--card))"}
                fillOpacity={n.color ? 0.18 : 1}
                stroke={n.color ? n.color : "hsl(var(--border))"}
                strokeWidth={1.5}
                className="cursor-grab"
                onPointerDown={(e) => onNodeDown(e, n.id)}
              />
              <text x={12} y={18} fontSize={9.5} fill="hsl(var(--muted-foreground))" pointerEvents="none">
                {MAP_NODE_KIND_LABEL[n.kind].toUpperCase()}
              </text>
              <text x={12} y={36} fontSize={12.5} fill="hsl(var(--foreground))" pointerEvents="none">
                {short}
              </text>
              {/* Alça: puxe até outro card pra ligar */}
              <circle
                cx={NODE_W}
                cy={NODE_H / 2}
                r={6}
                fill="hsl(var(--primary))"
                stroke="hsl(var(--background))"
                strokeWidth={1.5}
                className="cursor-crosshair"
                onPointerDown={(e) => onHandleDown(e, n.id)}
              >
                <title>Puxe pra ligar a outro card</title>
              </circle>
            </g>
          );
        })}
      </svg>
      {menu.element}
    </div>
  );
}
