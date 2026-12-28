import type { Case } from './api';
import type { Language } from './files';

// Languages with a ready-made test file. For the others the calls are only listed.
export const FRAMEWORK: Partial<Record<Language, string>> = { javascript: 'node:test', typescript: 'node:test', python: 'pytest', java: 'JUnit 5', cpp: 'GoogleTest' };

const identifier = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'case';
const indent = (text: string, by: string) => text.split('\n').filter((l) => l.trim()).map((l) => by + l);
const decimal = (text: string) => /^-?\d*\.\d+$/.test(text.trim());

// The same tests as a file for the usual test tool of the language.
// names: what the code file defines, so the tests can import what they use.
export function testFile(language: Language, fileName: string, cases: Case[], names: string[]): { name: string; content: string } {
  const base = fileName.split('/').pop()!;
  const stem = base.replace(/\.[^.]+$/, '');
  const used = names.filter((n) => cases.some((c) => new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(`${c.setup}\n${c.call}\n${c.expected}`)));
  const taken = new Set<string>();
  const unique = (name: string) => { let n = identifier(name); for (let i = 2; taken.has(n); i += 1) n = `${identifier(name)}_${i}`; taken.add(n); return n; };

  if (language === 'python') {
    return { name: `test_${stem}.py`, content: ['import pytest', '', `from ${stem} import ${used.join(', ') || '*'}`, ...cases.flatMap((c) => [
      '', '', `def test_${unique(c.name)}():`, ...indent(c.setup, '    '),
      ...(c.outcome === 'throws' ? [`    with pytest.raises(${c.expected}):`, `        ${c.call}`]
        : [`    assert ${c.call} == ${decimal(c.expected) ? `pytest.approx(${c.expected})` : c.expected}`]),
    ]), ''].join('\n') };
  }
  if (language === 'java') {
    return { name: `${stem}Test.java`, content: ['import static org.junit.jupiter.api.Assertions.*;', '', 'import java.util.*;', 'import org.junit.jupiter.api.Test;', '', `class ${stem}Test {`, ...cases.flatMap((c, i) => [
      ...(i ? [''] : []), '    @Test', `    void ${unique(c.name).replace(/^(\d)/, 'test_$1')}() {`, ...indent(c.setup, '        '),
      c.outcome === 'throws' ? `        assertThrows(${c.expected}.class, () -> ${c.call});` : `        assertEquals(${c.expected}, ${c.call}${decimal(c.expected) ? ', 1e-9' : ''});`, '    }',
    ]), '}', ''].join('\n') };
  }
  if (language === 'cpp') {
    return { name: `${stem}_test.cpp`, content: ['#include <gtest/gtest.h>', '', `#include "${base}"`, ...cases.flatMap((c) => [
      '', `TEST(${identifier(stem)}, ${unique(c.name)}) {`, ...indent(c.setup, '  '),
      c.outcome === 'throws' ? `  EXPECT_THROW((${c.call}), ${c.expected});` : `  ${decimal(c.expected) ? 'EXPECT_DOUBLE_EQ' : 'EXPECT_EQ'}((${c.call}), (${c.expected}));`, '}',
    ]), ''].join('\n') };
  }
  const ts = language === 'typescript';
  return { name: `${stem}.test.${ts ? 'ts' : 'mjs'}`, content: ["import assert from 'node:assert/strict';", "import { test } from 'node:test';", ...(used.length ? [`import { ${used.join(', ')} } from './${base}';`] : []), ...cases.flatMap((c) => [
    '', `test(${JSON.stringify(c.name)}, async () => {`, ...indent(c.setup, '  '),
    ...(c.outcome === 'throws' ? [`  await assert.rejects(async () => ${c.call}, { name: ${JSON.stringify(c.expected)} });`]
      : decimal(c.expected) ? [`  assert.ok(Math.abs(await (${c.call}) - (${c.expected})) < 1e-9);`] : [`  assert.deepEqual(await (${c.call}), ${c.expected});`]), '});',
  ]), ''].join('\n') };
}
