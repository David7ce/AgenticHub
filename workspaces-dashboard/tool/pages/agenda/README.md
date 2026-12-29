# Calendar tab

`agenda.mjs` reads `working/horario.ics` at build time; everything else runs in the
browser. A `.mjs` file here is served as a classic script too (see `shared/document.mjs`),
so it cannot import anything and its top-level names must not repeat.

| File           | What it holds                                                |
|----------------|--------------------------------------------------------------|
| `expand.mjs`   | Which events fall on a day.                                  |
| `holidays.mjs` | Offered places, flags, holiday kinds and how they merge.     |
| `sky.mjs`      | Moon phases, seasons and clock changes.                      |
| `places.js`    | Chosen places and their years from date.nager.at, cached.    |
| `icons.js`     | Every icon drawn.                                            |
| `copy.js`      | Texts in each language.                                      |
| `agenda.js`    | The views and what the page does.                            |
| `flags/`       | One SVG per country offered.                                 |

Rules with no screen or network go in a `.mjs`, so the tests can import them.
`test/agenda-page.test.mjs` draws every view with a minimal DOM, which catches a broken
script but not a broken look: after changing CSS, open the views.
