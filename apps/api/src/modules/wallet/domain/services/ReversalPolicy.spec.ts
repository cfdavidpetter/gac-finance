import { describe, expect, it } from 'vitest';
import { OperationNotReversibleException } from '../exceptions/index.js';
import { ReversalPolicy } from './ReversalPolicy.js';

const OWNER = crypto.randomUUID();

describe('ReversalPolicy', () => {
  describe('assertReversible', () => {
    it('accepts a POSTED deposit or transfer', () => {
      expect(() => ReversalPolicy.assertReversible({ type: 'DEPOSIT', status: 'POSTED' })).not.toThrow();
      expect(() => ReversalPolicy.assertReversible({ type: 'TRANSFER', status: 'POSTED' })).not.toThrow();
    });

    it('refuses a reversal, which is final', () => {
      expect(() => ReversalPolicy.assertReversible({ type: 'REVERSAL', status: 'POSTED' })).toThrow(OperationNotReversibleException);
    });

    it.each(['PENDING', 'FAILED'] as const)('refuses a %s operation, which moved no money', (status) => {
      expect(() => ReversalPolicy.assertReversible({ type: 'TRANSFER', status })).toThrow(OperationNotReversibleException);
    });
  });

  describe('isOfferedTo', () => {
    const offered = { type: 'TRANSFER', status: 'POSTED', initiatedBy: OWNER, hasActiveReversal: false } as const;

    it('offers who made it a POSTED deposit or transfer nobody is giving back', () => {
      expect(ReversalPolicy.isOfferedTo(OWNER, offered)).toBe(true);
      expect(ReversalPolicy.isOfferedTo(OWNER, { ...offered, type: 'DEPOSIT' })).toBe(true);
    });

    it('does not offer it to someone else, such as the recipient', () => {
      expect(ReversalPolicy.isOfferedTo(crypto.randomUUID(), offered)).toBe(false);
    });

    it('does not offer it while a reversal gave it back or is on its way', () => {
      expect(ReversalPolicy.isOfferedTo(OWNER, { ...offered, hasActiveReversal: true })).toBe(false);
    });

    it('does not offer what cannot be reversed at all', () => {
      expect(ReversalPolicy.isOfferedTo(OWNER, { ...offered, type: 'REVERSAL' })).toBe(false);
      expect(ReversalPolicy.isOfferedTo(OWNER, { ...offered, status: 'PENDING' })).toBe(false);
    });
  });
});
