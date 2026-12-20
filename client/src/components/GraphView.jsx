import { useMemo } from 'react';
import { ReactFlow, Background, Controls, MiniMap, MarkerType, Handle, Position } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import '@xyflow/react/dist/style.css';

const PALETTE = ['#7c5cff', '#4f8cff', '#34c77b', '#f0b24a', '#f2667a', '#2bc4c4', '#c792ea', '#ff9e64', '#9ece6a', '#7dcfff'];
export const groupColor = (g, groups) => PALETTE[Math.max(0, groups.indexOf(g)) % PALETTE.length];

function Box({ data }) {
  return (
    <div
      className="rounded-lg border px-3 py-2 text-left min-w-[150px] max-w-[220px] shadow-lg cursor-pointer transition hover:brightness-125"
      style={{ background: '#161a23', borderColor: data.color, boxShadow: data.selected ? `0 0 0 2px ${data.color}` : undefined }}
      title={data.title}
    >
      <Handle type="target" position={Position.Left} style={{ background: data.color, width: 6, height: 6, border: 0 }} />
      <div className="font-mono text-[12px] font-semibold text-fg truncate">{data.label}</div>
      {data.sub && <div className="text-[10.5px] text-fg-3 truncate">{data.sub}</div>}
      <Handle type="source" position={Position.Right} style={{ background: data.color, width: 6, height: 6, border: 0 }} />
    </div>
  );
}
const nodeTypes = { box: Box };

export default function GraphView({ nodes, edges, onNodeClick, direction = 'LR', height = 520, selectedId }) {
  const { rfNodes, rfEdges } = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: direction, nodesep: 26, ranksep: 70, marginx: 20, marginy: 20 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of nodes) g.setNode(n.id, { width: 200, height: 52 });
    for (const e of edges) if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target);
    dagre.layout(g);
    return {
      rfNodes: nodes.map((n) => {
        const p = g.node(n.id) || { x: 0, y: 0 };
        return { id: n.id, type: 'box', position: { x: p.x - 100, y: p.y - 26 }, data: { ...n, selected: n.id === selectedId } };
      }),
      rfEdges: edges
        .filter((e) => g.hasNode(e.source) && g.hasNode(e.target))
        .map((e, i) => ({
          id: `e${i}`,
          source: e.source,
          target: e.target,
          label: e.label,
          animated: e.animated,
          style: { stroke: e.color || '#4a5368', strokeWidth: Math.min(1 + (e.weight || 1) * 0.35, 4) },
          labelStyle: { fill: '#a7afc0', fontSize: 10 },
          labelBgStyle: { fill: '#12151c' },
          markerEnd: { type: MarkerType.ArrowClosed, color: e.color || '#4a5368', width: 14, height: 14 },
        })),
    };
  }, [nodes, edges, direction, selectedId]);

  return (
    <div style={{ height }} className="rounded-xl border border-line bg-ink-2 overflow-hidden">
      <ReactFlow nodes={rfNodes} edges={rfEdges} nodeTypes={nodeTypes} fitView minZoom={0.1} maxZoom={2} onNodeClick={(_, n) => onNodeClick?.(n.data)} nodesConnectable={false} proOptions={{ hideAttribution: true }}>
        <Background color="#262c3a" gap={22} />
        <Controls showInteractive={false} />
        {nodes.length > 25 && <MiniMap pannable zoomable nodeColor={(n) => n.data.color} maskColor="rgba(13,15,20,0.7)" />}
      </ReactFlow>
    </div>
  );
}
