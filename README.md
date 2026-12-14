# PlotPaste

**Paste data. Get a chart.**

A tiny, private chart studio. Drop in a CSV, TSV, or a simple column of numbers, pick a chart type, and export something worth putting in a doc — no sign-up, no upload, no build step.

[**Open the live app →**](https://kasyou.github.io/plotpaste/) &nbsp;·&nbsp; [Report an issue](https://github.com/Kasyou/plotpaste/issues)

![PlotPaste showing a line chart of coffee sales](preview.png)

## Why

Sometimes you have twelve rows in a spreadsheet and you just need to see the shape. Opening a full BI tool is overkill; pasting the numbers into a website usually means sending them somewhere. PlotPaste is the small local tool in between: paste, look, export.

Everything runs in the browser. There is no backend, no analytics, and no network request after the page loads.

## How to use

1. Paste tabular data into the dark panel on the left.
2. The **first column is the X axis**; every numeric column after it becomes a series.
3. Pick **Line**, **Area**, **Bar**, or **Scatter**.
4. Click a series chip to hide or show it.
5. Give the chart a title, then export it as **SVG** or **PNG**.

The app starts with a sample so there is something to drag around. Click **Sample** to bring it back, or **Clear** to start fresh.

## What it handles

- **Delimiters** — comma, semicolon, tab, and pipe, detected from the data. Quoted fields, escaped quotes, and quoted newlines work.
- **Headers** — detected automatically, with a checkbox to override. Monthly labels like `Jan,120` / `Feb,150` are recognized as data, not a header.
- **X axes** — ISO dates (`2025-01-15`, `2025-01`), month names with a year (`Jan 2025`), plain numbers, years, or categories.
- **Series** — all numeric columns after the first; missing values are skipped, and single-column number lists work too.
- **Chart types** — line, area, bar, and scatter, with grouped bars and multi-series lines.
- **Hover inspection** — a crosshair, highlighted points, and a tooltip with every visible series for that row.
- **Exports** — a clean 1000 × 620 SVG, or a 2× PNG, with the title and legend baked in.
- **Theme** — warm paper by day, dark by night; the choice is remembered.

## Run it locally

No install or build step:

```bash
# from this folder
python -m http.server 4174
```

Open <http://localhost:4174>. Opening `index.html` directly also works; the app is entirely static.

## Data notes

The expected shape is one X column plus one or more numeric columns:

```csv
Month,Espresso,Latte,Cold Brew
2025-01,420,610,180
2025-02,445,655,195
2025-03,468,690,260
```

- Numbers can include `$`, `€`, `£`, `¥`, `%`, thousands separators, and parentheses for negatives.
- A single column of numbers gets row numbers as its X axis.
- Blank or non-numeric cells are left as gaps rather than being treated as zero.
- **Area** overlays translucent fills for visible series. For a cleaner single-area look, hide the other series.

PlotPaste is built for quick tables, not data warehouses. A few thousand rows are fine; very large datasets will make the SVG grow.

## Under the hood

- **CSV parsing** — a small state machine handles quoting and newlines; delimiter choice is scored by column-count consistency across rows.
- **Type inference** — per-column ratios decide whether the X axis is a date, a number, or a category; duplicates are disambiguated.
- **Scales** — a "nice number" tick generator for numeric axes, aligned month/year ticks for time axes, and band scales for categories and bars.
- **SVG rendering** — the chart is generated as an SVG string with escaped user data; a separate hover layer handles crosshairs and dots.
- **Responsive** — a `ResizeObserver` redraws the chart at the container's actual size; the layout stacks below 820 px.
- **Exports** — the SVG is serialized with the title and legend; the PNG path rasterizes that same SVG through an offscreen canvas at 2×.

No frameworks, no fonts to download, no build pipeline.

## Project layout

```
plotpaste/
├── index.html      # markup and the sample dataset
├── styles.css      # paper / dark UI
├── app.js          # parsing, scales, SVG chart, exports
├── favicon.svg
├── preview.png
└── LICENSE
```

## License

MIT — see [LICENSE](LICENSE). Paste responsibly.
