
const spamTracker = new Map();
const warningTracker = new Map();

async function isAdmin(ctx) {
  if (!ctx.chat || !ctx.from) return false;

  try {
    const member = await ctx.api.getChatMember(
      ctx.chat.id,
      ctx.from.id
    );

    return ["creator", "administrator"].includes(member.status);
  } catch {
    return false;
  }
}

function getTarget(ctx) {
  return ctx.message?.reply_to_message?.from;
}

export function registerCommands(bot) {

  // BIENVENUE
  bot.on("message:new_chat_members", async (ctx) => {
    for (const member of ctx.message.new_chat_members) {
      if (member.is_bot) continue;

      await ctx.reply(
        `Bienvenue ${member.first_name} ! 👋\n` +
        `Tu es sur un groupe protégé par BKL_SECURITY.`
      );
    }
  });

  // AIDE
  bot.command("start", async (ctx) => {
    await ctx.reply(
      "🛡️ BKL_SECURITY est en ligne !\n\n" +
      "Utilise /help pour voir les commandes."
    );
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(
      "🛡️ BKL_SECURITY — COMMANDES\n\n" +
      "COMMANDES MEMBRES :\n" +
      "/start - Démarrer le bot\n" +
      "/help - Afficher les commandes\n" +
      "/rules - Voir le règlement\n" +
      "/id - Voir les identifiants\n\n" +
      "COMMANDES ADMINISTRATEURS :\n" +
      "/ban - Bannir (en répondant au membre)\n" +
      "/kick - Expulser (en répondant au membre)\n" +
      "/mute - Rendre muet (en répondant au membre)\n" +
      "/unmute - Rendre la parole (en répondant au membre)\n\n" +
      "🛡️ Protection anti-spam activée."
    );
  });

  // REGLEMENT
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

  // IDENTIFIANTS
  bot.command("id", async (ctx) => {
    await ctx.reply(
      `Chat ID : ${ctx.chat.id}\n` +
      `Ton ID : ${ctx.from.id}`
    );
  });

  // BAN
  bot.command("ban", async (ctx) => {
    if (!(await isAdmin(ctx))) {
      return ctx.reply("❌ Réservé aux administrateurs.");
    }

    const target = getTarget(ctx);

    if (!target) {
      return ctx.reply("Réponds au message du membre à bannir.");
    }

    if (target.id === ctx.from.id || target.is_bot) {
      return ctx.reply("❌ Action impossible sur ce membre.");
    }

    try {
      await ctx.api.banChatMember(ctx.chat.id, target.id);
      await ctx.reply(`🔨 ${target.first_name} a été banni.`);
    } catch {
      await ctx.reply("❌ Impossible de bannir ce membre.");
    }
  });

  // KICK
  bot.command("kick", async (ctx) => {
    if (!(await isAdmin(ctx))) {
      return ctx.reply("❌ Réservé aux administrateurs.");
    }

    const target = getTarget(ctx);

    if (!target) {
      return ctx.reply("Réponds au message du membre à expulser.");
    }

    if (target.id === ctx.from.id || target.is_bot) {
      return ctx.reply("❌ Action impossible sur ce membre.");
    }

    try {
      await ctx.api.banChatMember(ctx.chat.id, target.id);
      await ctx.api.unbanChatMember(ctx.chat.id, target.id);

      await ctx.reply(`👢 ${target.first_name} a été expulsé.`);
    } catch {
      await ctx.reply("❌ Impossible d'expulser ce membre.");
    }
  });

  // MUTE : 10 MINUTES
  bot.command("mute", async (ctx) => {
    if (!(await isAdmin(ctx))) {
      return ctx.reply("❌ Réservé aux administrateurs.");
    }

    const target = getTarget(ctx);

    if (!target) {
      return ctx.reply("Réponds au message du membre à rendre muet.");
    }

    if (target.id === ctx.from.id || target.is_bot) {
      return ctx.reply("❌ Action impossible sur ce membre.");
    }

    try {
      await ctx.api.restrictChatMember(ctx.chat.id, target.id, {
        permissions: {
          can_send_messages: false,
          can_send_audios: false,
          can_send_documents: false,
          can_send_photos: false,
          can_send_videos: false,
          can_send_video_notes: false,
          can_send_voice_notes: false,
          can_send_polls: false,
          can_send_other_messages: false,
          can_add_web_page_previews: false
        },
        until_date: Math.floor(Date.now() / 1000) + 600
      });

      await ctx.reply(`🔇 ${target.first_name} est muet pendant 10 minutes.`);
    } catch {
      await ctx.reply("❌ Impossible de rendre ce membre muet.");
    }
  });

  // UNMUTE
  bot.command("unmute", async (ctx) => {
    if (!(await isAdmin(ctx))) {
      return ctx.reply("❌ Réservé aux administrateurs.");
    }

    const target = getTarget(ctx);

    if (!target) {
      return ctx.reply("Réponds au message du membre à démuter.");
    }

    try {
      const chat = await ctx.api.getChat(ctx.chat.id);

      await ctx.api.restrictChatMember(ctx.chat.id, target.id, {
        permissions: chat.permissions ?? {
          can_send_messages: true,
          can_send_audios: true,
          can_send_documents: true,
          can_send_photos: true,
          can_send_videos: true,
          can_send_video_notes: true,
          can_send_voice_notes: true,
          can_send_polls: true,
          can_send_other_messages: true,
          can_add_web_page_previews: true
        }
      });

      await ctx.reply(`🔊 ${target.first_name} peut de nouveau parler.`);
    } catch {
      await ctx.reply("❌ Impossible de démuter ce membre.");
    }
  });

  // ANTI-SPAM : PLUS DE 5 MESSAGES EN 8 SECONDES
  bot.on("message:text", async (ctx) => {
    if (!["group", "supergroup"].includes(ctx.chat.type)) return;
    if (ctx.from.is_bot) return;
    if (ctx.message.text.startsWith("/")) return;

    // Ne pas sanctionner les administrateurs
    if (await isAdmin(ctx)) return;

    const key = `${ctx.chat.id}:${ctx.from.id}`;
    const now = Date.now();

    const previous = spamTracker.get(key) || [];
    const recent = previous.filter(time => now - time < 8000);

    recent.push(now);
    spamTracker.set(key, recent);

    if (recent.length > 5) {
      try {
        await ctx.deleteMessage();

        const lastWarning = warningTracker.get(key) || 0;

        if (now - lastWarning > 10000) {
          await ctx.reply(
            `⚠️ ${ctx.from.first_name}, ralentis ! Le spam est interdit.`
          );

          warningTracker.set(key, now);
        }
      } catch {
        // Le bot doit être administrateur pour supprimer les messages.
      }
    }
  });
}
