import React, { useEffect, useId, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import { flushSaves, getSettings, saveSettings } from '../../desktop/storage';
import { showMessage } from '../../desktop/files';
import { playSound } from '../../audio';
import CardColorTest from './CardColorTest';
import StyleGuide from './StyleGuide';
import BetaFeatures from './BetaFeatures';
import './Settings.css';

const settingsTabs = ['General', 'Debug'] as const;
type DebugTool = 'colors' | 'style-guide' | 'beta';

const Settings: React.FC<{ onBack: () => void; backLabel?: string; allowUninstall?: boolean }> = ({ onBack, backLabel, allowUninstall }) => {
  const settingsId = useId();
  const [tab, setTab] = useState<typeof settingsTabs[number]>('General');
  const [preferences, setPreferences] = useState(getSettings);
  const [saving, setSaving] = useState(false);
  const [canUninstall, setCanUninstall] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);
  const busy = saving || uninstalling;
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [debugTool, setDebugTool] = useState<DebugTool | null>(null);
  const closeDebugTool = () => setDebugTool(null);

  useEffect(() => {
    if (allowUninstall && isTauri()) {
      void invoke<boolean>('can_uninstall').then(setCanUninstall).catch(() => setCanUninstall(false));
    }
  }, [allowUninstall]);

  const uninstall = async () => {
    setUninstalling(true);
    try {
      await flushSaves();
      await invoke('open_uninstaller');
    } catch (error) {
      await showMessage(String(error));
    } finally {
      setUninstalling(false);
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await saveSettings(preferences);
      setPreferences(getSettings());
      setMessage('Settings saved.');
    } catch {
      setError('Settings could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (debugTool === 'colors') return <CardColorTest onBack={closeDebugTool} />;
  if (debugTool === 'style-guide') return <StyleGuide onBack={closeDebugTool} />;
  if (debugTool === 'beta') return <BetaFeatures onBack={closeDebugTool} />;

  return <main className="settings-page entity-page flex-1 min-h-0 font-mono">
    <div className="entity-topbar settings-topbar"><PageBrand section="SYSTEM / PREFERENCES" /><BackToHubButton label={backLabel} onClick={onBack} disabled={busy} /></div>
    <div className="settings-shell">
      <header className="settings-header">
        <div className="settings-heading">
          <h1>GAME <em>SETTINGS</em></h1>
        </div>
        {tab === 'General' && <div className="settings-actions">
          {allowUninstall && canUninstall && <button type="button" className="page-back-button" data-sound="select" disabled={busy} onClick={uninstall}>Uninstall</button>}
          <button data-sound="select" type="submit" form={`${settingsId}-form`} disabled={busy || !preferences.username.trim()} className="settings-save">
            {saving ? 'SAVING…' : 'SAVE SETTINGS'}
          </button>
        </div>}
      </header>

      <div className="settings-tabs" role="tablist" aria-label="Settings">
        {settingsTabs.map((label, index) => <button key={label} type="button" role="tab" id={`${settingsId}-${label}`}
          aria-controls={`${settingsId}-${label}-panel`} aria-selected={tab === label} tabIndex={tab === label ? 0 : -1}
          data-sound="select" disabled={busy} onClick={() => setTab(label)}
          onKeyDown={event => {
            let next: typeof label;
            switch (event.key) {
              case 'ArrowLeft':
              case 'ArrowRight': next = settingsTabs[1 - index]; break;
              case 'Home': next = 'General'; break;
              case 'End': next = 'Debug'; break;
              default: return;
            }
            event.preventDefault();
            setTab(next);
            document.getElementById(`${settingsId}-${next}`)?.focus();
          }}>{label}</button>)}
      </div>

      <div role="tabpanel" id={`${settingsId}-General-panel`} aria-labelledby={`${settingsId}-General`} hidden={tab !== 'General'}>
        <form id={`${settingsId}-form`} onSubmit={save} onChange={() => { setMessage(''); setError(''); }}>
          <div className="settings-feedback" aria-live="polite">
            {message && <p role="status">{message}</p>}
            {error && <p role="alert" className="settings-error">{error}</p>}
          </div>

          <fieldset disabled={busy} className="settings-panel" aria-label="Game preferences">
            <div className="settings-row">
              <div className="settings-copy">
                <label htmlFor="username">Username</label>
                <p id="username-help">Your name in matches · up to 24 characters</p>
              </div>
              <input id="username" aria-describedby="username-help" type="text" maxLength={24} required value={preferences.username} onChange={event => setPreferences({ ...preferences, username: event.target.value })} className="settings-text-input" />
            </div>

            <div className="settings-row">
              <div className="settings-copy">
                <label htmlFor="volume">Sound volume</label>
                <p id="volume-help">Adjust game audio to your liking</p>
              </div>
              <div className="settings-volume">
                <input
                  id="volume" aria-describedby="volume-help" aria-valuetext={preferences.volume === 0 ? 'Muted' : `${preferences.volume}%`}
                  type="range" min={0} max={100} step={1} value={preferences.volume}
                  onChange={event => setPreferences({ ...preferences, volume: Number(event.target.value) })}
                  onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
                  onPointerUp={event => playSound('select-small', Number(event.currentTarget.value))}
                  onKeyUp={event => {
                    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
                      playSound('select-small', Number(event.currentTarget.value));
                    }
                  }}
                />
                <output htmlFor="volume">{preferences.volume === 0 ? 'Muted' : `${preferences.volume}%`}</output>
              </div>
            </div>

            <div className="settings-row">
              <div className="settings-copy">
                <label htmlFor="fanned-out-piles">Fanned out Discard &amp; Void Pile</label>
                <p id="fanned-out-piles-help">Show the four most recent cards in each pile. When off, show only the latest card.</p>
              </div>
              <label className="settings-switch"><input id="fanned-out-piles" data-sound="toggle" type="checkbox" aria-describedby="fanned-out-piles-help" checked={preferences.fannedOutPiles} onChange={event => setPreferences({ ...preferences, fannedOutPiles: event.target.checked })} className="settings-toggle" /><span aria-hidden="true">{preferences.fannedOutPiles ? 'On' : 'Off'}</span></label>
            </div>
            <div className="settings-row">
              <div className="settings-copy"><label htmlFor="art-glow">Art Glow</label></div>
              <label className="settings-switch"><input id="art-glow" data-sound="toggle" type="checkbox" checked={preferences.artGlow} onChange={event => setPreferences({ ...preferences, artGlow: event.target.checked })} className="settings-toggle" /><span aria-hidden="true">{preferences.artGlow ? 'On' : 'Off'}</span></label>
            </div>
          </fieldset>
        </form>
      </div>
      <div role="tabpanel" id={`${settingsId}-Debug-panel`} aria-labelledby={`${settingsId}-Debug`} hidden={tab !== 'Debug'}>
        <div className="settings-tools">
          <section className="settings-panel settings-tool">
            <div className="settings-row">
              <div className="settings-copy">
                <h2>Card color test</h2>
              </div>
              <button type="button" className="page-back-button" data-sound="select" onClick={() => setDebugTool('colors')}>Open card color test <i className="fa-solid fa-arrow-right" aria-hidden="true" /></button>
            </div>
          </section>
          <section className="settings-panel settings-tool">
            <div className="settings-row">
              <div className="settings-copy">
                <h2>UI style guide</h2>
              </div>
              <button type="button" className="page-back-button" data-sound="select" onClick={() => setDebugTool('style-guide')}>Open style guide <i className="fa-solid fa-arrow-right" aria-hidden="true" /></button>
            </div>
          </section>
          <section className="settings-panel settings-tool">
            <div className="settings-row">
              <div className="settings-copy">
                <h2>Beta features</h2>
              </div>
              <button type="button" className="page-back-button" data-sound="select" onClick={() => setDebugTool('beta')}>Open beta features</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  </main>;
};

export default Settings;
