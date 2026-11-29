# Brief: app-starter (design system + reusable app pattern)

This brief is for Claude Code. The owner is Sonny (GitHub: SonnyDewfall). He uses Android, works mostly from his phone, and wants personal apps that run without Claude while Claude can still read and update their data and programmes.

The reference implementation is this repo, **SonnyDewfall/gym-log**, live at https://sonnydewfall.github.io/gym-log/. Read `index.html`, `app.js`, `store.js`, `sw.js`, `config.js` and `README.md` before starting.

## Goal

Create a new public GitHub repo, **SonnyDewfall/app-starter**, marked as a template repository. It should hold:

1. **A design system** taken from Gym Log, usable in any future app.
2. **A minimal working app skeleton** built on the same pattern, so a new app only adds its own screens and data shape.

Ask Sonny to create the empty repo if you can't create it yourself.

## 1. Design system

Put it in `design/`, as `tokens.css`, `tokens.json` and `components.css`, with a `design/README.md` explaining when to use each token. Also add a single `design/index.html` showcase page that renders every component in both light and dark mode.

**Typography**
- Display and headings: **Fraunces** (weights 500 and 600).
- Body, names and numbers: **Source Serif 4** (weights 400 and 600), with `tabular-nums` wherever digits line up.
- Small and secondary grey text (labels, dates, hints, status, chips): sans, using `"Segoe UI","Open Sans",system-ui,-apple-system,Roboto,sans-serif`. Load Open Sans, because Android has no Segoe.
- Google Fonts link: `https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=Open+Sans:wght@400;600&display=swap`

**Colour tokens.** Light:

```
--bg:#f4f6f1; --surface:#ffffff; --ink:#17241d; --muted:#4f5e54; --line:#d5ddcd;
--accent:#1f3a2e; --accent-ink:#f4f6f1; --sage:#a3b18a; --sage-ink:#17241d;
--soft:#e3e9dc; --tint:#eef2ea; --warn:#8a3b2a;
--head:#1f3a2e; --head-ink:#eef2ea; --head-muted:#c9d4bf; --head-tab:#2b4a3b;
```

Dark, applied under both `prefers-color-scheme: dark` and `[data-theme="dark"]`:

```
--bg:#101814; --surface:#18231d; --ink:#e8eee6; --muted:#a6b3a8; --line:#2c3b31;
--accent:#a3b18a; --accent-ink:#13201a; --sage:#7f9168; --sage-ink:#0f1a13;
--soft:#24352a; --tint:#1d2b22; --warn:#e3957f;
--head:#0d1611; --head-ink:#e8eee6; --head-muted:#a6b3a8; --head-tab:#1f3a2e;
```

**Shape and spacing**
- Cards: 14px radius, 1px `--line` border, 14px padding.
- Buttons and inputs: 8–10px radius, touch targets at least 44px tall.
- Page: one column, max-width 640px, 16px side gutter.

**Components to extract** (copy the CSS from `gym-log/index.html`):
- Sticky dark-green header: brand plus sync status, with a tab bar whose active tab is a sage pill.
- Cards, including a highlighted "next up" card with a 2px `--accent` border.
- Buttons: primary, ghost, danger, full-width and link.
- Pills: neutral, accent (sage) and done.
- Grouped list with a 3px sage left rule (used for supersets).
- Form fields: label above in small sans grey.
- Info box: `--tint` background, label/value rows with dates on the right.
- Search-and-add list (dashed sage border).
- Bottom-sheet confirm modal, which replaces `alert`/`confirm`.

Keep the icon style: forest background with sage glyph, 192 and 512 px PNGs, maskable.

## 2. App skeleton

Plain HTML, CSS and JS, with no build step and no framework, hosted on GitHub Pages from `main` / root.

**Files**
- `index.html`: shell, header and tabs, and links to `design/tokens.css` and `design/components.css`.
- `app.js`: the UI for one example screen. Use a simple notes or list app as the demo: add an item, edit it, delete it.
- `store.js`: copy from gym-log and make it generic:
  - Local-first storage in `localStorage`.
  - Records keyed by collection and id, each carrying `updatedAt` (ms). Deletions are tombstones: `{deleted:true, updatedAt}`.
  - `merge()`: the newest record wins.
  - Google Drive sync with Google Identity Services, scope `drive.file`, to one JSON file named from config.
- `config.js`: `appName`, `dataFileName`, `googleClientId`, `collections`.
- `sw.js`: offline cache with stale-while-revalidate. Bump `VERSION` on every release. Never cache `inbox.json`.
- `manifest.webmanifest`: installable PWA in the theme colours.
- `inbox.json`: Claude-to-app channel. Claude commits records here; the app merges them in on open and when it becomes visible, and newer edits in the app win. Use it only for non-personal content such as templates or programmes, because the repo is public.
- `README.md`: the owner's setup steps, the data file format and the rules for Claude.

**Sync tab:** status, Sync now (needs a tap, because Google sign-in needs a user gesture on mobile), Download backup and Import backup (merge).

**Rules to keep**
- All rendering goes through one `render()`. Skip re-rendering while an input is focused, and update search results in place.
- Escape every value rendered into HTML.
- Never put personal data (health, history, notes) in the repo. That data lives only in the Drive file.
- Tests: use `jsdom` smoke tests, kept outside the repo, for adding, editing, deleting, merging and syncing against a fake Drive. Run them before every push.

## Google setup for each new app

Reuse Sonny's existing Google Cloud project, "Gym Log". The OAuth client ID is `226842108659-83fth565pei688l4pqkb8hq0n0bihp32.apps.googleusercontent.com`, and its origin `https://sonnydewfall.github.io` already covers every app under that GitHub Pages domain. A new app usually only needs this Client ID in `config.js`. Ask Sonny to rename the consent screen if the app name matters.

## Known limits (state them, don't work around them)

- Claude's Google Drive connector can read the data file but can't change its contents. Programme changes go through `inbox.json`; personal data goes in as an import file that Sonny loads from the Sync tab.
- Each new release needs one close and reopen of the app before it runs.

## Done when

- `app-starter` is a template repo, deployed to Pages, and the demo app works on Android, including offline use and Drive sync.
- `design/index.html` shows every component in both themes.
- The README lets a fresh Claude session create a new app from the template in one step.
