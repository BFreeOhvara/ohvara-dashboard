// P1154: the Settings pill-tab row never shrinks into a cut-off strip when the section scrolls (every role).
// The live check is scripts/p1154-shots.mjs; this guards the CSS so it can't quietly come back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('the Settings tab row is held at full height in every portal', () => {
  // the rule lives in settings929.css, which every Settings screen imports
  const css = src('./template/settings929.css')
  assert.match(css, /^\.fx-set \.fx-ptabs \{ flex: none; \}/m)
  // on desktop it stays pinned at the top of the scrolling panel, on an opaque fill
  assert.match(css, /\.fx-set \.fx-ptabs \{ position: sticky; top: -16px;[^}]*background: color-mix\(in srgb, var\(--ov-hi\) \d+%, var\(--sh-surface/)
  for (const f of ['./template/screens/Settings.jsx', './template/ful/screens/Settings.jsx', './adminshell/screens/Settings.jsx'])
    assert.match(src(f), /settings929\.css/, f)
  // VA and admin keep their own guards too
  assert.match(src('./template/ful/ful.css'), /\.fs \.fx-ptabs \{ flex: none; \}/)
  assert.match(src('./adminshell/admin.css'), /\.adm \.adm-settabs \{ flex: none; \}/)
})
