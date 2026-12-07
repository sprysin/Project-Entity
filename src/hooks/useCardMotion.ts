import { useEffect, useLayoutEffect, useRef, useState, RefObject } from 'react';
import { Card, GameState, Position } from '../types';
import { fieldCardRotation } from '../components/game/fieldCardRotation';
import { playSound } from '../audio';
import type { ShatterSource } from './useAnimations';
import { isContract } from '../game/cardHelpers';
import { useManagedTimeout } from './useManagedTimeout';

export const VASSAL_IMPACT_MS = 1250;
export const CONTRACT_ACTIVATION_MS = 1000;
export const MERGE_SUMMON_MS = 2600;
export const MERGE_CONVERGENCE_MS = MERGE_SUMMON_MS * .8;
export const SUMMON_REVEAL_MS = 1550;
export const EVOLUTION_MS = 2000;
export const SUMMON_REVERB_RING_MS = 720;
export const SUMMON_REVERB_RING_STAGGER_MS = 110;
export const SUMMON_REVERB_ZONE_MS = 550;
export const SUMMON_REVERB_ZONE_STAGGER_MS = 65;

export function summonReverbDuration(reducedMotion: boolean) {
    // With reduced motion, only the zone glow plays and all zones start together.
    return reducedMotion ? SUMMON_REVERB_ZONE_MS : SUMMON_REVERB_RING_MS + 2 * SUMMON_REVERB_RING_STAGGER_MS;
}

export type SummonEffect = {
    id: number;
    kind: 'pawn' | 'vassal' | 'merge';
    card: Card;
    playerIndex: number;
    slot: number;
    fieldDelay: number;
    reverbDuration: number;
    revealDelay: number;
};

export type EvolutionEffect = { cardId: string; material: Card };

type Location = { key: string; card: Card; hidden: boolean; rotation: number; rect?: DOMRect; shatter?: ShatterSource; attached?: boolean };
export type CardMotion = { id: string; card: Card; hidden: boolean; from: DOMRect; to: DOMRect; rotation: number; fromRotation: number; delay?: number; duration?: number; activation?: boolean; deckFlipDelay?: number; mergeMaterial?: boolean };

/** Observe committed zone changes and track when their presentation settles. */
export function useCardMotion(game: GameState | null, refs: RefObject<Map<string, HTMLElement>>, viewerIndex?: number, suppressedCardIds: string[] = [], onActionDestroyed?: (key: string, source: ShatterSource) => void, motionSources?: Record<string, string>) {
    const previous = useRef<Map<string, Location>>(new Map());
    const playedSources = useRef<Record<string, string> | undefined>(undefined);
    const previousGame = useRef<GameState | null>(null);
    const waypoints = useRef(new Map<string, { key: string; rect: DOMRect; rotation: number }>());
    const activated = useRef(new Set<string>());
    const [motions, setMotions] = useState<CardMotion[]>([]);
    const [landings, setLandings] = useState<Animation[]>([]);
    const [summons, setSummons] = useState<SummonEffect[]>([]);
    const [evolutions, setEvolutions] = useState<EvolutionEffect[]>([]);
    const summonSerial = useRef(0);
    const revealEndsAt = useRef(0);
    const presentedSummons = useRef(new Set<string>());
    const [contractActivations, setContractActivations] = useState<string[]>([]);
    const presentedContracts = useRef(new Set<string>());
    const schedule = useManagedTimeout();
    useEffect(() => {
        if (typeof document === 'undefined') return;
        const measure = () => {
            const measured = new Map<string, DOMRect | undefined>();
            previous.current.forEach(location => {
                if (!measured.has(location.key)) measured.set(location.key, refs.current.get(location.key)?.getBoundingClientRect());
                location.rect = measured.get(location.key) ?? location.rect;
            });
        };
        // Capture hover/selection offsets before the click changes the board.
        document.addEventListener('pointerdown', measure, true);
        document.addEventListener('keydown', measure, true);
        return () => {
            document.removeEventListener('pointerdown', measure, true);
            document.removeEventListener('keydown', measure, true);
        };
    }, [refs]);
    useLayoutEffect(() => {
        if (!game || previousGame.current && previousGame.current.duelId !== game.duelId) {
            previous.current.clear();
            previousGame.current = null;
            revealEndsAt.current = 0;
            presentedSummons.current.clear();
            setSummons(current => current.length ? [] : current);
            setEvolutions(current => current.length ? [] : current);
        }
        if (!game) return;
        if (previousGame.current?.turnNumber !== game.turnNumber) presentedSummons.current.clear();
        const next = new Map<string, Location>();
        // A pile may contain many cards, but all share one visible location.
        const measured = new Map<string, DOMRect | undefined>();
        const add = (card: Card, key: string, hidden = false, rotation = 0, attached = false) => {
            const el = refs.current.get(key);
            if (!measured.has(key)) measured.set(key, el?.getBoundingClientRect());
            const face = /-(pawn|action)-/.test(key) ? el?.querySelector<HTMLElement>('[data-card-face] [data-field-card-id]') : undefined;
            next.set(card.instanceId, {
                card, key, hidden, rotation, rect: measured.get(key), attached,
                shatter: face ? {
                    rect: face.getBoundingClientRect(), cardMarkup: face.innerHTML,
                    rotation: Number(face.dataset?.cardRotation ?? 0), faceDown: face.classList.contains('card-back')
                } : undefined
            });
        };
        game.players.forEach((p, pi) => {
            p.hand.forEach((card, i) => {
                const key = `${pi}-hand-${i}`;
                const opposing = refs.current.get(key)?.dataset?.opposingSide === 'true';
                add(card, key, pi !== (viewerIndex ?? game.activePlayerIndex),
                    fieldCardRotation({ card, position: Position.ATTACK }, opposing));
            });
            p.deck.forEach(c => add(c, `deck-${pi}`, true));
            p.reserve.forEach(c => add(c, `reserve-${pi}`, true));
            p.discard.forEach(c => add(c, `discard-${pi}`));
            p.void.forEach(c => add(c, `void-${pi}`));
            (['pawn', 'action'] as const).forEach(type => p[type === 'pawn' ? 'pawnZones' : 'actionZones'].forEach((z, i) => {
                if (!z) return;
                const key = `${pi}-${type}-${i}`;
                const opposing = refs.current.get(key)?.dataset?.opposingSide === 'true';
                add(z.card, key, z.position === Position.HIDDEN, fieldCardRotation(z, opposing), !!z.attachedToInstanceIds?.length);
            }));
        });
        game.landStack?.forEach(zone => add(zone.card, 'land'));
        const sources = playedSources.current !== motionSources ? motionSources : undefined;
        playedSources.current = motionSources;
        const previousByZone = new Map([...previous.current.values()].map(location => [location.key, location]));
        const sourceFor = (id: string) => {
            const key = sources?.[id];
            return (key ? previousByZone.get(key) : undefined) ?? previous.current.get(id);
        };
        const newActivations = new Set((game.chain ?? []).filter(link => !previousGame.current?.chain?.some(previous =>
            previous.context.card.instanceId === link.context.card.instanceId)).map(link => link.context.card.instanceId));
        const batch: CardMotion[] = [];
        const summonBatch: SummonEffect[] = [];
        const reducedMotion = typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const pawns = new Map(game.players.flatMap((player, playerIndex) => player.pawnZones.flatMap((zone, slot) =>
            zone ? [[zone.card.instanceId, { zone, playerIndex, slot }] as const] : [])));
        const evolvingIds = new Set<string>();
        for (const [id, { zone, playerIndex, slot }] of pawns) {
            const origin = zone.summonOrigin;
            if (origin?.type !== 'evolution') continue;
            const material = previous.current.get(origin.materialId);
            if (material?.key !== `${playerIndex}-pawn-${slot}`) continue;
            evolvingIds.add(id);
            evolvingIds.add(origin.materialId);
            if (reducedMotion || !material.rect) continue;
            const event = { cardId: id, material: material.card };
            setEvolutions(current => [...current, event]);
            schedule(() => playSound('high-effect'), 220);
            schedule(() => setEvolutions(current => current.filter(item => item !== event)), EVOLUTION_MS);
        }
        const featuredSummons = new Set<string>();
        if (previousGame.current) for (const [id, { zone, playerIndex }] of pawns) {
            const sourceKey = sources?.[id] ?? sourceFor(id)?.key ?? '';
            if (zone.summonOrigin?.type === 'evolution' || zone.position === Position.HIDDEN || zone.summonedTurn !== game.turnNumber || /^\d+-pawn-\d+$/.test(sourceKey)) continue;

            // A face-up level 8–10 Pawn played from hand requires tributes.
            const highLevel = zone.card.level >= 8 && zone.card.level <= 10;
            const tributeOrSpecial = zone.specialSummoned || /^\d+-hand-\d+$/.test(sourceKey);
            if (!zone.summonOrigin && !(highLevel && tributeOrSpecial)) continue;

            const key = `${playerIndex}:${zone.card.id}`;
            if (presentedSummons.current.has(key)) continue;
            presentedSummons.current.add(key);
            featuredSummons.add(id);
        }
        const mergePawns = new Set<string>();
        const mergeMaterials = new Set<string>();
        if (!reducedMotion) {
            for (const id of featuredSummons) {
                const zone = pawns.get(id)?.zone;
                if (zone?.summonOrigin?.type !== 'merge') continue;
                const source = sourceFor(id), destination = next.get(id);
                if (!source || /^\d+-pawn-\d+$/.test(source.key) || !destination?.rect) continue;
                const materials = zone.summonOrigin.materialIds.map(id => previous.current.get(id));
                if (!materials.length || materials.some(source => !source?.rect || !/^\d+-pawn-\d+$/.test(source.key))) continue;
                mergePawns.add(id);
                materials.forEach(source => {
                    mergeMaterials.add(source!.card.instanceId);
                    batch.push({
                        id: `${source!.card.instanceId}-merge-${performance.now()}`, card: source!.card,
                        hidden: false, from: source!.rect!, to: destination.rect!, fromRotation: source!.rotation,
                        rotation: destination.rotation, duration: MERGE_SUMMON_MS, mergeMaterial: true
                    });
                });
            }
        }
        // AI activations enter the chain directly; human activations were presented before selection.
        for (const link of game.chain ?? []) {
            if (!isContract(link.context.card) || previousGame.current?.chain?.includes(link)) continue;
            const id = link.context.card.instanceId;
            if (previousGame.current?.chain?.some(previous => previous.context.card.instanceId === id)) continue;
            if (presentedContracts.current.delete(id)) continue;
            playSound('minor-card-effect');
            setContractActivations(current => [...current, id]);
            schedule(() => setContractActivations(current => current.filter(value => value !== id)), CONTRACT_ACTIVATION_MS);
        }
        if (previousGame.current && !reducedMotion) {
            const animateDeckShuffle = (deck: HTMLElement | undefined, delay = 0) => {
                const shuffle = deck?.animate?.([
                    { transform: 'translateY(0)' },
                    { transform: 'translateY(-12px)' },
                    { transform: 'translateY(12px)' },
                    { transform: 'translateY(-8px)' },
                    { transform: 'translateY(8px)' },
                    { transform: 'translateY(0)' }
                ], { duration: 450, delay, easing: 'ease-out' });
                if (!shuffle) return;
                setLandings(current => [...current, shuffle]);
                const finish = () => setLandings(current => current.filter(animation => animation !== shuffle));
                void shuffle.finished.then(finish, finish);
            };
            const deckShuffles = (game.deckShuffleAnimations ?? []).slice(previousGame.current.deckShuffleAnimations?.length ?? 0);
            for (const playerIndex of deckShuffles) animateDeckShuffle(refs.current.get(`deck-${playerIndex}`));
            const insertions = (game.bombInsertions ?? []).slice(previousGame.current.bombInsertions?.length ?? 0);
            for (const insertion of insertions) {
                const source = previous.current.get(insertion.sourceId) ?? next.get(insertion.sourceId);
                const from = source?.shatter?.rect ?? source?.rect;
                const deck = refs.current.get(`deck-${insertion.playerIndex}`);
                const to = deck?.getBoundingClientRect();
                if (!from || !to) continue;
                const flipDelay = 100 + (insertion.cards.length - 1) * 200 + 300;
                insertion.cards.forEach((card, index) => batch.push({
                    id: `${card.instanceId}-insert`, card, hidden: false, from, to,
                    rotation: 0, fromRotation: source?.rotation ?? 0, delay: index * 200, duration: 1000,
                    deckFlipDelay: flipDelay
                }));
                // All Bombs arrive, hold, then flip together before the deck shuffles.
                animateDeckShuffle(deck, flipDelay + 600 + 150);
            }
        }
        const destroyed = new Set((game.destroyedCardIds ?? []).slice(previousGame.current?.destroyedCardIds?.length ?? 0));
        const strike = previousGame.current?.deferredAction;
        const pileDepartures = new Map<string, number>();
        next.forEach((dest, id) => {
            if (evolvingIds.has(id)) return;
            const src = sourceFor(id);
            const pawn = pawns.get(id);
            const origin = pawn?.zone.summonOrigin?.type;
            const featured = featuredSummons.has(id);
            const ritual = featured && origin === 'vassal' && !!src && /^reserve-\d+$/.test(src.key);
            const merge = mergePawns.has(id);
            const sourceKey = sources?.[id] ?? src?.key ?? '';
            if (previousGame.current && pawn && !dest.hidden && !/^\d+-pawn-\d+$/.test(sourceKey)) {
                if (merge) schedule(() => playSound('high-effect'), MERGE_CONVERGENCE_MS);
                else if (ritual && !reducedMotion) schedule(() => playSound('high-effect'), VASSAL_IMPACT_MS);
                else playSound(featured && origin ? 'high-effect' : 'toggle');

                if (featured) {
                    const kind = origin === 'vassal' || origin === 'merge' ? origin : 'pawn';
                    const fieldDelay = reducedMotion ? 0 : merge ? MERGE_CONVERGENCE_MS : kind === 'vassal' ? VASSAL_IMPACT_MS : 0;
                    const reverbDuration = summonReverbDuration(reducedMotion);
                    const leadIn = fieldDelay + reverbDuration;
                    const now = performance.now();
                    const revealDelay = Math.max(leadIn, revealEndsAt.current - now);
                    revealEndsAt.current = now + revealDelay + SUMMON_REVEAL_MS;
                    summonBatch.push({
                        id: ++summonSerial.current, kind, card: dest.card,
                        playerIndex: pawn.playerIndex, slot: pawn.slot, fieldDelay, reverbDuration, revealDelay
                    });
                    if (kind === 'pawn') schedule(() => playSound('high-effect'), revealDelay);
                }
            }
            if (src && !src.attached && dest.attached) playSound('attach');
            if (suppressedCardIds.includes(id)) return;
            if (ritual) return;
            if (mergeMaterials.has(id)) return;
            // A hand index changing is reflow, not a zone transfer.
            if (previousGame.current && motionSources && src?.key === dest.key && dest.rect && !dest.hidden
                && newActivations.has(id) && !isContract(dest.card)) {
                batch.push({
                    id: `${id}-activate-${performance.now()}`, card: dest.card, hidden: false,
                    from: dest.rect, to: dest.rect, rotation: dest.rotation, fromRotation: dest.rotation, activation: true
                });
            }
            if (!src || src.key === dest.key || src.key.replace(/-hand-\d+$/, '-hand') === dest.key.replace(/-hand-\d+$/, '-hand')) return;
            if (/^deck-\d+$/.test(src.key) && /^\d+-hand-\d+$/.test(dest.key)) playSound('draw-tick');
            if (/^\d+-action-\d+$/.test(src.key) && /^discard-\d+$/.test(dest.key)) {
                if (destroyed.has(id)) {
                    if (src.shatter) onActionDestroyed?.(src.key, src.shatter);
                    else playSound('action-condition-destroyed');
                    return;
                }
            }
            if (!src.rect || !dest.rect) return;
            const recordedStop = waypoints.current.get(id);
            const waypoint = recordedStop?.key !== dest.key ? recordedStop : undefined;
            const activation = (activated.current.has(id) || !!motionSources && newActivations.has(id)) && !isContract(dest.card);
            const token = `${id}-${performance.now()}`;
            // Merge materials supply the travel; the arriving Pawn uses only its landing reveal.
            if (waypoint && !merge) {
                batch.push({
                    id: `${token}-field`, card: dest.card, hidden: false, from: src.rect, to: waypoint.rect,
                    rotation: waypoint.rotation, fromRotation: src.rotation, duration: 650, activation
                });
                batch.push({
                    id: token, card: dest.card, hidden: dest.hidden, from: waypoint.rect, to: dest.rect,
                    rotation: dest.rotation, fromRotation: waypoint.rotation, delay: 650
                });
            } else if (!merge) {
                // Let the impact read before the defeated card travels to its pile.
                let delay = strike?.kind === 'attack' && strike.strike && (id === strike.attackerId || id === strike.targetId)
                    && /-pawn-/.test(src.key) && /^discard-/.test(dest.key) ? 240 : 0;
                if (/^(deck|reserve|discard|void)-\d+$/.test(src.key) && /^(deck|reserve|discard|void)-\d+$/.test(dest.key)) {
                    const route = `${src.key}:${dest.key}`;
                    delay = pileDepartures.get(route) ?? 0;
                    // Each shared-pile flight finishes before the next card departs.
                    pileDepartures.set(route, delay + 490);
                }
                batch.push({
                    id: token, card: dest.card, hidden: dest.hidden,
                    from: src.rect, to: dest.rect, rotation: dest.rotation, fromRotation: src.rotation, activation,
                    delay
                });
            }
            const el = refs.current.get(dest.key);
            if (el && /-(pawn|action)-/.test(dest.key) && !reducedMotion) {
                const face = el.querySelector<HTMLElement>('[data-card-face]');
                const landing = face?.animate?.(merge ? [
                    { opacity: 0, transform: 'scale(.96)' },
                    { opacity: 0, transform: 'scale(.96)', offset: .8 },
                    { opacity: 1, transform: 'scale(1.03)', offset: .9 },
                    { opacity: 1, transform: 'scale(1)' }
                ] : [
                    { opacity: 0, transform: 'translateY(-18px) scale(1.07)' },
                    { opacity: 0, transform: 'translateY(-18px) scale(1.07)', offset: .65 },
                    { opacity: 1, transform: 'translateY(-14px) scale(1.06)', offset: .72 },
                    { opacity: 1, transform: 'translateY(3px) scale(.98)', offset: .85 },
                    { opacity: 1, transform: 'translateY(0) scale(1)' }
                ], { duration: merge ? MERGE_SUMMON_MS : waypoint ? 1350 : 700, easing: merge ? 'linear' : 'ease-out' });
                if (landing) {
                    setLandings(current => [...current, landing]);
                    const finish = () => setLandings(current => current.filter(animation => animation !== landing));
                    void landing.finished.then(finish, finish);
                }
            }
        });
        previous.current = next;
        previousGame.current = game;
        waypoints.current.clear();
        activated.current.clear();
        if (summonBatch.length) {
            setSummons(current => [...current, ...summonBatch]);
            summonBatch.forEach(event => schedule(() => setSummons(current => current.filter(item => item.id !== event.id)),
                event.revealDelay + SUMMON_REVEAL_MS));
        }
        if (!batch.length || reducedMotion) return;
        setMotions(current => [...current, ...batch]);
    }, [game, refs, viewerIndex, suppressedCardIds, schedule, motionSources]);
    return {
        motions,
        summons,
        evolutions,
        contractActivations,
        // Keep decision controls quiet until card travel and summon presentations finish.
        isMoving: motions.length > 0 || landings.length > 0 || contractActivations.length > 0 || summons.length > 0 || evolutions.length > 0,
        // Preserve temporary field stops that React batches away during instant effects.
        recordMovement: (_source: string, target: string, _type: 'discard' | 'void' | 'retrieve', card?: Card) => {
            if (!card) return;
            const zone = refs.current.get(target);
            if (zone) waypoints.current.set(card.instanceId, {
                key: target, rect: zone.getBoundingClientRect(),
                rotation: fieldCardRotation({ card, position: Position.ATTACK }, zone.dataset?.opposingSide === 'true')
            });
        },
        recordActivation: (card: Card) => {
            activated.current.add(card.instanceId);
            if (!isContract(card)) return;
            playSound('minor-card-effect');
            presentedContracts.current.add(card.instanceId);
            setContractActivations(current => current.includes(card.instanceId) ? current : [...current, card.instanceId]);
            schedule(() => setContractActivations(current => current.filter(id => id !== card.instanceId)), CONTRACT_ACTIVATION_MS);
        },
        finishMotion: (id: string) => setMotions(current => current.filter(m => m.id !== id))
    };
}
