// P1188 — the Discord /role and /leader commands. Discord won't let a Leader give the Leader role (a role can't hand
// out its own level), so this bot's role sits just above Leader with Manage Roles only, and does it for them.
// Only members with the Leader role can use the commands. Every change is logged to #🤴-leaders-chat.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, GatewayIntentBits, MessageFlags, PermissionFlagsBits, ModalBuilder, REST, Routes, SlashCommandBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js'
import { planRoles, roleCheck, TIERS, LEADER, NAME_PAGE } from './pure.js'
import { discord, rpc, TEAM } from './services.js'
import { health, confirmUI, confirmDeal, confirmCarrier, reopenCarrier } from './deals.js'
import { PICKS } from './carriers.js'
import { unnamedUI, nameFromAlert, alertState, leaderboardNow, applyBranding, setAlerts, checkUnnamed } from './leaders.js'
import { winsTick } from './wins.js'
import { compTick } from './comp.js'
import { rolesTick } from './roles.js'
import { resourcesTick, resourcePosts, editResource } from './resources.js'
import { relogoTick, INVITE_PERMS } from './relogo.js'
import { rosterEmbed, periodKind } from './schedule.js'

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
  new SlashCommandBuilder().setName('names').setDescription('Leaders: the WhatsApp roster (who needs a name, deals this month, who named them)'),
  // P1199: see (or post) the leaderboard for the current day / week / month
  new SlashCommandBuilder().setName('leaderboard').setDescription('Leaders: see the leaderboard so far, or post it in #leaderboard')
    .addStringOption(o => o.setName('period').setDescription('Which period').setRequired(true)
      .addChoices({ name: 'Today', value: 'day' }, { name: 'This week', value: 'week' }, { name: 'This month', value: 'month' }))
    .addBooleanOption(o => o.setName('post').setDescription('Also post it in #leaderboard (default: only you see it)')),
  // P1205: name alerts on/off (off until the WhatsApp name link goes out)
  new SlashCommandBuilder().setName('alerts').setDescription('Leaders: turn the "Who is this?" name alerts on or off')
    .addStringOption(o => o.setName('state').setDescription('On or off').setRequired(true)
      .addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' })),
  // P1226: change one of the texts in #📎-leader-resources
  new SlashCommandBuilder().setName('resource').setDescription('Leaders: change a text in #leader-resources')
    .addStringOption(o => o.setName('which').setDescription('Which one').setRequired(true).setAutocomplete(true)),
].map(c => c.toJSON())

// Leaders (the role) and server admins.
export const isLeader = member => !!member?.roles?.cache?.some(r => canonical(r.name) === LEADER) ||
  !!member?.permissions?.has?.(PermissionFlagsBits.Administrator)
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
  if (!ix.isChatInputCommand() || !['name', 'names', 'leaderboard', 'alerts'].includes(ix.commandName)) return false
  const reply = content => ix.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).catch(() => {})
  try {
    const member = await ix.guild.members.fetch(ix.user.id)
    if (!isLeader(member)) return reply('Only Leaders can do that.').then(() => true)
    if (ix.commandName === 'leaderboard') {
      const post = !!ix.options.getBoolean('post')
      await ix.deferReply({ flags: MessageFlags.Ephemeral })
      const embed = await leaderboardNow(periodKind(ix.options.getString('period', true)), post)
      await ix.editReply({ content: post ? 'Posted in #🏆-leaderboard:' : 'Only you can see this. Add post:True to put it in #🏆-leaderboard.', embeds: [embed] })
      return true
    }
    if (ix.commandName === 'alerts') {
      const on = ix.options.getString('state', true) === 'on'
      const r = await setAlerts(on, member.displayName)
      if (!r.changed) return reply(`Name alerts are already ${on ? 'on' : 'off'}.`).then(() => true)
      const line = on
        ? `🔔 ${member.displayName} turned name alerts **on**. Anyone still without a name 48 hours from now gets a "Who is this?" alert here.`
        : `🔕 ${member.displayName} turned name alerts **off**. Deals keep tracking; no "Who is this?" alerts until they're back on.`
      await reply(`Done. ${line}`)
      await discord.leaders(line).catch(() => {})
      if (on) await checkUnnamed(Date.now(), { force: true }).catch(() => {})
      return true
    }
    const people = (await rpc('team_wa_people', { p_team: TEAM() })) || []
    if (ix.commandName === 'names') {
      await ix.reply({ embeds: [rosterEmbed(people, NAME_PAGE)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).catch(() => {})
      return true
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
    if (ix.deferred) { await ix.editReply({ content: 'That didn\'t work. Try again in a minute.' }).catch(() => {}); return true }
    await reply(/Type their name/.test(e?.message) ? 'Type their name (2 to 60 letters).' : 'That didn\'t work. Try again in a minute.')
  }
  return true
}

// P1226: /resource → pick a post → its words open in a box → save edits the post in place. Leaders only.
async function resourceCommand(ix, client, guildId) {
  if (ix.guildId !== guildId) return
  const modal = ix.isModalSubmit() && ix.customId.startsWith('rs|')
  if (!modal && !((ix.isAutocomplete() || ix.isChatInputCommand()) && ix.commandName === 'resource')) return
  const reply = content => (ix.deferred ? ix.editReply({ content }) : ix.reply({ content, flags: MessageFlags.Ephemeral })).catch(() => {})
  try {
    if (modal) await ix.deferReply({ flags: MessageFlags.Ephemeral })
    const member = await ix.guild.members.fetch(ix.user.id)
    if (!isLeader(member)) return ix.isAutocomplete() ? ix.respond([]) : reply('Only Leaders can do that.')
    if (modal) {
      const r = await editResource(client, ix.customId.slice(3), ix.fields.getTextInputValue('text'), member.displayName)
      if (r.error) return reply(r.error)
      if (r.same) return reply('Nothing changed.')
      await reply(`Done. ${r.title} is updated: ${r.url}`)
      return discord.leaders(`📎 ${member.displayName} updated **${r.title}** in leader-resources: ${r.url}`).catch(() => {})
    }
    const posts = await resourcePosts()
    if (ix.isAutocomplete()) {
      const q = String(ix.options.getFocused() || '').toLowerCase()
      return ix.respond(posts.filter(p => p.title.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p.title.slice(0, 100), value: p.key })))
    }
    const p = posts.find(x => x.key === ix.options.getString('which', true))
    if (!p) return reply('Pick one from the list as you type.')
    await ix.showModal(new ModalBuilder().setCustomId(`rs|${p.key}`).setTitle(p.title.slice(0, 45)).addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('text').setLabel('The text leaders copy')
        .setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(2000).setValue(p.text))))
  } catch (e) {
    console.error('resource command', e?.message)
    if (!ix.isAutocomplete()) await reply('That didn\'t work. Try again in a minute.')
  }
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
      console.log(`Discord: ${client.user.tag} ready, /role, /leader, /name, /names, /leaderboard, /alerts and /resource registered`)
    } catch (e) {
      health.discord_bot = client.guilds.cache.has(guildId) ? 'commands failed' : 'not on the server yet (use discord_invite)'
      console.error('register commands', e.message)
    }
  }
  client.once('ready', async () => {
    health.discord_invite = `https://discord.com/oauth2/authorize?client_id=${client.user.id}&scope=bot%20applications.commands&permissions=${INVITE_PERMS}&guild_id=${guildId}&disable_guild_select=true`
    await register()
  })
  client.on('guildCreate', g => { if (g.id === guildId) register() })
  client.once('ready', () => setupConfirm(client).catch(e => { health.confirm_buttons = 'off: ' + e.message.slice(0, 80) }))
  // P1199: the logo on the bot + webhooks, and old #wins posts re-posted with it. Tries again every 30 min until all done.
  const brand = () => applyBranding(client)
    .then(d => { if (!d.logo_ok || !d.bot || !d.icon || !d.wins || Object.values(d.hooks || {}).length < 3) setTimeout(brand, (d.logo_ok ? 30 : 2) * 60 * 1000) })
    .catch(e => { health.brand = 'failed: ' + String(e.message).slice(0, 80); setTimeout(brand, 30 * 60 * 1000) })
  client.once('ready', brand)
  // P1201: list every webhook post, then (on go in bot state 'relogo_all') re-post them with the logo. Every 2 min.
  client.once('ready', () => { relogoTick(client); setInterval(() => relogoTick(client), 2 * 60 * 1000) })
  // P1205: test card, #wins rebuild (on go), edits, and the paused name alerts taken down. Every 2 min.
  client.once('ready', () => { winsTick(client); setInterval(() => winsTick(client), 2 * 60 * 1000) })
  // P1208: list every bot/webhook post that mentions comp; edits from bot state 'p1208_comp'. Every 2 min.
  client.once('ready', () => { compTick(client); setInterval(() => compTick(client), 2 * 60 * 1000) })
  // P1218: Senior Agent role (list, then go / edits / undo from bot state 'p1218_roles'). Every 2 min.
  client.once('ready', () => { rolesTick(client); setInterval(() => rolesTick(client), 2 * 60 * 1000) })
  // P1226: #📎-leader-resources (bot state 'p1226_resources'). Every 2 min.
  client.once('ready', () => { resourcesTick(client); setInterval(() => resourcesTick(client), 2 * 60 * 1000) })

  // P1199: "Who is this?" → Add name (Leaders and admins only) → First / Last name → saved like the /name page (locked).
  client.on('interactionCreate', async ix => {
    const id = ix.isButton() || ix.isModalSubmit() ? ix.customId : ''
    if (!id.startsWith('nm|') || ix.guildId !== guildId) return
    const [, step, ...rest] = id.split('|')
    const sender = rest.join('|')
    const say = content => ix.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {})
    try {
      const member = await ix.guild.members.fetch(ix.user.id)
      if (!isLeader(member)) return say('Only Leaders can add names.')
      if (ix.isButton() && step === 'add') {
        const st = await alertState(sender)
        if (st.state !== 'open') {
          const r = await nameFromAlert(sender, '', '', member.displayName)   // closes the alert with who named it
          if (r.error) return say(r.error)
          return ix.update({ content: r.line, components: [], allowedMentions: { parse: [] } })
        }
        const field = (key, label) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(key).setLabel(label)
          .setStyle(TextInputStyle.Short).setRequired(true).setMinLength(1).setMaxLength(30))
        return ix.showModal(new ModalBuilder().setCustomId(`nm|m|${sender}`).setTitle('Add their name')
          .addComponents(field('first', 'First name'), field('last', 'Last name')))
      }
      if (ix.isModalSubmit() && step === 'm') {
        const r = await nameFromAlert(sender, ix.fields.getTextInputValue('first'), ix.fields.getTextInputValue('last'), member.displayName)
        if (r.error) return say(r.error)
        if (!ix.isFromMessage()) return say(r.line)
        await ix.update({ content: r.line, components: [], allowedMentions: { parse: [] } })
      }
    } catch (e) {
      console.error('add name', e?.message)
      await say('That didn\'t work. Try again in a minute.')
    }
  })

  // "Needs a draft date" (dc|) and "Needs a carrier" (cc|) answers, Leaders only (admins too for the carrier).
  client.on('interactionCreate', async ix => {
    const id = ix.isButton() || ix.isModalSubmit() || ix.isStringSelectMenu() ? ix.customId : ''
    if (!/^(dc|cc)\|/.test(id) || ix.guildId !== guildId) return
    const [kind, choice, msg, n] = id.split('|')
    const at = Number(n)
    const say = content => (ix.deferred ? ix.followUp({ content, flags: MessageFlags.Ephemeral }) : ix.reply({ content, flags: MessageFlags.Ephemeral })).catch(() => {})
    const ask = (title, customId, label, max) => ix.showModal(new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('d').setLabel(label)
        .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(max))))
    try {
      const member = await ix.guild.members.fetch(ix.user.id)
      const allowed = kind === 'cc' ? isLeader(member) : member.roles.cache.some(r => canonical(r.name) === LEADER)
      if (!allowed) return say('Only Leaders can confirm deals.')
      if (ix.isButton() && kind === 'dc' && choice === 'date') return ask('Draft date', `dc|typed|${msg}`, 'Draft date (like 1/3)', 12)
      if (ix.isButton() && kind === 'cc' && choice === 'type') return ask('Carrier', `cc|typed|${msg}|${n}`, 'Carrier (like Baltimore Life)', 40)
      // saving takes a few calls: tell Discord right away, then fill the message in
      const onMessage = !ix.isModalSubmit() || ix.isFromMessage()
      if (onMessage) await ix.deferUpdate(); else await ix.deferReply({ flags: MessageFlags.Ephemeral })
      const typed = ix.isModalSubmit() ? ix.fields.getTextInputValue('d') : ''
      const by = member.displayName
      const r = kind === 'dc' ? await confirmDeal(msg, choice === 'typed' ? 'date' : choice, typed, by)
        : choice === 'again' ? await reopenCarrier(msg, at)
          : await confirmCarrier(msg, at, choice === 'blank' ? null : choice === 'pick' ? ix.values[0] : typed, by)
      if (r.error) return onMessage ? say(r.error) : ix.editReply({ content: r.error })
      await ix.editReply({ content: r.line, components: onMessage ? confirmRows(msg, r.ui) : [], allowedMentions: { parse: [] } })
    } catch (e) {
      console.error('confirm button', e?.message)
      await say('That didn\'t work. Try again in a minute.')
    }
  })

  client.on('interactionCreate', ix => { resourceCommand(ix, client, guildId).catch(e => console.error('resource command', e?.message)) })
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

// The buttons under a "Needs a draft date" / "Needs a carrier" message. ui: { day, draft, carrier, change } (deals.js uiOf).
export function confirmRows(msg, ui = {}) {
  const button = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style)
  const rows = []
  if (ui.draft) rows.push(new ActionRowBuilder().addComponents(
    button(`dc|imm|${msg}`, `Drafts IMM (${new Date(ui.day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })})`, ButtonStyle.Success),
    button(`dc|date|${msg}`, 'Set draft date', ButtonStyle.Primary),
    button(`dc|skip|${msg}`, 'Don\'t count', ButtonStyle.Secondary)))
  if (ui.carrier != null) rows.push(
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`cc|pick|${msg}|${ui.carrier}`)
      .setPlaceholder('Pick the carrier').addOptions(PICKS.map(c => ({ label: c, value: c })))),
    new ActionRowBuilder().addComponents(
      button(`cc|type|${msg}|${ui.carrier}`, 'Type another carrier', ButtonStyle.Primary),
      button(`cc|blank|${msg}|${ui.carrier}`, 'Leave blank', ButtonStyle.Secondary)))
  if (ui.change != null) rows.push(new ActionRowBuilder().addComponents(button(`cc|again|${msg}|${ui.change}`, 'Change carrier', ButtonStyle.Secondary)))
  return rows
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
  confirmUI.send = async (text, msg, ui) => {
    const m = await channel.send({ content: text, components: confirmRows(msg, ui), allowedMentions: { parse: [] } })
    return { channel: channel.id, id: m.id }
  }
  confirmUI.edit = async (ref, text, msg, ui) => {
    const ch = ref.channel === channel.id ? channel : await client.channels.fetch(ref.channel)
    const m = await ch.messages.fetch(ref.id)
    await m.edit({ content: text, components: msg ? confirmRows(msg, ui) : [], allowedMentions: { parse: [] } })
  }
  const addRow = sender => [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`nm|add|${sender}`).setLabel('Add name').setStyle(ButtonStyle.Primary).setEmoji('🪪'))]
  unnamedUI.send = async (text, sender) => {
    const m = await channel.send({ content: text, components: addRow(sender), allowedMentions: { parse: [] } })
    return { channel: channel.id, id: m.id }
  }
  unnamedUI.edit = async (ref, text, withButton, sender) => {
    const ch = ref.channel === channel.id ? channel : await client.channels.fetch(ref.channel)
    const m = await ch.messages.fetch(ref.id)
    await m.edit({ content: text, components: withButton ? addRow(sender) : [], allowedMentions: { parse: [] } })
  }
  health.confirm_buttons = 'ready'
}
