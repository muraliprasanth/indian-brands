# Fix a row or add a brand

Thank you for helping. The one rule that matters: **every claim needs a source link. Never guess.**
If you cannot find a source, write `unknown` (the site shows it as "Don't know"). A row without a source is rejected by an automatic check.

## Where the data is

| File | What it holds |
|---|---|
| `public/data/brands.json` | One row per brand |
| `public/data/companies.json` | One row per company that finally owns a brand |
| `public/data/categories.json` | The list of categories |
| `schema/*.schema.json` | The exact fields each row may have |

Each row is one line, so a change shows up as a one-line diff.

## How we decide

1. **Owner (`ownership` on the company row)**
   - `indian`: head office in India **and** Indians hold the majority (a family, a group, a cooperative, the government).
   - `foreign`: finally owned by a foreign company. This includes Indian-listed subsidiaries such as Hindustan Unilever, and Indian-born brands that were sold, such as Thums Up.
   - `widely_held`: based in India with no controlling owner, and the source does not prove an Indian majority.
   - `unknown` (shown as "Don't know"): the source does not settle it, or the holding is split.
2. **Made in India (`made_in_india` on the brand row)**
   - `100`: the source says it is produced in India from Indian inputs.
   - `51`: the source gives a share of 51% or more.
   - `partial`: the source confirms it is made in India but gives no percentage.
   - `no`: the source says it is imported.
   - `unknown` (shown as "Don't know"): no source yet. Use this freely.
   - `na`: a service (bank, app, airline, shop).

The brand follows its **final owner**. Put the brand under the company that finally owns it, not under the
local subsidiary's name, unless the subsidiary has its own row.

## Good sources

- The company's own website, annual report or stock-exchange filing.
- A Wikipedia article whose claim has a citation.
- Credible news (a named newspaper or wire service).

Not accepted: social media posts, forwards, shopping listings, blogs with no named source.
Links must start with `https://`.

## Add a brand

1. Check the brand is not already listed (search the site, including other spellings).
2. Find its owner in `public/data/companies.json`. If the owner is missing, add a company row first:

   ```json
   {"id": "example-foods", "name": "Example Foods", "ownership": "indian", "hq": "Pune, Maharashtra", "controlled_by": "Indian promoters (Example family)", "sources": ["https://example.com/annual-report"], "last_checked": "2026-11-27"}
   ```

3. Add the brand row to `public/data/brands.json`:

   ```json
   {"id": "example-atta", "name": "Example Atta", "category": "staples", "company": "example-foods", "made_in_india": "unknown", "aliases": ["example flour"], "sources": ["https://example.com/brands"], "last_checked": "2026-11-27"}
   ```

   - `id`: lower case letters, digits and hyphens; must be unique.
   - `category`: an `id` from `public/data/categories.json`.
   - `sources`: at least one link that shows who owns the brand. If you claim `100`, `51`, `partial` or `no`, a link must support that too.
   - `last_checked`: today's date, `YYYY-MM-DD`.
   - Optional: `origin` (country where the brand started), `aliases` (other names people search), `note` (one plain sentence).

4. Run the check:

   ```sh
   python3 scripts/validate.py
   ```

   It needs only Python 3, nothing to install. It prints `OK` or the list of rows to fix.

5. Open a pull request. Say in one line what changed and which source supports it. GitHub runs the same check on every pull request.

## Correct a row

Change the row, replace or add the source, and set `last_checked` to today. If a company was sold, change the
company row (or move the brand to the new owner) and add a `note` with the year.

## See the site on your computer

```sh
python3 -m http.server 8000 --directory public
```

Open <http://localhost:8000>.
