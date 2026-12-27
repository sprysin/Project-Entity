const stairs = ['M3 2H29V30H25V6H7V30H3Z', 'M10 12H14V17H18V22H22V30H10Z'];
const icons: Partial<Record<string, string[]>> = {
    D: [
        'M10 1H22L26 6V12L22.5 15.5L19.5 20H12.5L9.5 15.5L6 12V6ZM9 8L14.5 10.5L13.5 13.5L9.5 12ZM23 8L17.5 10.5L18.5 13.5L22.5 12ZM16 13.5L17.5 16H14.5ZM15.3 17.5H16.7V20H15.3Z',
        'M2.75 17.25L26.55 27.45L30.5 31.2L25.05 30.95L1.25 20.75L3.4 19.6Z',
        'M29.25 17.25L5.45 27.45L1.5 31.2L6.95 30.95L30.75 20.75L28.6 19.6Z',
    ],
    E: [
        'M30.5 21.5L22 28.5L12 27L7 20L8.5 13L13.5 10.5L17.5 12L16.5 14.5L14.5 13L12 14.5L11 18.5L13.5 23L20.5 25.5Z',
        'M1.5 10.5L10 3.5L20 5L25 12L23.5 19L18.5 21.5L14.5 20L15.5 17.5L17.5 19L20 17.5L21 13.5L18.5 9L11.5 6.5Z',
    ],
    '?': ['M5.5 12V2.5H21L27.5 9V14.5L18.5 19V22H13.5V16L22.5 11.5V11L19 7.5H10.5V12Z', 'M16 24L20 28L16 32L12 28Z'],
    T: ['M5 2H27L31 12L27.25 17.5L23.5 12L19.75 17.5L16 12L12.25 17.5L8.5 12L4.75 17.5L1 12Z', 'M4 20H28V30H4ZM7 22.5H17V27H7ZM20 22.5H25V30H20Z'],
    S: stairs,
    X: stairs,
    arrow: ['M7 3H17L29 16L17 29H7L19 16Z'],
};

/** Expedition board glyphs. Straight segments only, to match the board's sharp edges. */
export function ExpeditionIcon({ kind, angle }: { kind: string; angle?: number }) {
    const paths = icons[kind];
    return paths ? <svg viewBox="0 0 32 32" fill="currentColor" fillRule="evenodd" aria-hidden="true"
        style={angle === undefined ? undefined : { rotate: `${angle}deg` }}>
        {paths.map(path => <path key={path} d={path} />)}
    </svg> : null;
}
