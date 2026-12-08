import { useEffect, useRef } from 'react';
import { getAccount, getSettings } from '../../desktop/storage';
import { accountProgress } from '../../game/duelReport';
import ProfileAvatar from '../common/ProfileAvatar';
import './DuelIntro.css';

const INTRO_DURATION = 4200;
const STATIC_DURATION = 1600;

export default function DuelIntro({ title, opponent, onComplete, overlay = false }: {
  title: string;
  opponent: { name: string; level?: number; image?: string | null; ai?: boolean };
  onComplete: () => void;
  overlay?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { username, profileImage } = getSettings();
  const { level } = accountProgress(getAccount().totalXp);

  useEffect(() => {
    heading.current?.focus();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(onComplete, reducedMotion ? STATIC_DURATION : INTRO_DURATION);
    return () => window.clearTimeout(timer);
  }, [onComplete]);

  const Surface = overlay ? 'section' : 'main';
  return <Surface className={`duel-intro${overlay ? ' duel-intro--overlay' : ''}`} aria-labelledby="duel-intro-title"
    role={overlay ? 'dialog' : undefined} aria-modal={overlay || undefined}>
    <div className="duel-intro__stage">
      <h1 id="duel-intro-title" className="duel-intro__title" ref={heading} tabIndex={-1}>{title}</h1>
      <div className="duel-intro__matchup">
        <section className="duel-intro__fighter duel-intro__fighter--player" aria-label="Your profile">
          <div className="duel-intro__art"><ProfileAvatar image={profileImage} /></div>
          <div className="duel-intro__identity">
            <h2>{username}</h2>
            <p>Level {level.toLocaleString()}</p>
          </div>
        </section>
        <div className="duel-intro__versus" role="img" aria-label="Versus">
          <span aria-hidden="true">VS</span>
        </div>
        <section className="duel-intro__fighter duel-intro__fighter--opponent" aria-label="Opponent">
          <div className="duel-intro__art">
            {opponent.ai ? <i className="fa-solid fa-chess-knight" aria-hidden="true" /> : <ProfileAvatar image={opponent.image ?? null} />}
          </div>
          <div className="duel-intro__identity">
            <h2>{opponent.name}</h2>
            {opponent.level !== undefined && <p>Level {opponent.level.toLocaleString()}</p>}
          </div>
        </section>
      </div>
    </div>
  </Surface>;
}
