import React, { useState } from 'react';
import { isMandatoryReaction } from '../../game/cardHelpers';
import type { EffectChoiceView, RemoteDuel } from '../../multiplayer/protocol';
import { EffectModal } from '../game/MatchModals';
import { DuelPrompt } from '../game/DuelPrompt';
import { CardSelectionModal } from '../game/SelectionModals';
import { CardType } from '../../types';

function Choice({ option, remote }: { option: EffectChoiceView; remote: RemoteDuel }) {
    const [selected, setSelected] = useState<number[]>([]);
    const [peeking, setPeeking] = useState(false);
    const materialGroup = option.materialGroups?.findIndex(group =>
        group.length === selected.length && group.every(index => selected.includes(index)));
    const toggle = (index: number) => setSelected(current => current.includes(index)
        ? current.filter(value => value !== index) : option.materialGroups ? [...current, index] : option.max === 1 ? [index]
            : current.length < option.max ? [...current, index] : current);
    if (option.cards) {
        const cards = option.cards.map((card, index) => card ?? {
            instanceId: `hidden-choice:${index}`, id: 'hidden', name: 'Face-down card',
            ownerId: '', type: CardType.PAWN, rarity: 'Common' as const, level: 0, atk: 0, def: 0, effectText: '',
        });
        return <CardSelectionModal title={option.card.name} prompt={option.label}
            cards={cards} hiddenCardIds={cards.filter((_, index) => !option.cards?.[index]).map(card => card.instanceId)}
            selectedIndex={null} selectedIndices={selected} onSelect={index => { if (index !== null) toggle(index); }}
            blocked={remote.blocked} confirmDisabled={materialGroup === undefined ? selected.length < option.min : materialGroup < 0}
            confirmLabel={option.confirmLabel ?? 'Confirm selection'} emptyLabel="No eligible cards"
            onCancel={option.canCancel ? () => remote.send({ type: 'cancelChoice' }) : undefined}
            onBack={option.canGoBack ? () => remote.send({ type: 'previousChoice' }) : undefined}
            onConfirmMulti={indices => remote.send({ type: 'choose', indices: materialGroup === undefined ? indices : [materialGroup] })} />;
    }
    return <DuelPrompt className="duel-prompt--effect-choice" ariaLabel={option.label} title={option.card.name}
        peeking={peeking} setPeeking={setPeeking} actions={[
            ...option.labels.map((label, index) => ({ label, variant: 'primary' as const, disabled: remote.blocked,
                onClick: () => remote.send({ type: 'choose', indices: [index] }) })),
            ...(option.canGoBack ? [{ label: 'Back', onClick: () => remote.send({ type: 'previousChoice' }) }] : []),
            ...(option.canCancel ? [{ label: 'Cancel', onClick: () => remote.send({ type: 'cancelChoice' }) }] : []),
        ]} />;
}

export function OnlineEffectPrompt({ remote }: { remote: RemoteDuel }) {
    const [peeking, setPeeking] = useState(false);
    const { game, choice } = remote.view;
    if (choice?.fieldTargets || choice?.placements) return null;
    if (choice) return <React.Fragment key={`${choice.card.instanceId}:${choice.step}`}><Choice option={choice} remote={remote} /></React.Fragment>;
    const reaction = game.pendingReactions?.[0];
    if (!reaction || remote.blocked || game.response || game.resolvingChain || game.pendingVoidReturns?.length
        || game.pendingVoidSelections?.length || game.drawnBombs?.length || game.peekEvents?.length) return null;
    if (isMandatoryReaction(reaction.card, reaction.trigger) || reaction.trigger === 'switch' && reaction.card.switchMandatory) return null;
    return <EffectModal triggeredEffect={reaction.card} canActivate isPeekingField={peeking} setIsPeekingField={setPeeking}
        decline={() => remote.send({ type: 'command', command: { type: 'cancelEffect', cardId: reaction.card.instanceId } })}
        resolveEffect={card => remote.send({ type: 'effect', cardId: card.instanceId })} />;
}
