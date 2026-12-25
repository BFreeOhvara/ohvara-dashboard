// P1248: every job the robot knows. A prompt that builds something new adds its job to one of these files (or a new one) and it's in tonight's run.
import { jobs as leads } from './leads.mjs'

export const jobs = { ...leads }
