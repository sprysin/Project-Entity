import type { SavedDeck } from '../decks';
import type { GameCommand, GameEvent } from '../game/engine';
import type { Activation } from '../game/chains';
import type { DraftScore } from '../game/draftDuel';
import type { Card, CardTarget, GameState } from '../types';

export const MULTIPLAYER_VERSION = 3;
export const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const normalizeRoomCode = (code: string) => code.toUpperCase().replace(/[\s-]/g, '');
export const validRoomCode = (code: string) => code.length === 8 && [...code].every(character => ROOM_ALPHABET.includes(character));

export type Seat = 0 | 1;
export type OnlineMode = 'standard' | 'draft';
export const DUEL_RECORD_HIGHLIGHTS = [
    'level', 'highestDuelScore', 'mostDamageInDuel',
    'battleDestructions', 'effectDestructions', 'actionDestructions',
    'tributeSummons', 'vassalSummons', 'mergeSummons',
] as const;
export type DuelRecordHighlights = Record<typeof DUEL_RECORD_HIGHLIGHTS[number], number>;
export type DuelRecord = { wins: number; losses: number; played: number; highlights?: DuelRecordHighlights };

export type RoomEntry =
    | { type: 'create'; mode: OnlineMode; name: string; level?: number }
    | { type: 'join'; code: string; name: string; level?: number }
    | { type: 'resume'; code: string; token: string };

export type OnlineCommand = Exclude<GameCommand, { type: 'activate' | 'chainTargets' | 'chooseEvolution' }>;
export type RoomAction =
    | { type: 'ready'; deck: SavedDeck | 'starter' }
    | { type: 'duelRecord'; record: DuelRecord }
    | { type: 'enterDraft' | 'unready' | 'leave' | 'done' | 'lanInvite' }
    | { type: 'continue'; duelId: string }
    | { type: 'command'; command: OnlineCommand }
    | { type: 'effect'; cardId: string }
    | { type: 'choose'; indices: number[] }
    | { type: 'dismissPeek'; id: string };

export type ServerMessage =
    | { type: 'portrait'; image: string | null }
    | { type: 'attached'; seat: Seat; code: string; token: string }
    | { type: 'state'; room: RoomView }
    | { type: 'ack'; requestId: string }
    | { type: 'error'; message: string; requestId?: string; terminal?: true }
    | { type: 'ended'; message: string };

export interface EffectChoiceView {
    step: number;
    card: Card;
    label: string;
    labels: string[];
    cards?: (Card | null)[];
    placements?: { slot: number; position: import('../types').Position }[];
    placementPlayerIndex?: number;
    fieldTargets?: CardTarget[];
    materialGroups?: number[][];
    confirmLabel?: string;
    min: number;
    max: number;
}

export interface DuelView {
    game: GameState;
    winnerSeat: Seat | null;
    priorityPlayerIndex?: number | null;
    waiting: boolean;
    field: Activation[];
    responses: Activation[];
    hand: Card[];
    plays: string[];
    directAttacks: number[];
    attackTargets: number[][];
    pawnStats: ({ atk: number; def: number } | null)[][];
    choice?: EffectChoiceView;
    events: GameEvent[];
    motionSources: Record<string, string>;
}

interface RoomSeatView {
    name: string;
    ready: boolean;
    level?: number;
    duelRecord?: DuelRecord | null;
}

export interface RoomView {
    revision: number;
    lanInvite?: string;
    mode: OnlineMode;
    seats: [RoomSeatView, RoomSeatView | null];
    disconnected: Seat | null;
    stage: 'lobby' | 'draft' | 'duel' | 'between' | 'finished';
    score: DraftScore;
    rounds: number;
    continued: boolean;
    done: boolean;
    draft?: { batches: { packId: string; cardIds: string[] }[]; deck: SavedDeck; pool: Record<string, number> };
    duel?: DuelView;
}

export interface RemoteDuel {
    seat: Seat;
    opponentImage?: string | null;
    opponentLevel?: number;
    view: DuelView;
    blocked: boolean;
    send: (action: RoomAction) => boolean;
}
