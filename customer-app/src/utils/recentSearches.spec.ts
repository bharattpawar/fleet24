const mockSaved: Record<string, string | null> = {};
jest.mock('../api/storage', () => ({
  preferenceStorage: {
    get: async (key: string) => mockSaved[key] ?? null,
    set: async (key: string, value: string | null) => { mockSaved[key] = value; },
  },
}));

import { MAX_RECENT, addRecent, loadRecent, saveRecent } from './recentSearches';

describe('recent searches', () => {
  beforeEach(() => Object.keys(mockSaved).forEach(key => delete mockSaved[key]));

  it('puts the newest first and keeps eight', () => {
    const recent = Array.from({ length: 12 }, (_, i) => `dish ${i}`).reduce(addRecent, [] as string[]);
    expect(recent).toHaveLength(MAX_RECENT);
    expect(recent[0]).toBe('dish 11');
  });

  it('keeps one of each, however it was typed, and nothing too short to search', () => {
    expect(addRecent(['paneer', 'chai'], '  Chai ')).toEqual(['Chai', 'paneer']);
    expect(addRecent(['chai'], ' c ')).toEqual(['chai']);
  });

  it('remembers food and grocery apart, and clears one of them', async () => {
    await saveRecent('food', ['chai']);
    await saveRecent('grocery', ['atta']);
    await saveRecent('food', []);
    expect(await loadRecent('food')).toEqual([]);
    expect(await loadRecent('grocery')).toEqual(['atta']);
  });

  it('starts empty when what was saved cannot be read', async () => {
    mockSaved.fleet24_recent_searches_food = '{broken';
    expect(await loadRecent('food')).toEqual([]);
  });
});
