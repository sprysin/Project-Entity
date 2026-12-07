import type { Card, CardContext, CardTarget, GameState } from '../types';
import type { GameCommand, SystemCommand, Transition } from './engine';

export interface DestructionChoice {
    source: Card;
    protectedCard: Card;
    controllerIndex: number;
    playerIndex: number;
    candidates: Card[];
}

export type DestructionOperation =
    | { kind: 'command'; actor: number; command: GameCommand }
    | { kind: 'system'; command: SystemCommand }
    | { kind: 'chain'; selection?: CardTarget[] | CardContext };

export interface DestructionResolution {
    operation: DestructionOperation;
    choices: (string | null)[];
    randomValues: (number | string)[];
}

class ChoiceRequired {
    constructor(readonly choice: DestructionChoice) {}
}

// Replay the synchronous transition after a pause with the same choices and random values.
let current: { choices: (string | null)[]; randomValues: (number | string)[]; choiceIndex: number; randomIndex: number } | undefined;

export function withoutDestructionChoices<T>(preview: () => T): T {
    const previous = current;
    current = undefined;
    try {
        return preview();
    } finally {
        current = previous;
    }
}

export function runWithDestructionChoices(state: GameState, operation: DestructionOperation, run: (state: GameState) => Transition): Transition {
    if (current) return run(state);
    if (state.pendingDestructionSubstitute) return { state, events: [] };
    const journal = state.destructionResolution;
    const choices = journal?.choices ?? [];
    const randomValues = [...(journal?.randomValues ?? [])];
    current = { choices, randomValues, choiceIndex: 0, randomIndex: 0 };
    try {
        return run(journal ? { ...state, destructionResolution: undefined } : state);
    } catch (error) {
        if (!(error instanceof ChoiceRequired)) throw error;
        return {
            state: { ...state, pendingDestructionSubstitute: error.choice, destructionResolution: { operation, choices, randomValues } },
            events: []
        };
    } finally {
        current = undefined;
    }
}

export function destructionSubstitute(choice: DestructionChoice): Card | undefined {
    if (!current || !choice.candidates.length) return;
    const index = current.choiceIndex++;
    if (index >= current.choices.length) throw new ChoiceRequired(choice);
    const selected = current.choices[index];
    return choice.candidates.find(card => card.instanceId === selected);
}

export function resolutionRandom<T extends string | number>(generate: () => T): T {
    if (!current) return generate();
    const index = current.randomIndex++;
    return (current.randomValues[index] ??= generate()) as T;
}
