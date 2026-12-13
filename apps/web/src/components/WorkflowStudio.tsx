'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import '@xyflow/react/dist/style.css';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from '@xyflow/react';
import {
  FLAGSHIP_TEMPLATES,
  NODE_CATALOG,
  isDefaultTemplate,
  validateWorkflowDag,
  type FlowNodeType,
  type NodeCategory,
  type WorkflowDefinition,
  type WorkflowGraph,
} from '@flowpilot/shared';
import {
  Check,
  ChevronDown,
  Play,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { EvalsPanel } from './EvalsPanel';
import { FlowPilotNode, type FlowPilotNodeData } from './FlowPilotNode';
import { GuidePanel } from './GuidePanel';
import { KnowledgePanel } from './KnowledgePanel';
import { RunsPanel } from './RunsPanel';

interface StepResult {
  nodeId: string;
  label: string;
  status: 'completed' | 'skipped' | 'failed' | 'waiting_approval';
  durationMs: number;
  output?: unknown;
  error?: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const CATEGORIES: NodeCategory[] = ['Trigger', 'Agentic AI', 'RAG & Memory', 'Control Flow', 'Action'];

function toCanvasNodes(wf: WorkflowDefinition): Node<FlowPilotNodeData>[] {
  return wf.graph.nodes.map((n) => ({
    id: n.id,
    type: 'flowpilot',
    position: n.position,
    data: {
      label: n.data.label,
      nodeType: n.type,
      config: n.data.config,
      runStatus: 'idle',
    },
  }));
}

function toCanvasEdges(wf: WorkflowDefinition): Edge[] {
  return wf.graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle,
    targetHandle: e.targetHandle,
    style: { stroke: '#a1a1aa', strokeWidth: 1.75 },
  }));
}

function extractReadableOutput(output: unknown): string | null {
  if (!output || typeof output !== 'object') return null;
  const obj = output as Record<string, unknown>;
  if (typeof obj.finalAnswer === 'string') return obj.finalAnswer;
  if (typeof obj.message === 'string') return obj.message;
  if (typeof obj.summary === 'string') return obj.summary;
  if (typeof obj.contextText === 'string') return obj.contextText;
  return null;
}

export function WorkflowStudio() {
  const [activeTab, setActiveTab] = useState<'guide' | 'canvas' | 'knowledge' | 'runs' | 'evals'>('canvas');
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>(FLAGSHIP_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState(FLAGSHIP_TEMPLATES[0].id);
  const [workflowName, setWorkflowName] = useState(FLAGSHIP_TEMPLATES[0].name);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FlowPilotNodeData>>(
    toCanvasNodes(FLAGSHIP_TEMPLATES[0])
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    toCanvasEdges(FLAGSHIP_TEMPLATES[0])
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    FLAGSHIP_TEMPLATES[0].graph.nodes[0]?.id ?? null
  );
  const [editLabel, setEditLabel] = useState('');
  const [editConfig, setEditConfig] = useState<Record<string, unknown>>({});
  const [rawJsonMode, setRawJsonMode] = useState(false);
  const [rawJsonText, setRawJsonText] = useState('{}');
  const [isRunning, setIsRunning] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [steps, setSteps] = useState<StepResult[]>([]);

  const nodeTypes = useMemo(() => ({ flowpilot: FlowPilotNode }), []);

  useEffect(() => {
    fetch(`${API_BASE}/health`)
      .then((r) => setApiOnline(r.ok))
      .catch(() => setApiOnline(false));

    fetch(`${API_BASE}/api/workflows`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.workflows) && data.workflows.length > 0) {
          setWorkflows(data.workflows);
        }
      })
      .catch(() => undefined);
  }, []);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  useEffect(() => {
    if (selectedNode) {
      setEditLabel(selectedNode.data.label);
      setEditConfig(selectedNode.data.config ?? {});
      setRawJsonText(JSON.stringify(selectedNode.data.config ?? {}, null, 2));
    }
  }, [selectedNode]);

  const currentGraph: WorkflowGraph = useMemo(
    () => ({
      nodes: nodes.map((n) => ({
        id: n.id,
        type: n.data.nodeType,
        position: n.position,
        data: { label: n.data.label, config: n.data.config },
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
      })),
    }),
    [nodes, edges]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) =>
        addEdge({ ...connection, style: { stroke: '#a1a1aa', strokeWidth: 1.75 } }, eds)
      );
    },
    [setEdges]
  );

  const handleLoadTemplate = (templateId: string) => {
    const tpl = workflows.find((t) => t.id === templateId) ?? FLAGSHIP_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setSelectedTemplateId(tpl.id);
    setWorkflowName(tpl.name);
    setNodes(toCanvasNodes(tpl));
    setEdges(toCanvasEdges(tpl));
    setSelectedNodeId(tpl.graph.nodes[0]?.id ?? null);
    setSteps([]);
    setActiveTab('canvas');
    setStatusMessage(`Loaded ${tpl.name}`);
  };

  const handleNewWorkflow = () => {
    const id = `wf-${Date.now().toString(36)}`;
    const customWf: WorkflowDefinition = {
      id,
      name: `Custom Workflow ${workflows.length + 1}`,
      description: 'Custom agentic workflow',
      isActive: true,
      graph: {
        nodes: [
          {
            id: 'trigger_1',
            type: 'trigger.manual',
            position: { x: 80, y: 160 },
            data: { label: 'Manual Input', config: { samplePayload: { input: 'Summarize AI automation trends' } } },
          },
          {
            id: 'agent_1',
            type: 'ai.agent',
            position: { x: 390, y: 160 },
            data: {
              label: 'AI Assistant',
              config: {
                provider: 'gemini',
                model: 'gemini-3-flash-preview',
                systemPrompt: 'You are a helpful AI workflow assistant. Be concise and clear.',
                userPrompt: '{{trigger_1.input}}',
                allowedTools: ['rag_retrieve'],
                maxSteps: 4,
              },
            },
          },
        ],
        edges: [{ id: 'e1', source: 'trigger_1', target: 'agent_1' }],
      },
    };
    setWorkflows((prev) => [customWf, ...prev]);
    setSelectedTemplateId(customWf.id);
    setWorkflowName(customWf.name);
    setNodes(toCanvasNodes(customWf));
    setEdges(toCanvasEdges(customWf));
    setSelectedNodeId('agent_1');
    setSteps([]);
    setActiveTab('canvas');
    setStatusMessage(`Created ${customWf.name}`);
  };

  const handleAddNode = (nodeType: FlowNodeType) => {
    const entry = NODE_CATALOG.find((c) => c.type === nodeType);
    if (!entry) return;
    const id = `${nodeType.replace('.', '_')}_${Date.now().toString().slice(-4)}`;
    const newNode: Node<FlowPilotNodeData> = {
      id,
      type: 'flowpilot',
      position: { x: 240 + (nodes.length % 4) * 60, y: 120 + (nodes.length % 3) * 80 },
      data: {
        label: entry.label,
        nodeType: entry.type,
        config: { ...entry.defaultConfig },
        runStatus: 'idle',
      },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    setStatusMessage(`Added ${entry.label}`);
  };

  const handleApplyNodeEdit = () => {
    if (!selectedNode) return;
    try {
      const finalConfig = rawJsonMode
        ? (JSON.parse(rawJsonText) as Record<string, unknown>)
        : editConfig;
      setNodes((nds) =>
        nds.map((n) =>
          n.id === selectedNode.id
            ? { ...n, data: { ...n.data, label: editLabel || n.data.label, config: finalConfig } }
            : n
        )
      );
      setRawJsonText(JSON.stringify(finalConfig, null, 2));
      setStatusMessage(`Updated "${editLabel}"`);
    } catch {
      setStatusMessage('Invalid JSON syntax in node config.');
    }
  };

  const handleDeleteSelectedNode = () => {
    if (!selectedNode) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNode.id));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
    setSelectedNodeId(null);
    setStatusMessage(`Removed ${selectedNode.data.label}`);
  };

  const handleValidate = () => {
    const res = validateWorkflowDag(currentGraph);
    setStatusMessage(
      res.valid
        ? `Valid workflow (${res.topologicalOrder.length} steps ready)`
        : `Invalid workflow: ${res.errors.join(' | ')}`
    );
  };

  const handleSave = async () => {
    const existing = workflows.find((t) => t.id === selectedTemplateId);
    const updatedWf: WorkflowDefinition = {
      id: selectedTemplateId,
      name: workflowName.trim() || existing?.name || selectedTemplateId,
      description: existing?.description ?? '',
      isActive: true,
      graph: currentGraph,
    };
    try {
      const res = await fetch(`${API_BASE}/api/workflows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedWf),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      setWorkflows((prev) => {
        const idx = prev.findIndex((w) => w.id === updatedWf.id);
        if (idx === -1) return [updatedWf, ...prev];
        const next = [...prev];
        next[idx] = updatedWf;
        return next;
      });
      setStatusMessage(data.persistedToSupabase ? 'Saved to Supabase' : 'Saved locally');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Save error');
    }
  };

  const isDefaultWorkflow = isDefaultTemplate(selectedTemplateId);

  const handleDeleteWorkflow = async () => {
    if (isDefaultWorkflow) {
      setStatusMessage('Default templates cannot be deleted. Click + New to create a custom workflow.');
      return;
    }
    const idToDelete = selectedTemplateId;
    try {
      const res = await fetch(`${API_BASE}/api/workflows/${idToDelete}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      const remaining = workflows.filter((w) => w.id !== idToDelete);
      const nextList = remaining.length > 0 ? remaining : FLAGSHIP_TEMPLATES;
      const nextWf = nextList[0];
      setWorkflows(nextList);
      setSelectedTemplateId(nextWf.id);
      setWorkflowName(nextWf.name);
      setNodes(toCanvasNodes(nextWf));
      setEdges(toCanvasEdges(nextWf));
      setSelectedNodeId(nextWf.graph.nodes[0]?.id ?? null);
      setSteps([]);
      setStatusMessage(`Deleted workflow "${workflowName}"`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Delete error');
    }
  };

  const handleRun = async () => {
    const validation = validateWorkflowDag(currentGraph);
    if (!validation.valid) {
      setStatusMessage(`Cannot run: ${validation.errors.join(' ')}`);
      return;
    }

    setIsRunning(true);
    setStatusMessage('Running workflow...');
    setNodes((nds) => nds.map((n) => ({ ...n, data: { ...n.data, runStatus: 'running' } })));
    setEdges((eds) => eds.map((e) => ({ ...e, animated: true, style: { stroke: '#2563eb', strokeWidth: 2 } })));

    try {
      const response = await fetch(`${API_BASE}/api/workflows/${selectedTemplateId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ graph: currentGraph, triggerPayload: {} }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Workflow execution failed');

      let runResult = payload.result;
      if (!runResult && payload.queued && payload.runId) {
        setStatusMessage(`Queued (${payload.runId.slice(0, 8)})...`);
        for (let attempt = 0; attempt < 45; attempt++) {
          await new Promise((r) => setTimeout(r, 1000));
          const pollRes = await fetch(`${API_BASE}/api/runs/${payload.runId}`);
          if (pollRes.ok) {
            const pollData = await pollRes.json();
            if (pollData.run && pollData.run.status !== 'queued' && pollData.run.status !== 'running') {
              runResult = pollData.run;
              break;
            }
          }
        }
      }

      const traceSteps: StepResult[] = runResult?.steps ?? [];
      setSteps(traceSteps);
      const statusMap = new Map(traceSteps.map((s) => [s.nodeId, s.status]));
      setNodes((nds) =>
        nds.map((n) => ({
          ...n,
          data: { ...n.data, runStatus: statusMap.get(n.id) ?? 'idle' },
        }))
      );
      setEdges((eds) => eds.map((e) => ({ ...e, animated: false, style: { stroke: '#a1a1aa', strokeWidth: 1.75 } })));
      setStatusMessage(
        runResult
          ? `${runResult.status} · ${runResult.durationMs ?? 0}ms`
          : `Queued ${payload.runId}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach API';
      setStatusMessage(msg);
      setNodes((nds) => nds.map((n) => ({ ...n, data: { ...n.data, runStatus: 'idle' } })));
      setEdges((eds) => eds.map((e) => ({ ...e, animated: false, style: { stroke: '#a1a1aa', strokeWidth: 1.75 } })));
    } finally {
      setIsRunning(false);
    }
  };

  const updateConfigField = (key: string, value: unknown) => {
    setEditConfig((prev) => {
      const next = { ...prev, [key]: value };
      if (selectedNodeId) {
        setNodes((nds) =>
          nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, config: next } } : n))
        );
      }
      return next;
    });
  };

  const updateNestedConfigField = (parentKey: string, childKey: string, value: unknown) => {
    setEditConfig((prev) => {
      const parentObj =
        prev[parentKey] && typeof prev[parentKey] === 'object' && !Array.isArray(prev[parentKey])
          ? (prev[parentKey] as Record<string, unknown>)
          : {};
      const next = { ...prev, [parentKey]: { ...parentObj, [childKey]: value } };
      if (selectedNodeId) {
        setNodes((nds) =>
          nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, config: next } } : n))
        );
      }
      return next;
    });
  };

  const tabClass = (tab: typeof activeTab) =>
    `px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors ${activeTab === tab
      ? 'bg-white text-zinc-900 shadow-sm'
      : 'text-zinc-500 hover:text-zinc-900'
    }`;

  return (
    <div className="flex h-screen flex-col bg-[#f7f8fa] text-zinc-900">
      {/* Crisp Light Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-zinc-200 bg-white px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold tracking-tight text-white shadow-sm">
              ND
            </div>
            <span className="text-sm font-semibold tracking-tight text-zinc-900">Nodus</span>
          </button>

          <span className="text-zinc-300">/</span>

          <div className="relative flex items-center gap-1">
            <select
              aria-label="Workflow template"
              value={selectedTemplateId}
              onChange={(e) => handleLoadTemplate(e.target.value)}
              className="max-w-[210px] appearance-none truncate rounded-md bg-transparent py-1 pl-2 pr-7 text-[13px] font-medium text-zinc-700 transition hover:bg-zinc-100 focus:outline-none"
            >
              {workflows.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none -ml-6 h-3.5 w-3.5 text-zinc-400" />
            <button
              type="button"
              onClick={handleNewWorkflow}
              title="Create new workflow"
              className="ml-2 inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-50 hover:text-zinc-950"
            >
              <Plus className="h-3 w-3" />
              New
            </button>
          </div>

          <span
            title={apiOnline ? 'Backend API connected' : 'Backend API offline'}
            className="hidden items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 md:inline-flex"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${apiOnline ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
            {apiOnline ? 'Online' : 'Offline'}
          </span>
        </div>

        <nav className="flex items-center gap-0.5 rounded-lg border border-zinc-200/80 bg-zinc-100 p-0.5">
          <button type="button" onClick={() => setActiveTab('canvas')} className={tabClass('canvas')}>
            Studio
          </button>
          <button type="button" onClick={() => setActiveTab('knowledge')} className={tabClass('knowledge')}>
            Knowledge
          </button>
          <button type="button" onClick={() => setActiveTab('runs')} className={tabClass('runs')}>
            Runs
          </button>
          <button type="button" onClick={() => setActiveTab('evals')} className={tabClass('evals')}>
            Evals
          </button>
          <button type="button" onClick={() => setActiveTab('guide')} className={tabClass('guide')}>
            Guide
          </button>
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleValidate}
            className="rounded-md px-2.5 py-1.5 text-[13px] font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900"
          >
            Validate
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-[13px] font-medium text-zinc-700 transition hover:bg-zinc-50"
          >
            <Save className="h-3.5 w-3.5 text-zinc-500" />
            Save
          </button>
          <button
            type="button"
            disabled={isDefaultWorkflow}
            onClick={handleDeleteWorkflow}
            title={isDefaultWorkflow ? 'Default templates cannot be deleted' : 'Delete current workflow'}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-zinc-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-zinc-200 disabled:hover:bg-white disabled:hover:text-zinc-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-[13px] font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {isRunning ? 'Running...' : 'Run'}
          </button>
        </div>
      </header>

      {activeTab === 'guide' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <GuidePanel
            apiBase={API_BASE}
            onOpenTemplate={handleLoadTemplate}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        </div>
      ) : activeTab === 'knowledge' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <KnowledgePanel apiBase={API_BASE} />
        </div>
      ) : activeTab === 'runs' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <RunsPanel apiBase={API_BASE} />
        </div>
      ) : activeTab === 'evals' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <EvalsPanel apiBase={API_BASE} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* Left Node Palette */}
          <aside className="w-60 shrink-0 overflow-y-auto border-r border-zinc-200 bg-white p-3">
            <div className="space-y-4">
              {CATEGORIES.map((category) => (
                <div key={category}>
                  <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {category}
                  </div>
                  <div className="space-y-0.5">
                    {NODE_CATALOG.filter((n) => n.category === category).map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => handleAddNode(item.type)}
                        className="group flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950"
                      >
                        <span className="truncate">{item.label}</span>
                        <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-400 opacity-0 transition group-hover:text-blue-600 group-hover:opacity-100" />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </aside>

          {/* Center Light Canvas */}
          <main className="relative h-full min-w-0 flex-1 bg-[#f4f5f8]">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={(_, node) => setSelectedNodeId(node.id)}
              fitView
              colorMode="light"
            >
              <Background color="#d4d4d8" gap={22} size={1.25} />
              <MiniMap className="!rounded-lg !border !border-zinc-200 !bg-white !shadow-sm" maskColor="rgba(244,245,248,0.75)" />
              <Controls />
            </ReactFlow>

            {statusMessage && (
              <div className="pointer-events-none absolute bottom-4 left-4 rounded-lg border border-zinc-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-md backdrop-blur">
                {statusMessage}
              </div>
            )}
          </main>

          {/* Right Smart Inspector & Output */}
          <aside className="w-[360px] shrink-0 overflow-y-auto border-l border-zinc-200 bg-white p-4">
            <div className="mb-4 border-b border-zinc-100 pb-3">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Workflow Name
              </label>
              <input
                value={workflowName}
                onChange={(e) => setWorkflowName(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-[13px] font-medium text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Properties
              </h2>
              {selectedNode && (
                <button
                  type="button"
                  onClick={handleDeleteSelectedNode}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-500 transition hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              )}
            </div>

            {selectedNode ? (
              <div className="mb-6 space-y-3 border-b border-zinc-100 pb-5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600">Node Label</label>
                  <input
                    value={editLabel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditLabel(val);
                      if (selectedNodeId) {
                        setNodes((nds) =>
                          nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, label: val } } : n))
                        );
                      }
                    }}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-[13px] text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                {!rawJsonMode ? (
                  <div className="space-y-2.5">
                    {Object.entries(editConfig).map(([key, value]) => {
                      const isLong = typeof value === 'string' && (value.length > 50 || key.toLowerCase().includes('prompt') || key.toLowerCase().includes('template'));
                      if (typeof value === 'string' || typeof value === 'number') {
                        return (
                          <div key={key}>
                            <label className="mb-1 block font-mono text-[11px] text-zinc-500">{key}</label>
                            {isLong ? (
                              <textarea
                                rows={3}
                                value={String(value)}
                                onChange={(e) => updateConfigField(key, e.target.value)}
                                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 p-2 text-xs leading-relaxed text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                              />
                            ) : (
                              <input
                                type={typeof value === 'number' ? 'number' : 'text'}
                                value={String(value)}
                                onChange={(e) =>
                                  updateConfigField(key, typeof value === 'number' ? Number(e.target.value) : e.target.value)
                                }
                                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                              />
                            )}
                          </div>
                        );
                      }
                      if (value && typeof value === 'object' && !Array.isArray(value)) {
                        return Object.entries(value as Record<string, unknown>).map(([subKey, subVal]) => {
                          if (typeof subVal !== 'string' && typeof subVal !== 'number') return null;
                          return (
                            <div key={`${key}.${subKey}`}>
                              <label className="mb-1 block font-mono text-[11px] text-zinc-500">
                                {subKey}
                              </label>
                              <textarea
                                rows={3}
                                value={String(subVal)}
                                onChange={(e) => updateNestedConfigField(key, subKey, e.target.value)}
                                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 p-2 text-xs leading-relaxed text-zinc-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                              />
                            </div>
                          );
                        });
                      }
                      return null;
                    })}
                  </div>
                ) : (
                  <textarea
                    rows={7}
                    value={rawJsonText}
                    onChange={(e) => setRawJsonText(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 font-mono text-[11px] text-zinc-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                )}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (!rawJsonMode) setRawJsonText(JSON.stringify(editConfig, null, 2));
                      setRawJsonMode(!rawJsonMode);
                    }}
                    className="text-[11px] font-medium text-zinc-500 transition hover:text-zinc-900"
                  >
                    {rawJsonMode ? 'Use Form Fields' : 'Edit Raw JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyNodeEdit}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800"
                  >
                    <Check className="h-3 w-3" />
                    Apply
                  </button>
                </div>
              </div>
            ) : (
              <p className="mb-6 text-xs text-zinc-500">Select a node on the canvas to configure it.</p>
            )}

            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Run Output
            </h2>
            {steps.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/70 p-4 text-center text-xs text-zinc-500">
                Press <span className="font-semibold text-zinc-700">Run</span> to execute the workflow and inspect outputs.
              </div>
            ) : (
              <div className="space-y-2.5">
                {steps.map((step) => {
                  const readable = extractReadableOutput(step.output);
                  return (
                    <div
                      key={step.nodeId}
                      className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900">{step.label}</span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {step.status} · {step.durationMs}ms
                        </span>
                      </div>
                      {step.error ? (
                        <p className="mt-1.5 text-[11px] text-rose-600">{step.error}</p>
                      ) : readable ? (
                        <div className="mt-2 whitespace-pre-wrap rounded-lg border border-zinc-200/80 bg-white p-2.5 text-[12px] leading-relaxed text-zinc-800">
                          {readable}
                        </div>
                      ) : null}
                      {step.output !== undefined && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] font-medium text-zinc-500 hover:text-zinc-900">
                            Raw JSON
                          </summary>
                          <pre className="mt-1.5 max-h-36 overflow-auto rounded-lg border border-zinc-200 bg-white p-2 font-mono text-[10px] text-zinc-600">
                            {JSON.stringify(step.output, null, 2)}
                          </pre>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
