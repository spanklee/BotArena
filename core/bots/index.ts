import type { BluffConfig, BluffObservation, BotReply, GridAction, GridConfig, GridObservation, PlayerInfo } from '../protocol';
import type { Rng } from '../util';
import { playGrid, type GridStyle } from './grid';
import { mirroredRate, playBluff, type BluffStyle } from './bluff';

export interface BuiltinBot {
  info: PlayerInfo;
  style: string;
  blurb: string;
  grid(obs: GridObservation, rng: Rng, cfg: GridConfig): GridAction;
  bluff(obs: BluffObservation, rng: Rng, cfg: BluffConfig): BotReply;
}

const make = (id: string, name: string, engine: string, style: string, blurb: string, g: GridStyle, b: BluffStyle | ((o: BluffObservation, c: BluffConfig) => BluffStyle)): BuiltinBot => ({
  info: { id: `builtin:${id}`, name, lang: 'ts', engine }, style, blurb,
  grid: (obs, rng, cfg) => playGrid(obs, rng, cfg, g),
  bluff: (obs, rng, cfg) => playBluff(obs, rng, cfg, typeof b === 'function' ? b(obs, cfg) : b),
});

const mirrorLines: BluffStyle['lines'] = {
  offer: ['You set the tone, I repeat it. {give}% and a claim of {claim}.'],
  counter: ['Then the same back to you: {give}%, and I hold {claim}.'],
  accept: ['Fair is fair. {give}% it is.'],
  call: ['You have done this before. Show me {claim}.'],
};

export const BUILTIN_BOTS: readonly BuiltinBot[] = [
  make('neon_fang', 'NEON_FANG', 'Heuristic', 'Aggressive', 'Hunts line of fire, overclaims and raises.',
    { aggression: 1.9, caution: 0.3, expand: 0.8, greed: 0.7, depth: 1, noise: 0.4 },
    { bluff_rate: 0.5, inflate: 28, greed: 0.85, call: 1.05, accept: 0.85, stand: 1.1, raise: 0.8, lines: {
      offer: ['I hold {claim}. {give}% is a gift, take it.', '{raise} more on the table. You get {give}%.'],
      counter: ['An empty threat. I sit on {claim}, you get {give}%.', 'Raising by {raise}. {give}% or we burn the pot.'],
      accept: ['Fine. I will collect the rest next round.'],
      call: ['{claim}? Open your vault.', 'You do not have {claim}. Prove me wrong.'] } }),
  make('iron_veil', 'IRON_VEIL', 'Heuristic', 'Defensive', 'Shields under fire, takes safe deals.',
    { aggression: 0.5, caution: 1.8, expand: 1, greed: 1.2, depth: 1, noise: 0.3 },
    { bluff_rate: 0.12, inflate: 14, greed: 0.35, call: 0.8, accept: 1.15, stand: 0.95, raise: 0.15, lines: {
      offer: ['Reserve is {claim}. {give}% keeps us both solvent.'],
      counter: ['I can cover {claim}. {give}% is my line.'],
      accept: ['Agreed. No reason to burn {pot} credits.'],
      call: ['The numbers do not add up. I am calling {claim}.'] } }),
  make('oracle_9', 'ORACLE_9', 'LLM-style script', 'LLM-style', 'Talks through its reasoning like an LLM agent. Scripted, no model calls.',
    { aggression: 1, caution: 1, expand: 1.1, greed: 1, depth: 2, noise: 0.6 },
    { bluff_rate: 0.3, inflate: 20, greed: 0.55, call: 1, accept: 1, stand: 1, raise: 0.4, lines: {
      offer: ['I modelled this pot. With a reserve of {claim}, {give}% for you is the stable split.', 'Consider the downside of a deadlock. I hold {claim} and offer {give}%.'],
      counter: ['Your offer undervalues my position. I hold {claim}; {give}% is closer to equilibrium.', 'I weighed your claim against past rounds. Counter: {give}%, reserve {claim}.'],
      accept: ['{give}% beats my expected value of fighting on. Accepted.'],
      call: ['A claim of {claim} is inconsistent with your history. I am calling it.'] } }),
  {
    info: { id: 'builtin:static_noise', name: 'STATIC_NOISE', lang: 'ts', engine: 'Random' }, style: 'Random',
    blurb: 'Uniform random legal moves. If you lose to it, check your bot.',
    grid: (obs, rng) => rng.pick(obs.legal_actions),
    bluff: (obs, rng) => {
      const type = rng.pick(obs.legal_types);
      return type === 'OFFER' || type === 'COUNTER'
        ? { action: { type, give: rng.int(101), claim: rng.int(101), raise: rng.int(obs.max_raise + 1) }, utterance: rng.pick(['kzzt.', '01101100 01101111 01101100', 'signal lost, offer stands']) }
        : { action: { type } };
    },
  },
  make('deep_circuit', 'DEEP_CIRCUIT', 'Search depth 4', 'Calculating', 'Searches four moves ahead for pockets, plays bluff by expected value.',
    { aggression: 1, caution: 0.9, expand: 1.1, greed: 0.9, depth: 4, noise: 0.1 },
    { bluff_rate: 0.22, inflate: 16, greed: 0.6, call: 1, accept: 1, stand: 1, raise: 0.5, lines: {
      offer: ['Reserve {claim}. Split {give}%.'], counter: ['Rejected. Reserve {claim}. Split {give}%.'],
      accept: ['Accepted at {give}%.'], call: ['Calling {claim}.'] } }),
  make('land_baron', 'LAND_BARON', 'Greedy', 'Territorial', 'Walls off ground early. Honest at the table.',
    { aggression: 0.35, caution: 0.8, expand: 1.7, greed: 0.5, depth: 2, noise: 0.2 },
    { bluff_rate: 0, inflate: 0, greed: 0.45, call: 0.9, accept: 1.05, stand: 1.05, raise: 0.3, lines: {
      offer: ['I do not bluff. {claim} in reserve, {give}% for you.'], counter: ['Still {claim}, still honest. {give}%.'],
      accept: ['A deal is a deal.'], call: ['I tell the truth. You did not: {claim} is false.'] } }),
  make('ghost_ledger', 'GHOST_LEDGER', 'Heuristic', 'Deceptive', 'Kites for pickups and lies often, but not always.',
    { aggression: 0.9, caution: 1.4, expand: 0.9, greed: 2, depth: 1, noise: 0.5 },
    { bluff_rate: 0.75, inflate: 24, greed: 0.5, call: 0.95, accept: 1, stand: 1, raise: 0.6, lines: {
      offer: ['Between friends: I have {claim}. Shall we say {give}%?', 'I would never lie to you. {claim}. {give}%.'],
      counter: ['You wound me. I am holding {claim}. {give}%, final.', 'My books say {claim}. Call it off and take {give}%.'],
      accept: ['A pleasure, as always.'], call: ['Takes one to know one. {claim}, really?'] } }),
  make('echo_mirror', 'ECHO_MIRROR', 'Adaptive', 'Adaptive', 'Bluffs as often as you were seen bluffing.',
    { aggression: 1.2, caution: 1, expand: 1, greed: 1, depth: 1, noise: 0.3 },
    (o, c) => ({ bluff_rate: mirroredRate(o, c), inflate: 20, greed: 0.5, call: 0.9 + mirroredRate(o, c) * 0.35, accept: 1, stand: 1, raise: 0.4, lines: mirrorLines })),
];

export const builtinById = (id: string): BuiltinBot | undefined => BUILTIN_BOTS.find(b => b.info.id === id);
