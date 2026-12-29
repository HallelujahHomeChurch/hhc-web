import {BedDouble, ClipboardList} from 'lucide-react';
import type {Labels} from './PassportFields';

export type AnnualPanel = 'mine' | 'stay';
export function panelProps(id: AnnualPanel, selected: AnnualPanel | undefined) {
  if (!selected) return {};
  return {
    id: 'annual-panel-' + id, role: 'tabpanel', 'aria-labelledby': 'annual-tab-' + id,
    hidden: id !== selected, inert: id !== selected, tabIndex: 0,
  };
}

// The shared Tabs component unmounts inactive content. Both panels own live,
// unsaved form inputs, so keep the panels mounted and change their visibility.
export function AnnualTabs({title, labels, selected, select, minePending, stayPending}: {
  title: string; labels: Labels; selected: AnnualPanel; select: (panel: AnnualPanel) => void;
  minePending?: boolean; stayPending?: boolean;
}) {
  return <div role="tablist" aria-label={title} className="grid grid-cols-2 border-b border-line">
    {(['mine', 'stay'] as const).map(id => {
      const active = selected === id;
      const Icon = id === 'mine' ? ClipboardList : BedDouble;
      const pending = id === 'mine' ? minePending : stayPending;
      return <button key={id} type="button" role="tab" id={'annual-tab-' + id}
        aria-label={id === 'mine' ? labels.room.registrationTab : labels.room.stayTab}
        aria-describedby={pending ? 'annual-pending-'+id : undefined}
        aria-selected={active} aria-controls={'annual-panel-' + id}
        tabIndex={active ? 0 : -1} onClick={() => select(id)}
        onKeyDown={event => {
          if (!['Home','End','ArrowRight','ArrowLeft'].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === 'Home' ? 'mine' : event.key === 'End' ? 'stay' : id === 'mine' ? 'stay' : 'mine';
          select(next);
          document.getElementById('annual-tab-' + next)?.focus();
        }}
        className={'inline-flex min-h-12 min-w-0 flex-wrap content-center items-center justify-center gap-x-2 gap-y-1 border-b-2 px-1 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ' +
          (active ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-primary')}>
        <span className="inline-flex min-w-0 max-w-full items-center justify-center gap-1.5 text-balance">
          <Icon size={17} className="shrink-0" aria-hidden="true"/>
          <span className="min-w-0 wrap-anywhere">{id === 'mine' ? labels.room.registrationTab : labels.room.stayTab}</span>
        </span>
        {pending && <span id={'annual-pending-'+id} className="reg-pill reg-pill--warning min-w-0 max-w-full text-balance text-xs wrap-anywhere">{labels.actionNeeded}</span>}
      </button>;
    })}
  </div>;
}
