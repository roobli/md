import { describe, expect, it } from 'vitest';
import { ALL_MARK_KINDS, typoraMarkRanges } from './marks.js';

const kinds = (text: string) => typoraMarkRanges(text).map((range) => [range.kind, text.slice(range.innerFrom, range.innerTo)]);

describe('Typora inline marks', () => {
  it('finds a highlight, with the delimiters outside the inner text', () => {
    const text = 'the ==key point== here';
    const range = typoraMarkRanges(text)[0]!;
    expect(range.kind).toBe('highlight');
    expect(text.slice(range.from, range.to)).toBe('==key point==');
    expect(text.slice(range.innerFrom, range.innerTo)).toBe('key point');
  });

  it('finds superscript and subscript, which take no spaces', () => {
    expect(kinds('x^2^ and H~2~O')).toEqual([['superscript', '2'], ['subscript', '2']]);
    expect(kinds('a ^ b ^ c')).toEqual([]);
    expect(kinds('a ~ b ~ c')).toEqual([]);
  });

  it('reads tildes and carets on either side of CJK punctuation as ranges, not as marks', () => {
    expect(kinds('定位出 M-1~M-6、D-1~D-5、AT-7~AT-9、A-1~A-5 共 19 项')).toEqual([]);
    expect(kinds('第 3~5、8~10 页；2^3，4^5')).toEqual([]);
    expect(kinds('（1~3）与（5~7）')).toEqual([]);
    // A real one still is, between them or holding letters, digits, commas or ideographs.
    expect(kinds('1~3、H~2~O、x~i,j~、T~最大~ 与 2^10^')).toEqual([
      ['subscript', '2'], ['subscript', 'i,j'], ['subscript', '最大'], ['superscript', '10'],
    ]);
  });

  it('leaves strikethrough to the parser', () => {
    expect(kinds('~~struck~~ text')).toEqual([]);
    expect(kinds('~~struck~~ and H~2~O')).toEqual([['subscript', '2']]);
  });

  it('does not nest, and does not cross a line', () => {
    expect(kinds('==one ^two^ three==')).toEqual([['highlight', 'one ^two^ three']]);
    expect(kinds('==open\nclose==')).toEqual([]);
    expect(kinds('a == b == c')).toEqual([['highlight', ' b ']]);
  });

  it('returns nothing for a run with no marks', () => {
    expect(typoraMarkRanges('plain text, 3 = 3, a~b')).toEqual([]);
  });
});

describe('the three switches', () => {
  it('leave the characters alone for a mark that is turned off', () => {
    const text = 'a ==hit== and x^2^ and H~2~O';
    expect(typoraMarkRanges(text).map((range) => range.kind)).toEqual(['highlight', 'superscript', 'subscript']);
    expect(typoraMarkRanges(text, { highlight: false, superscript: true, subscript: true })
      .map((range) => range.kind)).toEqual(['superscript', 'subscript']);
    expect(typoraMarkRanges(text, { highlight: true, superscript: false, subscript: false })
      .map((range) => range.kind)).toEqual(['highlight']);
    expect(typoraMarkRanges(text, { highlight: false, superscript: false, subscript: false })).toEqual([]);
  });

  it('lets a sub- or superscript hold a space written as an escape, and hides the backslash', () => {
    const text = 'X~long\\ text~ and Y^a\\ b^ but not ~a b~';
    expect(kinds(text)).toEqual([['subscript', 'long\\ text'], ['superscript', 'a\\ b']]);
    const [sub] = typoraMarkRanges(text);
    expect(sub!.escapes.map((at) => text[at])).toEqual(['\\']);
  });

  it('reads an emoji shortcode only when it is a real name standing on its own', () => {
    const names: Record<string, string> = { smile: '\u{1F604}', '+1': '\u{1F44D}' };
    const emojiFor = (name: string) => names[name];
    const text = ':smile: :+1: :nope: 10:30:00 a:smile:b';
    const found = typoraMarkRanges(text, ALL_MARK_KINDS, emojiFor).filter((range) => range.kind === 'emoji');
    expect(found.map((range) => [text.slice(range.from, range.to), range.emoji])).toEqual([[':smile:', '\u{1F604}'], [':+1:', '\u{1F44D}']]);
  });
});
