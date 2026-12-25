/*
 * The fifty-four question chips. Every secret in the built-in pool has an
 * authored answer for each one, and an AI-written secret must answer all
 * fifty-four too. The ids are the contract between the game, the stored
 * progress and the AI reply; the question texts are English here and
 * translated for display in src/lib/i18n.js (keys `chip.<id>`).
 *
 * Per tab the counts are 12 / 9 / 12 / 9 / 12, so the three-column grid is
 * always full; in the two-column layout an odd last chip spans the row (see
 * `.chips` in global.css).
 */

/** The five tabs the chips are split into. `labelKey` is an i18n key. */
export const CHIP_GROUPS = [
  { id: 'kind', labelKey: 'group.kind' },
  { id: 'size', labelKey: 'group.size' },
  { id: 'look', labelKey: 'group.look' },
  { id: 'does', labelKey: 'group.does' },
  { id: 'where', labelKey: 'group.where' },
];

/** Every chip: its stable id, tab and English question text (used in AI prompts). */
export const CHIPS = [
  { id: 'living', group: 'kind', text: 'Is it a living thing?' },
  { id: 'animal', group: 'kind', text: 'Is it an animal?' },
  { id: 'plant', group: 'kind', text: 'Is it a plant, or part of one?' },
  { id: 'manmade', group: 'kind', text: 'Is it made by people?' },
  { id: 'electric', group: 'kind', text: 'Does it use electricity?' },
  { id: 'food', group: 'kind', text: 'Can you eat it?' },
  { id: 'fruitveg', group: 'kind', text: 'Is it a fruit or vegetable?' },
  { id: 'place', group: 'kind', text: 'Is it a place?' },
  { id: 'building', group: 'kind', text: 'Is it a building?' },
  { id: 'vehicle', group: 'kind', text: 'Is it a vehicle?' },
  { id: 'after1800', group: 'kind', text: 'Was it invented after 1800?' },
  { id: 'in1500', group: 'kind', text: 'Did it exist in the year 1500?' },

  { id: 'hand', group: 'size', text: 'Can you hold it in one hand?' },
  { id: 'pocket', group: 'size', text: 'Does it fit in a pocket?' },
  { id: 'person', group: 'size', text: 'Is it bigger than a person?' },
  { id: 'car', group: 'size', text: 'Is it bigger than a car?' },
  { id: 'house', group: 'size', text: 'Is it bigger than a house?' },
  { id: 'round', group: 'size', text: 'Is it round?' },
  { id: 'long', group: 'size', text: 'Is it long and thin?' },
  { id: 'heavier', group: 'size', text: 'Is it heavier than a person?' },
  { id: 'flat', group: 'size', text: 'Is it flat?' },

  { id: 'metal', group: 'look', text: 'Is it mostly metal?' },
  { id: 'wood', group: 'look', text: 'Is it mostly wood?' },
  { id: 'glass', group: 'look', text: 'Does it have glass in it?' },
  { id: 'soft', group: 'look', text: 'Is it soft?' },
  { id: 'sharp', group: 'look', text: 'Is it sharp or spiky?' },
  { id: 'hot', group: 'look', text: 'Is it hot?' },
  { id: 'green', group: 'look', text: 'Is it usually green?' },
  { id: 'yellow', group: 'look', text: 'Is it usually yellow or orange?' },
  { id: 'white', group: 'look', text: 'Is it usually white?' },
  { id: 'black', group: 'look', text: 'Is it usually black?' },
  { id: 'smell', group: 'look', text: 'Does it have a strong smell?' },
  { id: 'sweet', group: 'look', text: 'Does it taste sweet?' },

  { id: 'legs', group: 'does', text: 'Does it have legs?' },
  { id: 'fly', group: 'does', text: 'Can it fly?' },
  { id: 'swim', group: 'does', text: 'Can it swim?' },
  { id: 'fur', group: 'does', text: 'Does it have fur or hair?' },
  { id: 'moves', group: 'does', text: 'Can it move by itself?' },
  { id: 'wheels', group: 'does', text: 'Does it have wheels?' },
  { id: 'sound', group: 'does', text: 'Does it make a sound?' },
  { id: 'light', group: 'does', text: 'Does it give off light?' },
  { id: 'hunts', group: 'does', text: 'Does it eat other animals?' },

  { id: 'home', group: 'where', text: 'Is it in most homes?' },
  { id: 'kitchen', group: 'where', text: 'Would you find it in a kitchen?' },
  { id: 'outdoors', group: 'where', text: 'Is it usually outdoors?' },
  { id: 'water', group: 'where', text: 'Is it found in or near water?' },
  { id: 'snow', group: 'where', text: 'Is it found in icy places?' },
  { id: 'shop', group: 'where', text: 'Can you buy it in a shop?' },
  { id: 'hurt', group: 'where', text: 'Can it hurt you?' },
  { id: 'pet', group: 'where', text: 'Do people keep it as a pet?' },
  { id: 'fun', group: 'where', text: 'Is it used for fun?' },
  { id: 'night', group: 'where', text: 'Is it linked with night-time?' },
  { id: 'sky', group: 'where', text: 'Is it found in the sky?' },
  { id: 'city', group: 'where', text: 'Is it usually found in a city?' },
];

/** All chip ids, in pool order. */
export const CHIP_IDS = CHIPS.map((chip) => chip.id);

const BY_ID = new Map(CHIPS.map((chip) => [chip.id, chip]));

/**
 * Whether a value is a known chip id.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isChipId(value) {
  return typeof value === 'string' && BY_ID.has(value);
}

/**
 * The English question text for a chip id.
 * @param {string} id
 * @returns {string}
 */
export function chipText(id) {
  return BY_ID.get(id)?.text ?? id;
}
