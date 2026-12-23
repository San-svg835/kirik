import { generateWithGemini, isGeminiConfigured } from './gemini.js';
import { generateWithGroq, isGroqConfigured } from './groq.js';
import { generateWithOpenRouter, isOpenRouterConfigured } from './openrouter.js';

const PROVIDERS = {
  gemini: { name: 'gemini', isConfigured: isGeminiConfigured, generate: generateWithGemini },
  groq: { name: 'groq', isConfigured: isGroqConfigured, generate: generateWithGroq },
  openrouter: {
    name: 'openrouter',
    isConfigured: isOpenRouterConfigured,
    generate: generateWithOpenRouter,
  },
};

export function getActiveProvider() {
  const requested = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
  return PROVIDERS[requested] || PROVIDERS.gemini;
}

export function isAiConfigured() {
  return getActiveProvider().isConfigured();
}

export async function generateText({ prompt, systemPrompt = '', timeoutMs = 4000 }) {
  const provider = getActiveProvider();
  if (!provider.isConfigured()) {
    throw new Error(`AI provider "${provider.name}" is not configured`);
  }
  return provider.generate({ prompt, systemPrompt, timeoutMs });
}
