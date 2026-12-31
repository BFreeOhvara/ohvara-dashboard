// Where a menu opens from its button. above: it stands on it (their own menu, at the bottom left).
export function beside(e, side = 'right', room = 360) {
  if (window.innerWidth < 768) return null
  const r = e.currentTarget.getBoundingClientRect(), px = n => `${Math.round(n)}px`
  if (side === 'above') return { left: px(r.left), bottom: px(window.innerHeight - r.top + 8), top: 'auto' }
  return side === 'right' ? { left: px(r.right + 14), top: px(Math.max(56, Math.min(r.top - 8, window.innerHeight - room))) } : { right: px(window.innerWidth - r.right), top: px(r.bottom + 8), left: 'auto' }
}
