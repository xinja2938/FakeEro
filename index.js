require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');

const MAX_POSTS_IN_MEMORY = 1000;

function validateEnvironment() {
    const botToken = process.env.BOT_TOKEN;
    const channelUsername = process.env.CHANNEL_USERNAME;
    
    if (!botToken) {
        console.error('ERROR: BOT_TOKEN environment variable is required');
        process.exit(1);
    }
    
    if (!channelUsername) {
        console.error('ERROR: CHANNEL_USERNAME environment variable is required');
        process.exit(1);
    }
    
    if (typeof botToken !== 'string' || botToken.trim().length === 0) {
        console.error('ERROR: BOT_TOKEN must be a non-empty string');
        process.exit(1);
    }
    
    if (typeof channelUsername !== 'string' || channelUsername.trim().length === 0) {
        console.error('ERROR: CHANNEL_USERNAME must be a non-empty string');
        process.exit(1);
    }
    
    const normalizedChannel = channelUsername.startsWith('@') ? channelUsername : `@${channelUsername}`;
    
    return { botToken: botToken.trim(), channelUsername: normalizedChannel.trim() };
}

function sanitizeText(text) {
    if (typeof text !== 'string') return null;
    
    const sanitized = text
        .replace(/[\x00-\x1F\x7F-\x9F]/g, '')
        .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
        .trim();
    
    return sanitized.length > 0 ? sanitized : null;
}

function createPostData(msg) {
    const postData = {
        post_id: msg.message_id || null,
        timestamp: msg.date ? new Date(msg.date * 1000).toISOString() : new Date().toISOString(),
        text: null,
        photo: null,
        video: null
    };
    
    if (msg.text) {
        postData.text = sanitizeText(msg.text);
    }
    
    if (msg.photo && Array.isArray(msg.photo) && msg.photo.length > 0) {
        const lastPhoto = msg.photo[msg.photo.length - 1];
        if (lastPhoto && lastPhoto.file_id) {
            postData.photo = lastPhoto.file_id;
        }
    }
    
    if (msg.video && msg.video.file_id) {
        postData.video = msg.video.file_id;
    }
    
    return postData;
}

function isValidChannel(msg, targetChannel) {
    if (!msg || !msg.chat) return false;
    
    const channelUsername = msg.chat.username ? `@${msg.chat.username}` : null;
    const channelTitle = msg.chat.title || null;
    
    return channelUsername === targetChannel || channelTitle === targetChannel;
}

function logPostData(postData) {
    console.log('=== NEW POST DETECTED ===');
    console.log('Post ID:', postData.post_id);
    console.log('Timestamp:', postData.timestamp);
    console.log('Text:', postData.text || 'No text');
    console.log('Photo file_id:', postData.photo || 'No photo');
    console.log('Video file_id:', postData.video || 'No video');
    console.log('========================');
}

const { botToken, channelUsername } = validateEnvironment();

let bot;
let posts = [];
let isShuttingDown = false;

try {
    bot = new TelegramBot(botToken, { 
        polling: {
            interval: 1000,
            autoStart: true,
            params: {
                timeout: 10
            }
        }
    });
    
    console.log(`✅ Bot initialized successfully`);
    console.log(`📡 Monitoring channel: ${channelUsername}`);
    console.log(`💾 Max posts in memory: ${MAX_POSTS_IN_MEMORY}`);
    
} catch (error) {
    console.error('❌ Failed to initialize bot:', error.message);
    process.exit(1);
}

bot.on('channel_post', async (msg) => {
    if (isShuttingDown) return;
    
    try {
        if (!isValidChannel(msg, channelUsername)) {
            return;
        }
        
        const postData = createPostData(msg);
        
        if (posts.length >= MAX_POSTS_IN_MEMORY) {
            posts.shift();
        }
        
        posts.push(postData);
        
        logPostData(postData);
        console.log(`📊 Total posts in memory: ${posts.length}`);
        
    } catch (error) {
        console.error('❌ Error processing channel post:', error.message);
    }
});

bot.on('polling_error', (error) => {
    console.error('❌ Polling error:', error.message || error);
});

bot.on('error', (error) => {
    console.error('❌ Bot error:', error.message || error);
});

process.on('uncaughtException', (error) => {
    console.error('❌ Uncaught Exception:', error.message);
    gracefulShutdown();
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

function gracefulShutdown() {
    if (isShuttingDown) return;
    
    isShuttingDown = true;
    console.log('\n🛑 Shutting down bot gracefully...');
    console.log(`📊 Total posts captured: ${posts.length}`);
    
    if (bot) {
        try {
            bot.stopPolling();
            setTimeout(() => {
                console.log('✅ Bot stopped successfully');
                process.exit(0);
            }, 1000);
        } catch (error) {
            console.error('❌ Error stopping bot:', error.message);
            process.exit(1);
        }
    } else {
        process.exit(0);
    }
}
