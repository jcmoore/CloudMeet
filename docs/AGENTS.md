[SKILL]: <skills/basinsync-tutorial-dag/SKILL.md>
[host]: <glossary/host.md>
[lexidecimal]: <glossary/lexidecimal.md>

# Prompt-to-documentation

Document the user's prompt and subsequent clarifications, preserving every stated
requirement while freely rewording, reordering, and splitting material across
concise tutorials, reference pages, and glossary entries. Assume a seasoned
developer: leave routine implementation details and engineering implications
implicit, and err on the side of documenting too little. Add detail beyond the
prompt only when a concrete implementation problem exposes underspecification;
record the smallest clarification that resolves it, without turning incidental
implementation choices into requirements.

Describe the intended specification, even where the current implementation is
incomplete. Label known implementation gaps explicitly as current limitations;
do not turn them into format restrictions or narrow requirements to match the
prototype's behavior.

Keep milestone scope, temporary limitations, and deferred work in the relevant
`diy/` tutorial; shared references and glossary entries should describe enduring
concepts and interfaces. Keep benchmark reports and measurements in the corresponding
tutorial's `benchmark/` folder.

Call the single account owner the *host*[~][host] and the person who books a
meeting the attendee. Times are stored and exchanged as UTC instants; a day,
weekday, or wall-clock time belongs to a named timezone.

# Tutorial dependencies

Tutorial paths alternate canonical unsigned *Lexidecimal*[~][lexidecimal] height
folders and named folders, ending in `README.md`; nesting may continue as
`diy/<height>/<YYMMDD-unique>/<height>/<YYMMDD-distinct>/README.md`.
Prefix slugs with the introduction date (`YYMMDD-`), preserving it through renames;
use `git log --follow` (or `jj` history) to date existing tutorials. Topics after
the date must be unique throughout `diy/`; supporting folder names and filenames may repeat.
Frontmatter lists prerequisite folders relative to `diy/`, each at a strictly
smaller height. For tutorial graph edits or audits, use the *tutorial DAG
skill*[~][SKILL] and its bundled Python linter.

Keep each tutorial's reading path within its milestone and prerequisites.
Follow local links transitively, including links in references and glossary
entries. Put later concepts and examples in the first milestone that uses
them, and link back to shared material from there. Keep glossary definitions
independent of their callers and avoid link cycles. Use the docs index to
navigate across milestones.

# Documentation links

Use `*multi-word phrase*[~][reference-name]` links throughout `docs/`. Wrap
the entire keyphrase, whether one word or multiple words, in single asterisks
for italic text and link only the adjacent `~` marker. Keep the keyphrase itself
copyable without link navigation; do not use `[keyphrase][reference-name]`. List
every link definition at the top of its file, after any frontmatter and before the document body, using descriptive,
stable labels (in sorted order), and angle-bracket destinations. This makes each document's
relationships easy to inspect without searching its prose.

Include possessives and attached compound suffixes inside the emphasized phrase
(e.g. `*host's*[~][host]`); audit both boundaries for stranded word fragments.

Link introduced domain terms wherever they occur in prose, including lowercase,
plural, and synonymous forms, using the corresponding glossary entry. During
audits, check for missing term links as well as broken links; omit self-links in
the defining entry and links inside code.

For tutorial links, use the full tutorial folder path from `docs/` as the
reference label (including every nested height/name pair), targeting its `README.md`. Otherwise, name local labels after the destination
filename without its extension, preserving case (e.g. `[bookings]: <../bookings.md>`).
Verify this correspondence during audits; external references may use descriptive names.

Avoid inline links and bare/autolink URLs in prose, including tables and lists.
Keep literal links inside code examples unchanged. Check that reference labels
resolve and local paths match the target filename's casing when editing links.

Keep `docs/` sufficient for a clean-room rebuild: describe requirements,
interfaces, and formats, not this repository's source layout, vendored
dependencies, or test harness. Put repository-specific notes in the sibling
`.docs/` directory, which may link into `docs/` but never the reverse.

Keep all documentation standalone within `docs/`. Local links and embedded assets
must resolve inside this directory. External links may use only HTTP(S) URLs to
genuinely independent resources; do not replace a repository-code link with a
hosted URL to the same implementation. Use small code blocks when needed to convey
prompted requirements or established clarifications. Self-contained means a
seasoned developer can fill in the gaps without project source, not that every
implementation step or test must be documented.

Tutorial and command requirements belong in these docs. Implementations should
follow them.
During link audits, verify that copying `docs/` alone
preserves every local reference and the information needed to follow a tutorial.
