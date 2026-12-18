import { useState, type Ref } from 'react';
import type { CardDefinition } from '../../../cards/CardRegistry';
import { rarityColor } from '../../../shop/PackLogic';
import { CardPreview } from '../../cards/CardPreview';
import Glint from '../../common/Glint';
import { ExpeditionSummary, ExpeditionSummaryCards, type ExpeditionProgress } from './Exfil';
import { ExpeditionCard } from './ExpeditionCard';
import '../../shop/Shop.css';
import './Expedition.css';

export type ExpeditionFailure = ExpeditionProgress & {
    floors: { known: number; total: number }[];
    lostGlint: number;
    lostCards: string[];
};

export function ExpeditionFailed({ failure, securedCards, titleRef, saved, saving, error, onContinue, onRetry }: {
    failure: ExpeditionFailure; securedCards: readonly string[]; titleRef?: Ref<HTMLHeadingElement>;
    saved: boolean; saving?: boolean; error?: string; onContinue: () => void; onRetry?: () => void;
}) {
    const [inspected, setInspected] = useState<CardDefinition | null>(null);
    const cardButton = (id: string, key: string) => <ExpeditionCard id={id} copyKey={key} onInspect={setInspected} />;
    return <div className="expedition">
        <div className="expedition__playbox">
            <ExpeditionSummary title="Expedition Failed" titleRef={titleRef ?? null} progress={failure} failed
                revealed={depth => failure.floors[depth - 1]}
                stats={<div><dt>Glint lost</dt><dd><Glint amount={failure.lostGlint} /></dd></div>}
                cards={<div className="expedition__failure-cards">
                    <ExpeditionSummaryCards title="Cards lost" ids={failure.lostCards} cardButton={cardButton} />
                    <ExpeditionSummaryCards title="Cards secured" ids={securedCards} cardButton={cardButton} />
                </div>}
                actions={<>
                    {error && <p className="settings-error" role="alert">{error}</p>}
                    <button type="button" className="deck-primary" data-sound="select" disabled={saving}
                        onClick={saved ? onContinue : onRetry}>{saved ? 'Continue' : 'Retry'}</button>
                </>} />
        </div>
        {inspected && <CardPreview card={inspected} packColor={rarityColor(inspected.rarity)} onClose={() => setInspected(null)} />}
    </div>;
}
