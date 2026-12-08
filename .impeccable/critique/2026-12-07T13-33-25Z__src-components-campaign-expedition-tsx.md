---
target: Exfil Zone
total_score: 21
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 2
target_identity: "file:C:\\Users\\drake\\Documents\\Antigrav Google\\Project Entity\\src\\components\\campaign\\Expedition.tsx"
target_fingerprint: "sha256:e296d68b2bb647ceb0476ce463c7bff71aff73eab4a7167d36820e716c7baaa1"
target_path: "C:\\Users\\drake\\Documents\\Antigrav Google\\Project Entity\\src\\components\\campaign\\Expedition.tsx"
timestamp: 2026-12-07T13-33-25Z
slug: src-components-campaign-expedition-tsx
---
Method: dual-agent (A: critique_design · B: critique_detector)

# Exfil Zone critique

**Design health: 21/40**

| Heuristic | Score |
| --- | --- |
| Visibility of status | 2 |
| Match to player expectations | 2 |
| User control | 2 |
| Consistency | 3 |
| Error prevention | 2 |
| Recognition | 2 |
| Efficiency | 2 |
| Minimalism | 2 |
| Error recovery | 3 |
| Help | 1 |

The gold trim, angular type, and card treatments belong in Project Entity. The page composition reads as a results screen. The oversized heading, four equally weighted stats, and open space make the choice feel secondary.

- P1. Put the choice beside its evidence. A player should see the wallet and current LP while deciding. The combined card count includes cards already extracted through the Trader, which have different stakes on failure.
- P1. Show route progress and let players open the Deck List before committing. Floor 3 reports location without showing the journey, and the existing Floors screen appears only after Continue starts travel. Individual reward cards cannot answer whether the current deck is ready.
- P2. Keep duels and rolls as history. Prioritize the two actions, minimize the gap to the cards, and keep long card chains out of the keyboard path to the decision.

A new player has to recall the failure rules. A returning player needs the route, deck, and stash close at hand. A keyboard player benefits from direct access to the actions and focus returning from deck inspection. The two core choices already form a manageable decision set. The work is to remove the surrounding recall and navigation load.

The supplied screenshot and source formed the visual baseline. The detector reported no source findings.

**Design question**  
How much gold emphasis should Exfil carry when both options are viable?
