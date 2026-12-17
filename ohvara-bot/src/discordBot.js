// P1188 — the Discord /role and /leader commands. Discord won't let a Leader give the Leader role (a role can't hand
// out its own level), so this bot's role sits just above Leader with Manage Roles only, and does it for them.
// Only members with the Leader role can use the commands. Every change is logged to #🤴-leaders-chat.
import { Client, GatewayIntentBits, MessageFlags, REST, Routes, SlashCommandBuilder } from 'discord.js'
import { planRoles, roleCheck, TIERS, LEADER } from './pure.js'
import { discord } from './services.js'
import { health } from './deals.js'

const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '')
const canonical = name => [...TIERS, LEADER].find(c => norm(c) === norm(name))   // "🤴 Leader" → "Leader"

const COMMANDS = [
  new SlashCommandBuilder().setName('role').setDescription('Leaders: set someone\'s role')
    .addUserOption(o => o.setName('user').setDescription('Who').setRequired(true))
    .addStringOption(o => o.setName('role').setDescription('Their role').setRequired(true)
      .addChoices(...[...TIERS, LEADER].map(r => ({ name: r, value: r })))),
  new SlashCommandBuilder().setName('leader').setDescription('Leaders: make someone a Leader, or take Leader off')
    .addUserOption(o => o.setName('user').setDescription('Who').setRequired(true))
    .addStringOption(o => o.setName('action').setDescription('Give or remove (default: give)')
      .addChoices({ name: 'Give Leader', value: 'give' }, { name: 'Remove Leader', value: 'remove' })),
].map(c => c.toJSON())

export async function startDiscordBot() {
  const token = (process.env.DISCORD_BOT_TOKEN || '').trim()
  const guildId = (process.env.DISCORD_GUILD_ID || '').trim()
  if (!token || !guildId) { health.discord_bot = 'off (no token)'; return null }
  const client = new Client({ intents: [GatewayIntentBits.Guilds] })

  // Register /role and /leader on our server. If the bot isn't on the server yet, /health shows the invite link
  // (Manage Roles only) and the commands register the moment it's added.
  const register = async () => {
    try {
      await new REST().setToken(token).put(Routes.applicationGuildCommands(client.user.id, guildId), { body: COMMANDS })
      health.discord_bot = 'ready'
      console.log(`Discord: ${client.user.tag} ready, /role and /leader registered`)
    } catch (e) {
      health.discord_bot = client.guilds.cache.has(guildId) ? 'commands failed' : 'not on the server yet (use discord_invite)'
      console.error('register commands', e.message)
    }
  }
  client.once('ready', async () => {
    health.discord_invite = `https://discord.com/oauth2/authorize?client_id=${client.user.id}&scope=bot%20applications.commands&permissions=268435456&guild_id=${guildId}&disable_guild_select=true`
    await register()
  })
  client.on('guildCreate', g => { if (g.id === guildId) register() })

  client.on('interactionCreate', async ix => {
    if (!ix.isChatInputCommand() || !['role', 'leader'].includes(ix.commandName) || ix.guildId !== guildId) return
    const reply = content => ix.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {})
    try {
      const guild = ix.guild
      const actor = await guild.members.fetch(ix.user.id)
      const user = ix.options.getUser('user', true)
      const target = await guild.members.fetch(user.id).catch(() => null)
      if (!target) return reply('That person isn\'t in the server.')
      const want = ix.commandName === 'leader'
        ? (ix.options.getString('action') === 'remove' ? '-Leader' : LEADER)
        : ix.options.getString('role', true)
      const actorRoles = actor.roles.cache.map(r => canonical(r.name)).filter(Boolean)
      const why = roleCheck({ actorRoles, actorId: actor.id, targetId: target.id, targetIsBot: user.bot, want })
      if (why) return reply(why)

      const have = target.roles.cache.map(r => canonical(r.name)).filter(Boolean)
      const plan = planRoles(have, want)
      if (!plan.add.length && !plan.remove.length) return reply(`${target.displayName} already has that.`)
      const role = name => guild.roles.cache.find(r => canonical(r.name) === name)
      const missing = [...plan.add, ...plan.remove].filter(n => !role(n))
      if (missing.length) return reply(`I can't find the ${missing.join(', ')} role in this server.`)
      const by = `by ${actor.displayName} (/${ix.commandName})`
      if (plan.remove.length) await target.roles.remove(plan.remove.map(role), by)
      if (plan.add.length) await target.roles.add(plan.add.map(role), by)
      const what = [...plan.add.map(n => `+${n}`), ...plan.remove.map(n => `−${n}`)].join(' ')
      await reply(`Done: ${target.displayName} ${what}`)
      await discord.leaders(`🛡️ ${actor.displayName} changed ${target.displayName}'s roles: ${what}`).catch(() => {})
    } catch (e) {
      const hier = /Missing Permissions|50013/.test(String(e?.message) + e?.code)
      await reply(hier
        ? 'I\'m not allowed to change that role. In Server Settings → Roles, drag the Saint Imperial bot\'s role just above Leader.'
        : 'That didn\'t work. Try again in a minute.')
      console.error('role command', e?.message)
    }
  })

  client.on('error', e => console.error('discord', e.message))
  health.discord_bot = 'connecting'
  await client.login(token)
  return client
}
