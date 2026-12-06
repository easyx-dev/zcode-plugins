/**
 * The panel's own stylesheet.
 *
 * Colours come from the host's style variables when it provides them, with a
 * light/dark fallback for the standalone case. The `--diff-*` block maps the
 * diff component's palette onto the same tokens, so the comparison follows the
 * app theme without a second colour system.
 */

export const panelCss = String.raw`
* { box-sizing: border-box; }
:root {
  --gw-bg: var(--color-background-primary, #ffffff);
  --gw-bg-soft: var(--color-background-secondary, #f6f8fa);
  --gw-bg-sunken: var(--color-background-tertiary, #eef1f4);
  --gw-hover: var(--color-background-ghost, rgba(13, 13, 13, 0.05));
  --gw-fg: var(--color-text-primary, #1f2328);
  --gw-fg-muted: var(--color-text-secondary, #656d76);
  --gw-fg-faint: var(--color-text-tertiary, #8c959f);
  --gw-border: var(--color-border-primary, #d0d7de);
  --gw-border-soft: var(--color-border-tertiary, #e6eaef);
  --gw-accent: var(--color-text-info, #0969da);
  --gw-add: #1a7f37;
  --gw-del: #cf222e;
  --gw-add-bg: #e6ffec;
  --gw-del-bg: #ffebe9;
  --gw-font-mono: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  --gw-font-sans: var(--font-sans, system-ui, -apple-system, 'Segoe UI', sans-serif);
  color-scheme: light;
}
[data-theme='dark'] {
  --gw-bg: var(--color-background-primary, #0d1117);
  --gw-bg-soft: var(--color-background-secondary, #161b22);
  --gw-bg-sunken: var(--color-background-tertiary, #21262d);
  --gw-hover: var(--color-background-ghost, rgba(255, 255, 255, 0.06));
  --gw-fg: var(--color-text-primary, #e6edf3);
  --gw-fg-muted: var(--color-text-secondary, #9da7b3);
  --gw-fg-faint: var(--color-text-tertiary, #6e7681);
  --gw-border: var(--color-border-primary, #30363d);
  --gw-border-soft: var(--color-border-tertiary, #21262d);
  --gw-accent: var(--color-text-info, #2f81f7);
  --gw-add: #3fb950;
  --gw-del: #f85149;
  --gw-add-bg: #12261e;
  --gw-del-bg: #25171c;
  color-scheme: dark;
}

html, body { color: var(--gw-fg); background: var(--gw-bg); font-family: var(--gw-font-sans); }
button { font: inherit; color: inherit; }

.gw-root { display: flex; flex-direction: column; height: 100%; min-width: 0; background: var(--gw-bg); }

.gw-header {
  display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px;
  padding: 6px 12px; min-height: 44px; flex: none;
  border-bottom: 1px solid var(--gw-border);
  background: var(--gw-bg);
  user-select: none;
}
.gw-repo { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 0 1 auto; }
.gw-repo-name { font-weight: 600; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
.gw-branch {
  display: inline-flex; align-items: center; gap: 4px; max-width: 220px;
  padding: 1px 7px; border-radius: 999px; font-size: 11.5px;
  color: var(--gw-fg-muted); background: var(--gw-bg-soft);
  border: 1px solid var(--gw-border-soft);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.gw-ahead { color: var(--gw-add); font-variant-numeric: tabular-nums; }
.gw-behind { color: var(--gw-del); font-variant-numeric: tabular-nums; }

.gw-tabs { display: flex; gap: 2px; margin-left: 4px; flex: none; }
.gw-tab {
  border: 0; background: transparent; padding: 5px 10px; border-radius: 6px;
  color: var(--gw-fg-muted); cursor: pointer; font-size: 12.5px;
}
.gw-tab:hover { background: var(--gw-hover); color: var(--gw-fg); }
.gw-tab[data-active='true'] { background: var(--gw-bg-sunken); color: var(--gw-fg); font-weight: 600; }
.gw-tab .gw-count { margin-left: 5px; font-size: 11px; color: var(--gw-fg-faint); }

.gw-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; flex: none; }
.gw-icon-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 26px; min-width: 26px; padding: 0 7px;
  border: 1px solid transparent; border-radius: 6px; background: transparent;
  color: var(--gw-fg-muted); cursor: pointer; font-size: 12px;
}
.gw-icon-btn:hover { background: var(--gw-hover); color: var(--gw-fg); border-color: var(--gw-border-soft); }
.gw-icon-btn[data-active='true'] { background: var(--gw-bg-sunken); color: var(--gw-fg); border-color: var(--gw-border); }
.gw-icon-btn:disabled { opacity: .5; cursor: default; }
.gw-toggle {
  display: inline-flex; border: 1px solid var(--gw-border-soft); border-radius: 6px; overflow: hidden;
}
.gw-toggle button {
  border: 0; background: transparent; padding: 4px 8px; font-size: 12px;
  color: var(--gw-fg-muted); cursor: pointer;
}
.gw-toggle button[data-active='true'] { background: var(--gw-bg-sunken); color: var(--gw-fg); font-weight: 600; }

.gw-body { flex: 1; display: flex; min-height: 0; }
.gw-side {
  flex: none; display: flex; flex-direction: column; min-width: 180px;
  border-right: 1px solid var(--gw-border); background: var(--gw-bg);
  overflow: hidden;
}
.gw-gutter { flex: none; width: 5px; cursor: col-resize; background: transparent; margin-left: -3px; z-index: 2; }
.gw-gutter:hover, .gw-gutter[data-dragging='true'] { background: var(--gw-accent); opacity: .35; }
.gw-main { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--gw-bg); }

/* A side pane can be narrower than the tree needs. Stack the two panes so the
   comparison stays reachable instead of being squeezed to nothing. */
.gw-body[data-narrow='true'] { flex-direction: column; }
.gw-body[data-narrow='true'] .gw-side {
  width: 100%; min-width: 0; max-height: 45%;
  border-right: 0; border-bottom: 1px solid var(--gw-border);
}
.gw-body[data-narrow='true'] .gw-gutter { display: none; }

.gw-scroll { overflow: auto; flex: 1; }
.gw-side-head {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px 6px;
  font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase;
  color: var(--gw-fg-faint); flex: none;
}
.gw-side-head .gw-spacer { margin-left: auto; }
.gw-side-head button { border: 0; background: transparent; color: inherit; cursor: pointer; padding: 2px; }
.gw-side-head button:hover { color: var(--gw-fg); }

.gw-section-head {
  display: flex; align-items: center; gap: 6px; width: 100%;
  padding: 5px 12px; border: 0; background: transparent; cursor: pointer;
  color: var(--gw-fg-muted); font-size: 12px; font-weight: 600; text-align: left;
}
.gw-section-head:hover { background: var(--gw-hover); }
.gw-chevron {
  display: inline-flex; align-items: center; justify-content: center;
  width: 15px; height: 15px; flex: none;
  color: var(--gw-fg-faint); transition: transform .12s;
}
.gw-chevron > svg { display: block; }
.gw-chevron[data-open='true'] { transform: rotate(90deg); }
.gw-pill { margin-left: auto; font-size: 10.5px; font-weight: 600; color: var(--gw-fg-faint); font-variant-numeric: tabular-nums; }

.gw-row {
  display: flex; align-items: center; gap: 6px; width: 100%;
  border: 0; background: transparent; cursor: pointer; text-align: left;
  padding-top: 3px; padding-bottom: 3px; padding-right: 10px;
  font-size: 12.5px; color: var(--gw-fg); min-height: 25px;
}
.gw-row:hover { background: var(--gw-hover); }
.gw-row[data-selected='true'] { background: var(--gw-bg-sunken); }
.gw-row-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1; }
.gw-row[data-dir='true'] .gw-row-name { color: var(--gw-fg-muted); }
.gw-stat { font-family: var(--gw-font-mono); font-size: 10.5px; flex: none; font-variant-numeric: tabular-nums; }
.gw-stat .gw-add { color: var(--gw-add); }
.gw-stat .gw-del { color: var(--gw-del); }
.gw-stat .gw-gap { margin-left: 4px; }

.gw-badge {
  flex: none; width: 15px; height: 15px; line-height: 15px; border-radius: 4px;
  text-align: center; font-family: var(--gw-font-mono); font-size: 10px; font-weight: 700;
}
.gw-badge[data-status='modified'] { color: #b07d00; }
.gw-badge[data-status='added'], .gw-badge[data-status='untracked'] { color: var(--gw-add); }
.gw-badge[data-status='deleted'] { color: var(--gw-del); }
.gw-badge[data-status='renamed'], .gw-badge[data-status='copied'] { color: var(--gw-accent); }
.gw-badge[data-status='typeChanged'] { color: #8250df; }
.gw-badge[data-status='conflicted'] { color: #d1242f; }

.gw-diff-head {
  display: flex; align-items: center; gap: 10px; flex: none;
  padding: 7px 12px; border-bottom: 1px solid var(--gw-border);
  background: var(--gw-bg); min-height: 36px;
}
.gw-diff-path { font-family: var(--gw-font-mono); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gw-diff-path .gw-old-path { color: var(--gw-fg-faint); margin-right: 4px; }
.gw-diff-counts { display: flex; gap: 6px; font-family: var(--gw-font-mono); font-size: 11px; flex: none; }
.gw-diff-counts .gw-add { color: var(--gw-add); }
.gw-diff-counts .gw-del { color: var(--gw-del); }
.gw-diff-body { flex: 1; min-height: 0; overflow: auto; }
.gw-diff-body > .diff-tailwindcss-wrapper { min-height: 100%; }

.gw-placeholder {
  display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 8px;
  height: 100%; padding: 32px; color: var(--gw-fg-muted); text-align: center; font-size: 12.5px;
}
.gw-placeholder .gw-big { font-size: 15px; color: var(--gw-fg); font-weight: 600; }
.gw-placeholder code { font-family: var(--gw-font-mono); background: var(--gw-bg-soft); padding: 1px 5px; border-radius: 4px; }
.gw-error { color: var(--gw-del); }
.gw-banner {
  display: flex; align-items: center; gap: 8px; padding: 6px 12px; flex: none;
  font-size: 12px; color: var(--gw-del); background: var(--gw-del-bg);
  border-bottom: 1px solid var(--gw-border-soft);
}
.gw-loading-line { padding: 10px 14px; color: var(--gw-fg-muted); }

.gw-commit-row {
  display: block; width: 100%; border: 0; background: transparent; cursor: pointer;
  text-align: left; padding: 7px 12px; border-bottom: 1px solid var(--gw-border-soft);
}
.gw-commit-row:hover { background: var(--gw-hover); }
.gw-commit-row[data-selected='true'] { background: var(--gw-bg-sunken); }
.gw-commit-subject { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gw-commit-meta { display: flex; gap: 8px; margin-top: 2px; font-size: 11px; color: var(--gw-fg-faint); font-family: var(--gw-font-mono); }
.gw-commit-meta .gw-author { font-family: var(--gw-font-sans); }
.gw-more { padding: 8px 12px; }
.gw-more button { width: 100%; padding: 5px; border: 1px solid var(--gw-border); border-radius: 6px; background: var(--gw-bg); color: var(--gw-fg-muted); cursor: pointer; }

.gw-commit { padding: 14px 16px; border-bottom: 1px solid var(--gw-border-soft); flex: none; }
.gw-commit-title { font-size: 14px; font-weight: 600; line-height: 1.4; }
.gw-commit-lines { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 6px; font-size: 11.5px; color: var(--gw-fg-muted); }
.gw-commit-lines .gw-hash { font-family: var(--gw-font-mono); }
.gw-commit-body {
  margin-top: 8px; font-family: var(--gw-font-mono); font-size: 11.5px;
  color: var(--gw-fg-muted); white-space: pre-wrap; max-height: 140px; overflow: auto;
}
.gw-file-head { display: flex; align-items: center; gap: 8px; padding: 6px 12px; flex: none; border-bottom: 1px solid var(--gw-border-soft); }
.gw-file-head button { border: 0; background: transparent; color: var(--gw-fg-muted); cursor: pointer; font-size: 12px; padding: 3px 6px; border-radius: 5px; }
.gw-file-head button:hover { background: var(--gw-hover); color: var(--gw-fg); }

[data-theme='dark'] .diff-tailwindcss-wrapper[data-theme='dark'] {
  --diff-border--: var(--gw-border);
  --diff-plain-content--: transparent;
  --diff-expand-content--: var(--gw-bg-soft);
  --diff-empty-content--: var(--gw-bg-soft);
  --diff-plain-lineNumber--: transparent;
  --diff-expand-lineNumber--: var(--gw-bg-soft);
  --diff-plain-lineNumber-color--: var(--gw-fg-faint);
  --diff-expand-lineNumber-color--: var(--gw-fg-faint);
  --diff-hunk-content--: var(--gw-bg-soft);
  --diff-hunk-content-color--: var(--gw-fg-muted);
  --diff-hunk-lineNumber--: var(--gw-bg-soft);
  --diff-hunk-lineNumber-hover--: var(--gw-border);
  --diff-add-content--: var(--gw-add-bg);
  --diff-add-content-highlight--: #1f4a33;
  --diff-add-lineNumber--: #12351f;
  --diff-del-content--: var(--gw-del-bg);
  --diff-del-content-highlight--: #5a2330;
  --diff-del-lineNumber--: #401c22;
  --diff-add-widget--: var(--gw-add);
  --diff-add-widget-color--: #ffffff;
}
.diff-tailwindcss-wrapper[data-theme='light'] {
  --diff-border--: var(--gw-border);
  --diff-plain-content--: transparent;
  --diff-expand-content--: var(--gw-bg-soft);
  --diff-empty-content--: var(--gw-bg-soft);
  --diff-plain-lineNumber--: transparent;
  --diff-expand-lineNumber--: var(--gw-bg-soft);
  --diff-plain-lineNumber-color--: var(--gw-fg-faint);
  --diff-expand-lineNumber-color--: var(--gw-fg-faint);
  --diff-hunk-content--: var(--gw-bg-soft);
  --diff-hunk-content-color--: var(--gw-fg-muted);
  --diff-hunk-lineNumber--: var(--gw-bg-soft);
  --diff-hunk-lineNumber-hover--: var(--gw-border);
  --diff-add-content--: var(--gw-add-bg);
  --diff-add-content-highlight--: #abf2bc;
  --diff-add-lineNumber--: #ccffd8;
  --diff-del-content--: var(--gw-del-bg);
  --diff-del-content-highlight--: #ffb3ba;
  --diff-del-lineNumber--: #ffd7d5;
  --diff-add-widget--: var(--gw-add);
  --diff-add-widget-color--: #ffffff;
}
.diff-tailwindcss-wrapper[data-theme] .diff-style-root { background: transparent; }
.diff-tailwindcss-wrapper [class*='-diff-table-wrapper'] { font-family: var(--gw-font-mono) !important; }
.diff-tailwindcss-wrapper .opacity-\[0\.5\] { opacity: 1; }
.diff-tailwindcss-wrapper[data-theme] [data-state='diff'],
.diff-tailwindcss-wrapper[data-theme] [data-state='plain'],
.diff-tailwindcss-wrapper[data-theme] [data-state='hunk'] { color: var(--gw-fg); }
.diff-tailwindcss-wrapper { height: 100%; }
`
