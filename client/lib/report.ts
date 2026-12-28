import type { AiProblem, Effort, Level, Reason, Severity, Tongue } from './api';

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
export const SEVERITY: Record<Severity, { label: string; colour: string }> = {
  critical: { label: 'Critical', colour: 'text-danger' },
  high: { label: 'High', colour: 'text-danger' },
  medium: { label: 'Medium', colour: 'text-warn' },
  low: { label: 'Low', colour: 'text-muted' },
  info: { label: 'Tip', colour: 'text-muted' },
};

const CATEGORIES: Record<string, string> = {
  syntax: 'Syntax errors',
  runtime: 'Likely to go wrong when run',
  security: 'Security',
  undefined: 'Missing names and imports',
  unused: 'Unused code',
  duplicate: 'Copied code',
  complexity: 'Hard to follow',
  practice: 'Good practice',
  performance: 'Speed',
  style: 'Style',
  formatting: 'Formatting',
  bug: 'Bugs',
  smell: 'Code smells',
  naming: 'Names',
  rule: 'Team rules',
};
export const categoryLabel = (id: string) => CATEGORIES[id] ?? id;

export const scoreColour = (score: number) => (score >= 80 ? 'text-good' : score >= 50 ? 'text-warn' : 'text-danger');

// One simple scale for functions, the same one the server uses for its findings.
export const complexityLabel = (n: number) => (n > 20 ? 'Very complex' : n > 10 ? 'Complex' : 'Easy to follow');
export const complexityColour = (n: number) => (n > 20 ? 'text-danger' : n > 10 ? 'text-warn' : 'text-muted');

export const LEVELS: Record<Level, string> = { beginner: 'A beginner', intermediate: 'Someone with some experience', expert: 'An expert' };
export const TONGUES: Record<Tongue, string> = { en: 'English', hi: 'हिन्दी (Hindi)', bn: 'বাংলা (Bengali)', ta: 'தமிழ் (Tamil)', te: 'తెలుగు (Telugu)', mr: 'मराठी (Marathi)' };

// The same words the server uses for the other AI requests.
export const AI_PROBLEMS: Record<AiProblem, string> = {
  quota: 'The free AI limit is used up for now. Please try again later.',
  busy: 'The AI is very busy right now. Please try again in a minute.',
  refused: 'The AI did not answer for this code.',
  unreadable: 'The AI could not give a complete answer. Very large files can cause this.',
  offline: 'The AI service could not be reached.',
  setup: 'The AI service refused the request. Its settings on this server need attention.',
  internal: 'Something went wrong while reading the AI\'s answer.',
};

export const REASONS: Record<Reason, string> = { wrong: 'It is a false alarm', intended: 'It is on purpose', minor: 'It is too small to matter' };

export const EFFORT: Record<Effort, string> = { quick: 'Quick fix', medium: 'Some work', large: 'Bigger job' };
export const peopleCount = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
