const interfaceColor = (token) => `color-mix(in srgb, var(--ui-${token}) calc(<alpha-value> * 100%), transparent)`;

export default {
    content: ['./index.html', './src/**/*.{ts,tsx}'],
    safelist: ['bg-slate-900/40', 'bg-purple-900/40'],
    theme: {
        extend: {
            colors: {
                'ui-background': interfaceColor('background'),
                'ui-text': interfaceColor('text'),
                'ui-gold': interfaceColor('gold'),
                'ui-gold-highlight': interfaceColor('gold-highlight'),
                'ui-gold-fill': interfaceColor('gold-fill'),
            },
        },
    },
    plugins: [],
};
