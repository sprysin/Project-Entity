import React, { useId, type ReactNode } from 'react';
import './PlaytestSetup.css';

export const BUILT_IN_STARTER_NAME = 'Built-in Starter Deck';

export function DuelSetupScreen({ section, title, accent, headingRef, backLabel, onBack, className, alert, panels, children }: {
  section: string;
  title: string;
  accent: string;
  headingRef?: React.Ref<HTMLHeadingElement>;
  backLabel: string;
  onBack: () => void;
  className?: string;
  alert?: string;
  panels: ReactNode;
  children: ReactNode;
}) {
  return <main className={className ? `training-screen ${className}` : 'training-screen'}>
    <div className="training-shell">
      <header className="training-header">
        <div>
          <span className="training-eyebrow">PROJECT ENTITY / {section}</span>
          <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title} <em>{accent}</em></h1>
        </div>
        <button type="button" className="training-back" data-sound="cancellation" onClick={onBack}>
          <i className="fa-solid fa-arrow-left" aria-hidden="true" /> {backLabel}
        </button>
      </header>
      {alert && <p role="alert" className="training-error">{alert}</p>}
      <div className="training-decks">{panels}</div>
      {children}
    </div>
  </main>;
}

export function DuelSetupPanel({ icon, framedIcon, label, level, title, children }: {
  icon: ReactNode;
  framedIcon?: boolean;
  label?: string;
  level?: number;
  title: string;
  children: ReactNode;
}) {
  const heading = useId();
  return <section className="training-deck" aria-labelledby={heading}>
    <div className="training-deck__header">
      <span className={framedIcon ? 'training-deck__side-icon training-deck__side-icon--framed' : 'training-deck__side-icon'}>{icon}</span>
      <div>
        {level !== undefined ? <small>Level {level.toLocaleString()}</small> : label && <small>{label}</small>}
        <h2 id={heading}>{title}</h2>
      </div>
    </div>
    <div className="training-deck__list">{children}</div>
  </section>;
}

export function BuiltInStarterChoice({ selected, disabled, onClick }: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return <DuelDeckChoice name={BUILT_IN_STARTER_NAME} detail="Locked 40 cards" locked
    selected={selected} disabled={disabled} onClick={onClick} />;
}

export function DuelDeckChoice({ name, detail, icon = 'fa-layer-group', locked, selected, disabled, invalid, onClick }: {
  name: string;
  detail: string;
  icon?: string;
  locked?: boolean;
  selected: boolean;
  disabled?: boolean;
  invalid?: boolean;
  onClick: () => void;
}) {
  return <button type="button" data-sound="select" disabled={disabled || invalid} aria-pressed={selected}
    aria-label={`${name}, ${detail}`} className={`training-choice${locked ? ' training-choice--locked' : ''}${selected ? ' is-selected' : ''}`} onClick={onClick}>
    {!locked && <span className="training-choice__icon"><i className={`fa-solid ${icon}`} aria-hidden="true" /></span>}
    <span className="training-choice__copy"><strong>{name}</strong><small>{detail}</small></span>
    {!locked && (invalid || !selected) && <i className={`fa-solid ${invalid ? 'fa-ban' : 'fa-arrow-up-right'}`} aria-hidden="true" />}
  </button>;
}
