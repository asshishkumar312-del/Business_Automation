'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';
import { NODE_CATALOG, type FlowNodeType } from '@flowpilot/shared';
import { Bot, Database, GitBranch, Globe, Zap } from 'lucide-react';

export interface FlowPilotNodeData extends Record<string, unknown> {
  label: string;
  nodeType: FlowNodeType;
  config: Record<string, unknown>;
  runStatus?: 'idle' | 'running' | 'completed' | 'skipped' | 'failed' | 'waiting_approval';
}

function CategoryGlyph({ category }: { category: string }) {
  const cls = 'h-4 w-4';
  switch (category) {
    case 'Trigger':
      return <Zap className={`${cls} text-emerald-600`} />;
    case 'Agentic AI':
      return <Bot className={`${cls} text-blue-600`} />;
    case 'RAG & Memory':
      return <Database className={`${cls} text-cyan-700`} />;
    case 'Control Flow':
      return <GitBranch className={`${cls} text-amber-600`} />;
    default:
      return <Globe className={`${cls} text-zinc-700`} />;
  }
}

const ICON_BG: Record<string, string> = {
  Trigger: 'bg-emerald-50 border-emerald-200/80',
  'Agentic AI': 'bg-blue-50 border-blue-200/80',
  'RAG & Memory': 'bg-cyan-50 border-cyan-200/80',
  'Control Flow': 'bg-amber-50 border-amber-200/80',
  Action: 'bg-zinc-100 border-zinc-200/80',
};

const STATUS_BADGE: Record<string, { dot: string; text: string; label: string }> = {
  idle: { dot: 'bg-zinc-300', text: 'text-zinc-400', label: '' },
  running: { dot: 'bg-blue-500 animate-pulse', text: 'text-blue-600', label: 'Running' },
  completed: { dot: 'bg-emerald-500', text: 'text-emerald-700', label: 'Done' },
  skipped: { dot: 'bg-zinc-400', text: 'text-zinc-500', label: 'Skipped' },
  failed: { dot: 'bg-rose-500', text: 'text-rose-600', label: 'Failed' },
  waiting_approval: { dot: 'bg-amber-500 animate-pulse', text: 'text-amber-700', label: 'Approval' },
};

export function FlowPilotNode({ data, selected }: NodeProps) {
  const nodeData = data as FlowPilotNodeData;
  const meta = NODE_CATALOG.find((n) => n.type === nodeData.nodeType);
  const category = meta?.category ?? 'Action';
  const status = nodeData.runStatus ?? 'idle';
  const badge = STATUS_BADGE[status] ?? STATUS_BADGE.idle;
  const isCondition = nodeData.nodeType === 'logic.condition';
  const isTrigger = nodeData.nodeType.startsWith('trigger.');

  return (
    <div
      className={`w-[248px] rounded-xl border bg-white px-3.5 py-3 shadow-[0_2px_10px_rgba(15,23,42,0.06)] transition-all ${
        selected
          ? 'border-blue-600 ring-2 ring-blue-500/15'
          : status === 'failed'
            ? 'border-rose-400'
            : status === 'completed'
              ? 'border-emerald-400'
              : 'border-zinc-200 hover:border-zinc-300'
      } ${status === 'skipped' ? 'opacity-55' : ''}`}
    >
      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-2.5 !w-2.5 !border-2 !border-zinc-400 !bg-white hover:!border-blue-600 hover:!bg-blue-600"
        />
      )}

      <div className="flex items-center gap-3">
        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
            ICON_BG[category] ?? ICON_BG.Action
          }`}
        >
          <CategoryGlyph category={category} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold tracking-tight text-zinc-900">
            {nodeData.label}
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] text-zinc-500">
              {nodeData.nodeType}
            </span>
            {badge.label && (
              <span className={`inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold ${badge.text}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                {badge.label}
              </span>
            )}
          </div>
        </div>
      </div>

      {isCondition ? (
        <>
          <Handle
            id="true"
            type="source"
            position={Position.Right}
            style={{ top: '34%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-emerald-500 !bg-white"
          />
          <Handle
            id="false"
            type="source"
            position={Position.Right}
            style={{ top: '72%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-rose-500 !bg-white"
          />
          <div className="mt-2 flex justify-end gap-2 border-t border-zinc-100 pt-1.5 font-mono text-[10px] text-zinc-400">
            <span className="font-medium text-emerald-600">true</span>
            <span>·</span>
            <span className="font-medium text-rose-600">false</span>
          </div>
        </>
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-2.5 !w-2.5 !border-2 !border-zinc-400 !bg-white hover:!border-blue-600 hover:!bg-blue-600"
        />
      )}
    </div>
  );
}
