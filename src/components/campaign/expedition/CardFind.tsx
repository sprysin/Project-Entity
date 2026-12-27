import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { cardRegistry } from '../../../cards/CardRegistry';
import { rarityColor } from '../../../cards/rarity';
import { CARD_RARITY_TIERS, type CardRarity } from '../../../types';
import Glint from '../../common/Glint';
import { RewardCard } from '../../game/MatchModals';
import { asCard } from './cards';
import { labels } from './labels';
import './CardFind.css';

/** Cards found on the board open over it, in a glow that follows the rarity climb. */
export function CardFind({ reward, isNew, onContinue }: {
    reward: { glint: number; cards: string[] }; isNew: (id: string) => boolean; onContinue: () => void;
}) {
    const [revealed, setRevealed] = useState<number[]>([]);
    const [rarity, setRarity] = useState<CardRarity>();
    const root = useRef<HTMLElement>(null);
    const pending = revealed.length < reward.cards.length;
    // The card first, then Continue once everything is face up.
    useEffect(() => { root.current?.querySelector<HTMLButtonElement>(pending ? '[data-hidden-reward]' : '.expedition__roll-die')?.focus({ preventScroll: true }); }, [pending]);
    return <section ref={root} className="expedition__find" aria-label={labels['?']} data-revealed={revealed.length > 0 || undefined}
        style={rarity && { '--find-color': rarityColor(rarity), '--find-power': .4 + CARD_RARITY_TIERS[rarity] * .15 } as CSSProperties}>
        <div className="expedition__find-space">
            <span className="expedition__find-glow" aria-hidden="true" />
            {revealed.length > 0 && <span key={revealed.length} className="expedition__find-burst" aria-hidden="true">
                {Array.from({ length: 12 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}
            </span>}
            <div className="expedition__find-cards">
                {reward.glint > 0 && <strong className="expedition__find-glint">+<Glint amount={reward.glint} /></strong>}
                {reward.cards.map((id, index) => {
                    const card = cardRegistry.getCard(id)!;
                    const shown = revealed.includes(index);
                    return <div key={index} className="expedition__find-card" style={{ '--card-color': rarityColor(card.rarity) } as CSSProperties}>
                        {shown && <span className="expedition__find-rarity">{card.rarity}</span>}
                        <RewardCard card={asCard(card, `find-${index}`)} index={index} revealed={shown} isNew={isNew(id)}
                            onClimb={setRarity} onReveal={() => {
                                setRarity(card.rarity);
                                setRevealed(current => [...current, index]);
                            }} />
                    </div>;
                })}
            </div>
        </div>
        <span className="sr-only" role="status">{revealed.map(index => cardRegistry.getCard(reward.cards[index])!.name).join(', ')}</span>
        {/* Takes the dice button's place and look. */}
        {!pending && <footer className="expedition__roll"><div className="expedition__dock">
            <button type="button" className="deck-primary expedition__roll-die" data-sound="select" onClick={onContinue}><span>Continue</span></button>
        </div></footer>}
    </section>;
}
