import { InvalidValueException, ValueObject } from '@gac/core';
import { UserSearchLimits } from '@gac/contracts';

const MAX_TERMS = 5;

/** Lower case, no accents, single spaces: "  João  Dá " -> "joao da". Used on both sides of the search. */
export function normalizeForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Free text to find a user by name, surname or email. Every term must appear somewhere ("souza maria" finds
 * "Maria Souza"). One-letter terms are dropped and at least one term must have 3 letters, so the search
 * cannot be used to walk the whole user base.
 */
export class SearchQuery extends ValueObject<{ text: string; terms: string[] }> {
  private constructor(text: string, terms: string[]) {
    super({ text, terms });
  }

  static parse(raw: string): SearchQuery {
    const text = normalizeForSearch(raw);
    if (text.length > UserSearchLimits.maxQueryLength) throw new InvalidValueException('search query is too long');

    const terms = [...new Set(text.split(' ').filter((t) => t.length > 1))].slice(0, MAX_TERMS);
    if (!terms.some((t) => t.length >= UserSearchLimits.minQueryLength)) {
      throw new InvalidValueException(`search query needs a term with at least ${UserSearchLimits.minQueryLength} characters`);
    }
    return new SearchQuery(text, terms);
  }

  /** The whole normalized query, e.g. to match an email exactly. */
  get text(): string {
    return this._value.text;
  }

  get terms(): readonly string[] {
    return this._value.terms;
  }
}
