export interface Pack {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  rotationWeight: number;
  cardIds: readonly string[];
  chaseCardIds: readonly [string, string, string];
}

// Explicit lists are intentional: edit a pack without changing card rules.
export const PACKS: readonly Pack[] = [
  {
    id: 'master', name: 'Collector Pack', description: 'The complete collection of all cards.', icon: 'fa-diamond', color: '#edc56f', rotationWeight: 0,
    chaseCardIds: ['P_Future_Outlander', 'P_Everlasting_Dragonlord', 'P_Patron_Of_Judgement'],
    cardIds: [
      'P_Solstice_Sentinel', 'P_High_King', 'P_Force_Fire_Sparker', 'P_Void_Caster', 'P_High_Voltage_Charged_Dragon', 'P_Dual_Mode_Beast', 'P_Big_Bear_Beast_King', 'P_Quickstrike_Serpent',
      'P_Lingering_Lamb', 'P_Glitter_Guard_Beatle', 'P_Glass_Witch', 'P_Curse_Giving_Ghost', 'P_Glitter_Grub', 'P_Zombie_Necromancer', 'P_Turnados_The_Wind_Construct', 'P_Split_Golem',
      'P_Blazing_Pyrotechnic', 'P_Cockroach_Knight', 'P_Engine_Interloper', 'P_Everlasting_Dragonlord',
      'P_Force_Fire_Sparkling_Commander', 'P_Future_Outlander', 'P_Gilded_Glass_Paladin',
      'P_Gluttonous_Tyrano', 'P_Goddess_Of_Fortune', 'P_Infantry_Soldier', 'P_Patron_Of_Judgement',
      'P_Soldier_Of_The_High_Ground', 'P_Steadfast_Hummingbird', 'P_The_Humble_Bubble_Paladin', 'P_Treacherous_Ivy',
      'P_Justice_Jet_Fighter', 'P_Justice_Jet_Zero_Day', 'P_Justice_Jet_Bomber',
      'P_High_Stream_Absolute_Router', 'P_Arc_Angel_Cosine', 'P_Arc_Angel_Sine', 'P_Hopper_The_Rambunctious_Roo', 'P_Thunder_Cracken',
      'A_Void_Blast', 'A_Quick_Recovery', 'A_Mark_Of_The_Forest_Hunter', 'A_Mechanical_Maintenance', 'A_Sacrificial_Lamb', 'A_Tribute_Tribunal', 'A_Thunder_Strike',
      'A_Call_To_Arms', 'A_Flaming_Phenix_Rebirth', 'A_On_Common_Ground', 'A_Shrouded_Kingdom', 'A_Scripture_Of_Faith', 'A_Withering_Sword',
      'A_Windy_Peaks', 'A_Justice_Jet_Sound_Barrier',
      'A_Hunters_Spoils', 'A_Hunters_Mark', 'A_Thick_Fat',
      'C_Reinforcement', 'C_Void_Call', 'C_Dark_Draw', 'C_Call_From_The_Depths', 'C_Escape_Plan', 'C_Orcustrated_Frontline_Unit',
      'C_Conflicted_Mind_Madness', 'C_Unified_Soul_Link', 'C_Containment_Zone', 'C_Last_Resort', 'C_Damage_Deduction',
      'C_Signal_Routing', 'A_Rain_Dance', 'A_Taste_Test', 'P_Forest_Hunter', 'A_Home_Cooked_Meal', 'A_Glass_Cannon', 'A_For_The_Greater_Good',
      'A_Monstrous_Oven', 'A_Demonic_Recipe', 'P_Dragonion',
      'P_Eggolem', 'P_Tomaterror', 'P_Chickengraver', 'P_Potatormentor', 'P_Gluttonous_Amalgamation', 'C_Culinary_Curse',
      'C_What_Grows_In_The_Graveyard', 'P_Crystalized_Snowflake', 'C_Cast_To_Oblivion', 'P_Torch_Flower',
      'C_Shared_Healing',
      'C_Free_Sample',
      'C_Explosive_Exit',
      'C_Full_House',
      'A_Big_Feast',
      'A_Phantasmagoria',
      'C_Grumbling_Stomping_Grounds',
      'C_Troubled_Choice',
      'P_Arc_Angel_Tangent',
      'P_Covert_Cricket',
      'P_Enchanted_Water_Lilly',
      'P_Fledgling_Recruiter',
      'P_Gelorex_The_Stomper',
      'P_United_Army_Of_Soldiers',
      'P_Void_Arch_Magnis', 'P_Bombastic_Battle_Medic',
      'P_Trick_Wolf', 'C_Husk_Of_Remembrance', 'P_Soldier_Training_Dummy'
    ]
  },
  {
    id: '01', name: 'Flames of War', description: 'Burn through the opposition with an army to command.', icon: 'fa-fire', color: '#ff8652', rotationWeight: 3,
    chaseCardIds: ['P_United_Army_Of_Soldiers', 'P_Force_Fire_Sparkling_Commander', 'P_Engine_Interloper'],
    cardIds: ['P_Infantry_Soldier', 'P_Soldier_Of_The_High_Ground', 'P_Force_Fire_Sparker', 'P_Force_Fire_Sparkling_Commander',
      'P_Blazing_Pyrotechnic', 'P_Engine_Interloper', 'P_United_Army_Of_Soldiers', 'P_Bombastic_Battle_Medic', 'A_Dagger_Of_The_Damned', 'P_Spark_Popper', 'P_High_King', 'P_Fledgling_Recruiter', 'C_Explosive_Exit',
      'A_Call_To_Arms', 'A_Flaming_Phenix_Rebirth', 'A_Withering_Sword', 'C_Reinforcement', 'C_Orcustrated_Frontline_Unit', 'C_Last_Resort', 'P_Soldier_Training_Dummy']
  },
  {
    id: '02', name: 'Graveyard Overgrowth', description: 'Spores of flesh and bone, rise again!', icon: 'fa-seedling', color: '#88dca2', rotationWeight: 2,
    chaseCardIds: ['P_Zombie_Necromancer', 'C_What_Grows_In_The_Graveyard', 'P_Treacherous_Ivy'],
    cardIds: ['P_Curse_Giving_Ghost', 'P_Zombie_Necromancer', 'C_What_Grows_In_The_Graveyard', 'P_Treacherous_Ivy', 'P_Covert_Cricket', 'P_Lingering_Lamb',
      'P_Glitter_Grub', 'P_Glitter_Guard_Beatle', 'A_Shrouded_Kingdom', 'A_Sacrificial_Lamb', 'A_Quick_Recovery', 'A_Withering_Sword', 'C_Dark_Draw', 'A_Phantasmagoria',
      'C_Call_From_The_Depths', 'C_Unified_Soul_Link', 'C_Husk_Of_Remembrance']
  },
  {
    id: '03', name: 'Hunting Season', description: 'Forge a path through the forest with beasts and birds of prey.', icon: 'fa-paw', color: '#f59f49c2', rotationWeight: 2,
    chaseCardIds: ['P_Big_Bear_Beast_King', 'A_Hunters_Mark', 'A_Mark_Of_The_Forest_Hunter'],
    cardIds: ['P_Big_Bear_Beast_King', 'P_Big_Beast_King_Rider', 'A_Hunters_Mark', 'A_Thick_Fat', 'A_Hunters_Spoils', 'C_Escape_Plan', 'P_Elk_Of_The_Forest', 'P_Force_Fire_Sparkling_Admeral', 'P_Forest_Hunter', 'A_Big_Feast', 'C_Troubled_Choice',
      'P_Quickstrike_Serpent', 'A_Mark_Of_The_Forest_Hunter', 'A_Tribute_Tribunal', 'A_For_The_Greater_Good', 'P_Trick_Wolf']
  },
  {
    id: '04', name: 'Demonic Delights', description: 'Cook up a storm of monsterus meats and vengeful vegetables to form a feast one shall never forget.',
    icon: 'fa-utensils', color: '#d67a44', rotationWeight: 2,
    chaseCardIds: ['A_Monstrous_Oven', 'P_Gluttonous_Amalgamation', 'P_Dragonion'],
    cardIds: [
      'A_Taste_Test', 'A_Home_Cooked_Meal', 'A_Monstrous_Oven', 'A_Demonic_Recipe', 'P_Dragonion', 'A_Clown_World', 'P_Eggolem', 'P_Tomaterror', 'P_Chickengraver', 'P_Potatormentor', 'C_Grumbling_Stomping_Grounds',
      'P_Gluttonous_Amalgamation', 'C_Culinary_Curse', 'C_What_Grows_In_The_Graveyard', 'C_Shared_Healing', 'C_Free_Sample', 'P_Gluttonous_Tyrano', 'A_Thick_Fat', 'P_Gelorex_The_Stomper'
    ]
  },
  {
    id: '05', name: 'Danger from Above', description: 'Strike down on the oposition with an onslught of fast flyers.', icon: 'fa-feather', color: '#5f6d40ff', rotationWeight: 1,
    chaseCardIds: ['P_Justice_Jet_Zero_Day', 'A_Windy_Peaks', 'A_Justice_Jet_Sound_Barrier'],
    cardIds: [
      'P_Justice_Jet_Fighter', 'P_Floating_Mountain_In_The_Sky', 'P_Justice_Jet_Zero_Day', 'P_Justice_Jet_Bomber', 'A_Windy_Peaks', 'A_Justice_Jet_Sound_Barrier', 'C_Explosive_Exit',
      'C_Containment_Zone', 'C_Damage_Deduction', 'A_Mechanical_Maintenance', 'C_Full_House', 'C_Signal_Routing', 'P_High_Stream_Absolute_Router', 'P_Steadfast_Hummingbird'
    ]

  },
  {
    id: '06', name: 'Frozen Heart', description: 'The pain of frost cuts deeper than any blade, take on strategies suited to slow down danger before it strikes.', icon: 'fa-snowflake', color: '#79ced1ff', rotationWeight: 1,
    chaseCardIds: ['P_Melted_Heart_Prince', 'P_Temperance_Lady_Of_Ice_And_Snow', 'A_Frozen_Tundra'],
    cardIds: [
      'P_Ice_Titan', 'P_Temperance_Lady_Of_Ice_And_Snow', 'A_Frozen_Tundra', 'P_Goddess_Of_Fortune', 'P_Guppy_Guardian',
      'P_Snow_Bear_Cub', 'P_Snow_Bear', 'P_Melted_Heart_Prince', 'P_Crystalized_Snowflake', 'P_Torch_Flower'
    ]

  },

];

// Planned to only stay for a short time to test card openings
export const DEBUG_PACK: Pack = {
  id: 'debug', name: 'Debug pulls', description: 'One fixed card of each rarity.',
  icon: 'fa-diamond', color: '#30F0DD', rotationWeight: 0,
  chaseCardIds: ['P_Zombie_Necromancer', 'P_Future_Outlander', 'P_Everlasting_Dragonlord'],
  cardIds: ['P_Infantry_Soldier', 'P_High_King', 'P_Quickstrike_Serpent', 'P_Zombie_Necromancer', 'P_High_Voltage_Charged_Dragon',
    'P_Future_Outlander', 'P_Everlasting_Dragonlord'],
};
