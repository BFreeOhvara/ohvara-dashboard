// P1188 — the Discord /role and /leader commands. Discord won't let a Leader give the Leader role (a role can't hand
// out its own level), so this bot's role sits just above Leader with Manage Roles only, and does it for them.
// Only members with the Leader role can use the commands. Every change is logged to #🤴-leaders-chat.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, GatewayIntentBits, MessageFlags, ModalBuilder, REST, Routes, SlashCommandBuilder, TextInputBuilder, TextInputStyle } from 'discord.js'
import { planRoles, roleCheck, TIERS, LEADER, NAME_LINK } from './pure.js'
import { discord, rpc, TEAM } from './services.js'
import { money } from './parse.js'
import { health, confirmUI, confirmDeal } from './deals.js'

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
  // P1192: names of the WhatsApp numbers that post deals. Agents set their own once by messaging the bot; Leaders fix them.
  new SlashCommandBuilder().setName('name').setDescription('Leaders: set or change the name a WhatsApp number\'s deals show under')
    .addStringOption(o => o.setName('who').setDescription('Start typing their name or the last 4 of their number').setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName('name').setDescription('First and last name (type "clear" to let them send it again)').setRequired(true).setMaxLength(60)),
  new SlashCommandBuilder().setName('names').setDescription('Leaders: WhatsApp numbers whose deals have no name yet'),
].map(c => c.toJSON())

const isLeader = member => !!member?.roles?.cache?.some(r => canonical(r.name) === LEADER)
const who = p => [p.real_name || p.agent || p.wa_name || 'No name', p.ends ? `…${p.ends}` : null].filter(Boolean).join(' · ')

// P1192: /name (with the number picker) and /names, Leaders only. Number shown as its last 4 only.
async function nameCommands(ix, guildId) {
  if (ix.guildId !== guildId) return false
  if (ix.isAutocomplete() && ix.commandName === 'name') {
    const member = await ix.guild.members.fetch(ix.user.id).catch(() => null)
    if (!isLeader(member)) return ix.respond([]).then(() => true).catch(() => true)
    const q = String(ix.options.getFocused() || '').toLowerCase().replace(/[…\s]/g, '')
    const people = (await rpc('team_wa_people', { p_team: TEAM() }).catch(() => [])) || []
    const hits = people.filter(p => !q || [p.real_name, p.wa_name, p.agent, p.ends].some(x => String(x || '').toLowerCase().replace(/\s/g, '').includes(q)))
    await ix.respond(hits.slice(0, 25).map(p => ({ name: `${who(p)}${p.named ? '' : ' (no name yet)'} · ${p.deals} ${p.deals === 1 ? 'deal' : 'deals'}`.slice(0, 100), value: p.sender_key }))).catch(() => {})
    return true
  }
  if (!ix.isChatInputCommand() || !['name', 'names'].includes(ix.commandName)) return false
  const reply = content => ix.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).catch(() => {})
  try {
    const member = await ix.guild.members.fetch(ix.user.id)
    if (!isLeader(member)) return reply('Only Leaders can do that.').then(() => true)
    const people = (await rpc('team_wa_people', { p_team: TEAM() })) || []
    if (ix.commandName === 'names') {
      const need = people.filter(p => !p.named && !p.agent && p.deals > 0)
      if (!need.length) return reply('Everyone who posted a deal has a name. ✅').then(() => true)
      const lines = need.slice(0, 25).map(p => `• ${p.wa_name || 'No WhatsApp name'} · ${p.ends ? `…${p.ends}` : 'hidden number'} · ${p.deals} ${p.deals === 1 ? 'deal' : 'deals'} · ${money(p.ap)} AP`)
      return reply([`**Needs a name (${need.length})**`, ...lines, '', `They can tap ${NAME_LINK} and send their first and last name, or use /name.`].join('\n').slice(0, 1990)).then(() => true)
    }
    const key = ix.options.getString('who', true)
    const p = people.find(x => x.sender_key === key)
    if (!p) return reply('Pick a number from the list as you type.').then(() => true)
    const typed = ix.options.getString('name', true).trim()
    const clear = /^clear$/i.test(typed)
    const r = await rpc('team_wa_leader_name', { p_team: TEAM(), p_sender: key, p_name: clear ? null : typed, p_by: member.displayName })
    const was = r?.old ? ` (was ${r.old})` : ''
    const line = clear ? `cleared the name on ${who(p)}${was}. They can send it to the bot again.` : `named ${p.wa_name || who(p)}${p.ends ? ` (…${p.ends})` : ''} **${r.name}**${was}.`
    const agentNote = p.agent && !clear ? `\nNote: this number is ${p.agent}'s Ohvara account, so their deals keep showing as ${p.agent}.` : ''
    await reply(`Done: ${line} Discord re-words their posts within a minute.${agentNote}`)
    await discord.leaders(`🪪 ${member.displayName} ${line}`).catch(() => {})
  } catch (e) {
    console.error('name command', e?.message)
    await reply(/Type their name/.test(e?.message) ? 'Type their name (2 to 60 letters).' : 'That didn\'t work. Try again in a minute.')
  }
  return true
}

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
      console.log(`Discord: ${client.user.tag} ready, /role, /leader, /name and /names registered`)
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
  client.once('ready', () => setupConfirm(client).catch(e => { health.confirm_buttons = 'off: ' + e.message.slice(0, 80) }))

  // "Needs a draft date" buttons (only Leaders): drafts IMM, set a date, or don't count.
  client.on('interactionCreate', async ix => {
    const id = ix.isButton() || ix.isModalSubmit() ? ix.customId : ''
    if (!id.startsWith('dc|') || ix.guildId !== guildId) return
    const [, choice, msg] = id.split('|')
    const say = content => ix.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {})
    try {
      const member = await ix.guild.members.fetch(ix.user.id)
      if (!member.roles.cache.some(r => canonical(r.name) === LEADER)) return say('Only Leaders can confirm deals.')
      if (ix.isButton() && choice === 'date') {
        return ix.showModal(new ModalBuilder().setCustomId(`dc|typed|${msg}`).setTitle('Draft date').addComponents(
          new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('d').setLabel('Draft date (like 1/3)')
            .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12))))
      }
      const typed = ix.isModalSubmit() ? ix.fields.getTextInputValue('d') : ''
      const r = await confirmDeal(msg, choice === 'typed' ? 'date' : choice, typed, member.displayName)
      if (r.error) return say(r.error)
      if (ix.isModalSubmit() && !ix.isFromMessage()) return say(r.line)
      await ix.update({ content: r.line, components: [], allowedMentions: { parse: [] } })
    } catch (e) {
      console.error('confirm button', e?.message)
      await say('That didn\'t work. Try again in a minute.')
    }
  })

  client.on('interactionCreate', ix => { nameCommands(ix, guildId).catch(e => console.error('name command', e?.message)) })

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

// The leaders channel is the one its webhook posts to. The bot needs View Channel + Send Messages there.
async function setupConfirm(client) {
  const hook = (process.env.DISCORD_LEADERS_WEBHOOK || '').trim()
  if (!hook) { health.confirm_buttons = 'off (no leaders webhook)'; return }
  const info = await (await fetch(hook, { signal: AbortSignal.timeout(15000) })).json()
  const channel = await client.channels.fetch(info.channel_id).catch(() => null)
  const me = channel?.guild?.members?.me
  const can = channel && me && channel.permissionsFor(me)?.has(['ViewChannel', 'SendMessages'])
  if (!can) { health.confirm_buttons = 'off: add the bot to the leaders channel (View Channel + Send Messages)'; return }
  const row = (msg, day) => [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`dc|imm|${msg}`).setLabel(`Drafts IMM (${new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })})`).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`dc|date|${msg}`).setLabel('Set draft date').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`dc|skip|${msg}`).setLabel('Don\'t count').setStyle(ButtonStyle.Secondary))]
  confirmUI.send = async (text, msg, day) => {
    const m = await channel.send({ content: text, components: row(msg, day), allowedMentions: { parse: [] } })
    return { channel: channel.id, id: m.id }
  }
  confirmUI.edit = async (ref, text, msg, day) => {
    const ch = ref.channel === channel.id ? channel : await client.channels.fetch(ref.channel)
    const m = await ch.messages.fetch(ref.id)
    await m.edit({ content: text, components: msg ? row(msg, day) : [], allowedMentions: { parse: [] } })
  }
  health.confirm_buttons = 'ready'
}
