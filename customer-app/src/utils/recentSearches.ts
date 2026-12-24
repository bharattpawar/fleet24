import type { Section } from '../api/section';
import { preferenceStorage } from '../api/storage';

export const MAX_RECENT = 8;
const MIN_LENGTH = 2;
const MAX_LENGTH = 60;

/** Food and grocery each remember their own searches. They never leave the phone. */
const keyFor = (section: Section) => `fleet24_recent_searches_${section}`;

/** The newest first, each once however it was typed. */
export function addRecent(recent: string[], query: string): string[] {
  const term = query.trim().replace(/\s+/g, ' ').slice(0, MAX_LENGTH);
  if (term.length < MIN_LENGTH) return recent;
  return [term, ...recent.filter(other => other.toLowerCase() !== term.toLowerCase())].slice(0, MAX_RECENT);
}

export async function loadRecent(section: Section): Promise<string[]> {
  try {
    const saved: unknown = JSON.parse((await preferenceStorage.get(keyFor(section))) ?? '[]');
    return Array.isArray(saved) ? saved.filter((term): term is string => typeof term === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export const saveRecent = (section: Section, recent: string[]) =>
  preferenceStorage.set(keyFor(section), recent.length ? JSON.stringify(recent) : null);
