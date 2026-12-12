/**
 * Typora's inline extensions, found in a run of text: `==highlight==`,
 * `^superscript^` and `~subscript~`.
 *
 * None of these is CommonMark, so the block parser keeps them as plain text
 * and the file keeps its delimiters byte for byte. A host draws them from
 * these ranges: Noto as decorations over its text nodes, `md serve` as HTML.
 * Emoji shortcodes are found here too, given a table to look names up in
 * (`@roobli/md/emoji` is GitHub's), so the scan stays free of the table.
 *
 * Offsets are code units into the text given, which is how ProseMirror and
 * `String.prototype.slice` both count.
 */

export type TyporaMarkKind = 'highlight' | 'superscript' | 'subscript' | 'emoji';

export interface TyporaMarkRange {
  readonly kind: TyporaMarkKind;
  /** The whole thing, delimiters included. */
  readonly from: number;
  readonly to: number;
  /** The inner text. */
  readonly innerFrom: number;
  readonly innerTo: number;
  /** Offsets of the backslashes in `\ ` escapes inside, which are not drawn. */
  readonly escapes: readonly number[];
  /** For an emoji, the character its name stands for. */
  readonly emoji?: string;
}

/*
 * `==text==` may span spaces, as Typora allows. `^text^` and `~text~` may
 * not: a caret or a tilde with a space after it is punctuation, not a mark,
 * and `~~struck~~` is strikethrough, which the parser already owns, so a
 * tilde next to another tilde is left alone. A space written `\ ` is the one
 * a mark may hold, as Typora's reference has it (`X~long\ text~`); the
 * backslash is source, hidden with the delimiters.
 *
 * Nor may they reach across CJK punctuation. Chinese and Japanese put no
 * space between the items of a list: `、`, `，`, `；` and `。` do that work,
 * so `M-1~M-6、D-1~D-5` is two ranges written with tildes, not `M-6、D-1`
 * set small. Typora draws it as a subscript and GitHub strikes it through;
 * a real one (`H~2~O`, `x~i,j~`, `T~最大~`) never holds such a mark. The
 * set is the CJK Symbols and Punctuation block and the fullwidth and
 * halfwidth punctuation, without the fullwidth letters and digits.
 */
const CJK_PUNCTUATION = '\\u3001-\\u303f\\uff01-\\uff0f\\uff1a-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65';
const HIGHLIGHT = /==([^=\n]+?)==/g;
const SUPERSCRIPT = new RegExp(`\\^((?:\\\\ |[^\\s^\\\\${CJK_PUNCTUATION}]|\\\\(?! ))+?)\\^`, 'g');
const SUBSCRIPT = new RegExp(`(^|[^~])~((?:\\\\ |[^\\s~\\\\${CJK_PUNCTUATION}]|\\\\(?! ))+?)~(?!~)`, 'g');

/*
 * `:smile:` is GitHub's emoji shortcode, which Typora draws as the emoji. A
 * name is letters, digits, `_`, `+` and `-`, and counts only when it is a
 * real name and stands apart from the words around it, so `a:b:c` and
 * `10:30:00` stay as they are.
 */
const EMOJI_NAME = /(^|[^\w:])(:([a-z0-9_+-]{1,40}):)(?![\w:])/gi;

function escapesIn(inner: string, start: number): number[] {
  const found: number[] = [];
  for (let index = inner.indexOf('\\ '); index >= 0; index = inner.indexOf('\\ ', index + 2)) found.push(start + index);
  return found;
}

/** Which of the three are read as marks; the rest stay as characters. */
export interface TyporaMarkKinds {
  readonly highlight: boolean;
  readonly superscript: boolean;
  readonly subscript: boolean;
}

export const ALL_MARK_KINDS: TyporaMarkKinds = { highlight: true, superscript: true, subscript: true };

export function typoraMarkRanges(
  text: string,
  kinds: TyporaMarkKinds = ALL_MARK_KINDS,
  emojiFor: (name: string) => string | undefined = () => undefined,
): TyporaMarkRange[] {
  const ranges: TyporaMarkRange[] = [];
  if (text.includes(':')) for (const match of text.matchAll(EMOJI_NAME)) {
    const emoji = emojiFor(match[3]!.toLowerCase());
    if (emoji === undefined) continue;
    const from = match.index + match[1]!.length;
    const to = from + match[2]!.length;
    ranges.push({ kind: 'emoji', from, to, innerFrom: to, innerTo: to, escapes: [], emoji });
  }
  if (kinds.highlight) for (const match of text.matchAll(HIGHLIGHT)) {
    const from = match.index;
    const inner = match[1]!;
    ranges.push({ kind: 'highlight', from, to: from + match[0].length, innerFrom: from + 2, innerTo: from + 2 + inner.length, escapes: [] });
  }
  if (kinds.superscript) for (const match of text.matchAll(SUPERSCRIPT)) {
    const from = match.index;
    const inner = match[1]!;
    ranges.push({ kind: 'superscript', from, to: from + match[0].length, innerFrom: from + 1, innerTo: from + 1 + inner.length, escapes: escapesIn(inner, from + 1) });
  }
  if (kinds.subscript) for (const match of text.matchAll(SUBSCRIPT)) {
    const lead = match[1]!;
    const inner = match[2]!;
    const from = match.index + lead.length;
    const length = match[0].length - lead.length;
    ranges.push({ kind: 'subscript', from, to: from + length, innerFrom: from + 1, innerTo: from + 1 + inner.length, escapes: escapesIn(inner, from + 1) });
  }
  ranges.sort((a, b) => a.from - b.from);
  // Marks do not nest here: the first to start wins and anything it covers is dropped.
  const kept: TyporaMarkRange[] = [];
  let reach = -1;
  for (const range of ranges) {
    if (range.from < reach) continue;
    kept.push(range);
    reach = range.to;
  }
  return kept;
}
