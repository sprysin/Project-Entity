export const ventEvent = {
    title: 'A strange smell comes from the Vents...',
    choices: [
        { label: 'Follow the smell', outcome: 'You turn around a few corners and stumble upon a lounge, with leftover apple pie. You decide to take a rest and eat some.', healing: 10 },
        { label: 'Stay on course', outcome: 'You continue on your expedition, the smell slowly fading away.', healing: 0 },
    ],
};
export type EventChoice = (typeof ventEvent.choices)[number];
