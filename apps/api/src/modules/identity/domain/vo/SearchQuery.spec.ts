import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { normalizeForSearch, SearchQuery } from './SearchQuery.js';

describe('normalizeForSearch', () => {
  it('lower-cases, strips accents and collapses spaces', () => {
    expect(normalizeForSearch('  JOÃO   da  Conceição ')).toBe('joao da conceicao');
  });
});

describe('SearchQuery', () => {
  it('splits the text into terms, so the words can come in any order', () => {
    expect(SearchQuery.parse('Souza Maria').terms).toEqual(['souza', 'maria']);
  });

  it('keeps the whole normalized text to match an email exactly', () => {
    expect(SearchQuery.parse(' Maria@GAC.dev ').text).toBe('maria@gac.dev');
  });

  it('drops one-letter terms and repeated ones', () => {
    expect(SearchQuery.parse('maria d maria souza').terms).toEqual(['maria', 'souza']);
  });

  it.each([
    ['empty', ''],
    ['under 3 letters', 'ab'],
    ['only short terms', 'ab cd e'],
    ['over 100 characters', 'a'.repeat(101)],
  ])('refuses a query %s', (_, raw) => {
    expect(() => SearchQuery.parse(raw)).toThrow(InvalidValueException);
  });

  it('accepts short terms next to a long one', () => {
    expect(SearchQuery.parse('jo silva').terms).toEqual(['jo', 'silva']);
  });
});
