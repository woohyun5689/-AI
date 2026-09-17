import { describe, it, expect } from 'vitest';
import { normalizeOrigin } from '../shared/origin.js';
describe('deployment origin configuration', () => {
  it('normalizes the supplied domain, trailing slash and default HTTPS port', () => {
    expect(normalizeOrigin('https://server.lionwolfgang.cloud/')).toBe(
      'https://server.lionwolfgang.cloud',
    );
    expect(normalizeOrigin('https://server.lionwolfgang.cloud:443/')).toBe(
      'https://server.lionwolfgang.cloud',
    );
    expect(normalizeOrigin('http://127.0.0.1:3001')).toBe('http://127.0.0.1:3001');
  });
  it.each([
    'https://example.com/codecheck',
    'https://example.com/?key=secret',
    'https://user:password@example.com/',
    'ftp://example.com',
    'https://example.com/#page',
  ])('rejects a non-origin value: %s', (value) => {
    expect(() => normalizeOrigin(value)).toThrow();
  });
});
