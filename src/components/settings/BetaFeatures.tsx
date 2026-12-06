import { useId, useState } from 'react';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import FlintlockDemo from './FlintlockDemo';
import ExpeditionDemo from './ExpeditionDemo';
import './StyleGuide.css';

const features = [
    { name: 'Flintlock Pawn', Demo: FlintlockDemo },
    { name: 'Expeditions', Demo: ExpeditionDemo },
];

export default function BetaFeatures({ onBack }: { onBack: () => void }) {
    const id = useId();
    const [active, setActive] = useState(0);
    const { Demo } = features[active];

    return <main className="style-guide entity-page flex-1 min-h-0 font-mono">
        <div className="entity-topbar"><PageBrand section="SETTINGS / BETA FEATURES" /><BackToHubButton label="Back to settings" onClick={onBack} /></div>
        <div className="style-guide__body">
            <header className="settings-header">
                <div className="settings-heading"><h1>BETA <em>FEATURES</em></h1></div>
            </header>
            <div className="style-guide__layout">
                <div className="style-guide__nav" role="tablist" aria-label="Beta features" aria-orientation="vertical">
                    {features.map(({ name }, index) => <button key={name} type="button" role="tab"
                        id={`${id}-tab-${index}`} aria-controls={`${id}-panel`} aria-selected={active === index}
                        tabIndex={active === index ? 0 : -1} data-sound="select" onClick={() => setActive(index)}
                        onKeyDown={event => {
                            const next = event.key === 'Home' ? 0 : event.key === 'End' ? features.length - 1
                                : event.key === 'ArrowDown' ? (index + 1) % features.length
                                    : event.key === 'ArrowUp' ? (index + features.length - 1) % features.length : null;
                            if (next === null) return;
                            event.preventDefault();
                            setActive(next);
                            document.getElementById(`${id}-tab-${next}`)?.focus();
                        }}>{name}</button>)}
                </div>
                <div key={active} id={`${id}-panel`} className="style-guide__content" role="tabpanel"
                    aria-labelledby={`${id}-tab-${active}`} tabIndex={0}>
                    <Demo onBack={onBack} />
                </div>
            </div>
        </div>
    </main>;
}
