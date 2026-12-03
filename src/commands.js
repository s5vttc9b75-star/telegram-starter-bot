
const spamTracker = new Map();
const spamWarningTracker = new Map();
const warningTracker = new Map();
const groupStats = new Map();

const SPAM_LIMIT = 5;
const SPAM_WINDOW = 8000;
const WARNING_COOLDOWN = 10000;
const MUTE_DURATION = 600;

// Vérifie si un utilisateur est administrateur
async function isAdmin(ctx, userId = ctx.from?.id) {
  if (!ctx.chat || !userId) return false;

  try {
    const member = await ctx.api.getChatMember(
      ctx.chat.id,
      userId
    );

    return ["creator", "administrator"].includes(member.status);
  } catch {
    return false;
  }
}

// Vérifie que la personne répond à un utilisateur
function getTarget(ctx) {
  return ctx.message?.reply_to_message?.from || null;
}

// Vérifie les droits de l'administrateur qui utilise la commande
async function requireAdmin(ctx) {
  if (!ctx.chat || !ctx.from) return false;

  const admin = await isAdmin(ctx);

  if (!admin) {
    await ctx.reply("❌ Tu dois être administrateur pour utiliser cette commande.");
    return false;
  }

  return true;
}

// Vérifie la cible d'une sanction
async function checkTarget(ctx) {
  const target = getTarget(ctx);

  if (!target) {
    await ctx.reply("❌ Réponds au message de la personne concernée.");
    return null;
  }

  if (target.is_bot) {
    await ctx.reply("❌ Impossible de sanctionner un bot.");
    return null;
  }

  if (target.id === ctx.from.id) {
    await ctx.reply("❌ Tu ne peux pas te sanctionner toi-même.");
    return null;
  }

  try {
    const member = await ctx.api.getChatMember(
      ctx.chat.id,
      target.id
    );

    if (["creator", "administrator"].includes(member.status)) {
      await ctx.reply("❌ Tu ne peux pas sanctionner un administrateur.");
      return null;
    }
  } catch {
    await ctx.reply("❌ Impossible de vérifier les droits de cette personne.");
    return null;
  }

  return target;
}

// Nettoyage des anciennes données anti-spam
function cleanOldData() {
  const now = Date.now();

  for (const [key, timestamps] of spamTracker) {
    const recent = timestamps.filter(
      time => now - time < SPAM_WINDOW
    );

    if (recent.length === 0) {
      spamTracker.delete(key);
    } else {
      spamTracker.set(key, recent);
    }
  }

  for (const [key, time] of spamWarningTracker) {
    if (now - time > 60000) {
      spamWarningTracker.delete(key);
    }
  }
}

// Permissions nécessaires pour bloquer un utilisateur
const mutedPermissions = {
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
};

// Enregistrement des commandes
export function registerCommands(bot) {

  // ANTI-SPAM
  // Ce middleware doit être enregistré avant les commandes.
  bot.use(async (ctx, next) => {
    const message = ctx.message;

    if (!message || !ctx.chat) {
      return next();
    }

    if (!["group", "supergroup"].includes(ctx.chat.type)) {
      return next();
    }

    const stats = groupStats.get(ctx.chat.id) || {
      messages: 0
    };

    stats.messages++;
    groupStats.set(ctx.chat.id, stats);

    cleanOldData();

    const content = message.text || message.caption || "";

    // Ne pas compter les commandes comme du spam
    const entities = [
      ...(message.entities || []),
      ...(message.caption_entities || [])
    ];

    const isCommand = entities.some(
      entity =>
        entity.type === "bot_command" &&
        entity.offset === 0
    );

    if (isCommand) {
      return next();
    }

    if (!message.from || message.from.is_bot) {
      return next();
    }

    // Si le bot ne peut pas vérifier les droits,
    // il ne sanctionne personne.
    let adminStatus;

    try {
      const member = await ctx.api.getChatMember(
        ctx.chat.id,
        message.from.id
      );

      adminStatus = ["creator", "administrator"].includes(
        member.status
      );
    } catch {
      return next();
    }

    if (adminStatus) {
      return next();
    }

    const key = `${ctx.chat.id}:${message.from.id}`;
    const now = Date.now();

    const timestamps = spamTracker.get(key) || [];

    const recentMessages = timestamps.filter(
      time => now - time < SPAM_WINDOW
    );

    recentMessages.push(now);
    spamTracker.set(key, recentMessages);

    if (recentMessages.length > SPAM_LIMIT) {
      try {
        await ctx.api.deleteMessage(
          ctx.chat.id,
          message.message_id
        );
      } catch {
        // Le bot peut ne pas avoir le droit de supprimer.
      }

      const lastWarning =
        spamWarningTracker.get(key) || 0;

      if (now - lastWarning > WARNING_COOLDOWN) {
        try {
          await ctx.reply(
            `⚠️ ${message.from.first_name}, arrête le spam !`
          );

          spamWarningTracker.set(key, now);
        } catch {
          // Ignore les erreurs d'envoi.
        }
      }

      return;
    }

    await next();
  });

  // MESSAGE DE BIENVENUE
  bot.on("message:new_chat_members", async ctx => {
    for (const member of ctx.message.new_chat_members) {
      if (member.is_bot) continue;

      await ctx.reply(
        `👋 Bienvenue ${member.first_name} !\n\n` +
        `Bienvenue dans le groupe BKL_SECURITY.\n` +
        `Pense à lire les règles du groupe.`
      );
    }
  });

  // START
  bot.command("start", async ctx => {
    await ctx.reply(
      "🛡️ Bienvenue sur BKL_SECURITY !\n\n" +
      "Je suis un bot de sécurité et de modération Telegram.\n" +
      "Utilise /help pour voir mes commandes."
    );
  });

  // HELP
  bot.command("help", async ctx => {
    await ctx.reply(
      "🛡️ BKL_SECURITY — COMMANDES\n\n" +
      "📌 COMMANDES GÉNÉRALES\n" +
      "/start — Démarrer le bot\n" +
      "/help — Afficher les commandes\n" +
      "/rules — Voir les règles\n" +
      "/id — Afficher ton identifiant\n\n" +
      "🔨 MODÉRATION (administrateurs)\n" +
      "/warn — Avertir un membre\n" +
      "/warnings — Voir ses avertissements\n" +
      "/ban — Bannir un membre\n" +
      "/kick — Expulser un membre\n" +
      "/mute — Rendre muet un membre\n" +
      "/unmute — Rendre la parole à un membre\n" +
      "/unban ID — Débannir avec son identifiant\n\n" +
      "📊 STATISTIQUES\n" +
      "/stats — Statistiques du groupe"
    );
  });

  // RULES
  bot.command("rules", async ctx => {
    await ctx.reply(
      "📜 RÈGLES DU GROUPE\n\n" +
      "1. Respecter les autres membres.\n" +
      "2. Pas de spam.\n" +
      "3. Pas d'insultes ni de harcèlement.\n" +
      "4. Pas de publicité non autorisée.\n" +
      "5. Respecter les administrateurs."
    );
  });

  // ID
  bot.command("id", async ctx => {
    await ctx.reply(
      `🆔 Ton identifiant : ${ctx.from.id}\n` +
      `🆔 Identifiant du groupe : ${ctx.chat.id}`
    );
  });

  // WARN
  bot.command("warn", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const target = await checkTarget(ctx);
    if (!target) return;

    const key = `${ctx.chat.id}:${target.id}`;
    const warnings = warningTracker.get(key) || [];

    warnings.push({
      by: ctx.from.id,
      date: Date.now()
    });

    warningTracker.set(key, warnings);

    await ctx.reply(
      `⚠️ ${target.first_name} a reçu un avertissement.\n` +
      `Total : ${warnings.length}/3`
    );

    if (warnings.length >= 3) {
      await ctx.reply(
        `🚨 ${target.first_name} a atteint 3 avertissements.`
      );
    }
  });

  // WARNINGS
  bot.command("warnings", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const target = getTarget(ctx);

    if (!target) {
      await ctx.reply("❌ Réponds au message d'un membre.");
      return;
    }

    const key = `${ctx.chat.id}:${target.id}`;
    const warnings = warningTracker.get(key) || [];

    await ctx.reply(
      `📋 Avertissements de ${target.first_name} : ${warnings.length}`
    );
  });

  // BAN
  bot.command("ban", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const target = await checkTarget(ctx);
    if (!target) return;

    try {
      await ctx.api.banChatMember(
        ctx.chat.id,
        target.id
      );

      await ctx.reply(
        `🔨 ${target.first_name} a été banni du groupe.`
      );
    } catch {
      await ctx.reply(
        "❌ Impossible de bannir ce membre. Vérifie les droits du bot."
      );
    }
  });

  // KICK
  bot.command("kick", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const target = await checkTarget(ctx);
    if (!target) return;

    try {
      await ctx.api.banChatMember(
        ctx.chat.id,
        target.id
      );

      await ctx.api.unbanChatMember(
        ctx.chat.id,
        target.id
      );

      await ctx.reply(
        `👢 ${target.first_name} a été expulsé du groupe.`
      );
    } catch {
      await ctx.reply(
        "❌ Impossible d'expulser ce membre. Vérifie les droits du bot."
      );
    }
  });

  // MUTE
  bot.command("mute", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const target = await checkTarget(ctx);
    if (!target) return;

    try {
      await ctx.api.restrictChatMember(
        ctx.chat.id,
        target.id,
        {
          permissions: mutedPermissions,
          use_independent_chat_permissions: true,
          until_date: Math.floor(Date.now() / 1000) + MUTE_DURATION
        }
      );

      await ctx.reply(
        `🔇 ${target.first_name} a été rendu muet pendant 10 minutes.`
      );
    } catch {
      await ctx.reply(
        "❌ Impossible de rendre ce membre muet. Vérifie les droits du bot."
      );
    }
  });

  // UNMUTE
  bot.command("unmute", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const target = await checkTarget(ctx);
    if (!target) return;

    try {
      const chat = await ctx.api.getChat(ctx.chat.id);

      if (!chat.permissions) {
        await ctx.reply(
          "❌ Impossible de récupérer les permissions par défaut du groupe."
        );
        return;
      }

      await ctx.api.restrictChatMember(
        ctx.chat.id,
        target.id,
        {
          permissions: chat.permissions,
          use_independent_chat_permissions: true
        }
      );

      await ctx.reply(
        `🔊 ${target.first_name} peut de nouveau parler.`
      );
    } catch {
      await ctx.reply(
        "❌ Impossible de rétablir les permissions de ce membre."
      );
    }
  });

  // UNBAN
  bot.command("unban", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const userId = Number(ctx.match?.trim());

    if (!Number.isSafeInteger(userId) || userId <= 0) {
      await ctx.reply(
        "❌ Utilisation : /unban ID\nExemple : /unban 123456789"
      );
      return;
    }

    try {
      await ctx.api.unbanChatMember(
        ctx.chat.id,
        userId
      );

      await ctx.reply(
        `✅ L'utilisateur ${userId} a été débanni.`
      );
    } catch {
      await ctx.reply(
        "❌ Impossible de débannir cet utilisateur."
      );
    }
  });

  // STATS
  bot.command("stats", async ctx => {
    if (!await requireAdmin(ctx)) return;

    const stats = groupStats.get(ctx.chat.id) || {
      messages: 0
    };

    await ctx.reply(
      "📊 STATISTIQUES BKL_SECURITY\n\n" +
      `💬 Messages reçus depuis le démarrage : ${stats.messages}\n` +
      `⚠️ Utilisateurs avec avertissements : ${
        [...warningTracker.keys()].filter(
          key => key.startsWith(`${ctx.chat.id}:`)
        ).length
      }`
    );
  });

  // ANNONCES
  bot.command("annonce", async (ctx) => {
    if (!(await requireAdmin(ctx))) return;

    const message = ctx.match?.trim();

    if (!message) {
      return ctx.reply("Utilisation : /annonce Votre message");
    }

    await ctx.reply(`📢 ANNONCE\n\n${message}`);
  });
}

