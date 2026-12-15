# www.codenamev.com

A static landing page. No framework and no JavaScript build: one Ruby script renders `public/index.html` from a YAML file.

```
src/projects.yml       all of the content: ventures, writing, reading, products, gems, orgs, ideas
src/reading.json       latest 8 saves from nowreading.dev/codenamev (refreshed by online builds)
src/index.html.erb     page template
build.rb               renders public/index.html (refreshes GitHub star counts)
public/                everything that ships
  assets/styles.css    palette and type tokens at the top
  assets/strike.js     the hero: the bolt strikes once on load, the ground ripples
  assets/og.png        social share image (1200x630)
brand/                 logo files: mark (SVG + 1024px PNG), wordmark PNG, V stroke, favicon
```

## Add a product or gem

Edit `src/projects.yml`, then:

```
ruby build.rb            # refreshes GitHub stars, the latest 3 Substack posts and 8 NowReading saves (set GITHUB_TOKEN to avoid rate limits)
ruby build.rb --offline  # uses what is saved in projects.yml and src/reading.json
```

## Observer voice

The owl's lines are pre-recorded with Kokoro from `src/eyes-lines.json` (needs `uv` and `ffmpeg`; commit what it writes):

```
uv run --python 3.12 --with "kokoro>=0.9.4" --with soundfile --with "misaki[en]" python tools/voice.py
```

Link summaries need no tooling: `build.rb` caches each linked page's text in `public/assets/eyes/pages.json`,
and the visitor's browser summarizes it (Chrome's built-in Summarizer) and speaks it with the same Kokoro
voice (`kokoro-js` from jsDelivr, pinned in `public/assets/eyes/voice-worker.js`; bump the version there to update).

## Preview

```
python3 -m http.server 8000 --directory public
```

## Deploy

www.codenamev.com is served by GitHub Pages from the `gh-pages` branch of `codenamev/codenamev.github.io`.
Project sites such as `/ruby-laya/` are served by their own repos under the same domain and keep working.

This project lives on that repo's `source` branch. `.github/workflows/publish.yml` runs `ruby build.rb` and
copies `public/` onto `gh-pages`:

- every day at 11:17 UTC, so stars, Substack posts and the NowReading list stay fresh
- on every push to `source`
- on demand: Actions tab, "Build and publish", "Run workflow"

It only commits when the output changed. It copies without deleting, so the 2013 site's `posts/`,
`about.html` and `atom.xml` stay published.

Scheduled workflows only run from the default branch, so `source` must be the repo's default branch
(Pages keeps serving `gh-pages`). GitHub pauses schedules in repos with no activity for 60 days; the
workflow's own commits to `gh-pages` normally count as activity, and re-enabling is one click in the Actions tab.

### First-time setup

```
git remote add origin git@github.com:codenamev/codenamev.github.io.git
git push -u origin HEAD:source
gh repo edit codenamev/codenamev.github.io --default-branch source
gh workflow run publish.yml -R codenamev/codenamev.github.io --ref source
```

## Brand

The identity comes from the original codenamev.com: a yellow bolt striking a hole in black ground,
and a "codename" wordmark finished with a hand-drawn V. Refreshed in 2026 as vectors.

- Bolt yellow `#ffe11a`, bevel `#f2c200`, on true black `#000`
- Type: Archivo (variable width). The wordmark is Archivo Black at 125% width.
- `brand/logo-mark.svg` is the avatar; `brand/codenamev.png` is the same at 1024px with transparency.
