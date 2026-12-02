
const spamTracker = new Map();
const warningTracker = new Map();
const lockedChats = new Map();
const groupStats = new Map();

const SPAM_WINDOW = 8000;
const SPAM_LIMIT = 5;
const WARNING_COOLDOWN = 10000;

const PERMISSIONS = [
  "can_send_messages",
  "can_send_audios",
  "can_send_documents",
  "can_send_photos",
  "can_send_videos",
  "can_send_video_notes",
  "can_send_voice_notes",
  "can_send_polls",
  "can_send_other_messages",
  "can_add_web_page_previews"
];

function isGroup(ctx) {
  return ["group", "supergroup"].includes(ctx.chat?.type);
}

function getTarget(ctx) {
  return ctx.message?.reply_to_message?.from;
}

function getKey(chatId, userId) {
  return `${chatId}:${userId}`;
}

function getPermissions(value = true) {
  return Object.fromEntries(PERMISSIONS.map(key => [key, value]));
}

async function isAdmin(ctx, userId = ctx.from?.id) {
  if (!ctx.chat || !userId || !isGroup(ctx)) return false;

  try {
    const member = await ctx.api.getChatMember(ctx.chat.id, userId);
    return ["creator", "administrator"].includes(member.status);
  } catch {
    return false;
  }
}

async function checkModerator(ctx) {
  if (!isGroup(ctx)) {
    await ctx.reply("❌ Cette commande fonctionne uniquement dans un groupe.");
    return false;
  }

  if (!(await isAdmin(ctx))) {
    await ctx.reply("❌ Réservé aux administrateurs.");
    return false;
  }

  return true;
}

async function checkTarget(ctx, target) {
  if (!target) {
    await ctx.reply("❌ Réponds au message du membre concerné.");
    return false;
  }

  if (target.is_bot || target.id === ctx.from.id) {
    await ctx.reply("❌ Action impossible sur ce membre.");
    return false;
  }

  if (await isAdmin(ctx, target.id)) {
    await ctx.reply("❌ Impossible de sanctionner un administrateur.");
    return false;
  }

  return true;
}

function updateStats(chatId, field) {
  const stats = groupStats.get(chatId) || {
    messages: 0,
    deleted: 0,
    warnings: 0,
    bans: 0,
    mutes: 0,
    kicks: 0
  };

  stats[field]++;
  groupStats.set(chatId, stats);
}

function cleanOldData() {
  const now = Date.now();

  for (const [key, times] of spamTracker) {
    const recent = times.filter(time => now - time < SPAM_WINDOW);

    if (recent.length) spamTracker.set(key, recent);
    else spamTracker.delete(key);
  }

  for (const [key, time] of warningTracker) {
    if (now - time > 60000) warningTracker.delete(key);
  }
}

// BIENVENUE
export function registerCommands(bot) {

  bot.on("message:new_chat_members", async (ctx) => {
    for (const member of ctx.message.new_chat_members) {
      if (member.is_bot) continue;

      await ctx.reply(
        `Bienvenue ${member.first_name} ! 👋\n` +
        "Tu es sur un groupe protégé par BKL_SECURITY."
      );
    }
  });

  // START
  bot.command("start", async (ctx) => {
    await ctx.reply(
      "🛡️ BKL_SECURITY est en ligne !\n\n" +
      "Utilise /help pour découvrir les commandes."
    );
  });

  // HELP
  bot.command("help", async (ctx) => {
    await ctx.reply(
      "🛡️ BKL_SECURITY — COMMANDES\n\n" +
      "MEMBRES :\n" +
      "/start - Démarrer le bot\n" +
      "/help - Afficher l'aide\n" +
      "/rules - Voir le règlement\n" +
      "/id - Voir les identifiants\n\n" +
      "MODÉRATION :\n" +
      "/ban - Bannir un membre\n" +
      "/unban ID - Débannir par ID\n" +
      "/kick - Expulser un membre\n" +
      "/mute - Muet 10 minutes\n" +
      "/unmute - Rendre la parole\n" +
      "/warn - Avertir un membre\n" +
      "/warnings - Voir les avertissements\n" +
      "/clear N - Supprimer N messages\n\n" +
      "SÉCURITÉ :\n" +
      "/lock - Verrouiller le groupe\n" +
      "/unlock - Déverrouiller le groupe\n" +
      "/stats - Statistiques\n\n" +
      "🛡️ Anti-spam automatique activé."
    );
  });

  // RULES
  bot.command("rules", async (ctx) => {
    await ctx.reply(
      "📜 RÈGLEMENT DU GROUPE\n\n" +
      "1. Respecter les autres membres.\n" +
      "2. Pas de spam.\n" +
      "3. Pas de publicité non autorisée.\n" +
      "4. Pas d'insultes ni de harcèlement.\n" +
      "5. Respecter les administrateurs.\n\n" +
      "Merci de respecter ces règles !"
    );
  });

  // ID
  bot.command("id", async (ctx) => {
    await ctx.reply(
      `Chat ID : ${ctx.chat.id}\n` +
      `Ton ID : ${ctx.from.id}`
    );
  });

  // BAN
  bot.command("ban", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const target = getTarget(ctx);
    if (!(await checkTarget(ctx, target))) return;

    try {
      await ctx.api.banChatMember(ctx.chat.id, target.id);
      updateStats(ctx.chat.id, "bans");
      await ctx.reply(`🔨 ${target.first_name} a été banni.`);
    } catch (error) {
      console.error("[ban]", error);
      await ctx.reply("❌ Impossible de bannir ce membre.");
    }
  });

  // UNBAN
  bot.command("unban", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const userId = Number(ctx.match?.trim());

    if (!Number.isSafeInteger(userId) || userId <= 0) {
      return ctx.reply("Utilisation : /unban ID");
    }

    try {
      await ctx.api.unbanChatMember(ctx.chat.id, userId);
      await ctx.reply(`🔓 Le bannissement de ${userId} a été levé.`);
    } catch (error) {
      console.error("[unban]", error);
      await ctx.reply("❌ Impossible de débannir ce membre.");
    }
  });

  // KICK
  bot.command("kick", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const target = getTarget(ctx);
    if (!(await checkTarget(ctx, target))) return;

    try {
      await ctx.api.banChatMember(ctx.chat.id, target.id);
      await ctx.api.unbanChatMember(ctx.chat.id, target.id);
      updateStats(ctx.chat.id, "kicks");
      await ctx.reply(`👢 ${target.first_name} a été expulsé.`);
    } catch (error) {
      console.error("[kick]", error);
      await ctx.reply("❌ Impossible d'expulser ce membre.");
    }
  });

  // MUTE
  bot.command("mute", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const target = getTarget(ctx);
    if (!(await checkTarget(ctx, target))) return;

    try {
      await ctx.api.restrictChatMember(ctx.chat.id, target.id, {
        permissions: getPermissions(false),
        until_date: Math.floor(Date.now() / 1000) + 600
      });

      updateStats(ctx.chat.id, "mutes");
      await ctx.reply(`🔇 ${target.first_name} est muet pendant 10 minutes.`);
    } catch (error) {
      console.error("[mute]", error);
      await ctx.reply("❌ Impossible de rendre ce membre muet.");
    }
  });

  // UNMUTE
  bot.command("unmute", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const target = getTarget(ctx);
    if (!target) {
      return ctx.reply("Réponds au message du membre à démuter.");
    }

    if (target.is_bot) {
      return ctx.reply("❌ Action impossible sur ce membre.");
    }

    try {
      const chat = await ctx.api.getChat(ctx.chat.id);

      await ctx.api.restrictChatMember(ctx.chat.id, target.id, {
        permissions: chat.permissions ?? getPermissions(true)
      });

      await ctx.reply(`🔊 ${target.first_name} peut de nouveau parler.`);
    } catch (error) {
      console.error("[unmute]", error);
      await ctx.reply("❌ Impossible de démuter ce membre.");
    }
  });

  // WARN
  bot.command("warn", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const target = getTarget(ctx);
    if (!(await checkTarget(ctx, target))) return;

    const key = getKey(ctx.chat.id, target.id);
    const warnings = (warningTracker.get(key) || 0) + 1;

    warningTracker.set(key, warnings);
    updateStats(ctx.chat.id, "warnings");

    await ctx.reply(
      `⚠️ ${target.first_name} a reçu un avertissement.\n` +
      `Total : ${warnings}`
    );
  });

  // WARNINGS
  bot.command("warnings", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const target = getTarget(ctx) || ctx.from;
    const warnings = warningTracker.get(getKey(ctx.chat.id, target.id)) || 0;

    await ctx.reply(
      `📋 Avertissements de ${target.first_name} : ${warnings}`
    );
  });

  // LOCK
  bot.command("lock", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    try {
      const chat = await ctx.api.getChat(ctx.chat.id);

      if (!lockedChats.has(ctx.chat.id)) {
        lockedChats.set(
          ctx.chat.id,
          chat.permissions ?? getPermissions(true)
        );
      }

      await ctx.api.setChatPermissions(
        ctx.chat.id,
        getPermissions(false)
      );

      await ctx.reply("🔒 Groupe verrouillé. Les membres ne peuvent plus envoyer de messages.");
    } catch (error) {
      console.error("[lock]", error);
      await ctx.reply("❌ Impossible de verrouiller le groupe.");
    }
  });

  // UNLOCK
  bot.command("unlock", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    try {
      const permissions = lockedChats.get(ctx.chat.id) || getPermissions(true);

      await ctx.api.setChatPermissions(ctx.chat.id, permissions);
      lockedChats.delete(ctx.chat.id);

      await ctx.reply("🔓 Groupe déverrouillé.");
    } catch (error) {
      console.error("[unlock]", error);
      await ctx.reply("❌ Impossible de déverrouiller le groupe.");
    }
  });

  // CLEAR
  bot.command("clear", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const count = Number(ctx.match?.trim());

    if (!Number.isInteger(count) || count < 1 || count > 100) {
      return ctx.reply("Utilisation : /clear 10 (maximum 100 messages).");
    }

    let deleted = 0;

    for (let i = 0; i < count; i++) {
      try {
        await ctx.api.deleteMessage(ctx.chat.id, ctx.message.message_id - i);
        deleted++;
      } catch {
        // Message absent, trop ancien ou non supprimable.
      }
    }

    await ctx.reply(`🧹 ${deleted} message(s) supprimé(s).`);
  });

  // STATS
  bot.command("stats", async (ctx) => {
    if (!(await checkModerator(ctx))) return;

    const stats = groupStats.get(ctx.chat.id) || {
      messages: 0,
      deleted: 0,
      warnings: 0,
      bans: 0,
      mutes: 0,
      kicks: 0
    };

    await ctx.reply(
      "📊 BKL_SECURITY — STATISTIQUES\n\n" +
      `💬 Messages surveillés : ${stats.messages}\n` +
      `🗑️ Messages supprimés : ${stats.deleted}\n` +
      `⚠️ Avertissements : ${stats.warnings}\n` +
      `🔨 Bannissements : ${stats.bans}\n` +
      `🔇 Mutes : ${stats.mutes}\n` +
      `👢 Expulsions : ${stats.kicks}`
    );
  });

  // ANTI-SPAM : TOUS LES MESSAGES
  bot.on("message", async (ctx) => {
    if (!isGroup(ctx)) return;
    if (!ctx.from || ctx.from.is_bot) return;

    const message = ctx.message;
    const content = message.text || message.caption || "";

    if (content.startsWith("/")) return;

    updateStats(ctx.chat.id, "messages");

    if (await isAdmin(ctx)) return;

    const key = getKey(ctx.chat.id, ctx.from.id);
    const now = Date.now();

    const previous = spamTracker.get(key) || [];
    const recent = previous.filter(time => now - time < SPAM_WINDOW);

    recent.push(now);
    spamTracker.set(key, recent);

    if (recent.length > SPAM_LIMIT) {
      try {
        await ctx.deleteMessage();
        updateStats(ctx.chat.id, "deleted");

        const lastWarning = warningTracker.get(`spam:${key}`) || 0;

        if (now - lastWarning > WARNING_COOLDOWN) {
          await ctx.api.sendMessage(
            ctx.chat.id,
            `⚠️ ${ctx.from.first_name}, ralentis ! Le spam est interdit.`
          );

          warningTracker.set(`spam:${key}`, now);
        }
      } catch (error) {
        console.error("[anti-spam]", error);
      }
    }

    cleanOldData();
  });
}
