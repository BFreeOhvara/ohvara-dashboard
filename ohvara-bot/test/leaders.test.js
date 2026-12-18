// P1199: only Leaders (the role) or server admins can use Add name, /names and /leaderboard.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PermissionFlagsBits } from 'discord.js'
const { isLeader } = await import('../src/discordBot.js')

const member = (roles, admin = false) => ({
  roles: { cache: { some: f => roles.map(name => ({ name })).some(f) } },
  permissions: { has: p => admin && p === PermissionFlagsBits.Administrator },
})

test('Leaders and admins only', () => {
  assert.equal(isLeader(member(['🤴 Leader'])), true)
  assert.equal(isLeader(member(['Agent'], true)), true, 'a server admin')
  assert.equal(isLeader(member(['Agent'])), false)
  assert.equal(isLeader(member(['New Agent', 'Unlicensed'])), false)
  assert.equal(isLeader(null), false)
})
