import {BedDouble, CalendarDays, ClipboardList, Plane, Wallet} from 'lucide-react';
import type {Labels} from './PassportFields';

export type AnnualPanel = 'mine' | 'stay' | 'transport' | 'itinerary' | 'fees';
export function panelProps(id: AnnualPanel, selected: AnnualPanel | undefined) {
  if (!selected) return {};
  return {
    id: 'annual-panel-' + id, role: 'tabpanel', 'aria-labelledby': 'annual-tab-' + id,
    hidden: id !== selected, inert: id !== selected, tabIndex: 0,
  };
}

// Registration and lodging own live form inputs. Keep their panels mounted.
export function AnnualTabs({title, labels, selected, select, minePending, stayPending, management, stay=true}: {
  title: string; labels: Labels; selected: AnnualPanel; select: (panel: AnnualPanel) => void;
  minePending?: boolean; stayPending?: boolean; management?: boolean; stay?: boolean;
}) {
  const tabs: {id:AnnualPanel; label:string; icon:typeof ClipboardList; pending?:boolean}[] = [
    {id:'mine', label:labels.room.registrationTab, icon:ClipboardList, pending:minePending},
  ];
  if (stay) tabs.push({id:'stay', label:labels.room.stayTab, icon:BedDouble, pending:stayPending});
  if (management) tabs.push(
    {id:'transport', label:labels.trip.transport, icon:Plane},
    {id:'itinerary', label:labels.trip.itinerary, icon:CalendarDays},
    {id:'fees', label:labels.trip.fees, icon:Wallet},
  );
  return <div role="tablist" aria-label={title} className={management ?
    'flex overflow-x-auto border-b border-line' : 'grid grid-cols-2 border-b border-line'}>
    {tabs.map(({id,label,icon:Icon,pending},index) => {
      const active = selected === id;
      return <button key={id} type="button" role="tab" id={'annual-tab-' + id}
        aria-label={label} aria-describedby={pending ? 'annual-pending-'+id : undefined}
        aria-selected={active} aria-controls={'annual-panel-' + id}
        tabIndex={active ? 0 : -1} onClick={() => select(id)}
        onFocus={event=>event.currentTarget.scrollIntoView?.({inline:'nearest',block:'nearest',behavior:'instant'})}
        onKeyDown={event => {
          if (!['Home','End','ArrowRight','ArrowLeft'].includes(event.key)) return;
          event.preventDefault();
          const count=tabs.length;
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? count-1 :
            (index + (event.key === 'ArrowRight' ? 1 : -1) + count) % count;
          select(tabs[next].id);
          document.getElementById('annual-tab-' + tabs[next].id)?.focus();
        }}
        className={'inline-flex min-h-12 flex-wrap content-center items-center justify-center gap-x-2 gap-y-1 border-b-2 px-1 py-2 font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ' +
          (management ? 'min-w-0 w-max max-w-full grow shrink-0 px-2 sm:px-3 ' : 'min-w-0 ') +
          (active ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-primary')}>
        <span className="inline-flex min-w-0 max-w-full items-center justify-center gap-1.5 text-balance">
          <Icon size={17} className={management?'hidden shrink-0 sm:block':'shrink-0'} aria-hidden="true"/>
          <span className="min-w-0 wrap-anywhere">{label}</span>
        </span>
        {pending && <span id={'annual-pending-'+id} className="reg-pill reg-pill--warning min-w-0 max-w-full text-balance text-xs wrap-anywhere">{labels.actionNeeded}</span>}
      </button>;
    })}
  </div>;
}
