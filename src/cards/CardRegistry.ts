import { IEffect, Card, CardType, ActionSubtype, ConditionSubtype, CARD_RARITIES } from '../types';

export type CardDefinition = Omit<Card, 'instanceId' | 'ownerId' | 'tributedByAction' | 'fieldAtkReduction' | 'fieldOriginalAttribute' | 'fieldOriginalPawnType' | 'fieldOriginalName'>;

interface RegisteredCard {
    cardData: CardDefinition;
    effect: IEffect;
}

export type CardModule = RegisteredCard[];

export class CardRegistry {
    private cards: Map<string, RegisteredCard> = new Map();
    private sandboxCards = new Map<string, RegisteredCard>();

    public register(cardData: CardDefinition, effect: IEffect): void {
        const id = cardData.id;
        if (this.cards.has(id) || this.sandboxCards.has(id)) {
            throw new Error(`Duplicate card ID: ${id}`);
        }
        if (!id.trim() || !cardData.name.trim() || !Object.values(CardType).includes(cardData.type)
            || !CARD_RARITIES.includes(cardData.rarity)
            || !Number.isInteger(cardData.level) || cardData.level < 0 || cardData.level > 10
            || !Number.isFinite(cardData.atk) || !Number.isFinite(cardData.def)
            || cardData.isAttached && cardData.isLingering
            || cardData.actionSubtype !== undefined && (cardData.type !== CardType.ACTION || !Object.values(ActionSubtype).includes(cardData.actionSubtype) || cardData.isAttached || cardData.isLingering)
            || cardData.conditionSubtype !== undefined && (cardData.type !== CardType.CONDITION || !Object.values(ConditionSubtype).includes(cardData.conditionSubtype) || cardData.isAttached || cardData.isLingering)
            || cardData.type === CardType.PAWN && (cardData.isAttached || cardData.isLingering)
            || cardData.type !== CardType.PAWN && (cardData.level !== 0 || cardData.atk !== 0 || cardData.def !== 0)) {
            throw new Error(`Invalid card definition: ${id}`);
        }
        this.cards.set(id, { cardData: Object.freeze({ ...cardData }), effect });
    }

    public get size(): number { return this.cards.size; }

    public getEffect(id: string): IEffect | undefined {
        return (this.cards.get(id) ?? this.sandboxCards.get(id))?.effect;
    }

    public getCard(id: string): CardDefinition | undefined {
        return this.cards.get(id)?.cardData;
    }

    public getPrintedCard(id: string): CardDefinition | undefined {
        return this.getCard(id) ?? this.sandboxCards.get(id)?.cardData;
    }

    /** Debug fixtures participate in a mounted duel without becoming valid deck entries. */
    public mountSandbox(cards: CardModule): () => void {
        const registry = new CardRegistry();
        for (const { cardData, effect } of cards) {
            if (this.getPrintedCard(cardData.id)) throw new Error(`Duplicate card ID: ${cardData.id}`);
            registry.register(cardData, effect);
        }
        for (const [id, card] of registry.cards) this.sandboxCards.set(id, card);
        return () => {
            for (const id of registry.cards.keys()) this.sandboxCards.delete(id);
        };
    }

    public getAllCards(): CardDefinition[] {
        return Array.from(this.cards.values()).map(r => r.cardData);
    }
}

export const cardRegistry = new CardRegistry();
type Metadata = Pick<Card, 'type' | 'isAttached' | 'isLingering' | 'actionSubtype' | 'conditionSubtype' | 'name' | 'effectText' | 'attribute' | 'pawnType' | 'pawnSubtype'>;
type CardSubtype = 'Normal' | 'Lingering' | 'Attach' | ActionSubtype | ConditionSubtype;

export function cardSubtype(card: Pick<Metadata, 'type' | 'isAttached' | 'isLingering' | 'actionSubtype' | 'conditionSubtype'>): CardSubtype | null {
    return card.type === CardType.PAWN ? null : card.actionSubtype ?? card.conditionSubtype ?? (card.isAttached ? 'Attach' : card.isLingering ? 'Lingering' : 'Normal');
}

export function pawnTypeLabelParts(card: Pick<Metadata, 'pawnSubtype' | 'pawnType'>, legacyLayout = false) {
    const pawn = card.pawnSubtype ? `${card.pawnSubtype}${legacyLayout ? '/' : ' '}Pawn` : 'Pawn';
    const type = card.pawnType;
    return [pawn, type ? type[0] + type.slice(1).toLowerCase() : 'Unknown'] as const;
}

export function cardTypeLabel(card: Pick<Metadata, 'type' | 'isAttached' | 'isLingering' | 'actionSubtype' | 'conditionSubtype' | 'pawnSubtype' | 'pawnType'>, legacyLayout = false): string {
    if (card.type === CardType.PAWN) {
        const [pawn, type] = pawnTypeLabelParts(card, legacyLayout);
        return legacyLayout ? `${type}/${pawn}` : `${pawn} - ${type}`;
    }
    return `${cardSubtype(card)} ${card.type === CardType.ACTION ? 'Action' : 'Condition'}`;
}

export function matchesCardCatalog(card: Metadata, query: string): boolean {
    return `${card.name} ${card.effectText} ${cardTypeLabel(card)} ${card.attribute ?? ''} ${card.pawnType ?? ''}`.toLowerCase().includes(query.trim().toLowerCase());
}

/** Includes nested set folders without manually maintaining imports. */
export function registerCardModules(modules: Record<string, { default: CardModule }>): void {
    for (const [path, module] of Object.entries(modules).sort(([a], [b]) => a.localeCompare(b))) {
        if (!Array.isArray(module.default) || !module.default.length) throw new Error(`Invalid card module: ${path}`);
        for (const { cardData, effect } of module.default) {
            const prefix = cardData.type === CardType.PAWN ? 'P' : cardData.type === CardType.ACTION ? 'A' : 'C';
            if (!new RegExp(`^${prefix}_[A-Z0-9][A-Za-z0-9]*(?:_[A-Z0-9][A-Za-z0-9]*)*$`).test(cardData.id)) {
                throw new Error(`Invalid card ID: ${cardData.id} in ${path}`);
            }
            cardRegistry.register(cardData, effect);
        }
    }
}
