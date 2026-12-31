import { useState } from 'react';
import { BUILTIN_BOTS, type GameMode } from '@core';
import { infoOf, newSeed, useStore } from '../store';
import { Avatar, Icon, Modal, Seg } from './ui';

export function BotSelect({ value, onChange, human = false, id }: { value: string; onChange(v: string): void; human?: boolean; id: string }) {
  const bots = useStore(s => s.bots);
  return <select id={id} className="field" value={value} onChange={e => onChange(e.target.value)}>
    {human && <option value="human">You (play by hand)</option>}
    {bots.length > 0 && <optgroup label="Your webhook bots">{bots.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>}
    <optgroup label="Built-in bots">{BUILTIN_BOTS.map(b => <option key={b.info.id} value={b.info.id}>{b.info.name} ({b.style})</option>)}</optgroup>
  </select>;
}

export function LaunchModal() {
  const { launchOpen, bots, launch, set, go } = useStore();
  const pre = launchOpen!;
  const [mode, setMode] = useState<GameMode>(pre.mode ?? 'grid_duel');
  const [a, setA] = useState(pre.a ?? 'builtin:neon_fang');
  const [b, setB] = useState(pre.b ?? (pre.a === 'builtin:deep_circuit' ? 'builtin:ghost_ledger' : 'builtin:deep_circuit'));
  const [seed, setSeed] = useState(newSeed), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const colors = mode === 'grid_duel' ? ['#2fd6ee', '#b678ff'] : ['#34d995', '#ffb02e'];
  const both = a === 'human' && b === 'human';
  return (
    <Modal title="Launch duel" onClose={() => set({ launchOpen: null })}>
      <form className="grid gap-4" onSubmit={async e => { e.preventDefault(); setBusy(true); const err = await launch({ mode, a, b, seed: seed.trim() || newSeed() }); setError(err); setBusy(false); }}>
        <Seg<GameMode> label="Game mode" value={mode} onChange={setMode} options={[['grid_duel', 'Grid Duel'], ['bluff_duel', 'Bluff Duel']]} />
        <p className="text-sm text-dim">{mode === 'grid_duel' ? '60 turns. Paint ground, seal pockets, strike in straight lines. Territory and HP decide.' : '7 rounds. Split the pot with a hidden reserve. Lie, accept, or call the lie.'}</p>
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          {[[a, setA, 'Side A'] as const, [b, setB, 'Side B'] as const].map(([v, on, label], i) => <div key={label} className={i ? 'order-3' : ''}>
            <div className="mb-2 flex justify-center">{infoOf(v, bots) && <Avatar p={infoOf(v, bots)!} color={colors[i]!} size={76} bust flip={i === 1} />}</div>
            <label className="label mb-1 block" htmlFor={`side${i}`}>{label}</label><BotSelect id={`side${i}`} value={v} onChange={on} human /></div>)}
          <button type="button" className="btn order-2 px-2.5" aria-label="Swap sides" onClick={() => { setA(b); setB(a); }}><Icon name="swap" size={18} /></button>
        </div>
        <div><label className="label mb-1 block" htmlFor="seed">Seed</label><input id="seed" className="field font-mono" value={seed} maxLength={64} onChange={e => setSeed(e.target.value)} /><p className="mt-1 text-sm text-faint">The same seed deals the same map or reserves.</p></div>
        {(a === 'human' || b === 'human') && !both && <p className="text-sm text-dim">You have 2 minutes per move. Games played by hand are not rated.</p>}
        {both && <p className="text-sm text-rose">Pick a bot for at least one side.</p>}
        {error && <p role="alert" className="rounded-lg border border-rose/50 bg-rose/10 px-3 py-2 text-sm text-[#ffc0ca]">{error}</p>}
        <button className="btn btn-primary min-h-12 text-lg" disabled={both || busy}><Icon name="target" />{busy ? 'Starting' : 'Launch duel'}</button>
        <button type="button" className="min-h-9 text-sm text-dim underline underline-offset-4 hover:text-ink" onClick={() => { set({ launchOpen: null }); go('bots'); }}>Connect your own bot</button>
      </form>
    </Modal>
  );
}
