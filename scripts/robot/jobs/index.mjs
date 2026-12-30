// P1248: every job the robot knows. A prompt that builds something new adds its job to one of these files (or a new one), and it's in tonight's run.
import { jobs as leads } from './leads.mjs'
import { jobs as recruits } from './recruits.mjs'
import { jobs as licensed } from './licensed.mjs'
import { jobs as policies } from './policies.mjs'
import { jobs as athena } from './athena.mjs'
import { jobs as saves } from './saves.mjs'
import { jobs as va } from './va.mjs'
import { jobs as owner } from './owner.mjs'
import { jobs as admin } from './admin.mjs'
import { jobs as pay } from './pay.mjs'

export const jobs = { ...recruits, ...licensed, ...leads, ...policies, ...saves, ...va, ...owner, ...admin, ...pay, ...athena }
