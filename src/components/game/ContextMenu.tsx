import React from 'react';

type MenuTone = 'gold' | 'slate' | 'green' | 'purple' | 'red';

const tones: Record<MenuTone, string> = {
    gold: 'border-ui-gold bg-ui-gold-fill text-ui-text hover:bg-ui-gold hover:text-ui-background',
    slate: 'border-slate-500 bg-slate-800 hover:bg-slate-700',
    green: 'border-green-500 bg-green-700 hover:bg-green-600',
    purple: 'border-purple-500 bg-purple-700 hover:bg-purple-600',
    red: 'border-red-500 bg-red-900 hover:bg-red-800'
};

export const ContextMenu: React.FC<{ title?: string; compact?: boolean; children: React.ReactNode }> = ({ title, compact = false, children }) => (
    <div className={`${compact ? 'w-max' : 'w-64'} rounded border border-ui-gold/60 bg-slate-950 p-2 text-white shadow-[0_0_28px_rgba(0,0,0,0.85)]`}>
        {title && <div className="overflow-hidden whitespace-nowrap px-2 pb-2 text-center font-orbitron text-[9px] font-black uppercase tracking-[0.18em] text-ui-gold">
            <span className="inline-block whitespace-nowrap" style={{ transform: `scaleX(${Math.max(.58, Math.min(1, 22 / title.length))})` }}>{title}</span>
        </div>}
        <div className="flex gap-2">{children}</div>
        <div className="absolute left-1/2 top-full -translate-x-1/2 border-x-8 border-t-8 border-x-transparent border-t-ui-gold/60" />
    </div>
);

export const ContextMenuButton: React.FC<{ label: string; onClick: () => void; disabled?: boolean; tone?: MenuTone }> = ({ label, onClick, disabled = false, tone = 'slate' }) => (
    <button disabled={disabled} onClick={onClick} className={`min-w-0 flex-1 overflow-hidden whitespace-nowrap border px-2 py-2 font-orbitron text-[9px] font-black uppercase tracking-wider transition-colors ${tones[tone]} ${disabled ? 'opacity-35 grayscale' : ''}`}>
        <span className="inline-block whitespace-nowrap" style={{ transform: `scaleX(${Math.max(.72, Math.min(1, 14 / label.length))})` }}>{label}</span>
    </button>
);
