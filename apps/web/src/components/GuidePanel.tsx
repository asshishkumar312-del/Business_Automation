'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Briefcase, Building2, Play, UserCheck } from 'lucide-react';
import { FLAGSHIP_TEMPLATES, NODE_CATALOG } from '@flowpilot/shared';

interface HealthSnapshot {
  ok: boolean;
  integrations?: {
    supabaseConfigured?: boolean;
    supabaseSchemaReady?: boolean;
    redisConfigured?: boolean;
    geminiConfigured?: boolean;
    groqConfigured?: boolean;
    langfuseConfigured?: boolean;
  };
}

interface GuidePanelProps {
  apiBase: string;
  onOpenTemplate?: (templateId: string) => void;
  onNavigateTab?: (tab: 'canvas' | 'knowledge' | 'runs' | 'evals') => void;
}

const SIMPLE_STEPS = [
  {
    num: 'Step 1',
    title: 'Choose What Starts It',
    subtitle: 'Trigger',
    text: 'Start a workflow with one click, automatically on a daily schedule, or whenever another app sends you a message or support ticket.',
  },
  {
    num: 'Step 2',
    title: 'Give It Your Knowledge',
    subtitle: 'Your Docs & Notes',
    text: 'Upload your FAQs, guides, or notes once. Whenever the workflow runs, Nodus automatically looks up only the relevant pages.',
  },
  {
    num: 'Step 3',
    title: 'Let the AI Do the Work',
    subtitle: 'Smart Assistant',
    text: 'The AI reads your docs, fetches live web updates if needed, sorts requests by topic, and writes a clear summary or draft reply.',
  },
  {
    num: 'Step 4',
    title: 'Approve & Track Quality',
    subtitle: 'You Stay in Control',
    text: 'Pause important actions for a quick human "Approve" click before anything is sent, and check automatic 1–5 quality scores anytime.',
  },
];

const AUDIENCES = [
  {
    icon: UserCheck,
    title: 'For Everyday Users & Creators',
    subtitle: 'Save hours on reading, research, and notes',
    points: [
      'Upload guides or personal notes and find answers in plain English.',
      'Get short morning summaries of product updates or news sent straight to Slack or Discord.',
      'Let your assistant remember important facts from earlier runs automatically.',
    ],
  },
  {
    icon: Briefcase,
    title: 'For Businesses & Support Teams',
    subtitle: 'Reply faster without risking AI mistakes',
    points: [
      'Automatically sort incoming customer messages into Billing, Bug Report, or How-To.',
      'Draft helpful replies using your real company handbook instead of guessing.',
      'Require a human teammate to click "Approve" before any reply goes out.',
    ],
  },
  {
    icon: Building2,
    title: 'For Builders & Technical Teams',
    subtitle: 'Reliable, testable automation in one place',
    points: [
      'Connect visual steps with branching logic, live web requests, and background queues.',
      'Keep working automatically even if one AI provider gets busy (auto-backup).',
      'Test workflows against sample cases and grade answer accuracy before sharing.',
    ],
  },
];

const REAL_WORLD_EXAMPLES = [
  {
    tag: 'Customer Support',
    title: 'Sort Tickets & Draft Replies Safely',
    desc: 'When a customer writes in, Nodus figures out what they need, checks your help articles, drafts a polite reply, and waits for your quick "Approve" click.',
  },
  {
    tag: 'Daily Briefing',
    title: 'Watch Websites & Send Summaries',
    desc: 'Every morning, Nodus checks a release page or website, remembers what it saw yesterday, and sends you a short bulleted summary of what changed.',
  },
  {
    tag: 'Team Knowledge',
    title: 'Instant Answers From Your Own Files',
    desc: 'Upload your onboarding docs or SOPs once. Any workflow can look up the right paragraph automatically and use it to answer questions accurately.',
  },
  {
    tag: 'Quality Control',
    title: 'Built-In AI Grader',
    desc: 'Before trusting a workflow with real customers, click one button to run practice tests and get a 1–5 report card on accuracy and completeness.',
  },
];

const FRIENDLY_BLOCKS = [
  { name: 'Manual Start', role: 'Run anytime by clicking the Run button.' },
  { name: 'App Message Trigger', role: 'Starts automatically when another app sends data.' },
  { name: 'Daily Timer', role: 'Runs automatically on a schedule (like 9:00 AM daily).' },
  { name: 'AI Assistant', role: 'Reads context, uses tools, and writes answers or summaries.' },
  { name: 'Smart Sorter', role: 'Sorts incoming messages into categories (like Billing vs. Bug).' },
  { name: 'Search Your Docs', role: 'Finds the best-matching paragraphs from files you uploaded.' },
  { name: 'Remember for Later', role: 'Saves important facts so future runs remember them.' },
  { name: 'If / Else Decision', role: 'Takes different paths depending on the situation.' },
  { name: 'Human Approval Pause', role: 'Stops and waits for a person to click Approve or Reject.' },
  { name: 'Fetch Web Info', role: 'Safely pulls live updates from public websites or APIs.' },
  { name: 'Send Notification', role: 'Posts finished summaries to Discord, Slack, or chat.' },
  { name: 'Format Output', role: 'Cleans up and reshapes data between steps.' },
];

export function GuidePanel({ apiBase, onOpenTemplate, onNavigateTab }: GuidePanelProps) {
  const [health, setHealth] = useState<HealthSnapshot | null>(null);

  useEffect(() => {
    fetch(`${apiBase}/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setHealth(data))
      .catch(() => setHealth(null));
  }, [apiBase]);

  const services = [
    { name: 'Gemini AI', role: 'Main AI brain & document search', active: Boolean(health?.integrations?.geminiConfigured) },
    { name: 'Groq AI Backup', role: 'Fast sorter & quality grader', active: Boolean(health?.integrations?.groqConfigured) },
    {
      name: 'Cloud Database',
      role: 'Saves workflows, files & history',
      active: Boolean(health?.integrations?.supabaseConfigured && health?.integrations?.supabaseSchemaReady),
    },
    { name: 'Background Queue', role: 'Runs tasks smoothly in the background', active: Boolean(health?.integrations?.redisConfigured) },
    { name: 'External Trace Dashboard', role: 'Optional detailed activity logs', active: Boolean(health?.integrations?.langfuseConfigured), optional: true },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-12 px-6 py-12">
      {/* Light Editorial Hero */}
      <section className="grid gap-10 border-b border-zinc-200 pb-12 lg:grid-cols-12 lg:items-start">
        <div className="space-y-5 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            How Nodus Works · Simple Guide
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-950 sm:text-[42px] sm:leading-[1.12]">
            Turn everyday repetitive tasks into smart workflows.
          </h1>
          <p className="max-w-xl text-[15px] leading-relaxed text-zinc-600">
            Think of Nodus like building blocks for your daily work. Instead of copying and pasting
            between websites, documents, and AI chat windows, you connect simple steps visually—and let
            Nodus do the work automatically while you stay in charge.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {onOpenTemplate && (
              <button
                type="button"
                onClick={() => onOpenTemplate(FLAGSHIP_TEMPLATES[0].id)}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:bg-blue-700"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Try a Ready-Made Workflow
              </button>
            )}
            {onNavigateTab && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigateTab('knowledge')}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-[13px] font-medium text-zinc-700 shadow-sm transition hover:bg-zinc-50"
                >
                  Upload Your Docs
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('evals')}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-[13px] font-medium text-zinc-700 shadow-sm transition hover:bg-zinc-50"
                >
                  See Quality Checks
                </button>
              </>
            )}
          </div>
        </div>

        {/* Light System Readiness Card */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              System Readiness
            </span>
            <span className="font-mono text-[11px] font-medium text-zinc-500">
              {health?.ok ? 'Everything Online' : 'Checking...'}
            </span>
          </div>
          <div className="divide-y divide-zinc-100">
            {services.map((svc) => (
              <div key={svc.name} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-zinc-900">{svc.name}</div>
                  <div className="text-[11px] text-zinc-500">{svc.role}</div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium ${svc.active ? 'text-emerald-600' : svc.optional ? 'text-zinc-400' : 'text-amber-600'
                    }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${svc.active ? 'bg-emerald-500' : svc.optional ? 'bg-zinc-300' : 'bg-amber-500'
                      }`}
                  />
                  {svc.active ? 'ready' : svc.optional ? 'optional' : 'pending'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works in 4 Plain-English Steps */}
      <section className="space-y-5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-950">How It Works (No Tech Jargon)</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Every automation follows four simple steps from start to finish.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {SIMPLE_STEPS.map((item) => (
            <div key={item.num} className="rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
              <div className="font-mono text-[11px] font-medium text-blue-600">{item.num}</div>
              <h3 className="mt-2 text-sm font-semibold text-zinc-900">{item.title}</h3>
              <div className="mt-0.5 text-[11px] font-medium text-zinc-500">{item.subtitle}</div>
              <p className="mt-3 text-xs leading-relaxed text-zinc-600">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Who It Helps */}
      <section className="space-y-5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-950">Who Uses Nodus &amp; Why</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Unlike a regular chatbot that only answers one question at a time, Nodus connects AI directly to your files, apps, and approvals.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {AUDIENCES.map((aud) => {
            const Icon = aud.icon;
            return (
              <div key={aud.title} className="rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50">
                    <Icon className="h-4 w-4 text-zinc-700" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900">{aud.title}</h3>
                    <p className="text-[11px] text-zinc-500">{aud.subtitle}</p>
                  </div>
                </div>
                <ul className="mt-4 space-y-2 text-xs leading-relaxed text-zinc-600">
                  {aud.points.map((pt) => (
                    <li key={pt} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500/70" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* What It Can Do Today */}
      <section className="space-y-5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-950">What You Can Do With It Today</h2>
          <p className="mt-1 text-sm text-zinc-600">Real tasks individuals and businesses automate right out of the box.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {REAL_WORLD_EXAMPLES.map((ex) => (
            <div key={ex.title} className="rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
              <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-blue-600">{ex.tag}</span>
              <h3 className="mt-1.5 text-sm font-semibold text-zinc-900">{ex.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-600">{ex.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Ready-to-Try Templates */}
      <section className="space-y-5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-950">Try One Right Now</h2>
          <p className="mt-1 text-sm text-zinc-600">Click any example below to open it on the Studio board and press Run.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {FLAGSHIP_TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_4px_rgba(15,23,42,0.03)] transition hover:border-blue-300"
            >
              <div>
                <div className="font-mono text-[11px] text-zinc-400">
                  {tpl.graph.nodes.length} steps connected
                </div>
                <h3 className="mt-2 text-sm font-semibold text-zinc-900">{tpl.name}</h3>
                <p className="mt-2 text-xs leading-relaxed text-zinc-600">{tpl.description}</p>
              </div>
              {onOpenTemplate && (
                <button
                  type="button"
                  onClick={() => onOpenTemplate(tpl.id)}
                  className="mt-5 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 transition hover:text-blue-700"
                >
                  Try This Workflow
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Simple Building Blocks */}
      <section className="space-y-5 border-t border-zinc-200 pt-10">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-950">What Each Building Block Does</h2>
          <p className="mt-1 text-sm text-zinc-600">Plain-English guide to the blocks you can add in Studio.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FRIENDLY_BLOCKS.map((blk) => (
            <div key={blk.name} className="rounded-lg border border-zinc-200 bg-white p-3.5">
              <div className="text-[13px] font-semibold text-zinc-900">{blk.name}</div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-600">{blk.role}</p>
            </div>
          ))}
        </div>

        <details className="rounded-xl border border-zinc-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold text-zinc-800 hover:text-zinc-950">
            For Developers &amp; Engineers: Technical Stack &amp; Node Keys ({NODE_CATALOG.length} Nodes)
          </summary>
          <p className="mt-2 text-xs text-zinc-600">
            Powered by Next.js 15, React Flow (@xyflow/react), Fastify, LangGraph.js, Gemini API + Groq failover,
            Supabase PostgreSQL + pgvector (768-dim HNSW), Upstash Redis + BullMQ, and OpenTelemetry + Langfuse.
          </p>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {NODE_CATALOG.map((node) => (
              <div key={node.type} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-xs font-semibold text-zinc-900">{node.label}</div>
                <div className="font-mono text-[11px] text-zinc-500">{node.type}</div>
                <p className="mt-1 text-[11px] text-zinc-600">{node.description}</p>
              </div>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
