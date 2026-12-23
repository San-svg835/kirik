import { generateText, isAiConfigured } from './ai/index.js';

const BLOCKED_WORDS = [
  'idiot',
  'moron',
  'stupid',
  'hate',
  'kill',
  'slur',
  'abuse',
  'bastard',
  'bitch',
  'fuck',
  'shit',
  'asshole',
  'scam',
  'threat',
];

const BLOCKED_PATTERNS = BLOCKED_WORDS.map((word) => new RegExp(`\\b${word}\\b`, 'i'));

export function wordFilterCheck(text) {
  const cleaned = String(text || '');
  const matched = BLOCKED_PATTERNS.some((re) => re.test(cleaned));
  return {
    allowed: !matched,
    reason: matched ? 'Message blocked by content filter' : null,
    method: 'filter',
  };
}

export async function moderateMessage(text, options = {}) {
  const aiFn = options.aiFn || generateText;
  const useAi = options.forceAi || (options.aiFn ? true : isAiConfigured());

  if (useAi) {
    try {
      const verdict = await aiFn({
        systemPrompt:
          'You are a strict chat moderator for a live cricket fan room. Reply with exactly one word: ALLOW or BLOCK. Block harassment, hate speech, threats, profanity, slurs, or spam.',
        prompt: `Message: "${String(text || '').replace(/"/g, "'")}"`,
        timeoutMs: 3000,
      });
      const upper = String(verdict || '').trim().toUpperCase();
      if (upper.includes('BLOCK')) {
        return {
          allowed: false,
          reason: 'Message flagged as inappropriate by AI moderation',
          method: 'ai',
        };
      }
      if (upper.includes('ALLOW')) {
        return {
          allowed: true,
          reason: null,
          method: 'ai',
        };
      }
    } catch {
      // Fall through to deterministic word filter when AI is unavailable or fails
    }
  }

  return wordFilterCheck(text);
}
