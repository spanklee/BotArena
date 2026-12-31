import type { Pairing, Tournament } from '@core';
import { useStore } from '../store';
import { Avatar } from './ui';

const ROUND = ['Final', 'Semifinals', 'Quarterfinals', 'Round of 16'];

function Slot({ t, p, i }: { t: Tournament; p: Pairing; i: 0 | 1 }) {
  const who = p.players[i], won = p.winner === i, lost = p.winner !== null && !won;
  const color = t.mode === 'grid_duel' ? ['#2fd6ee', '#b678ff'][i]! : ['#34d995', '#ffb02e'][i]!;
  return <span className={`flex h-9 items-center gap-1.5 px-2 text-sm ${lost ? 'text-faint' : ''} ${won ? 'font-semibold' : ''}`}>
    {who ? <><Avatar p={who} color={lost ? '#56687e' : color} size={20} /><span className="min-w-0 flex-1 truncate text-left">{who.name}</span><span className="num">{p.games.filter(g => g.winner === i).length}</span></> : <span className="text-faint">To be decided</span>}</span>;
}

/** Rounds as columns; each tie is centred between the two that feed it. */
export function Bracket({ t, from = 0 }: { t: Tournament; from?: number }) {
  const open = useStore(s => s.openRecord);
  const rounds = t.rounds.slice(from);
  return (
    <div className="gridbg overflow-x-auto rounded-xl" tabIndex={0} role="region" aria-label={`${t.name} bracket`}>
      <div className="grid gap-x-7 p-3" style={{ gridTemplateColumns: `repeat(${rounds.length}, minmax(9.25rem, 1fr))`, minWidth: rounds.length * 160 }}>
        {rounds.map((round, r) => <div key={r} className="flex flex-col">
          <h3 className="mb-2 font-sans text-sm font-medium text-dim">{ROUND[rounds.length - 1 - r]}</h3>
          <div className="flex flex-1 flex-col">{round.map((p, m) => {
            const lastRound = r === rounds.length - 1, done = p.winner !== null;
            const line = done ? '#4b8fb5' : '#2c3d53';
            return <div key={m} className="relative flex flex-1 items-center py-1.5">
              <button disabled={!p.games.length} onClick={() => open(p.games.at(-1)!.match_id)} title={p.games.length ? 'Watch the deciding game' : undefined}
                className={`w-full divide-y divide-line overflow-hidden rounded-lg border text-left transition-colors enabled:hover:border-cyan ${lastRound ? 'neon' : 'border-line bg-[#101a27]'}`}><Slot t={t} p={p} i={0} /><Slot t={t} p={p} i={1} /></button>
              {!lastRound && <i className={`pointer-events-none absolute left-full w-3.5 border-r border-t ${m % 2 ? 'bottom-1/2 h-1/2 rotate-0 border-b border-t-0 rounded-br-md' : 'top-1/2 h-1/2 rounded-tr-md'}`} style={{ borderColor: line }} />}
              {r > 0 && <i className="pointer-events-none absolute right-full top-1/2 w-3.5 border-t" style={{ borderColor: line }} />}
            </div>;
          })}</div></div>)}
      </div>
    </div>
  );
}
