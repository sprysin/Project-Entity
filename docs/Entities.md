# Entities (planned)

Status: design plan only. Nothing here is implemented yet. The Campaign hub shows a
disabled **ENTITIES** entry as the slot for this feature.

## What an Entity is

An Entity is a named, friendly NPC duelist. Players first meet Entities inside
Expeditions, where they are harder than regular encounters and have their own deck
and dialogue. After a player beats the same Entity in **3 separate duels**, that
Entity becomes an ally. Allies appear in the Campaign hub. From then on each ally
has its own level, which rises through duels with the player.

## How it connects to what exists

| Piece | Where it lives today | What Entities add |
| --- | --- | --- |
| Campaign save | `SaveData.campaign` in `src/desktop/storage.ts` | `entities: Record<EntityId, EntityProgress>` |
| Floor generation | `generateFloor` in `src/game/expedition.ts` | A new space kind, e.g. `N`, placed on some floors |
| Expedition encounters | `Expedition.tsx`, `advance()` lands on `D` and starts a duel | Landing on `N` opens dialogue, then starts the Entity duel |
| Opponent decks | `opponentDeck(pack, depth)` | Each Entity builds its own deck from its level |
| Dialogue screen | The Expedition event console (`expedition__event*` styles) | The same layout shows Entity lines and portraits |
| Duel rewards | `duelGlint(score)` and `duelReward(pack)` | Entity duels can award more Glint or a signature card |
| Hub | `Campaign.tsx` entry list | The ENTITIES entry opens an allies roster |

### Save data

```ts
type EntityProgress = {
  wins: number;        // Expedition victories before recruitment, capped at 3
  recruited: boolean;
  xp: number;          // Only grows after recruitment
};
```

Parse this in `migrateSave` the same way as `campaign.glint`: reject negative or
non-integer values, and default to `{}` when the field is missing so older saves
still load.

### One module per Entity

Follow the card architecture. Each Entity gets its own file, e.g.
`src/entities/<name>.ts`, exporting plain data:

- `id`, display name, portrait asset
- `deck(level)`: returns a `SavedDeck` for that level
- `dialogue`: lines keyed by moment (`meet`, `win`, `loss`, `recruited`, `hubGreeting`)
- `expeditions`: which Expeditions it can appear in, and from which floor

Shared code (floor generation, Expedition screen, hub roster) reads this data. It
never branches on a specific Entity ID. All dialogue text is written by the creator.

### Expedition encounters

- On a qualifying floor, the generator may replace one duel space with `N`, at most
  one per floor. An Entity that is already recruited does not appear.
- Landing on `N` shows the Entity's `meet` dialogue, then starts the duel with the
  run's carried-over LP, using the same `GameView` call as normal encounters.
- A win adds 1 to `wins` and clears the space. A loss fails the run, as usual.
- Recommendation: save `wins` straight away (like single-card extraction) so a failed
  run does not undo progress toward recruitment. The player did beat the Entity, so
  the win should count even if a later duel ends the run.
- On the third win, set `recruited` and show the `recruited` dialogue.

### Allies in the hub

- The ENTITIES entry opens a roster of recruited Entities, each with name, portrait
  and level.
- Choosing an ally offers a friendly duel. It uses full LP (no Expedition carry-over),
  never puts cards at risk, and pays Glint through `duelGlint`.
- Each duel gives the ally XP. Reuse the `accountProgress` curve from
  `src/game/duelReport.ts`, or a scaled copy, so levels follow the same rule.
- Leveling up changes the Entity's `deck(level)`, which makes it stronger and more
  on-theme. Level-up rewards for the player (cards, Glint, cosmetics) are an open
  question.

## Open questions for the creator

1. Should allies help during Expeditions (for example, a once-per-run assist), or only
   duel in the hub?
2. Should a loss in a friendly hub duel give the ally XP, or only wins?
3. Is there a level cap, and what does max level unlock?
4. Does each Expedition get its own Entities, or can one Entity appear in several?
5. All names, dialogue and portraits.
