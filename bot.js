/**
 * Lalibela Culinary Academy — Telegram Bot (v3)
 * ------------------------------------------------
 * FLOWS
 *   1. 👨‍🍳 Chef Freelancing  → Name → Phone (typed) → Event type (buttons) → sent to admins
 *        → after submitting: [📝 Edit Application] [👀 View Application] buttons
 *   2. 🎓 Apply as a Student  → Name → Phone (typed) → Age (buttons) → Inspiration (text)
 *        → sent to BOTH admins with Accept/Reject buttons
 *        → after submitting: [📝 Edit Application] [👀 View Application] buttons
 *        → whichever admin responds first decides; the other admin's message updates too
 *        → on Accept: student gets a congrats message + course catalog buttons
 *        → tapping a course shows its full description + duration + [✅ Enroll Now]
 *        → tapping Enroll Now messages both admins with the student's name, phone,
 *          and the course they enrolled in
 *
 * SETUP
 * -----
 * 1. npm install
 * 2. Copy .env.example to .env and paste your bot token in it
 * 3. node bot.js
 *
 * IMPORTANT: Only ONE process should ever run this bot with this token.
 * If any other copy of this bot (old version, local machine, duplicate
 * Render service, test script) calls getUpdates() / runs in polling mode
 * with the SAME BOT_TOKEN, Telegram will automatically deregister this
 * webhook and messages will silently stop arriving. Make sure nothing
 * else is running with this token before deploying.
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');

// ============================================================
// TOKEN — loaded from .env (see .env.example). Never hardcode it here.
// ============================================================
const BOT_TOKEN = process.env.BOT_TOKEN;

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN is not set. Add it as an environment variable in Render (Settings → Environment).');
  process.exit(1);
}

const bot = new TelegramBot(BOT_TOKEN);

// Admins who review every student application / see enrollments
const ADMIN_IDS = [997996144, 6124727988];

// ------------------------------------------------------------
// File-based persistence
// ------------------------------------------------------------
const DATA_DIR = path.join(__dirname, 'data');
const SUBMISSIONS_FILE = path.join(DATA_DIR, 'submissions.json');
const APPLICATIONS_FILE = path.join(DATA_DIR, 'applications.json');
const ACCEPTED_FILE = path.join(DATA_DIR, 'accepted.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
if (!fs.existsSync(SUBMISSIONS_FILE)) fs.writeFileSync(SUBMISSIONS_FILE, '[]');
if (!fs.existsSync(APPLICATIONS_FILE)) fs.writeFileSync(APPLICATIONS_FILE, '{}');
if (!fs.existsSync(ACCEPTED_FILE)) fs.writeFileSync(ACCEPTED_FILE, '{}');

function saveSubmission(record) {
  const all = JSON.parse(fs.readFileSync(SUBMISSIONS_FILE));
  all.push(record);
  fs.writeFileSync(SUBMISSIONS_FILE, JSON.stringify(all, null, 2));
}

function loadApplications() {
  return JSON.parse(fs.readFileSync(APPLICATIONS_FILE));
}
function saveApplications(apps) {
  fs.writeFileSync(APPLICATIONS_FILE, JSON.stringify(apps, null, 2));
}

function loadAccepted() {
  return JSON.parse(fs.readFileSync(ACCEPTED_FILE));
}
function saveAccepted(map) {
  fs.writeFileSync(ACCEPTED_FILE, JSON.stringify(map, null, 2));
}

// pendingApplications: appId -> { chatId, data, adminMessages: {adminId: messageId}, status }
let pendingApplications = loadApplications();
// acceptedApplicants: chatId -> { name, phone }  (used by the Enroll Now button)
let acceptedApplicants = loadAccepted();

// ------------------------------------------------------------
// Sessions (in-memory conversation state)
// lastSubmissions: chatId -> { flow, record }  (used by Edit/View Application)
// ------------------------------------------------------------
const sessions = new Map();
const lastSubmissions = new Map();

function resetSession(chatId, keepLang = true) {
  const prevLang = sessions.has(chatId) ? sessions.get(chatId).lang : 'en';
  sessions.set(chatId, { flow: null, step: null, data: {}, lang: keepLang ? prevLang : 'en' });
}
function getSession(chatId) {
  if (!sessions.has(chatId)) resetSession(chatId, false);
  return sessions.get(chatId);
}

// ------------------------------------------------------------
// Translations (English / Amharic)
// ------------------------------------------------------------
const T = {
  en: {
    welcome: 'Welcome to *Lalibela Culinary Academy*! 🍽️👨‍🍳\n\nWhat would you like to do?',
    chefBtn: '👨‍🍳 Chef Freelancing',
    studentBtn: '🎓 Apply as a Student',
    askNameChef: "👨‍🍳 Great! First, what's your name?",
    askNameStudent: "🎓 Awesome! First, what's your name?",
    askPhone: (n) => `📱 Thanks, ${n}! Please type your phone number:`,
    invalidPhone: "🚫 That doesn't look like a valid phone number. Please type a valid one (e.g. +251912345678):",
    askEvent: '🎉 What type of event is this for?',
    askAge: '🎂 Which age range are you in?',
    askInspiration: '🔥 What inspires you to cook?',
    chefDone: (n) => `✅ Thanks, ${n}! Your freelance chef request has been sent 📨. Our team will contact you soon.`,
    studentSubmitted: (n) => `✅ Thanks, ${n}! Your application 📄 has been sent to our admissions team for review. We'll let you know the outcome soon 🤞.`,
    anythingElse: "✨ Is there anything else you'd like to do?",
    menuNudge: 'Please choose an option below 👇',
    accepted: (n) => `🎉🎊 Congratulations, ${n}! Your application to Lalibela Culinary Academy has been *ACCEPTED*! 🥳\n\nTap below to explore our courses 👇`,
    rejected: (n) => `😔 We're sorry, ${n}. Your application to Lalibela Culinary Academy was not accepted at this time. Thank you for your interest 🙏.`,
    viewCourses: '📚 View Courses',
    courseDuration: '🕒 Duration: 2 months',
    backToCourses: '🔙 Back to Courses',
    editAppBtn: '📝 Edit Application',
    viewAppBtn: '👀 View Application',
    enrollBtn: '✅ Enroll Now',
    noSubmissionFound: "🤔 I couldn't find a previous submission for you.",
    yourApplicationHeader: '📄 *Your Submitted Info*',
    enrollConfirmation: (course) => `🎉 You've enrolled in *${course}*! Our admissions team has been notified and will reach out with next steps. 📞`,
  },
  am: {
    welcome: 'እንኳን ወደ *ላሊበላ የምግብ ጥበብ አካዳሚ* በደህና መጡ! 🍽️👨‍🍳\n\nምን ማድረግ ይፈልጋሉ?',
    chefBtn: '👨‍🍳 የሼፍ ፍሪላንስ',
    studentBtn: '🎓 እንደ ተማሪ ማመልከቻ',
    askNameChef: '👨‍🍳 በጣም ጥሩ! በመጀመሪያ ስምዎ ማን ነው?',
    askNameStudent: '🎓 በጣም ጥሩ! በመጀመሪያ ስምዎ ማን ነው?',
    askPhone: (n) => `📱 አመሰግናለሁ ${n}! እባክዎ የስልክ ቁጥርዎን ይጻፉ:`,
    invalidPhone: '🚫 ትክክለኛ የስልክ ቁጥር አይመስልም። እባክዎ ትክክለኛ ቁጥር ያስገቡ (ለምሳሌ +251912345678):',
    askEvent: '🎉 ይህ ለምን ዓይነት ዝግጅት ነው?',
    askAge: '🎂 የትኛው የዕድሜ ክልል ውስጥ ነዎት?',
    askInspiration: '🔥 ለማብሰል ምን ያነሳሳዎታል?',
    chefDone: (n) => `✅ አመሰግናለሁ ${n}! የሼፍ ፍሪላንስ ጥያቄዎ ተልኳል 📨። ቡድናችን በቅርቡ ያግኝዎታል።`,
    studentSubmitted: (n) => `✅ አመሰግናለሁ ${n}! ማመልከቻዎ 📄 ለግምገማ ተልኳል። ውጤቱን በቅርቡ እናሳውቅዎታለን 🤞።`,
    anythingElse: '✨ ሌላ ማድረግ የሚፈልጉት ነገር አለ?',
    menuNudge: 'እባክዎ ከታች ካሉት አማራጮች ይምረጡ 👇',
    accepted: (n) => `🎉🎊 እንኳን ደስ አለዎት፣ ${n}! ማመልከቻዎ ተቀባይነት አግኝቷል! 🥳\n\nኮርሶቻችንን ለማየት ከታች ይጫኑ 👇`,
    rejected: (n) => `😔 ይቅርታ፣ ${n}። ማመልከቻዎ በዚህ ጊዜ ተቀባይነት አላገኘም። ላሳዩት ፍላጎት እናመሰግናለን 🙏።`,
    viewCourses: '📚 ኮርሶችን ይመልከቱ',
    courseDuration: '🕒 ቆይታ: 2 ወራት',
    backToCourses: '🔙 ወደ ኮርሶች ተመለስ',
    editAppBtn: '📝 ማመልከቻ ያስተካክሉ',
    viewAppBtn: '👀 ማመልከቻ ይመልከቱ',
    enrollBtn: '✅ አሁን ይመዝገቡ',
    noSubmissionFound: '🤔 ቀደም ያለ ማመልከቻ ማግኘት አልቻልኩም።',
    yourApplicationHeader: '📄 *የላኩት መረጃ*',
    enrollConfirmation: (course) => `🎉 በ*${course}* ተመዝግበዋል! የአድሚን ቡድናችን ተነግሮታል እና በቅርቡ ያግኝዎታል። 📞`,
  },
};

function t(chatId, key, ...args) {
  const lang = getSession(chatId).lang || 'en';
  const val = T[lang][key];
  return typeof val === 'function' ? val(...args) : val;
}

// ------------------------------------------------------------
// Keyboards
// ------------------------------------------------------------
function mainMenuKeyboard(chatId) {
  return {
    reply_markup: {
      keyboard: [[t(chatId, 'chefBtn')], [t(chatId, 'studentBtn')]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  };
}

const eventTypeKeyboard = {
  reply_markup: {
    keyboard: [
      ['💍 Wedding', '🎂 Birthday Party'],
      ['🏢 Corporate Event', '🎉 Other'],
    ],
    resize_keyboard: true,
    one_time_keyboard: true,
  },
};

const ageRangeKeyboard = {
  reply_markup: {
    keyboard: [
      [' Under 18', ' 18–24'],
      [' 25–34', ' 35–44'],
      [' 45+'],
    ],
    resize_keyboard: true,
    one_time_keyboard: true,
  },
};

const languageKeyboard = {
  reply_markup: {
    inline_keyboard: [
      [
        { text: '🇬🇧 English', callback_data: 'lang:en' },
        { text: '🇪🇹 አማርኛ', callback_data: 'lang:am' },
      ],
    ],
  },
};

function postSubmissionKeyboard(chatId) {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: t(chatId, 'editAppBtn'), callback_data: 'edit_app' },
          { text: t(chatId, 'viewAppBtn'), callback_data: 'view_app' },
        ],
      ],
    },
  };
}

function removeKeyboard() {
  return { reply_markup: { remove_keyboard: true } };
}

// ------------------------------------------------------------
// Phone validation
// ------------------------------------------------------------
function isValidPhone(str) {
  if (!str) return false;
  const cleaned = str.replace(/[\s-]/g, '');
  return /^\+?\d{7,15}$/.test(cleaned);
}

// ------------------------------------------------------------
// Course catalog
// ------------------------------------------------------------
const COURSES = [
  { title: '🥕 Vegetable & Soup Preparation', description: 'Learn the fundamentals of preparing vegetables and soups: knife cuts, stocks, classic soup families, and plating. Covers both theory and hands-on kitchen practice.' },
  { title: '🥗 Cold Side Dishes Preparation', description: 'Techniques for salads, cold appetizers, and side dishes — balancing flavor, texture, and presentation for a professional kitchen.' },
  { title: '🥚 Egg & Farinaceous Dishes Preparation', description: 'Covers egg cookery methods and farinaceous (pasta, grain, dough-based) dishes, including classic techniques used in professional kitchens.' },
  { title: '🐟 Fish & Sea Food Dishes Preparation', description: 'Handling, storage, and cooking techniques for fish and seafood, including filleting, marinating, and a range of cooking methods.' },
  { title: '🍳 Kitchen Organization', description: 'Kitchen layout, station setup (mise en place), workflow efficiency, and brigade system basics for running a professional kitchen.' },
  { title: '🔪 Kitchen Equipment & Tools', description: 'Proper use, care, and maintenance of professional kitchen equipment and tools, from knives to large cooking appliances.' },
  { title: '🧼 Sanitation & Safety', description: 'Food safety standards, hygiene practices, and workplace safety procedures required in professional culinary environments.' },
  { title: '🔬 Perspective in Culinary Science', description: 'An introduction to the science behind cooking — how heat, chemistry, and ingredients interact to produce great food.' },
  { title: '🧪 Applied Science I', description: 'Foundational science concepts applied directly to food preparation, nutrition, and kitchen processes.' },
  { title: '🤝 Work Ethics', description: 'Professionalism, teamwork, punctuality, and workplace conduct expected in the hospitality and culinary industry.' },
  { title: '🇫🇷 Culinary French', description: 'Essential French culinary terminology used internationally in professional kitchens and menus.' },
  { title: '🍷 Food & Beverage Service', description: 'Front-of-house service standards, table setting, order-taking, and pairing food with beverages.' },
  { title: '➗ Mathematics (Common Course)', description: 'Practical math skills for the culinary industry: measurements, conversions, costing, and recipe scaling.' },
  { title: '🗣️ English (Common Course)', description: 'Communication skills in English tailored for hospitality and professional kitchen environments.' },
  { title: '⚖️ Civic (Common Course)', description: 'Civic education covering rights, responsibilities, and professional citizenship relevant to the workplace.' },
  { title: '💻 IT (Common Course)', description: 'Basic computer literacy and digital tools relevant to modern kitchen and hospitality management.' },
  { title: '💼 Entrepreneurship (Common Course)', description: 'Business fundamentals for culinary graduates looking to start or manage their own food service venture.' },
];

function courseCatalogKeyboard() {
  const rows = COURSES.map((c, i) => [{ text: c.title, callback_data: `course:${i}` }]);
  return { reply_markup: { inline_keyboard: rows } };
}

function courseDetailKeyboard(chatId, idx) {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: t(chatId, 'enrollBtn'), callback_data: `enroll:${idx}` }],
        [{ text: t(chatId, 'backToCourses'), callback_data: 'back_to_courses' }],
      ],
    },
  };
}

// ------------------------------------------------------------
// Register /start in the bot's command menu (the "☰" button next to
// the message box) so there's always a tappable way to start/restart —
// not just the one-time native Telegram "START" button new users see.
// ------------------------------------------------------------
bot.setMyCommands([{ command: 'start', description: '🚀 Start / Restart the bot' }]);

// ------------------------------------------------------------
// /start
// ------------------------------------------------------------
bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  resetSession(chatId, false);
  bot.sendMessage(chatId, '🌍 Please choose your language / እባክዎ ቋንቋ ይምረጡ:', languageKeyboard);
});

// ------------------------------------------------------------
// Helper: start (or restart) a flow from the beginning
// ------------------------------------------------------------
function startFlow(chatId, flow) {
  const session = getSession(chatId);
  session.flow = flow;
  session.step = 'name';
  session.data = {};
  bot.sendMessage(chatId, flow === 'chef' ? t(chatId, 'askNameChef') : t(chatId, 'askNameStudent'), removeKeyboard());
}

// ------------------------------------------------------------
// Helper: format a submitted record for the applicant to view
// ------------------------------------------------------------
function formatOwnSubmission(chatId, entry) {
  const r = entry.record;
  if (entry.flow === 'chef') {
    return (
      `${t(chatId, 'yourApplicationHeader')}\n\n` +
      `👤 Name: ${r.name}\n📱 Phone: ${r.phone}\n🎉 Event type: ${r.event}`
    );
  }
  return (
    `${t(chatId, 'yourApplicationHeader')}\n\n` +
    `👤 Name: ${r.name}\n📱 Phone: ${r.phone}\n🎂 Age range: ${r.age}\n🔥 Inspiration: ${r.inspiration}`
  );
}

// ------------------------------------------------------------
// Callback queries
// ------------------------------------------------------------
bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  // --- Language selection ---
  if (data.startsWith('lang:')) {
    const lang = data.split(':')[1];
    const session = getSession(chatId);
    session.lang = lang;
    await bot.answerCallbackQuery(query.id);
    bot.sendMessage(chatId, t(chatId, 'welcome'), { parse_mode: 'Markdown', ...mainMenuKeyboard(chatId) });
    return;
  }

  // --- Edit Application ---
  if (data === 'edit_app') {
    const entry = lastSubmissions.get(chatId);
    await bot.answerCallbackQuery(query.id);
    if (!entry) {
      bot.sendMessage(chatId, t(chatId, 'noSubmissionFound'));
      return;
    }
    startFlow(chatId, entry.flow);
    return;
  }

  // --- View Application ---
  if (data === 'view_app') {
    const entry = lastSubmissions.get(chatId);
    await bot.answerCallbackQuery(query.id);
    if (!entry) {
      bot.sendMessage(chatId, t(chatId, 'noSubmissionFound'));
      return;
    }
    bot.sendMessage(chatId, formatOwnSubmission(chatId, entry), { parse_mode: 'Markdown' });
    return;
  }

  // --- Course detail view ---
  if (data.startsWith('course:')) {
    const idx = parseInt(data.split(':')[1], 10);
    const course = COURSES[idx];
    await bot.answerCallbackQuery(query.id);
    if (!course) return;
    bot.sendMessage(
      chatId,
      `📖 *${course.title}*\n\n${course.description}\n\n${t(chatId, 'courseDuration')}`,
      { parse_mode: 'Markdown', ...courseDetailKeyboard(chatId, idx) }
    );
    return;
  }

  if (data === 'back_to_courses') {
    await bot.answerCallbackQuery(query.id);
    bot.sendMessage(chatId, t(chatId, 'viewCourses'), courseCatalogKeyboard());
    return;
  }

  // --- Enroll Now ---
  if (data.startsWith('enroll:')) {
    const idx = parseInt(data.split(':')[1], 10);
    const course = COURSES[idx];
    await bot.answerCallbackQuery(query.id, { text: '🎉 Enrolling you now...' });
    if (!course) return;

    const applicant = acceptedApplicants[chatId] || {};
    const summary =
      `📥 *New Course Enrollment*\n\n` +
      `👤 *Name:* ${applicant.name || 'Unknown'}\n` +
      `📱 *Phone:* ${applicant.phone || 'Unknown'}\n` +
      `📚 *Course:* ${course.title}\n` +
      `🔗 *Telegram ID:* ${chatId}`;

    ADMIN_IDS.forEach((adminId) => bot.sendMessage(adminId, summary, { parse_mode: 'Markdown' }));

    bot.sendMessage(chatId, t(chatId, 'enrollConfirmation', course.title), { parse_mode: 'Markdown' });
    return;
  }

  // --- Admin accept/reject decision ---
  if (data.startsWith('admin_decision:')) {
    const [, appId, decision] = data.split(':');
    const app = pendingApplications[appId];

    if (!app) {
      await bot.answerCallbackQuery(query.id, { text: 'Application not found (may be expired).' });
      return;
    }
    if (app.status !== 'pending') {
      await bot.answerCallbackQuery(query.id, { text: `Already decided: ${app.status.toUpperCase()}` });
      return;
    }

    app.status = decision === 'accept' ? 'accepted' : 'rejected';
    app.decidedBy = query.from.id;
    saveApplications(pendingApplications);

    await bot.answerCallbackQuery(query.id, { text: `Marked as ${app.status}.` });

    for (const adminId of ADMIN_IDS) {
      const msgId = app.adminMessages[adminId];
      if (!msgId) continue;
      const statusLabel = app.status === 'accepted' ? '✅ ACCEPTED' : '❌ REJECTED';
      try {
        await bot.editMessageReplyMarkup(
          { inline_keyboard: [[{ text: `${statusLabel} (by admin ${query.from.id})`, callback_data: 'noop' }]] },
          { chat_id: adminId, message_id: msgId }
        );
      } catch (e) {
        // safe to ignore if message already changed
      }
    }

    const studentChatId = app.chatId;
    if (app.status === 'accepted') {
      acceptedApplicants[studentChatId] = { name: app.data.name, phone: app.data.phone };
      saveAccepted(acceptedApplicants);

      bot.sendMessage(studentChatId, t(studentChatId, 'accepted', app.data.name), { parse_mode: 'Markdown' });
      bot.sendMessage(studentChatId, t(studentChatId, 'viewCourses'), courseCatalogKeyboard());
    } else {
      bot.sendMessage(studentChatId, t(studentChatId, 'rejected', app.data.name));
    }
    return;
  }
});

// ------------------------------------------------------------
// Main message handler
// ------------------------------------------------------------
bot.on('message', (msg) => {
  const chatId = msg.chat.id;
  const session = getSession(chatId);
  const text = msg.text;

  if (text === '/start') return;

  // --- Main menu ---
  if (session.flow === null) {
    if (text === t(chatId, 'chefBtn')) {
      startFlow(chatId, 'chef');
      return;
    }
    if (text === t(chatId, 'studentBtn')) {
      startFlow(chatId, 'student');
      return;
    }
    if (session.lang) {
      bot.sendMessage(chatId, t(chatId, 'menuNudge'), mainMenuKeyboard(chatId));
    }
    return;
  }

  // --- CHEF FREELANCING FLOW ---
  if (session.flow === 'chef') {
    if (session.step === 'name') {
      if (!text) return;
      session.data.name = text;
      session.step = 'phone';
      bot.sendMessage(chatId, t(chatId, 'askPhone', text), removeKeyboard());
      return;
    }

    if (session.step === 'phone') {
      if (!text || !isValidPhone(text)) {
        bot.sendMessage(chatId, t(chatId, 'invalidPhone'));
        return;
      }
      session.data.phone = text;
      session.step = 'event';
      bot.sendMessage(chatId, t(chatId, 'askEvent'), eventTypeKeyboard);
      return;
    }

    if (session.step === 'event') {
      if (!text) return;
      session.data.event = text;

      const record = {
        type: 'chef_freelancing',
        name: session.data.name,
        phone: session.data.phone,
        event: session.data.event,
        telegramUser: msg.from.username || null,
        telegramId: msg.from.id,
        timestamp: new Date().toISOString(),
      };
      saveSubmission(record);
      lastSubmissions.set(chatId, { flow: 'chef', record });

      const summary =
        `👨‍🍳 *New Chef Freelancing Request*\n\n` +
        `👤 *Name:* ${record.name}\n📱 *Phone:* ${record.phone}\n🎉 *Event type:* ${record.event}\n` +
        `🔗 *Telegram user:* @${record.telegramUser || 'N/A'} (ID: ${record.telegramId})`;

      ADMIN_IDS.forEach((adminId) => bot.sendMessage(adminId, summary, { parse_mode: 'Markdown' }));

      bot.sendMessage(chatId, `${t(chatId, 'chefDone', record.name)}\n\n${summary}`, {
        parse_mode: 'Markdown',
        ...postSubmissionKeyboard(chatId),
      });

      resetSession(chatId);
      bot.sendMessage(chatId, t(chatId, 'anythingElse'), mainMenuKeyboard(chatId));
      return;
    }
  }

  // --- STUDENT ENROLLMENT FLOW ---
  if (session.flow === 'student') {
    if (session.step === 'name') {
      if (!text) return;
      session.data.name = text;
      session.step = 'phone';
      bot.sendMessage(chatId, t(chatId, 'askPhone', text), removeKeyboard());
      return;
    }

    if (session.step === 'phone') {
      if (!text || !isValidPhone(text)) {
        bot.sendMessage(chatId, t(chatId, 'invalidPhone'));
        return;
      }
      session.data.phone = text;
      session.step = 'age';
      bot.sendMessage(chatId, t(chatId, 'askAge'), ageRangeKeyboard);
      return;
    }

    if (session.step === 'age') {
      if (!text) return;
      session.data.age = text;
      session.step = 'inspiration';
      bot.sendMessage(chatId, t(chatId, 'askInspiration'), removeKeyboard());
      return;
    }

    if (session.step === 'inspiration') {
      if (!text) return;
      session.data.inspiration = text;

      const record = {
        type: 'student_application',
        name: session.data.name,
        phone: session.data.phone,
        age: session.data.age,
        inspiration: session.data.inspiration,
        telegramUser: msg.from.username || null,
        telegramId: msg.from.id,
        timestamp: new Date().toISOString(),
      };
      saveSubmission(record);
      lastSubmissions.set(chatId, { flow: 'student', record });

      const appId = `${Date.now()}_${chatId}`;
      pendingApplications[appId] = { chatId, data: record, adminMessages: {}, status: 'pending' };

      const summary =
        `🎓 *New Student Application*\n\n` +
        `👤 *Name:* ${record.name}\n📱 *Phone:* ${record.phone}\n🎂 *Age range:* ${record.age}\n` +
        `🔥 *Cooking inspiration:* ${record.inspiration}\n` +
        `🔗 *Telegram user:* @${record.telegramUser || 'N/A'} (ID: ${record.telegramId})`;

      const decisionKeyboard = {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Accept', callback_data: `admin_decision:${appId}:accept` },
              { text: '❌ Reject', callback_data: `admin_decision:${appId}:reject` },
            ],
          ],
        },
      };

      Promise.all(
        ADMIN_IDS.map((adminId) => bot.sendMessage(adminId, summary, { parse_mode: 'Markdown', ...decisionKeyboard }))
      ).then((sentMessages) => {
        sentMessages.forEach((sent, i) => {
          pendingApplications[appId].adminMessages[ADMIN_IDS[i]] = sent.message_id;
        });
        saveApplications(pendingApplications);
      });

      bot.sendMessage(chatId, t(chatId, 'studentSubmitted', record.name), postSubmissionKeyboard(chatId));

      resetSession(chatId);
      return; // waiting on admin decision
    }
  }
});

// ------------------------------------------------------------
// HTTP server + Telegram webhook
// ------------------------------------------------------------
// Why webhook instead of polling:
// On Render's free tier, the service goes to sleep after inactivity.
// Polling only makes OUTBOUND requests, which don't count as activity
// and don't wake a sleeping service. A webhook works the opposite way:
// Telegram sends an INBOUND request to us whenever there's a new
// message, and inbound requests are exactly what wakes Render up.
// If the service is asleep and misses the first attempt, Telegram
// automatically retries webhook deliveries, so messages aren't lost.
// ------------------------------------------------------------
const http = require('http');
const PORT = process.env.PORT || 3000;

// A secret path so random visitors/bots can't send fake updates to your bot.
// Uses part of the bot token, which only Telegram (and you) know.
const WEBHOOK_PATH = `/webhook/${BOT_TOKEN.split(':')[0]}`;

// Render sets this automatically for every web service — no need to configure it.
const EXTERNAL_URL = process.env.RENDER_EXTERNAL_URL;
const WEBHOOK_URL = EXTERNAL_URL ? `${EXTERNAL_URL}${WEBHOOK_PATH}` : null;

// ------------------------------------------------------------
// Self-healing: if anything ever clears the webhook (most commonly
// caused by a stray/duplicate instance of this bot calling getUpdates()
// with the same token, which makes Telegram auto-deregister the
// webhook), we don't want that to mean total silence until someone
// notices. Every time the cron job (or anything else) pings this
// service, we cheaply re-verify and re-register the webhook. Since
// the cron job already hits this URL every couple of minutes, this
// means an accidental webhook wipe self-corrects within minutes
// instead of staying broken indefinitely.
// ------------------------------------------------------------
let lastWebhookCheck = 0;
const WEBHOOK_CHECK_INTERVAL_MS = 60 * 1000; // don't spam Telegram's API

async function ensureWebhookRegistered() {
  if (!WEBHOOK_URL) return;
  const now = Date.now();
  if (now - lastWebhookCheck < WEBHOOK_CHECK_INTERVAL_MS) return;
  lastWebhookCheck = now;

  try {
    const info = await bot.getWebHookInfo();
    if (info.url !== WEBHOOK_URL) {
      console.warn(`⚠️ Webhook was "${info.url || '(empty)'}" — re-registering...`);
      await bot.setWebHook(WEBHOOK_URL);
      console.log(`✅ Webhook re-registered at ${WEBHOOK_URL}`);
    }
  } catch (err) {
    console.error('⚠️ Failed to verify/re-register webhook:', err.message);
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === WEBHOOK_PATH) {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const update = JSON.parse(body);
        bot.processUpdate(update);
      } catch (err) {
        console.error('Failed to process incoming update:', err.message);
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('OK');
    });
    return;
  }

  // Any other request (e.g. UptimeRobot/cron pings, or visiting the URL
  // in a browser). Use this as a free opportunity to self-heal the webhook.
  ensureWebhookRegistered();

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Lalibela Culinary Academy bot is alive ✅');
});

server.listen(PORT, '0.0.0.0', async () => {
  console.log(`🌐 HTTP server listening on port ${PORT}`);

  if (!EXTERNAL_URL) {
    console.error('❌ RENDER_EXTERNAL_URL is not set — cannot register webhook. (This is only expected when running locally.)');
    return;
  }

  try {
    await bot.setWebHook(WEBHOOK_URL);
    console.log(`✅ Webhook registered at ${WEBHOOK_URL}`);
  } catch (err) {
    console.error('❌ Failed to set webhook:', err.message);
  }
});

console.log('Lalibela Culinary Academy bot is running...');
