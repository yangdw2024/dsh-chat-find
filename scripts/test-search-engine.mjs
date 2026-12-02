import assert from 'node:assert/strict';
import {
  compilePattern,
  findMatchesInText,
  buildContextSnippet,
  isUnsafeRegexPattern,
} from '../core/search-engine.js';

// 1. Basic case-insensitive search
{
  const { regex, error } = compilePattern('ternary', { caseSensitive: false });
  assert.equal(error, null);
  const { hits, truncated } = findMatchesInText('Ternary-10 and TERNARY-12 and ternary', regex);
  assert.equal(truncated, false);
  assert.equal(hits.length, 3);
  assert.deepEqual(hits.map((h) => h.text), ['Ternary', 'TERNARY', 'ternary']);
}

// 2. Case-sensitive search
{
  const { regex, error } = compilePattern('Ternary', { caseSensitive: true });
  assert.equal(error, null);
  const { hits } = findMatchesInText('Ternary-10 and ternary-12', regex);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].text, 'Ternary');
}

// 3. Whole-word search (ASCII and CJK)
{
  const { regex: asciiRe } = compilePattern('Y6', { wholeWord: true });
  const { hits: asciiHits } = findMatchesInText('PM6:Y6:AQx-3 and Y6BO and Y6!', asciiRe);
  assert.equal(asciiHits.length, 2);

  const { regex: cjkRe } = compilePattern('三元', { wholeWord: true });
  const { hits: cjkHits } = findMatchesInText('三元有机太阳能电池与三元体系', cjkRe);
  assert.equal(cjkHits.length, 2);
}

// 4. Regex mode (DOI matching)
{
  const { regex, error } = compilePattern('10\\.\\d{4,}/[^\\s]+', { regex: true });
  assert.equal(error, null);
  const text = 'See 10.1002/adma.202305652 and 10.1038/s41565-021-01011-1 for details.';
  const { hits } = findMatchesInText(text, regex);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].text, '10.1002/adma.202305652');
  assert.equal(hits[1].text, '10.1038/s41565-021-01011-1');
}

// 5. Invalid regex returns error without throwing
{
  const { regex, error } = compilePattern('[unclosed', { regex: true });
  assert.equal(regex, null);
  assert.ok(typeof error === 'string' && error.length > 0);
}

// 6. Zero-length regex does not infinite-loop
{
  const { regex } = compilePattern('a*', { regex: true });
  const { hits } = findMatchesInText('bbb', regex, 50);
  assert.equal(hits.length, 0);
}

// 7. Max matches truncation
{
  const { regex } = compilePattern('a');
  const { hits, truncated } = findMatchesInText('a'.repeat(50), regex, 10);
  assert.equal(hits.length, 10);
  assert.equal(truncated, true);
}

// 8. Context snippet generation
{
  const text = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const snippet = buildContextSnippet(text, 20, 25, 10);
  assert.ok(snippet.before.startsWith('…'));
  assert.ok(snippet.after.endsWith('…'));
  assert.equal(snippet.before.length, 11);
  assert.equal(snippet.after.length, 11);
}

// 9. ReDoS nested quantifier guard rejects catastrophic patterns immediately
{
  assert.equal(isUnsafeRegexPattern('(a+)+$'), true);
  assert.equal(isUnsafeRegexPattern('([a-z]+)*'), true);
  assert.equal(isUnsafeRegexPattern('(a|ab)+'), true);
  assert.equal(isUnsafeRegexPattern('10\\.\\d{4,}/[^\\s]+'), false);

  const res = compilePattern('(a+)+$', { regex: true });
  assert.equal(res.regex, null);
  assert.ok(res.error && res.error.includes('too complex'));
}

console.log('All search-engine unit tests passed!');
