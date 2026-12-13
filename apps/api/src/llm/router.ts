import { GoogleGenAI } from '@google/genai';
import Groq from 'groq-sdk';
import { env } from '../config/env.js';

export interface LlmGenerateParams {
  provider?: 'gemini' | 'groq';
  model?: string;
  systemPrompt?: string;
  userPrompt: string;
}

export interface LlmGenerateResult {
  text: string;
  providerUsed: 'gemini' | 'groq' | 'mock';
  modelUsed: string;
  fallbackTriggered: boolean;
  totalTokens: number;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3-flash-preview';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';

let geminiClient: GoogleGenAI | null = null;
let groqClient: Groq | null = null;

function getGemini(): GoogleGenAI | null {
  if (!env.GEMINI_API_KEY) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return geminiClient;
}

function getGroq(): Groq | null {
  if (!env.GROQ_API_KEY) return null;
  if (!groqClient) {
    groqClient = new Groq({ apiKey: env.GROQ_API_KEY });
  }
  return groqClient;
}

async function callGemini(params: LlmGenerateParams): Promise<LlmGenerateResult> {
  const client = getGemini();
  if (!client) throw new Error('GEMINI_API_KEY not configured');
  const model = (!params.provider || params.provider === 'gemini') && params.model
    ? params.model
    : DEFAULT_GEMINI_MODEL;
  const response = await client.models.generateContent({
    model,
    contents: params.userPrompt,
    config: params.systemPrompt ? { systemInstruction: params.systemPrompt } : undefined,
  });

  return {
    text: response.text ?? '',
    providerUsed: 'gemini',
    modelUsed: model,
    fallbackTriggered: false,
    totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
  };
}

async function callGroq(params: LlmGenerateParams, fallbackTriggered: boolean): Promise<LlmGenerateResult> {
  const client = getGroq();
  if (!client) throw new Error('GROQ_API_KEY not configured');
  const model = params.provider === 'groq' && params.model ? params.model : DEFAULT_GROQ_MODEL;

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemPrompt) {
    messages.push({ role: 'system', content: params.systemPrompt });
  }
  messages.push({ role: 'user', content: params.userPrompt });

  const completion = await client.chat.completions.create({ model, messages });
  return {
    text: completion.choices[0]?.message?.content ?? '',
    providerUsed: 'groq',
    modelUsed: model,
    fallbackTriggered,
    totalTokens: completion.usage?.total_tokens ?? 0,
  };
}

/**
 * Route LLM generation across Gemini (primary) and Groq (fallback/fast),
 * or return a deterministic local preview response when no API keys are set yet.
 */
export async function generateWithRouter(params: LlmGenerateParams): Promise<LlmGenerateResult> {
  const preferGroq = params.provider === 'groq';
  const hasGemini = Boolean(env.GEMINI_API_KEY);
  const hasGroq = Boolean(env.GROQ_API_KEY);

  if (!hasGemini && !hasGroq) {
    return {
      text: `[Local Preview Mode — add GEMINI_API_KEY or GROQ_API_KEY in .env for live inference] Prompt received: ${params.userPrompt.slice(0, 180)}`,
      providerUsed: 'mock',
      modelUsed: 'local-preview',
      fallbackTriggered: false,
      totalTokens: 0,
    };
  }

  if (preferGroq && hasGroq) {
    try {
      return await callGroq(params, false);
    } catch {
      if (hasGemini) {
        const res = await callGemini(params);
        return { ...res, fallbackTriggered: true };
      }
      throw new Error('Groq call failed and Gemini fallback is unavailable.');
    }
  }

  if (hasGemini) {
    try {
      return await callGemini(params);
    } catch {
      if (hasGroq) {
        return await callGroq(params, true);
      }
      throw new Error('Gemini call failed and Groq fallback is unavailable.');
    }
  }

  return callGroq(params, false);
}
