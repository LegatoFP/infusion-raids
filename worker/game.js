// Seat assignment: Going and Late reserve seats, first committed first seated.
export const SEATED = new Set(['Going', 'Late']);

export function assignSeats(rows, size) {
  const seated = [];
  const bench = [];
  const other = [];
  const sorted = [...rows].sort((a, b) =>
    (a.committed_at ?? 9e15) - (b.committed_at ?? 9e15) || a.id - b.id);
  for (const r of sorted) {
    if (!SEATED.has(r.status)) { other.push(r); continue; }
    if (seated.length < size) seated.push(r); else bench.push(r);
  }
  return { seated, bench, other, count: seated.length };
}

export function normalizeName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export const CLASSES = {
  Druid: ['Balance', 'Feral Combat', 'Restoration'],
  Hunter: ['Beast Mastery', 'Marksmanship', 'Survival'],
  Mage: ['Arcane', 'Fire', 'Frost'],
  Paladin: ['Holy', 'Protection', 'Retribution'],
  Priest: ['Discipline', 'Holy', 'Shadow'],
  Rogue: ['Assassination', 'Combat', 'Subtlety'],
  Shaman: ['Elemental', 'Enhancement', 'Restoration'],
  Warlock: ['Affliction', 'Demonology', 'Destruction'],
  Warrior: ['Arms', 'Fury', 'Protection'],
};

export const CLASS_COLORS = {
  Druid: '#FF7D0A', Hunter: '#ABD473', Mage: '#69CCF0', Paladin: '#F58CBA',
  Priest: '#FFFFFF', Rogue: '#FFF569', Shaman: '#0070DE', Warlock: '#9482C9', Warrior: '#C79C6E',
};

// role: 'tank' | 'healer' | 'melee' | 'ranged' (player-selected only for Feral Combat)
export function roleFor(cls, spec, chosen) {
  if (spec === 'Feral Combat') return chosen === 'tank' ? 'tank' : 'melee';
  if (cls === 'Warrior' || (cls === 'Paladin' && spec === 'Protection')) return 'tank';
  if (spec === 'Restoration' || spec === 'Holy' || spec === 'Discipline') return 'healer';
  if (spec === 'Survival' || cls === 'Rogue') return 'melee';
  return 'ranged';
}

export const RAIDS = [
  { name: 'Barrow Deeps', size: 10 },
  { name: 'Hyjal Summit', size: 20 },
  { name: "Onyxia's Lair", size: 40 },
];

export const STATUSES = ['Going', 'Late', 'Tentative', 'Out'];
