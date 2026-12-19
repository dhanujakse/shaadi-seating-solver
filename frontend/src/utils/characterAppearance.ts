import type { DemoGuest as Guest } from '../types';

export interface CharacterAppearance {
  skin: string;
  hairColor: string;
  hairStyle: 'short' | 'parted' | 'bun' | 'wavy';
  outfitPrimary: string;
  outfitAccent: string;
  hasStole: boolean;
  isChildScale: number;
}

const SKIN_TONES = ['#F3CFB6', '#E5B490', '#C98F68', '#9D6744', '#72462B'];

const HAIR_COLORS = ['#1F1B18', '#382B24', '#4B3A2E', '#2A2320'];

// Pastel festive & classic attire palette matching Modern Indian Heritage
const OUTFIT_COLORS: [string, string][] = [
  ['#4B7A63', '#DCE5D9'], // sage forest & mint
  ['#C87A70', '#F4E5E2'], // dusty rose & blush
  ['#D29954', '#F8EBDD'], // muted marigold & peach
  ['#6D7B9B', '#E3EEF5'], // powder slate & sky
  ['#8873A6', '#ECE8F3'], // soft lavender & lilac
  ['#3B6B5C', '#F5EBD7'], // teal sage & champagne
  ['#B68167', '#F6E4DA'], // terracotta pastel & cream
  ['#7C8C5B', '#EDF3E2'], // olive sage & ivory
];

const HAIR_STYLES: CharacterAppearance['hairStyle'][] = ['short', 'parted', 'bun', 'wavy'];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Deterministically assigns an illustrated character's visual style from guestId
 * and explicit organizer-provided metadata (ageCategory / familyGroupId).
 * Never infers gender, age, or religion from a guest's name.
 */
export function getCharacterAppearance(guest: Guest): CharacterAppearance {
  const h = hashString(guest.guestId || guest.name);
  const famHash = hashString(guest.familyGroupId || guest.category || guest.guestId);
  const [outfitPrimary, outfitAccent] = OUTFIT_COLORS[(h + famHash) % OUTFIT_COLORS.length];

  return {
    skin: SKIN_TONES[h % SKIN_TONES.length],
    hairColor:
      guest.ageCategory === 'elderly'
        ? '#8D8E92'
        : HAIR_COLORS[(h >> 3) % HAIR_COLORS.length],
    hairStyle: HAIR_STYLES[(h >> 5) % HAIR_STYLES.length],
    outfitPrimary,
    outfitAccent,
    hasStole: (h >> 7) % 2 === 0,
    isChildScale: guest.ageCategory === 'child' ? 0.84 : 1.0,
  };
}
