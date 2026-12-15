// Minimal structured logger: one line per event, level-tagged, stdout for
// info/debug and stderr for warn/error. Swap this module for pino/winston later.
function write(level, args) {
    const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${args.map(String).join(' ')}`;
    if (level === 'error' || level === 'warn') console.error(line);
    else console.log(line);
}

module.exports = {
    info: (...args) => write('info', args),
    warn: (...args) => write('warn', args),
    error: (...args) => write('error', args),
    debug: (...args) => {
        if (process.env.DEBUG) write('debug', args);
    },
};
