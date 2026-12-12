# @roobli/md

A Markdown engine for editors that must not rewrite the file.

`@roobli/md` splits a document into top-level blocks with exact byte offsets
and keeps the gaps between them. A host can then re-parse only the part that
changed, and save by slicing every untouched block straight from the original
source instead of re-serializing it. It is the engine under
[Noto](https://github.com/roobli/Noto), and it has no dependency on any editor
or UI.

AGPL-3.0-only, as Noto and `@roobli/vault` are. Releases up to 0.1.24 were
published under MIT and stay available under it.

## What it guarantees

- **Byte-exact identity.** Parse a document, serialize it with every block
  untouched, and you get the same bytes back: line endings, BOM, trailing
  whitespace and odd gaps included. Noto's docs site checks this on every page
  it publishes.
- **Stable spans.** Every block carries its `start` and `end` in the source,
  its kind, and the literal gap before it.
- **Local reparse.** `reparseBlocks` and `reparseFromText` rebuild only the
  window around an edit; blocks outside it keep their identity. The window is
  pinned at both edges, so the result is always what a whole parse would say;
  an edit that runs past it (an unclosed fence) is read on to the end.
  `serializeDocument` builds its next document the same way.
- **One dialect.** CommonMark plus GFM tables, task lists and strikethrough,
  `$`/`$$` math, YAML frontmatter, footnotes, callouts, wiki links and
  CJK-friendly emphasis. Behaviour is checked against micromark for parity.

## Status

`0.1.x`: Noto's default engine since Noto `v0.0.2-alpha.112`, and its only
one since the micromark fallback was removed
([roobli/Noto#332](https://github.com/roobli/Noto/pull/332)). Noto `v0.0.3`
ships `0.1.20`. The API may still change before 1.0; every change is in
the [changelog](CHANGELOG.md). Published to npm once the contract reaches v1;
until then, install from a tag.

On a synthetic corpus, the native scanner splits a medium document in about
4.5 ms and a large one in about 14.5 ms, against about 304 ms and 1.5 s for
micromark ([bench](docs/design/bench.md)).

Design notes: [vision](docs/design/vision.md) ·
[roadmap](docs/design/roadmap.md) · [contract](docs/design/contract-v0.md) ·
[Noto bridge](docs/design/noto-bridge.md) ·
[Typora interop notes](docs/design/typora-notes.md)

## Install

```
pnpm add github:roobli/md#v0.1.26
```

Pin a tag: `main` moves. A host that runs install scripts may need to allow
this package's `prepare` step, which builds `dist/` with `tsc`.

## Usage

```ts
import {
  parseBlocks,
  parseDocument,
  reparseBlocks,
  reparseFromText,
  serializeDocument,
  identityUnits,
  replaceBlock,
} from "@roobli/md";

const split = parseBlocks("# Hello\n\nWorld\n");
// split.spans[0].kind === "heading"
// split.spans[0].start / .end index into the source string

const next = reparseFromText(split, "# Hello\n\nMoon\n");
// or reparseBlocks({ prior, edit, replacedBlocks, neighborSlack })
// next.spans[0] === split.spans[0] when the heading is outside the dirty window

const doc = parseDocument(new TextEncoder().encode("# Hello\n\nWorld\n"));
if (doc.status === "parsed") {
  const saved = replaceBlock(doc.document, 0, "# Renamed");
  // untouched "World" block sliced from source — not re-serialized
}
```


## Inline readers (`@roobli/md/inline`)

The block engine leaves a paragraph's text as written. What Typora draws
inside a line and CommonMark does not is read by small pure functions, so an
editor and a renderer draw it alike. Noto draws its decorations from them and
`md serve` its HTML.

```ts
import { typoraMarkRanges, ALL_MARK_KINDS, openingTag, headingSlugs } from "@roobli/md/inline";
import { emojiFor } from "@roobli/md/emoji";

typoraMarkRanges("H~2~O is ==water== :droplet:", ALL_MARK_KINDS, emojiFor);
// subscript, highlight and emoji ranges, with inner offsets and escapes

openingTag('<span style="color:red; position:fixed">');
// { name: "span", style: "--note-color: red", title: null, anchor: null }

headingSlugs(["B12 脚注", "Setup", "Setup"]); // ["b12-脚注", "setup", "setup-1"]
```

`typoraMarkRanges` finds `==highlight==`, `^sup^`, `~sub~` (with `\ ` as the one
space a sub- or superscript may hold) and `:shortcode:` emoji. `openingTag`,
`closingTag` and `isInlineComment` read the inline HTML a note colours or
sizes its words with through a closed list of tags and properties, and hand
what survives back as `--note-*` CSS custom properties; nothing positions,
hides or loads. `headingSlug`, `headingSlugs` and `headingForFragment` spell
and find a heading the way a `#fragment` link names it on GitHub and Typora.
The emoji table (gemoji 8.1.0, 1913 names) is its own entry,
`@roobli/md/emoji`, so a host that only parses never loads it.

## Local folder browser (`md serve`)

Thin **read-only** localhost HTTP UI for a directory. Markdown preview uses
`parseBlocks` → IR → HTML (same dogfood path as Noto.docs), with the inline
readers above, and gives each heading its slug as an id so in-note links land.
Not Noto Electron, not holt, not a collab surface.

```
pnpm build
node dist/serve/cli.js serve ./folder
# or, after link/install: md serve ./folder
```

Defaults to `127.0.0.1:4321`. Optional `--port` / explicit `--host 0.0.0.0`.
Root is pinned by the CLI argument; the UI cannot change it.

## Scripts

```
pnpm install
pnpm verify   # typecheck + test + build
pnpm bench:ab # synthetic medium/large native vs @roobli/md/legacy-micromark
```

## License

AGPL-3.0-only, as Noto is. See [LICENSE](LICENSE). A host that includes
this package and is distributed, or a modified version offered to people over
a network, offers its source under the same license. Versions 0.1.24 and
earlier were released under MIT, and those releases keep that license.

## Releasing

Bump `version` in `package.json` and move the changelog's Unreleased entries
under the new version and the README install line, in a commit of its own (`chore(release): X.Y.Z`).
Tag that commit `vX.Y.Z` and push the tag: the release workflow publishes the
GitHub release with that version's changelog section as its notes, and fails
if the section is missing.
