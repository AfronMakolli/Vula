# Passport look implementation plan

> **For agentic workers:** use superpowers:executing-plans to work through this plan task by task.

**Goal:** Give every Vula page the approved passport look without changing what Vula does.

**Architecture:** `views.js` still builds all HTML and `public/style.css` still holds all styling. Two static SVG files, a logo and a rosette, are used as CSS masks, so one file works in any colour.

**Tech stack:** Node 22.9 or newer, plain CSS, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-10-passport-look-design.md`

## Global constraints

- Midnight burgundy `#3a0d1c`, powder white `#faf6f5`.
- Burgundy never marks a status. Only `#c2260c` means revoked, not verified or not found.
- No new dependency, web font, inline style or inline script (the content security policy blocks them).
- The full TAR id and every full checksum stay on the public page.
- Verdict sentences in the proof stay word for word: the README and the demo quote them.
- `server.js` changes only in its `STATIC` map.
- Not a git repository, so there are no commits. The old files are copied aside first.

## Review focus

1. **A tampered record with missing or odd data** must still show NOT VERIFIED, not an error page. Test in task 2.
2. **An unknown status name**, such as `constructor`, must show NOT VERIFIED. Test in task 2.
3. **A 100-character name on a 320-pixel phone** must wrap, not push the page sideways. Browser check in task 4.
4. **A phone without the condensed fonts** must still fit SUSPENDED and NOT VERIFIED. Browser check in task 4.
5. **Printing, or "reduce motion" switched on,** must still show the stamp and the colours. Browser check in task 4.

### Task 1: Logo and rosette

**Files:** create `public/mark.svg`, `public/rosette.svg`; modify `STATIC` in `server.js`; test in `test.js`.

**Produces:** `/mark.svg` and `/rosette.svg`, served as `image/svg+xml`.

- [x] Add `/mark.svg` and `/rosette.svg` to the page list in the "pages render" test: status 200, body matches `/<svg/`. Run `npm test`: fails with 404.
- [x] Generate both files from the mock-up's wave function and add them to `STATIC`. Run `npm test`: passes.

### Task 2: Public page and home page

**Files:** modify `views.js`, `public/style.css`; test in `test.js`.

**Produces, for task 3:**
- `page(title, body, { wide, hero } = {})`: burgundy cover, then the powder-white sheet.
- `stamp(status, { at, note } = {})`: the large stamp and its sentence.
- `mini(kind, word, date)`: a small stamp for histories, lists and the home page.
- `data(record, number)`, `proof(result)`, `history(versions)`, `evidence(result)`.
- `day(iso)`: `10 Dec 2026`, or the escaped input if it is not a date.

- [x] Write the test "every answer gets its own stamp": for `valid`, `suspended`, `revoked`, `expired`, `unverified` and `constructor`, `views.verify()` contains `Checked 10 Dec 2026 · 13:24 UTC` and the right word in `<b>`; only `valid` contains `<b>Valid</b>`; every page holds the full checksum and TAR id; a name with HTML in it is escaped; a record with `data: null` still says "Not verified". Run `npm test`: fails.
- [x] Rewrite the public page, the home page and the stylesheet. Run `npm test`: passes.

### Task 3: Issuer console, licence page, printed card, messages

**Files:** modify `views.js`, `public/style.css`.

**Consumes:** everything task 2 produces.

- [x] Rebuild `dashboard`, `licence`, `print` and `message` from the same parts. Form fields, addresses and button names stay as they are, so the existing "pages render" test proves nothing broke. Run `npm test`: passes.

### Task 4: Check it for real

- [x] On the real Registry, look at every page and all seven answers, on a phone and a desktop size. Cover the last three review points, text contrast of at least 4.5 to 1, and the print view.
- [x] Read the QR code back from the new card.
- [x] Update the demo steps in `README.md`. Run `npm test` one last time.
