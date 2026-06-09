require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  ApplicationCommandOptionType,
} = require('discord.js');

// 1. Initialize Client
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

// 2. Simple In-Memory Database
// Note: On Render, this resets when the bot restarts. You'll eventually want to upgrade to MongoDB!
const db = new Map();

function getUser(userId) {
  if (!db.has(userId)) {
    db.set(userId, { wallet: 500, bank: 0, job: null, applyCooldown: 0 });
  }
  return db.get(userId);
}

// 3. Define the Jobs & Quiz Data
const jobs = {
  cashier: { name: 'Cashier', pay: 100, requiredQuestions: 3, cooldownMs: 0 },
  lawyer: {
    name: 'Lawyer',
    pay: 1000,
    requiredQuestions: 10,
    cooldownMs: 3 * 24 * 60 * 60 * 1000,
  }, // 3 Days
  judge: {
    name: 'Judge',
    pay: 3000,
    requiredQuestions: 15,
    cooldownMs: 7 * 24 * 60 * 60 * 1000,
  }, // 7 Days
};

const quizQuestions = [
  { q: 'What is 2 + 2?', a: '4' },
  { q: 'What color is the sky?', a: 'blue' },
  { q: 'How many cents in a dollar?', a: '100' },
  // Add hundreds of questions here for your 40 jobs!
];

// 4. Define Slash Commands
const commands = [
  { name: 'help', description: 'See all bot commands' },
  { name: 'balance', description: 'Check your wallet and bank' },
  {
    name: 'deposit',
    description: 'Deposit money into the bank',
    options: [
      {
        name: 'amount',
        type: ApplicationCommandOptionType.Integer,
        description: 'Amount to deposit',
        required: true,
      },
    ],
  },
  {
    name: 'withdraw',
    description: 'Withdraw money from the bank',
    options: [
      {
        name: 'amount',
        type: ApplicationCommandOptionType.Integer,
        description: 'Amount to withdraw',
        required: true,
      },
    ],
  },
  {
    name: 'rob',
    description: 'Attempt to rob someone (Risk of arrest!)',
    options: [
      {
        name: 'target',
        type: ApplicationCommandOptionType.User,
        description: 'Who to rob',
        required: true,
      },
    ],
  },
  { name: 'jobs', description: 'List available jobs' },
  {
    name: 'apply',
    description: 'Take a quiz to get a job',
    options: [
      {
        name: 'jobname',
        type: ApplicationCommandOptionType.String,
        description: 'Name of the job (e.g., cashier, lawyer)',
        required: true,
      },
    ],
  },
  { name: 'work', description: 'Work your job to earn money' },
];

// 5. Bot Ready & Command Registration
client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}!`);
  const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
  try {
    console.log('Refreshing slash commands...');
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), {
      body: commands,
    });
    console.log('Commands registered!');
  } catch (error) {
    console.error(error);
  }
});

// 6. Command Logic
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const user = getUser(interaction.user.id);
  const { commandName } = interaction;

  if (commandName === 'help') {
    return interaction.reply(
      '📜 **Commands:**\n`/balance` - Check money\n`/deposit <amount>` - Bank money\n`/withdraw <amount>` - Get cash\n`/rob <user>` - Steal cash\n`/jobs` - See jobs\n`/apply <job>` - Take quiz\n`/work` - Get paid'
    );
  }

  if (commandName === 'balance') {
    return interaction.reply(
      `💰 **Wallet:** $${user.wallet} | **Bank:** $${user.bank}`
    );
  }

  if (commandName === 'deposit') {
    const amount = interaction.options.getInteger('amount');
    if (amount > user.wallet)
      return interaction.reply("You don't have that much in your wallet!");
    user.wallet -= amount;
    user.bank += amount;
    return interaction.reply(`Deposited $${amount} into your bank.`);
  }

  if (commandName === 'withdraw') {
    const amount = interaction.options.getInteger('amount');
    if (amount > user.bank)
      return interaction.reply("You don't have that much in your bank!");
    user.bank -= amount;
    user.wallet += amount;
    return interaction.reply(`Withdrew $${amount} from your bank.`);
  }

  if (commandName === 'rob') {
    const targetUser = interaction.options.getUser('target');
    const targetData = getUser(targetUser.id);

    if (targetData.wallet < 50)
      return interaction.reply(
        "They don't have enough cash on them to be worth robbing."
      );

    // 50% chance to rob, 50% chance to get caught
    const success = Math.random() > 0.5;

    if (success) {
      const stolen = Math.floor(targetData.wallet * 0.5); // Steal half their wallet
      targetData.wallet -= stolen;
      user.wallet += stolen;
      return interaction.reply(
        `🥷 You successfully robbed ${targetUser.username} for $${stolen}!`
      );
    } else {
      const fine = Math.floor(user.wallet * 0.3); // Lose 30% of your wallet if caught
      user.wallet -= fine;
      return interaction.reply(
        `🚔 **CAUGHT!** The police caught you. You were fined $${fine}.`
      );
    }
  }

  if (commandName === 'jobs') {
    return interaction.reply(
      '**Available Jobs:**\n1. Cashier (Fast, low pay)\n2. Lawyer (Requires 10 questions, 3 days study)\n3. Judge (Requires 15 questions, 7 days study)\nUse `/apply <jobname>` to start.'
    );
  }

  if (commandName === 'work') {
    if (!user.job)
      return interaction.reply("You don't have a job! Use `/apply`.");
    user.wallet += jobs[user.job].pay;
    return interaction.reply(
      `You worked as a ${jobs[user.job].name} and earned $${
        jobs[user.job].pay
      }!`
    );
  }

  if (commandName === 'apply') {
    const jobName = interaction.options.getString('jobname').toLowerCase();
    const job = jobs[jobName];

    if (!job) return interaction.reply("That job doesn't exist!");

    // Check cooldowns (for Lawyer/Judge)
    if (Date.now() < user.applyCooldown) {
      const timeLeft = Math.ceil(
        (user.applyCooldown - Date.now()) / (1000 * 60 * 60 * 24)
      );
      return interaction.reply(
        `⏳ You must study for ${timeLeft} more days before taking this exam again!`
      );
    }

    await interaction.reply(
      `📝 Starting the quiz for **${job.name}**. You must answer ${job.requiredQuestions} questions correctly. Answer in the chat!`
    );

    let score = 0;
    const filter = (m) => m.author.id === interaction.user.id;
    const collector = interaction.channel.createMessageCollector({
      filter,
      time: 60000,
      max: job.requiredQuestions,
    });

    // Ask the first question
    let currentQIndex = Math.floor(Math.random() * quizQuestions.length);
    interaction.channel.send(
      `**Question 1:** ${quizQuestions[currentQIndex].q}`
    );

    collector.on('collect', (m) => {
      if (
        m.content.toLowerCase() === quizQuestions[currentQIndex].a.toLowerCase()
      ) {
        score++;
        m.reply('✅ Correct!');
      } else {
        m.reply(`❌ Wrong! The answer was ${quizQuestions[currentQIndex].a}`);
      }

      if (score + (collector.collected.size - score) < job.requiredQuestions) {
        currentQIndex = Math.floor(Math.random() * quizQuestions.length);
        interaction.channel.send(
          `**Question ${collector.collected.size + 1}:** ${
            quizQuestions[currentQIndex].q
          }`
        );
      }
    });

    collector.on('end', (collected) => {
      if (score === job.requiredQuestions) {
        user.job = jobName;
        interaction.channel.send(
          `🎉 Congratulations! You passed the exam and are now a **${job.name}**!`
        );
      } else {
        user.applyCooldown = Date.now() + job.cooldownMs;
        interaction.channel.send(
          `😢 You failed. You scored ${score}/${job.requiredQuestions}. You must wait before applying again.`
        );
      }
    });
  }
});

client.login(process.env.TOKEN);
