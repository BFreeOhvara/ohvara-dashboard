import { Chip } from './kit'
import './p1180.css'

// P1180 (Brayden, Dec 14) — Billing is one "Products" list of full-width banners, in this order: Dialer + Text campaign
// (with uploads), Fresh leads, Servicing, Team. A product the agent has is in its own colour, with an "On" chip, the key
// facts and its main button. One they don't have is grayed out, with one action on the right (Start, Coming soon, or
// for Team: Request to join our team + Start your own team).

// One product's banner on the desktop Billing page. `facts`: [{ k, label, value, money? }].
export function Banner({ k, tone, icon: Icon, title, on, chip, line, facts, actions, children, i }) {
  return (
    <section className={`fx-tile b80-ban ${on ? `is-on is-fill is-${tone}` : 'is-off'}`} data-product={k} data-on={on ? 'yes' : 'no'} style={{ '--i': i }} aria-label={title}>
      <div className="b80-ban-row">
        <span className={`b48-ic b80-ic ${on ? `is-${tone}` : 'is-off'}`}><Icon size={18} aria-hidden="true" /></span>
        <span className="b80-ban-t">
          <span className="b80-ban-name"><h3>{title}</h3>{chip}</span>
          {line && <small>{line}</small>}
        </span>
        {facts?.length > 0 && (
          <dl className="b80-facts">
            {facts.filter(Boolean).map(f => <div key={f.k} data-fact={f.k}><dt>{f.label}</dt><dd className={f.money ? 'tp-money' : undefined}>{f.value}</dd></div>)}
          </dl>
        )}
        {actions && <span className="b80-acts">{actions}</span>}
      </div>
      {children}
    </section>
  )
}

export const OnChip = ({ children = 'On' }) => <Chip tone="green">{children}</Chip>
