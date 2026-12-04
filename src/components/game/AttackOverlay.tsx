import React, { useLayoutEffect, useState } from 'react';
import { GameState } from '../../types';
import { ATTACK_APPROACH_MS } from '../../game/responseTiming';
import { FieldLink, LinkGraphic, fieldBounds, sameFieldLink } from './AttachmentOverlay';

type Attack = Extract<NonNullable<GameState['deferredAction']>, { kind: 'attack' }>;

function animateAttack(face: HTMLElement, rotation: number, target: FieldLink['target']) {
    const source = fieldBounds(face);
    const dx = target.x + (target.width - source.width) / 2 - source.x;
    const dy = target.y + (target.height - source.height) / 2 - source.y;
    const distance = Math.hypot(dx, dy);
    if (!distance || !source.width || !source.height || !face.offsetWidth || !face.offsetHeight) return;

    const heading = Math.atan2(dx, -dy);
    const turn = ((heading * 180 / Math.PI - rotation + 540) % 360) - 180;
    const cos = Math.cos(heading), sin = Math.sin(heading);
    // Test the edges of both rectangles so a diagonal lunge can get closer without crossing the target.
    const separation = Math.max(...[[1, 0], [0, 1], [cos, sin], [-sin, cos]].map(([x, y]) => {
        const attackerRadius = (source.width * Math.abs(x * cos + y * sin) + source.height * Math.abs(y * cos - x * sin)) / 2;
        const targetRadius = (target.width * Math.abs(x) + target.height * Math.abs(y)) / 2;
        return Math.abs(dx * x + dy * y) / (attackerRadius + targetRadius + 2);
    }));
    const travel = 1 - 1 / separation;
    if (travel <= 0) return;

    const x = dx * face.offsetWidth / source.width;
    const y = dy * face.offsetHeight / source.height;
    const translate = (fraction: number) => `${x * fraction}px ${y * fraction}px`;
    const pullback = translate(-Math.min(20, distance * travel / 3) / distance);
    const strike = translate(travel);
    const aim = `${turn}deg`;
    const approach = face.animate?.([
        { translate: '0px 0px', rotate: '0deg', easing: 'ease-out' },
        { translate: pullback, rotate: `${turn - (turn < 0 ? -9 : 9)}deg`, offset: .48, easing: 'cubic-bezier(.65, 0, .8, .3)' },
        { translate: pullback, rotate: aim, offset: .6, easing: 'cubic-bezier(.55, .02, .45, 1)' },
        { translate: strike, rotate: aim },
    ], { duration: ATTACK_APPROACH_MS, fill: 'forwards' });
    if (!approach) return;
    const stamp = String(performance.now());
    face.dataset.attackMoving = stamp;
    return (recoil: boolean) => {
        approach.cancel();
        const clear = () => {
            if (face.dataset.attackMoving === stamp) delete face.dataset.attackMoving;
        };
        if (!recoil || !face.isConnected) { clear(); return; }
        const retreat = face.animate([
            { translate: strike, rotate: aim, easing: 'cubic-bezier(.16, 1, .3, 1)' },
            { translate: '0px 0px', rotate: aim, offset: .78, easing: 'ease-out' },
            { translate: '0px 0px', rotate: '0deg' },
        ], { delay: 80, duration: 220, fill: 'backwards' });
        void retreat.finished.then(clear, clear);
    };
}

/** Mark the declaration, then hold the attacker at contact until the combat result arrives. */
export function AttackOverlay({ arenaRef, attack, defendingPlayerId, ready }: {
    arenaRef: React.RefObject<HTMLDivElement | null>;
    attack?: Attack;
    defendingPlayerId: string;
    ready: boolean;
}) {
    const [link, setLink] = useState<FieldLink | null>(null);
    const attackerId = attack?.attackerId;
    const targetId = attack?.targetId;
    useLayoutEffect(() => {
        const arena: HTMLDivElement | null = arenaRef.current;
        if (!arena || !attackerId || !targetId) { setLink(null); return; }
        let frame = 0;
        let source: HTMLElement | undefined;
        let target: HTMLElement | undefined;
        let endAttack: ReturnType<typeof animateAttack>;
        let canMove = ready && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const stopMotion = () => { endAttack?.(false); endAttack = undefined; };
        const update = () => {
            if (!source?.isConnected || source.dataset.fieldCardId !== attackerId
                || !target?.isConnected || (targetId === 'direct'
                    ? target.dataset.playerHandTarget !== defendingPlayerId : target.dataset.fieldCardId !== targetId)) {
                const cards = Array.from(arena.querySelectorAll<HTMLElement>('[data-field-card-id]'));
                source = cards.find(element => element.dataset.fieldCardId === attackerId);
                target = targetId === 'direct'
                    ? Array.from(arena.querySelectorAll<HTMLElement>('[data-player-hand-target]'))
                        .find(element => element.dataset.playerHandTarget === defendingPlayerId)
                    : cards.find(element => element.dataset.fieldCardId === targetId);
            }
            if (!source?.isConnected || !target?.isConnected) { setLink(previous => previous === null ? previous : null); frame = requestAnimationFrame(update); return; }
            const next = { source: fieldBounds(source), target: fieldBounds(target) };
            if (canMove) {
                canMove = false;
                const face = source.closest<HTMLElement>('[data-card-face]');
                const targetFace = target.closest<HTMLElement>('[data-card-face]');
                // The defender may still be flipping. Aim at its settled footprint.
                const footprint = targetFace ? fieldBounds(targetFace) : next.target;
                if (targetFace && Number(target.dataset.cardRotation) % 180 !== 0) {
                    const { width, height } = footprint;
                    footprint.x += (width - height) / 2;
                    footprint.y += (height - width) / 2;
                    footprint.width = height;
                    footprint.height = width;
                }
                if (face) endAttack = animateAttack(face, Number(source.dataset.cardRotation), footprint);
                if (endAttack) {
                    window.addEventListener('resize', stopMotion);
                    setLink(null);
                    return;
                }
            }
            setLink(previous => previous && sameFieldLink(previous, next) ? previous : next);
            frame = requestAnimationFrame(update);
        };
        update();
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('resize', stopMotion);
            endAttack?.(true);
        };
    }, [arenaRef, attackerId, targetId, defendingPlayerId, ready]);
    return attack && link ? <LinkGraphic link={link} kind="attack" outlineTarget={targetId !== 'direct'} /> : null;
}
