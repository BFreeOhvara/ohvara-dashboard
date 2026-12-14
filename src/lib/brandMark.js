// P1167 - the one clean Ohvara mark (made by scripts/p1167/clean_mark.py from ohvara-site/_src/mark.json, the
// traced original). Smooth curves, no stair steps, no strokes. FRONT = the big piece, BACK = the wing; the wing's right
// end runs under the big piece (paint BACK first, or mask it with FRONT when the colours are see-through).
// Used only for the giant faint birds behind the phone sign-in card (PhoneAuth), where the trace's stair steps showed;
// every other logo keeps the traced mark (Brayden, P1167 scope).
export const MARK_VIEWBOX = '0 0 291.4 354'
export const MARK_FRONT = 'M52 353 C150.6 256.8 210 129 255.3 1 C255 77.8 250.8 154.5 247.2 231.2 L290.4 252.3 Z'
export const MARK_BACK = 'M72 296 C77.3 228.3 45.9 162.9 1.1 113.8 L186 197 L166 218.3 Z'
