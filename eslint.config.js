const globals = require('globals');

const commonRules = {
    'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'no-console': 'off',
};

module.exports = [
    {
        ignores: ['node_modules/**', 'public/images/**', 'public/sounds/**'],
    },
    {
        files: ['src/**/*.js', 'test/**/*.js', 'eslint.config.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: globals.node,
        },
        rules: {
            ...commonRules,
            'no-undef': 'error',
        },
    },
    {
        // Browser client: classic script, uses the socket.io global and
        // functions invoked from inline onclick handlers in index.html.
        files: ['public/index.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                io: 'readonly',
            },
        },
        rules: {
            ...commonRules,
            'no-undef': 'error',
            'no-restricted-globals': 'off',
        },
    },
];
