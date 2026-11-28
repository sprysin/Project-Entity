import { useId } from 'react';
import type { AccountStatistics as Statistics } from '../../desktop/storage';

type Outcomes = Pick<Statistics, 'wins' | 'losses' | 'draws'>;

export default function AccountStatistics({ statistics, compact = false }: {
  statistics: Outcomes & Partial<Statistics>;
  compact?: boolean;
}) {
  const id = useId();
  const format = (value?: number) => value?.toLocaleString() ?? '—';
  const duels = statistics.wins + statistics.losses + statistics.draws;
  const outcomes = [
    { label: 'Wins', value: statistics.wins, tone: 'wins' },
    { label: 'Losses', value: statistics.losses, tone: 'losses' },
    { label: 'Draws', value: statistics.draws, tone: 'draws' },
  ];
  const groups = [
    { title: 'Destruction', icon: 'crosshairs', rows: [
      ['Pawns destroyed by battle', format(statistics.battleDestructions)],
      ['Pawns destroyed by effects', format(statistics.effectDestructions)],
      ['Actions / Conditions destroyed', format(statistics.actionDestructions)],
    ] },
    { title: 'Summoning', icon: 'layer-group', rows: [
      ['Tribute summons', format(statistics.tributeSummons)],
      ['Vassal summons', format(statistics.vassalSummons)],
      ['Merge summons', format(statistics.mergeSummons)],
    ] },
  ];

  return <section className={`account-statistics${compact ? ' account-statistics--compact' : ''}`} aria-labelledby={compact ? undefined : `${id}-statistics`} aria-label={compact ? 'Duel statistics' : undefined}>
    {!compact && <header className="account-statistics__heading">
      <h2 id={`${id}-statistics`}>Duel statistics</h2>
    </header>}
    <section className="account-record" aria-labelledby={`${id}-record`}>
      <header className="account-record__heading">
        <h3 id={`${id}-record`}>Duel record</h3>
        <p><strong>{duels.toLocaleString()}</strong> Games Played</p>
      </header>
      <div className="account-record__body">
        <dl className="account-record__rate"><div>
          <dt>Win rate</dt>
          <dd>{duels ? <>{(statistics.wins / duels * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}<span>%</span></> : '—'}</dd>
        </div></dl>
        <dl className="account-record__outcomes">
          {outcomes.map(outcome => <div className={`account-record__${outcome.tone}`} key={outcome.label}>
            <dt>{outcome.label}</dt><dd>{outcome.value.toLocaleString()}</dd>
          </div>)}
        </dl>
      </div>
      <div className="account-record__distribution" aria-hidden="true">
        {outcomes.map(outcome => <span className={`account-record__${outcome.tone}`} key={outcome.label} style={{ flexGrow: duels ? outcome.value / duels : 0 }} />)}
      </div>
      {!duels && <p className="account-record__empty">Complete your first duel to begin your record.</p>}
    </section>
    <section className="account-bests" aria-labelledby={`${id}-bests`}>
      <h3 id={`${id}-bests`}><i className="fa-solid fa-trophy" aria-hidden="true" />Personal bests</h3>
      <dl>
        <div><dt>Highest duel score</dt><dd>{format(statistics.highestDuelScore)}</dd></div>
        <div><dt>Most damage dealt in one duel</dt><dd>{format(statistics.mostDamageInDuel)}</dd></div>
      </dl>
    </section>
    <div className="account-statistics__groups">
      {groups.map(group => <section className="account-statistics__group" key={group.title} aria-label={group.title}>
        <h3><i className={`fa-solid fa-${group.icon}`} aria-hidden="true" />{group.title}</h3>
        <dl>{group.rows.map(([label, value]) => <div key={label} data-empty={value === '0'}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </section>)}
    </div>
  </section>;
}
