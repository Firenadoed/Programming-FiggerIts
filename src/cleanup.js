const logger = require('./logger');
const { GameSession, Message } = require('./models');

function startCleanupJobs() {
    async function deleteOldMessages() {
        try {
            const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
            const result = await Message.deleteMany({ timestamp: { $lt: oneHourAgo } });
            if (result.deletedCount > 0) {
                logger.info(`🗑️ Deleted ${result.deletedCount} old messages`);
            }
        } catch (error) {
            logger.error('Error deleting old messages:', error);
        }
    }

    async function deleteOldSessions() {
        try {
            const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
            const result = await GameSession.deleteMany({ 
                lastActivity: { $lt: oneHourAgo } 
            });
            if (result.deletedCount > 0) {
                logger.info(`🗑️ Deleted ${result.deletedCount} old game sessions`);
            }
        } catch (error) {
            logger.error('Error deleting old sessions:', error);
        }
    }

    const timers = [
        setInterval(deleteOldMessages, 5 * 60 * 1000),
        setInterval(deleteOldSessions, 10 * 60 * 1000)
    ];
    return () => timers.forEach(clearInterval);
}

module.exports = { startCleanupJobs };
