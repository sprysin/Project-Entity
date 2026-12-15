import type { CardDefinition } from '../../../cards/CardRegistry';

export const asCard = (card: CardDefinition, key: string) => ({ ...card, instanceId: `expedition-${key}`, ownerId: 'expedition' });
