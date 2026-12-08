import { useLayoutEffect, useRef } from 'react';

export default function FittedLabel({ text, className }: { text: string; className: string }) {
    const plate = useRef<HTMLSpanElement>(null);
    const label = useRef<HTMLSpanElement>(null);

    useLayoutEffect(() => {
        const container = plate.current;
        const content = label.current;
        if (!container || !content) return;
        const fit = () => {
            const scale = Math.min(1, container.clientWidth / Math.max(1, content.offsetWidth));
            content.style.transform = `scaleX(${scale})`;
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(container);
        observer.observe(content);
        return () => observer.disconnect();
    }, [text]);

    return <span className={`fitted-label ${className}`} ref={plate}><span ref={label}>{text}</span></span>;
}
