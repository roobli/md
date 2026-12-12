import { describe, expect, it } from 'vitest';
import { joinSplit } from '../parse.js';
import { tryNativeSplit } from './native-scanner.js';
import { splitWithMicromark } from './micromark-backend.js';

/** Blank-line-naive splitter — the baseline Phase 1 must beat for fences. */
function blankLineNaive(text: string): string[] {
  return text.split(/\n\n+/).filter((chunk) => chunk.length > 0);
}

describe('tryNativeSplit', () => {
  it('returns empty split for empty input', () => {
    expect(tryNativeSplit('')).toEqual({ spans: [], leading: '', gaps: [], trailing: '' });
  });

  it('covers heading + paragraph + list with exact offsets', () => {
    const text = '# Title\n\nHello world\n\n- a\n- b\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual(['heading', 'paragraph', 'bullet-list']);
    expect(split!.spans[0]!.markdown).toBe('# Title');
    expect(split!.spans[0]!.start).toBe(0);
    expect(split!.spans[0]!.end).toBe('# Title'.length);
    expect(split!.spans[0]!.node).toBeNull();
  });

  it('keeps fenced code with internal blank lines as one block (beats blank-line-naive)', () => {
    const text = '```js\n\nconst x = 1;\n\n```\n';
    const naive = blankLineNaive(text);
    expect(naive.length).toBeGreaterThan(1); // naive fractures the fence

    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans).toHaveLength(1);
    expect(split!.spans[0]!.kind).toBe('fenced-code');
    expect(split!.spans[0]!.markdown.startsWith('```js')).toBe(true);
    expect(split!.spans[0]!.markdown.includes('\n\nconst x')).toBe(true);
  });

  it('keeps loose lists as one block across blank lines', () => {
    const text = '- one\n\n- two\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans).toHaveLength(1);
    expect(split!.spans[0]!.kind).toBe('bullet-list');
  });

  it('classifies ordered lists and setext headings', () => {
    const text = '1. alpha\n2. beta\n\nTitle\n=====\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual(['ordered-list', 'heading']);
  });

  it('Phase 15: setext --- after paragraph is heading (not thematic)', () => {
    const h2 = 'Hello\n---\n';
    const h2Split = tryNativeSplit(h2)!;
    expect(joinSplit(h2Split)).toBe(h2);
    expect(h2Split.spans.map((s) => s.kind)).toEqual(['heading']);
    expect(h2Split.spans[0]!.markdown).toBe('Hello\n---');

    const thenPara = 'a\n---\nb\n';
    const thenSplit = tryNativeSplit(thenPara)!;
    expect(joinSplit(thenSplit)).toBe(thenPara);
    expect(thenSplit.spans.map((s) => s.kind)).toEqual(['heading', 'paragraph']);
    expect(thenSplit.spans[0]!.markdown).toBe('a\n---');
    expect(thenSplit.spans[1]!.markdown).toBe('b');

    // === already worked; keep regression.
    const eq = 'Title\n===\n';
    const eqSplit = tryNativeSplit(eq)!;
    expect(joinSplit(eqSplit)).toBe(eq);
    expect(eqSplit.spans.map((s) => s.kind)).toEqual(['heading']);

    // Spaced thematic / star / underscore still thematic after a paragraph.
    for (const line of ['- - -', '***', '___'] as const) {
      const text = `Hello\n${line}\n`;
      const split = tryNativeSplit(text)!;
      expect(joinSplit(split)).toBe(text);
      expect(split.spans.map((s) => s.kind)).toEqual(['paragraph', 'thematic-break']);
    }

    // Standalone --- remains thematic (and frontmatter still opens on ---).
    const alone = '---\n';
    expect(tryNativeSplit(alone)!.spans.map((s) => s.kind)).toEqual(['thematic-break']);
  });

  it('Phase 16: mixed-marker nested lists stay one span (micromark parity)', () => {
    const orderedBullet = '1. outer\n   - nested\n2. outer two\n';
    const ob = tryNativeSplit(orderedBullet)!;
    expect(joinSplit(ob)).toBe(orderedBullet);
    expect(ob.spans.map((s) => s.kind)).toEqual(['ordered-list']);
    expect(ob.spans[0]!.markdown).toBe('1. outer\n   - nested\n2. outer two');

    const bulletOrdered = '- outer\n  1. nested\n- outer two\n';
    const bo = tryNativeSplit(bulletOrdered)!;
    expect(joinSplit(bo)).toBe(bulletOrdered);
    expect(bo.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(bo.spans[0]!.markdown).toBe('- outer\n  1. nested\n- outer two');

    const multi = '1. outer\n   - nested a\n   - nested b\n2. outer two\n';
    expect(tryNativeSplit(multi)!.spans.map((s) => s.kind)).toEqual(['ordered-list']);
    expect(tryNativeSplit(multi)!.spans[0]!.markdown).toBe(
      '1. outer\n   - nested a\n   - nested b\n2. outer two',
    );

    const deep = '1. outer\n   - nested\n     1. deep ordered\n2. outer two\n';
    expect(tryNativeSplit(deep)!.spans.map((s) => s.kind)).toEqual(['ordered-list']);
    expect(tryNativeSplit(deep)!.spans[0]!.markdown).toBe(
      '1. outer\n   - nested\n     1. deep ordered\n2. outer two',
    );

    // Blank then indented mixed nest stays in the list.
    const blankNest = '1. outer\n\n   - nested\n2. two\n';
    const bn = tryNativeSplit(blankNest)!;
    expect(joinSplit(bn)).toBe(blankNest);
    expect(bn.spans.map((s) => s.kind)).toEqual(['ordered-list']);
    expect(bn.spans[0]!.markdown).toBe('1. outer\n\n   - nested\n2. two');

    // Nested task under ordered stays ordered-list (kind follows outer siblings).
    const taskNest = '1. outer\n   - [ ] nested task\n2. two\n';
    expect(tryNativeSplit(taskNest)!.spans.map((s) => s.kind)).toEqual(['ordered-list']);

    // Insufficient indent: mixed marker starts a new list (micromark).
    const split2 = '1. a\n  - b\n';
    expect(tryNativeSplit(split2)!.spans.map((s) => s.kind)).toEqual([
      'ordered-list',
      'bullet-list',
    ]);
    const split0 = '1. a\n- b\n';
    expect(tryNativeSplit(split0)!.spans.map((s) => s.kind)).toEqual([
      'ordered-list',
      'bullet-list',
    ]);

    // Same-family nest still one span.
    const same = '- a\n  - b\n- c\n';
    expect(tryNativeSplit(same)!.spans.map((s) => s.kind)).toEqual(['bullet-list']);
  });

  it('counts a wiki link with a label as one cell, escaped or not', () => {
    for (const header of ['| a | [[x|y]] |', '| a | [[x\\|y]] |']) {
      const text = `${header}\n| --- | --- |\n| 1 | [[p|q]] |\n`;
      const split = tryNativeSplit(text)!;
      expect(joinSplit(split)).toBe(text);
      expect(split.spans.map((s) => s.kind)).toEqual(['table']);
    }
  });

  it('Phase 17: GFM table header/delimiter column-count parity', () => {
    // Delim cells < header → not a table (micromark paragraph).
    const fewer = '| a | b |\n| --- |\n| 1 | 2 |\n';
    const fewerSplit = tryNativeSplit(fewer)!;
    expect(joinSplit(fewerSplit)).toBe(fewer);
    expect(fewerSplit.spans.map((s) => s.kind)).toEqual(['paragraph']);
    expect(fewerSplit.spans[0]!.markdown).toBe('| a | b |\n| --- |\n| 1 | 2 |');

    // Delim cells > header → not a table.
    const more = '| a |\n| --- | --- |\n| 1 | 2 |\n';
    const moreSplit = tryNativeSplit(more)!;
    expect(joinSplit(moreSplit)).toBe(more);
    expect(moreSplit.spans.map((s) => s.kind)).toEqual(['paragraph']);
    expect(moreSplit.spans[0]!.markdown).toBe('| a |\n| --- | --- |\n| 1 | 2 |');

    // Matching counts → still one table span.
    const match = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';
    const matchSplit = tryNativeSplit(match)!;
    expect(joinSplit(matchSplit)).toBe(match);
    expect(matchSplit.spans.map((s) => s.kind)).toEqual(['table']);
    expect(matchSplit.spans[0]!.markdown).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |');

    // Ragged body with matching header/delim stays table (micromark parity).
    const ragged = '| a | b |\n| --- | --- |\n| 1 |\n';
    const raggedSplit = tryNativeSplit(ragged)!;
    expect(joinSplit(raggedSplit)).toBe(ragged);
    expect(raggedSplit.spans.map((s) => s.kind)).toEqual(['table']);
    expect(raggedSplit.spans[0]!.markdown).toBe('| a | b |\n| --- | --- |\n| 1 |');

    // Mismatched counts must not interrupt a preceding paragraph as a table.
    const interrupt = 'para\n| a | b |\n| --- |\n';
    const interruptSplit = tryNativeSplit(interrupt)!;
    expect(joinSplit(interruptSplit)).toBe(interrupt);
    expect(interruptSplit.spans.map((s) => s.kind)).toEqual(['paragraph']);
    expect(interruptSplit.spans[0]!.markdown).toBe('para\n| a | b |\n| --- |');
  });

  it('Phase 21: micromark list-steal pipe-less delimiters are not tables', () => {
    // `- | -` (marker + space) → paragraph + bullet list (micromark list-steal).
    const steal = 'a | b\n- | -\n1 | 2\n';
    const stealSplit = tryNativeSplit(steal)!;
    expect(joinSplit(stealSplit)).toBe(steal);
    expect(stealSplit.spans.map((s) => s.kind)).toEqual(['paragraph', 'bullet-list']);
    expect(stealSplit.spans[0]!.markdown).toBe('a | b');
    expect(stealSplit.spans[1]!.markdown).toBe('- | -\n1 | 2');

    // Single-dash cells with longer dashes still list-steal.
    const stealLong = 'a | b\n- | ---\n1 | 2\n';
    const stealLongSplit = tryNativeSplit(stealLong)!;
    expect(joinSplit(stealLongSplit)).toBe(stealLong);
    expect(stealLongSplit.spans.map((s) => s.kind)).toEqual(['paragraph', 'bullet-list']);

    // Indented (0–3 spaces) pipe-less list-steal.
    const indented = 'a | b\n  - | -\n  1 | 2\n';
    const indentedSplit = tryNativeSplit(indented)!;
    expect(joinSplit(indentedSplit)).toBe(indented);
    expect(indentedSplit.spans.map((s) => s.kind)).toEqual(['paragraph', 'bullet-list']);

    // Ordered list-steal (`1. | -`) — delimiter cells alone would look tabular,
    // but marker+space wins (engine already skipped via non-delim first cell;
    // keep the bullet path covered explicitly).
    const ordered = 'a | b\n1. | ---\nx | y\n';
    const orderedSplit = tryNativeSplit(ordered)!;
    expect(joinSplit(orderedSplit)).toBe(ordered);
    expect(orderedSplit.spans.map((s) => s.kind)).toEqual(['paragraph', 'ordered-list']);

    // Compact `-|-` (no marker+space) stays a table.
    const compact = 'a|b\n-|-\n1|2\n';
    const compactSplit = tryNativeSplit(compact)!;
    expect(joinSplit(compactSplit)).toBe(compact);
    expect(compactSplit.spans.map((s) => s.kind)).toEqual(['table']);
    expect(compactSplit.spans[0]!.markdown).toBe('a|b\n-|-\n1|2');

    // Leading-`|` delimiter stays a table.
    const leading = '| a | b |\n| - | - |\n| 1 | 2 |\n';
    const leadingSplit = tryNativeSplit(leading)!;
    expect(joinSplit(leadingSplit)).toBe(leading);
    expect(leadingSplit.spans.map((s) => s.kind)).toEqual(['table']);

    // Multi-dash pipe-optional (not a list marker) stays a table.
    const multi = 'a | b\n--- | ---\n1 | 2\n';
    const multiSplit = tryNativeSplit(multi)!;
    expect(joinSplit(multiSplit)).toBe(multi);
    expect(multiSplit.spans.map((s) => s.kind)).toEqual(['table']);
  });

  it('Phase 22: lazy only with open paragraph / complete link-def / ordered start≠1', () => {
    // Empty quote does not absorb unindented lazy (micromark).
    const emptyQ = '>\npara\n';
    const emptyQSplit = tryNativeSplit(emptyQ)!;
    expect(joinSplit(emptyQSplit)).toBe(emptyQ);
    expect(emptyQSplit.spans.map((s) => s.kind)).toEqual(['quote', 'paragraph']);
    expect(emptyQSplit.spans[0]!.markdown).toBe('>');
    expect(emptyQSplit.spans[1]!.markdown).toBe('para');

    // Marker-blank after content clears open paragraph — lazy stays outside.
    const blankThen = '> a\n>\npara\n';
    const blankThenSplit = tryNativeSplit(blankThen)!;
    expect(joinSplit(blankThenSplit)).toBe(blankThen);
    expect(blankThenSplit.spans.map((s) => s.kind)).toEqual(['quote', 'paragraph']);
    expect(blankThenSplit.spans[0]!.markdown).toBe('> a\n>');
    expect(blankThenSplit.spans[1]!.markdown).toBe('para');

    // Non-empty quote still lazy-continues (Phase 13).
    const quoteLazy = '> a\npara\n';
    expect(tryNativeSplit(quoteLazy)!.spans.map((s) => s.kind)).toEqual(['quote']);
    expect(tryNativeSplit(quoteLazy)!.spans[0]!.markdown).toBe('> a\npara');

    // Marker-only empty list item: unindented para is outside.
    for (const empty of ['-\npara\n', '*\npara\n', '+\npara\n', '1.\npara\n', '1)\npara\n', '- \npara\n']) {
      const split = tryNativeSplit(empty)!;
      expect(joinSplit(split)).toBe(empty);
      expect(split.spans.map((s) => s.kind)).toEqual([
        empty.startsWith('1') ? 'ordered-list' : 'bullet-list',
        'paragraph',
      ]);
    }

    // Indented content after empty item still nests; then lazy works.
    const indentThenLazy = '-\n  para\nlazy\n';
    const itl = tryNativeSplit(indentThenLazy)!;
    expect(joinSplit(itl)).toBe(indentThenLazy);
    expect(itl.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(itl.spans[0]!.markdown).toBe('-\n  para\nlazy');

    // Complete link-def: unindented / non-title indented stay outside.
    const defPara = '[a]: /url\npara\n';
    const defParaSplit = tryNativeSplit(defPara)!;
    expect(joinSplit(defParaSplit)).toBe(defPara);
    expect(defParaSplit.spans.map((s) => s.kind)).toEqual(['link-definition', 'paragraph']);
    expect(defParaSplit.spans[0]!.markdown).toBe('[a]: /url');

    const defNonTitle = '[a]: /url\n   not-title\n';
    const defNonTitleSplit = tryNativeSplit(defNonTitle)!;
    expect(joinSplit(defNonTitleSplit)).toBe(defNonTitle);
    expect(defNonTitleSplit.spans.map((s) => s.kind)).toEqual(['link-definition', 'paragraph']);
    expect(defNonTitleSplit.spans[0]!.markdown).toBe('[a]: /url');
    expect(defNonTitleSplit.spans[1]!.markdown).toBe('not-title');

    // Indented title still absorbed; same-line title blocks further continuation.
    const titled = '[a]: /url\n  "title"\n';
    expect(tryNativeSplit(titled)!.spans.map((s) => s.kind)).toEqual(['link-definition']);
    expect(tryNativeSplit(titled)!.spans[0]!.markdown).toBe('[a]: /url\n  "title"');
    const sameTitle = '[a]: /url "t"\npara\n';
    expect(tryNativeSplit(sameTitle)!.spans.map((s) => s.kind)).toEqual([
      'link-definition',
      'paragraph',
    ]);

    // Footnote lazy unchanged (Phase 14).
    const fn = '[^1]: first\nlazy line\n';
    expect(tryNativeSplit(fn)!.spans.map((s) => s.kind)).toEqual(['footnote-definition']);
    expect(tryNativeSplit(fn)!.spans[0]!.markdown).toBe('[^1]: first\nlazy line');

    // Ordered list start ≠ 1 does not interrupt a paragraph.
    const noInterrupt = 'para\n2. still para\n';
    const noInterruptSplit = tryNativeSplit(noInterrupt)!;
    expect(joinSplit(noInterruptSplit)).toBe(noInterrupt);
    expect(noInterruptSplit.spans.map((s) => s.kind)).toEqual(['paragraph']);
    expect(noInterruptSplit.spans[0]!.markdown).toBe('para\n2. still para');

    // Start 1 still interrupts.
    const yesInterrupt = 'para\n1. item\n';
    const yesInterruptSplit = tryNativeSplit(yesInterrupt)!;
    expect(joinSplit(yesInterruptSplit)).toBe(yesInterrupt);
    expect(yesInterruptSplit.spans.map((s) => s.kind)).toEqual(['paragraph', 'ordered-list']);

    // Empty ordered + para + start≠2 stays one paragraph after the list.
    const emptyThen = '1.\npara\n2. b\n';
    const emptyThenSplit = tryNativeSplit(emptyThen)!;
    expect(joinSplit(emptyThenSplit)).toBe(emptyThen);
    expect(emptyThenSplit.spans.map((s) => s.kind)).toEqual(['ordered-list', 'paragraph']);
    expect(emptyThenSplit.spans[0]!.markdown).toBe('1.');
    expect(emptyThenSplit.spans[1]!.markdown).toBe('para\n2. b');
  });

  it('ends lazy continuation after a heading, fence or nested quote', () => {
    const cases: Array<[string, string[]]> = [
      ['> # heading\nlazy\n', ['quote', 'paragraph']],
      ['- # heading\nlazy\n', ['bullet-list', 'paragraph']],
      ['> ```\n> x\nlazy\n', ['quote', 'paragraph']],
      ['> > nest\nlazy\n', ['quote']],
      ['> > # h\nlazy\n', ['quote', 'paragraph']],
    ];
    for (const [text, kinds] of cases) {
      const split = tryNativeSplit(text)!;
      expect(joinSplit(split)).toBe(text);
      expect(split.spans.map((s) => s.kind)).toEqual(kinds);
    }

    // A list item whose own content is a paragraph still continues lazily.
    const listPara = '> - foo\nbar\n';
    expect(tryNativeSplit(listPara)!.spans.map((s) => s.kind)).toEqual(['quote']);
    const headingItem = '> - # h\nbar\n';
    expect(tryNativeSplit(headingItem)!.spans.map((s) => s.kind)).toEqual(['quote', 'paragraph']);
  });

  it('keeps a link definition inside an open paragraph', () => {
    const text = 'foo\n[bar]: /url\n';
    const split = tryNativeSplit(text)!;
    expect(joinSplit(split)).toBe(text);
    expect(split.spans.map((s) => s.kind)).toEqual(['paragraph']);
    expect(split.spans[0]!.markdown).toBe('foo\n[bar]: /url');

    const footnote = 'foo\n[^1]: note\n';
    const fnSplit = tryNativeSplit(footnote)!;
    expect(joinSplit(fnSplit)).toBe(footnote);
    expect(fnSplit.spans.map((s) => s.kind)).toEqual(['paragraph']);
  });

  it('agrees with micromark on the lazy-continuation and definition cases', () => {
    const cases = [
      '> # heading\nlazy\n',
      '- # heading\nlazy\n',
      '> ```\n> x\nlazy\n',
      '> > nest\nlazy\n',
      'foo\n[bar]: /url\n',
      '> - # h\nbar\n',
    ];
    for (const text of cases) {
      const native = tryNativeSplit(text)!;
      const reference = splitWithMicromark(text);
      expect(
        native.spans.map((s) => [s.kind, s.markdown]),
        text,
      ).toEqual(reference.spans.map((s) => [s.kind, s.markdown]));
    }
  });

  it('Phase 19: same-indent mixed bullet/delimiter opens a new list', () => {
    // Different bullets at sibling indent → separate lists (micromark).
    const dashPlus = '- a\n+ b\n';
    const dp = tryNativeSplit(dashPlus)!;
    expect(joinSplit(dp)).toBe(dashPlus);
    expect(dp.spans.map((s) => s.kind)).toEqual(['bullet-list', 'bullet-list']);
    expect(dp.spans[0]!.markdown).toBe('- a');
    expect(dp.spans[1]!.markdown).toBe('+ b');
    expect(dp.gaps).toEqual(['\n']);

    const three = '- a\n+ b\n* c\n';
    const th = tryNativeSplit(three)!;
    expect(joinSplit(th)).toBe(three);
    expect(th.spans.map((s) => s.kind)).toEqual([
      'bullet-list',
      'bullet-list',
      'bullet-list',
    ]);
    expect(th.spans.map((s) => s.markdown)).toEqual(['- a', '+ b', '* c']);

    // Ordered delimiter change (`.` vs `)`) at sibling indent → new list.
    const delim = '1. a\n2) b\n';
    const d = tryNativeSplit(delim)!;
    expect(joinSplit(d)).toBe(delim);
    expect(d.spans.map((s) => s.kind)).toEqual(['ordered-list', 'ordered-list']);
    expect(d.spans[0]!.markdown).toBe('1. a');
    expect(d.spans[1]!.markdown).toBe('2) b');

    // Loose list with blank + different bullet still splits.
    const loose = '- a\n\n+ b\n';
    const lo = tryNativeSplit(loose)!;
    expect(joinSplit(lo)).toBe(loose);
    expect(lo.spans.map((s) => s.kind)).toEqual(['bullet-list', 'bullet-list']);
    expect(lo.gaps).toEqual(['\n\n']);

    // Task lists follow the same sibling-marker rule.
    const tasks = '- [ ] a\n+ [x] b\n';
    const tk = tryNativeSplit(tasks)!;
    expect(joinSplit(tk)).toBe(tasks);
    expect(tk.spans.map((s) => s.kind)).toEqual(['task-list', 'task-list']);

    // Same bullet siblings stay one span; same ordered delimiter stays one.
    expect(tryNativeSplit('- a\n- b\n')!.spans.map((s) => s.kind)).toEqual([
      'bullet-list',
    ]);
    expect(tryNativeSplit('1. a\n2. b\n')!.spans.map((s) => s.kind)).toEqual([
      'ordered-list',
    ]);

    // Phase 16 unchanged: indented mixed nest stays one span.
    const nest = '- a\n  + b\n- c\n';
    const n = tryNativeSplit(nest)!;
    expect(joinSplit(n)).toBe(nest);
    expect(n.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(n.spans[0]!.markdown).toBe('- a\n  + b\n- c');

    // After a same-family nest, a sibling with a different bullet still splits.
    const nestThenMix = '- a\n  - b\n+ c\n';
    const nm = tryNativeSplit(nestThenMix)!;
    expect(joinSplit(nm)).toBe(nestThenMix);
    expect(nm.spans.map((s) => s.kind)).toEqual(['bullet-list', 'bullet-list']);
    expect(nm.spans[0]!.markdown).toBe('- a\n  - b');
    expect(nm.spans[1]!.markdown).toBe('+ c');
  });

  it('natively splits GFM tables with exact offsets', () => {
    const text = '| a | b |\n| - | - |\n| 1 | 2 |\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans).toHaveLength(1);
    expect(split!.spans[0]!.kind).toBe('table');
    expect(split!.spans[0]!.start).toBe(0);
    expect(split!.spans[0]!.end).toBe('| a | b |\n| - | - |\n| 1 | 2 |'.length);
    expect(split!.spans[0]!.markdown).toBe('| a | b |\n| - | - |\n| 1 | 2 |');
    expect(split!.spans[0]!.node).toBeNull();
    expect(split!.trailing).toBe('\n');
  });

  it('natively splits pipe-optional tables and multi-row bodies', () => {
    const text = 'a | b\n--- | ---\n1 | 2\n3 | 4\n\nAfter\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual(['table', 'paragraph']);
    expect(split!.spans[0]!.markdown).toBe('a | b\n--- | ---\n1 | 2\n3 | 4');
    expect(split!.spans[1]!.markdown).toBe('After');
  });

  it('natively splits task lists (bullet + ordered) with exact offsets', () => {
    const bullet = '- [ ] todo\n- [x] done\n';
    const bulletSplit = tryNativeSplit(bullet);
    expect(bulletSplit).not.toBeNull();
    expect(joinSplit(bulletSplit!)).toBe(bullet);
    expect(bulletSplit!.spans).toHaveLength(1);
    expect(bulletSplit!.spans[0]!.kind).toBe('task-list');
    expect(bulletSplit!.spans[0]!.start).toBe(0);
    expect(bulletSplit!.spans[0]!.end).toBe('- [ ] todo\n- [x] done'.length);
    expect(bulletSplit!.spans[0]!.node).toBeNull();

    const ordered = '1. [ ] one\n2. [X] two\n';
    const orderedSplit = tryNativeSplit(ordered);
    expect(orderedSplit).not.toBeNull();
    expect(joinSplit(orderedSplit!)).toBe(ordered);
    expect(orderedSplit!.spans[0]!.kind).toBe('task-list');
  });

  it('keeps loose task lists as one block; mixed checkbox → task-list', () => {
    const loose = '- [ ] a\n\n- [ ] b\n';
    const looseSplit = tryNativeSplit(loose);
    expect(looseSplit).not.toBeNull();
    expect(joinSplit(looseSplit!)).toBe(loose);
    expect(looseSplit!.spans).toHaveLength(1);
    expect(looseSplit!.spans[0]!.kind).toBe('task-list');

    const mixed = '- normal\n- [ ] mixed\n';
    const mixedSplit = tryNativeSplit(mixed);
    expect(mixedSplit).not.toBeNull();
    expect(mixedSplit!.spans[0]!.kind).toBe('task-list');
  });

  it('handles heading + table + task list in one native pass', () => {
    const text = '# Hi\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n- [ ] t\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual(['heading', 'table', 'task-list']);
    expect(split!.spans[1]!.start).toBe(6);
    expect(split!.spans[1]!.end).toBe(35);
    expect(split!.spans[2]!.start).toBe(37);
    expect(split!.spans[2]!.end).toBe(44);
  });

  it('natively splits YAML frontmatter with exact offsets', () => {
    const text = '---\ntitle: t\nauthor: a\n---\n\nHi\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual(['frontmatter', 'paragraph']);
    expect(split!.spans[0]!.start).toBe(0);
    expect(split!.spans[0]!.end).toBe('---\ntitle: t\nauthor: a\n---'.length);
    expect(split!.spans[0]!.markdown).toBe('---\ntitle: t\nauthor: a\n---');
    expect(split!.spans[0]!.node).toBeNull();
  });

  it('splits tight adjacent quotes across an unprefixed blank (CommonMark ex. 231)', () => {
    const text = '> 普通引用\n> second line\n\n> [!NOTE]\n> 显式 callout\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual(['quote', 'quote']);
    expect(split!.spans[0]!.markdown).toBe('> 普通引用\n> second line');
    expect(split!.spans[1]!.markdown).toBe('> [!NOTE]\n> 显式 callout');
    expect(split!.gaps).toEqual(['\n\n']);
  });

  it('keeps one quote when blank lines carry the > marker', () => {
    const text = '> foo\n>\n> bar\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans).toHaveLength(1);
    expect(split!.spans[0]!.kind).toBe('quote');
    expect(split!.spans[0]!.markdown).toBe('> foo\n>\n> bar');
  });

  it('keeps CommonMark lazy continuation inside quotes (Phase 13)', () => {
    const para = '> foo\nbar\n\nAfter\n';
    const paraSplit = tryNativeSplit(para)!;
    expect(joinSplit(paraSplit)).toBe(para);
    expect(paraSplit.spans.map((s) => s.kind)).toEqual(['quote', 'paragraph']);
    expect(paraSplit.spans[0]!.markdown).toBe('> foo\nbar');

    const list = '> - foo\nbar\n\nAfter\n';
    const listSplit = tryNativeSplit(list)!;
    expect(joinSplit(listSplit)).toBe(list);
    expect(listSplit.spans.map((s) => s.kind)).toEqual(['quote', 'paragraph']);
    expect(listSplit.spans[0]!.markdown).toBe('> - foo\nbar');

    const setext = '> foo\n===\n\nAfter\n';
    const setextSplit = tryNativeSplit(setext)!;
    expect(setextSplit.spans.map((s) => s.kind)).toEqual(['quote', 'paragraph']);
    expect(setextSplit.spans[0]!.markdown).toBe('> foo\n===');

    // Block starts still end the quote (micromark parity).
    const hr = '> foo\n---\n\nAfter\n';
    expect(tryNativeSplit(hr)!.spans.map((s) => s.kind)).toEqual([
      'quote',
      'thematic-break',
      'paragraph',
    ]);
    const atx = '> foo\n# bar\n\nAfter\n';
    expect(tryNativeSplit(atx)!.spans.map((s) => s.kind)).toEqual([
      'quote',
      'heading',
      'paragraph',
    ]);
    const outerList = '> - foo\n- bar\n\nAfter\n';
    expect(tryNativeSplit(outerList)!.spans.map((s) => s.kind)).toEqual([
      'quote',
      'bullet-list',
      'paragraph',
    ]);
  });

  it('keeps CommonMark lazy continuation inside lists (Phase 13)', () => {
    const bullet = '- foo\nbar\n\nAfter\n';
    const bulletSplit = tryNativeSplit(bullet)!;
    expect(joinSplit(bulletSplit)).toBe(bullet);
    expect(bulletSplit.spans.map((s) => s.kind)).toEqual(['bullet-list', 'paragraph']);
    expect(bulletSplit.spans[0]!.markdown).toBe('- foo\nbar');

    const ordered = '1. foo\nbar\n\nAfter\n';
    const orderedSplit = tryNativeSplit(ordered)!;
    expect(orderedSplit.spans.map((s) => s.kind)).toEqual(['ordered-list', 'paragraph']);
    expect(orderedSplit.spans[0]!.markdown).toBe('1. foo\nbar');

    const nested = '- foo\n  - bar\nbaz\n\nAfter\n';
    const nestedSplit = tryNativeSplit(nested)!;
    expect(nestedSplit.spans.map((s) => s.kind)).toEqual(['bullet-list', 'paragraph']);
    expect(nestedSplit.spans[0]!.markdown).toBe('- foo\n  - bar\nbaz');

    // A following list marker is a new block, not lazy text.
    const two = '- foo\n- bar\n';
    expect(tryNativeSplit(two)!.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(tryNativeSplit(two)!.spans[0]!.markdown).toBe('- foo\n- bar');
  });

  it('Phase 14: footnote/link-def lazy continuation', () => {
    const fn = '[^1]: first\nlazy line\n';
    const fnSplit = tryNativeSplit(fn)!;
    expect(joinSplit(fnSplit)).toBe(fn);
    expect(fnSplit.spans.map((s) => s.kind)).toEqual(['footnote-definition']);
    expect(fnSplit.spans[0]!.markdown).toBe('[^1]: first\nlazy line');

    // Indented title/body still works; blank still ends the definition.
    const titled = '[foo]: /url\n  "title"\n\nAfter\n';
    const titledSplit = tryNativeSplit(titled)!;
    expect(joinSplit(titledSplit)).toBe(titled);
    expect(titledSplit.spans.map((s) => s.kind)).toEqual(['link-definition', 'paragraph']);
    expect(titledSplit.spans[0]!.markdown).toBe('[foo]: /url\n  "title"');

    // A following block start is not lazy-absorbed.
    const atx = '[^1]: first\n# Heading\n';
    expect(tryNativeSplit(atx)!.spans.map((s) => s.kind)).toEqual([
      'footnote-definition',
      'heading',
    ]);

    // Adjacent definitions stay separate spans (not absorbed as lazy text).
    const twoLinks = '[alpha]: https://example.com/alpha "Alpha Title"\n[shortcut]: https://example.com/shortcut\n';
    const twoSplit = tryNativeSplit(twoLinks)!;
    expect(joinSplit(twoSplit)).toBe(twoLinks);
    expect(twoSplit.spans.map((s) => s.kind)).toEqual([
      'link-definition',
      'link-definition',
    ]);
    expect(twoSplit.spans[0]!.markdown).toBe('[alpha]: https://example.com/alpha "Alpha Title"');
    expect(twoSplit.spans[1]!.markdown).toBe('[shortcut]: https://example.com/shortcut');
  });

  it('Phase 14: GFM tables interrupt paragraphs', () => {
    const text = 'para\n| a | b |\n| --- | --- |\n';
    const split = tryNativeSplit(text)!;
    expect(joinSplit(split)).toBe(text);
    expect(split.spans.map((s) => s.kind)).toEqual(['paragraph', 'table']);
    expect(split.spans[0]!.markdown).toBe('para');
    expect(split.spans[1]!.markdown).toBe('| a | b |\n| --- | --- |');

    // Lone pipe lines without a delimiter row stay in the paragraph.
    const pipes = 'para\n| not a table\n';
    const pipesSplit = tryNativeSplit(pipes)!;
    expect(pipesSplit.spans.map((s) => s.kind)).toEqual(['paragraph']);
    expect(pipesSplit.spans[0]!.markdown).toBe('para\n| not a table');
  });

  it('Phase 14: list continues after blank when next content is indented', () => {
    const table = '- item\n\n  | a | b |\n  | - | - |\n  | 1 | 2 |\n';
    const tableSplit = tryNativeSplit(table)!;
    expect(joinSplit(tableSplit)).toBe(table);
    expect(tableSplit.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(tableSplit.spans[0]!.markdown).toBe(
      '- item\n\n  | a | b |\n  | - | - |\n  | 1 | 2 |',
    );

    const code = '1. hi\n\n    code\n    more\n';
    const codeSplit = tryNativeSplit(code)!;
    expect(joinSplit(codeSplit)).toBe(code);
    expect(codeSplit.spans.map((s) => s.kind)).toEqual(['ordered-list']);
    expect(codeSplit.spans[0]!.markdown).toBe('1. hi\n\n    code\n    more');

    // Unindented content after a blank still ends the list.
    const after = '- item\n\nAfter\n';
    expect(tryNativeSplit(after)!.spans.map((s) => s.kind)).toEqual([
      'bullet-list',
      'paragraph',
    ]);
  });

    it('natively splits display math $$ with exact offsets', () => {
    const text = '$$\n\\sum_i x_i\n$$\n\nAfter\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual(['display-math', 'paragraph']);
    expect(split!.spans[0]!.start).toBe(0);
    expect(split!.spans[0]!.end).toBe('$$\n\\sum_i x_i\n$$'.length);
    expect(split!.spans[0]!.node).toBeNull();
    // Same-line $$…$$ stays a paragraph (inline), not display-math.
    const inline = tryNativeSplit('$$x = 1$$\n');
    expect(inline!.spans.map((s) => s.kind)).toEqual(['paragraph']);
  });

  it('natively splits HTML blocks (type 1/2/6/7) with exact offsets', () => {
    const div = '<div>\nHi\n</div>\n\nAfter\n';
    const divSplit = tryNativeSplit(div);
    expect(divSplit).not.toBeNull();
    expect(joinSplit(divSplit!)).toBe(div);
    expect(divSplit!.spans.map((s) => s.kind)).toEqual(['html', 'paragraph']);
    expect(divSplit!.spans[0]!.markdown).toBe('<div>\nHi\n</div>');
    expect(divSplit!.spans[0]!.start).toBe(0);
    expect(divSplit!.spans[0]!.end).toBe('<div>\nHi\n</div>'.length);

    const comment = '<!-- c\nspanning\n-->\n';
    const commentSplit = tryNativeSplit(comment);
    expect(commentSplit!.spans[0]!.kind).toBe('html');
    expect(commentSplit!.spans[0]!.markdown).toBe('<!-- c\nspanning\n-->');

    const script = '<script>\nalert(1)\n</script>\n';
    expect(tryNativeSplit(script)!.spans[0]!.kind).toBe('html');

    // Type 7 continues until blank line.
    const br = '<br/>\nHi\n';
    const brSplit = tryNativeSplit(br);
    expect(brSplit!.spans).toHaveLength(1);
    expect(brSplit!.spans[0]!.kind).toBe('html');
    expect(brSplit!.spans[0]!.markdown).toBe('<br/>\nHi');
  });

  it('natively splits link and footnote definitions with exact offsets', () => {
    const link = '[id]: https://example.com\n\nUse [id]\n';
    const linkSplit = tryNativeSplit(link);
    expect(linkSplit).not.toBeNull();
    expect(joinSplit(linkSplit!)).toBe(link);
    expect(linkSplit!.spans.map((s) => s.kind)).toEqual(['link-definition', 'paragraph']);
    expect(linkSplit!.spans[0]!.start).toBe(0);
    expect(linkSplit!.spans[0]!.end).toBe('[id]: https://example.com'.length);
    expect(linkSplit!.spans[0]!.node).toBeNull();

    const titled = '[foo]: /url\n  "title"\n';
    const titledSplit = tryNativeSplit(titled);
    expect(titledSplit!.spans[0]!.kind).toBe('link-definition');
    expect(titledSplit!.spans[0]!.markdown).toBe('[foo]: /url\n  "title"');

    const fn = '[^note]: line1\n  line2\n\nPara\n';
    const fnSplit = tryNativeSplit(fn);
    expect(fnSplit!.spans.map((s) => s.kind)).toEqual(['footnote-definition', 'paragraph']);
    expect(fnSplit!.spans[0]!.markdown).toBe('[^note]: line1\n  line2');
  });

  it('natively splits indented code with exact offsets (beats paragraph mislabel)', () => {
    const single = '    indented();\n';
    const singleSplit = tryNativeSplit(single);
    expect(singleSplit).not.toBeNull();
    expect(joinSplit(singleSplit!)).toBe(single);
    expect(singleSplit!.spans).toHaveLength(1);
    expect(singleSplit!.spans[0]!.kind).toBe('indented-code');
    expect(singleSplit!.spans[0]!.start).toBe(0);
    expect(singleSplit!.spans[0]!.end).toBe('    indented();'.length);
    expect(singleSplit!.spans[0]!.markdown).toBe('    indented();');
    expect(singleSplit!.spans[0]!.node).toBeNull();

    // Tab indent counts as ≥4.
    const tabbed = '\ttabbed\n';
    expect(tryNativeSplit(tabbed)!.spans[0]!.kind).toBe('indented-code');

    // Internal blank between indented chunks stays one block (micromark parity).
    const multi = '    a\n\n    b\n';
    const multiSplit = tryNativeSplit(multi);
    expect(joinSplit(multiSplit!)).toBe(multi);
    expect(multiSplit!.spans).toHaveLength(1);
    expect(multiSplit!.spans[0]!.kind).toBe('indented-code');
    expect(multiSplit!.spans[0]!.markdown).toBe('    a\n\n    b');

    // After a paragraph + blank → indented-code, not paragraph.
    const after = 'Para\n\n    code\n';
    const afterSplit = tryNativeSplit(after);
    expect(joinSplit(afterSplit!)).toBe(after);
    expect(afterSplit!.spans.map((s) => s.kind)).toEqual(['paragraph', 'indented-code']);
    expect(afterSplit!.spans[1]!.markdown).toBe('    code');

    // Does not interrupt a paragraph (CommonMark).
    const lazy = 'foo\n    bar\n';
    const lazySplit = tryNativeSplit(lazy);
    expect(lazySplit!.spans.map((s) => s.kind)).toEqual(['paragraph']);
    expect(lazySplit!.spans[0]!.markdown).toBe('foo\n    bar');

    // 4-space list / fence-looking lines are indented-code, not list/fence.
    expect(tryNativeSplit('    - not list\n')!.spans[0]!.kind).toBe('indented-code');
    expect(tryNativeSplit('    ```\n    notfence\n')!.spans[0]!.kind).toBe('indented-code');

    // 3 spaces remain a paragraph (not indented-code); Phase 10 drops the
    // prefix from the span (micromark parity).
    const three = tryNativeSplit('   three\n')!;
    expect(three.spans[0]!.kind).toBe('paragraph');
    expect(three.leading).toBe('   ');
    expect(three.spans[0]!.markdown).toBe('three');
    expect(three.spans[0]!.start).toBe(3);
  });

  it('Phase 10: line-prefix offsets match micromark (spaces → leading/gap)', () => {
    const heading = tryNativeSplit('  # Title\n')!;
    expect(joinSplit(heading)).toBe('  # Title\n');
    expect(heading.leading).toBe('  ');
    expect(heading.spans[0]!.kind).toBe('heading');
    expect(heading.spans[0]!.start).toBe(2);
    expect(heading.spans[0]!.markdown).toBe('# Title');

    const listAfter = tryNativeSplit('# first\n\n  - item\n')!;
    expect(joinSplit(listAfter)).toBe('# first\n\n  - item\n');
    expect(listAfter.spans.map((s) => s.kind)).toEqual(['heading', 'bullet-list']);
    expect(listAfter.gaps[0]).toBe('\n\n  ');
    expect(listAfter.spans[1]!.markdown).toBe('- item');
    expect(listAfter.spans[1]!.start).toBe(11);

    const quote = tryNativeSplit('   > hi\n')!;
    expect(quote.leading).toBe('   ');
    expect(quote.spans[0]!.markdown).toBe('> hi');

    const fence = tryNativeSplit('  ```\ncode\n```\n')!;
    expect(fence.leading).toBe('  ');
    expect(fence.spans[0]!.markdown).toBe('```\ncode\n```');

    const table = tryNativeSplit('   | a | b |\n   | - | - |\n')!;
    expect(table.leading).toBe('   ');
    expect(table.spans[0]!.markdown.startsWith('| a | b |')).toBe(true);

    const para = tryNativeSplit('  foo\n  bar\n')!;
    expect(para.leading).toBe('  ');
    expect(para.spans[0]!.markdown).toBe('foo\n  bar');

    // HTML and indented-code keep their opening bytes (micromark parity).
    const html = tryNativeSplit('  <!-- c -->\n')!;
    expect(html.leading).toBe('');
    expect(html.spans[0]!.markdown).toBe('  <!-- c -->');

    const indented = tryNativeSplit('    code();\n')!;
    expect(indented.leading).toBe('');
    expect(indented.spans[0]!.kind).toBe('indented-code');
    expect(indented.spans[0]!.markdown).toBe('    code();');
  });

  it('handles frontmatter + math + html + defs in one native pass', () => {
    const text =
      '---\ntitle: t\n---\n\n# H\n\n$$\na+b\n$$\n\n<div>\nx\n</div>\n\n[ref]: https://ex.com\n\n[^a]: note\n';
    const split = tryNativeSplit(text);
    expect(split).not.toBeNull();
    expect(joinSplit(split!)).toBe(text);
    expect(split!.spans.map((s) => s.kind)).toEqual([
      'frontmatter',
      'heading',
      'display-math',
      'html',
      'link-definition',
      'footnote-definition',
    ]);
    expect(split!.spans.every((s) => s.node === null)).toBe(true);
  });

  it('Phase 20: marker-only empty item + blank puts structural outside', () => {
    // Bare `-` / `1.` at EOL are list items (CommonMark); `-foo` is not.
    expect(tryNativeSplit('-\n')!.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(tryNativeSplit('-\n')!.spans[0]!.markdown).toBe('-');
    expect(tryNativeSplit('1.\n')!.spans.map((s) => s.kind)).toEqual(['ordered-list']);
    expect(tryNativeSplit('-foo\n')!.spans[0]!.kind).toBe('paragraph');

    // Empty + blank + structural → structural outside (micromark parity).
    const quote = tryNativeSplit('-\n\n  > quote\n')!;
    expect(quote.spans.map((s) => s.kind)).toEqual(['bullet-list', 'quote']);
    expect(quote.spans[0]!.markdown).toBe('-');
    expect(quote.spans[1]!.markdown).toBe('> quote');

    const heading = tryNativeSplit('-\n\n  ## Inside\n')!;
    expect(heading.spans.map((s) => s.kind)).toEqual(['bullet-list', 'heading']);

    const fence = tryNativeSplit('-\n\n  ```\n  code\n  ```\n')!;
    expect(fence.spans.map((s) => s.kind)).toEqual(['bullet-list', 'fenced-code']);

    const hr = tryNativeSplit('-\n\n  ---\n')!;
    expect(hr.spans.map((s) => s.kind)).toEqual(['bullet-list', 'thematic-break']);

    const table = tryNativeSplit('-\n\n  | a |\n  | - |\n  | 1 |\n')!;
    expect(table.spans.map((s) => s.kind)).toEqual(['bullet-list', 'table']);

    // Mid-list: empty sibling stays in the same list; structural outside;
    // following marker starts a new list (micromark).
    const mid = tryNativeSplit('- first\n\n-\n\n  > quote\n\n- last\n')!;
    expect(mid.spans.map((s) => s.kind)).toEqual(['bullet-list', 'quote', 'bullet-list']);
    expect(mid.spans[0]!.markdown).toBe('- first\n\n-');
    expect(mid.spans[1]!.markdown).toBe('> quote');
    expect(mid.spans[2]!.markdown).toBe('- last');

    const midOrdered = tryNativeSplit('1. a\n\n2.\n\n   > q\n\n3. c\n')!;
    expect(midOrdered.spans.map((s) => s.kind)).toEqual(['ordered-list', 'quote', 'ordered-list']);
    expect(midOrdered.spans[0]!.markdown).toBe('1. a\n\n2.');

    // Non-empty + blank + structural still nests inside (Phase 14).
    const nested = tryNativeSplit('- text\n\n  > quote\n')!;
    expect(nested.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(nested.spans[0]!.markdown).toBe('- text\n\n  > quote');

    // Tight empty + structural stays inside (no blank).
    const tight = tryNativeSplit('-\n  > quote\n')!;
    expect(tight.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(tight.spans[0]!.markdown).toBe('-\n  > quote');

    // Empty then sibling item stays one loose list.
    const siblings = tryNativeSplit('-\n\n- next\n')!;
    expect(siblings.spans.map((s) => s.kind)).toEqual(['bullet-list']);
    expect(siblings.spans[0]!.markdown).toBe('-\n\n- next');

    // Thematic `---` / `***` still not list items.
    expect(tryNativeSplit('---\n')!.spans[0]!.kind).toBe('thematic-break');
    expect(tryNativeSplit('***\n')!.spans[0]!.kind).toBe('thematic-break');
  });

});
