import React, { useMemo, useState } from 'react';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { getSettings } from '../../desktop/storage';
import { isDeckInPool, isDeckPlayable } from '../../decks';
import { createDraftStarter } from '../../game/draftDuel';
import type { RoomAction, RoomView, Seat } from '../../multiplayer/protocol';
import { PACKS } from '../../shop/packs';
import { CardPreview } from '../cards/CardPreview';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import ProfileAvatar from '../common/ProfileAvatar';
import DeckCreator from '../decks/DeckCreator';
import { PackOpening } from '../shop/PackOpening';
import DraftPackReveal from '../singleplayer/DraftPackReveal';
import StandbyDeck from '../singleplayer/StandbyDeck';
import '../singleplayer/DraftPortrait.css';
import '../singleplayer/Singleplayer.css';

export function OnlineDraft({ room, draft, seat, blocked, send, onLeave, opponentImage }: {
    opponentImage: string | null;
    room: RoomView; draft: NonNullable<RoomView['draft']>; seat: Seat; blocked: boolean;
    send: (action: RoomAction) => boolean; onLeave: () => void;
}) {
    const [stage, setStage] = useState<'reveal' | 'packs' | 'edit' | 'standby'>(room.rounds ? 'standby' : 'reveal');
    const [index, setIndex] = useState(0);
    const [deck, setDeck] = useState(draft.deck);
    const [inspected, setInspected] = useState<CardDefinition | null>(null);
    const starter = useMemo(createDraftStarter, []);
    const batches = draft.batches.map(({ packId, cardIds }) => ({
        pack: PACKS.find(pack => pack.id === packId)!,
        cards: cardIds.map(id => cardRegistry.getCard(id)!),
    }));
    const packs = [...new Set(batches.map(batch => batch.pack))];
    const ready = room.seats[seat]?.ready;
    const valid = isDeckPlayable(deck) && isDeckInPool(deck, draft.pool);
    const batch = batches[index];

    if (stage === 'edit') return <DeckCreator onBack={() => setStage('standby')}
        draft={{ deck, pool: draft.pool, starterDeck: starter, onDone: next => { setDeck(next); setStage('standby'); } }} />;

    return <main className="entity-page shop singleplayer">
        {stage === 'standby' ? <header className="entity-topbar"><PageBrand section="MULTIPLAYER / DRAFT MODE" /><BackToHubButton onClick={onLeave} /></header>
            : <div className="draft-reveal-exit"><BackToHubButton onClick={onLeave} /></div>}
        <div className={`shop-body ${stage === 'reveal' ? 'shop-body--draft-reveal' : stage === 'packs' ? 'shop-body--opening' : 'shop-body--standby'}`}>
            {stage === 'reveal' ? <DraftPackReveal packs={packs} onOpen={() => setStage('packs')} /> : stage === 'packs' ? <>
                <div className="entity-section-heading"><h1 className="entity-title">{batch.pack.name}</h1></div>
                <p className="shop-session-progress">Pack {index + 1} / {batches.length}</p>
                <React.Fragment key={index}><PackOpening pack={batch.pack} cards={batch.cards} onInspect={setInspected} onContinue={() => {
                    setInspected(null);
                    if (index === batches.length - 1) setStage('edit');
                    else setIndex(index + 1);
                }} previousPack={batches[index - 1]?.pack} newBatch={index > 0 && batch.pack !== batches[index - 1].pack} /></React.Fragment>
            </> : <>
                <div className="entity-section-heading"><h1 className="entity-title">Duel standby <span className="draft-standby-game-heading">– Game {room.rounds + 1}</span></h1></div>
                <section className="draft-duel-standby">
                    <StandbyDeck run={{ packs, batches, deck, opponentDeck: starter }} onEdit={() => setStage('edit')}
                        onInspect={setInspected} editingDisabled={ready || blocked} />
                    <div className="draft-standby-match">
                        <div className="draft-standby-scoreboard online-scoreboard" role="status">
                            {([seat, 1 - seat] as const).map((index, row) => <div key={index}>
                                <div className="draft-standby-portrait"><div className="draft-portrait draft-standby-avatar">
                                    <ProfileAvatar image={row === 0 ? getSettings().profileImage : opponentImage} />
                                </div></div>
                                <span>{room.seats[index]?.name}</span><strong>{room.score[index]}</strong>
                                <small>{room.seats[index]?.ready ? 'Ready' : 'Preparing'}</small>
                            </div>)}
                        </div>
                        <button className="entity-primary" data-sound="select" disabled={blocked || !valid}
                            onClick={() => send(ready ? { type: 'unready' } : { type: 'ready', deck })}>
                            {ready ? 'Cancel ready' : `Ready for game ${room.rounds + 1}`}
                        </button>
                    </div>
                </section>
            </>}
        </div>
        {inspected && <CardPreview card={inspected} onClose={() => setInspected(null)} />}
    </main>;
}
