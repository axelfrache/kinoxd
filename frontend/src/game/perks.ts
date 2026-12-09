/** A perk sold by a vending machine. Pure data: maps reference perks by id. */
export interface PerkDef { id: string; name: string; desc: string; cost: number; color: number; glow: number; letter: string }

export const PERKS: Record<string, PerkDef> = {
  iron:   { id: 'iron',   name: 'COLOSSUS COLA',  desc: 'Max health 250', cost: 2500, color: 0x8a2a24, glow: 0xff7a5a, letter: 'C' },
  quick:  { id: 'quick',  name: 'LIGHTNING SODA', desc: '2× faster reload', cost: 3000, color: 0x2b6f9a, glow: 0x6fd0ff, letter: 'L' },
  wind:   { id: 'wind',   name: 'PHOENIX TONIC',  desc: 'Get back up once after dying', cost: 500, color: 0x2f7a4a, glow: 0x7dffa8, letter: 'P' },
  energy: { id: 'energy', name: 'MARATHON MALT',  desc: 'Sprint +20% · longer, more frequent slides', cost: 2000, color: 0x9a7a1a, glow: 0xffd24a, letter: 'M' },
  double: { id: 'double', name: 'RAPID FIZZ',     desc: 'Fire rate +33% · bullet damage ×2', cost: 2000, color: 0x8a4a1a, glow: 0xff9a3a, letter: 'R' },
};
