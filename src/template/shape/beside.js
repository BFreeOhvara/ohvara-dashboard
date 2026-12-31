// Where a menu opens from its button.
export function beside(e, side = 'right', room = 360) {
  if (window.innerWidth < 768) return null
  const r = e.currentTarget.getBoundingClientRect(), px = n => `${Math.round(n)}px`
  return side === 'right' ? { left: px(r.right + 14), top: px(Math.max(56, Math.min(r.top - 8, window.innerHeight - room))) } : { right: px(window.innerWidth - r.right), top: px(r.bottom + 8), left: 'auto' }
}
