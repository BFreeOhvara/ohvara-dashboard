import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// P1303 — Athena's logo: the shape Brayden locked in, one drawing for every look, at the size each place asks for.
const src = readFileSync('src/template/AthenaMark.jsx', 'utf8')

test('the owl is the locked-in shape, untouched', () => {
  const d = src.match(/FACE = '([^']+)'/)[1]
  assert.equal(createHash('sha256').update(d).digest('hex'), '739b0f01f6b93b26677e23eae82c089e3dfe1f8c0217ae717f73a94b3e2a9891')
})
test('one drawing in every look, in the text color, and nothing can shrink her', () => {
  assert.equal(src.match(/<path/g).length, 1)
  assert.doesNotMatch(src, /dataset\.look|is-owl|Math\.max|<img/)
  assert.match(src, /fill="currentColor"/)
  assert.match(src, /style=\{\{ width: size, height: size \}\}/)
})
