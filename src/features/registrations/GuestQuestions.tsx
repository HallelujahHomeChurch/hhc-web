import {Field} from '@hallelujahhomechurch/ui';
import {useId} from 'react';
import {TextArea} from '@/components/ui/TextArea';
import {visiblePages, type Answers, type Application, type Question} from './guest';

type Props = {
  application: Application;
  answers: Answers;
  onChange: (answers: Answers) => void;
  labels: {required: string; select: string; number: string};
};

const input = 'min-h-11 min-w-0 w-full rounded-lg border border-[var(--hhc-control-border)] bg-[var(--hhc-surface-raised)] px-3';

export function QuestionField({q, values, set, labels}: {
  q: Question; values: string[]; set: (values: string[]) => void; labels: Props['labels'];
}) {
  const group = useId();
  const label = q.Required ? q.Label + labels.required : q.Label;
  const value = values[0] ?? '';
  const change = (next: string) => set(next ? [next] : []);
  if (q.Kind === 'multi' || q.Kind === 'single') {
    const multi = q.Kind === 'multi';
    return (
      <fieldset className="min-w-0 scroll-my-24" data-question={q.ID}>
        <legend>{label}</legend>
        {q.Options?.map(({ID, Label}, index) => (
          <label key={ID} className="flex min-h-11 items-center gap-3">
            <input className="size-5 shrink-0 accent-[var(--hhc-primary-solid)]"
              type={multi ? 'checkbox' : 'radio'} name={group} checked={values.includes(ID)}
              required={q.Required && (!multi || (!values.length && index === 0))}
              onChange={e => set(!multi ? [ID] : e.target.checked ? [...values, ID] : values.filter(v => v !== ID))}/>
            {Label}
          </label>
        ))}
        {!multi && !q.Required && <label className="flex min-h-11 items-center gap-3">
          <input type="radio" name={group} checked={!value} onChange={() => set([])}/>{labels.select}
        </label>}
      </fieldset>
    );
  }
  if (q.Kind === 'short') return (
    <Field label={label} value={value} maxLength={500} isRequired={q.Required} autoComplete="off" onChange={change}/>
  );
  const props = {className: input, required: q.Required, value};
  return (
    <label className="grid min-w-0 scroll-my-24 gap-2" data-question={q.ID}>{label}
      {q.Kind === 'dropdown' ? (
        <select {...props} onChange={e => change(e.target.value)}>
          <option value="">{labels.select}</option>
          {q.Options?.map(o => <option key={o.ID} value={o.ID}>{o.Label}</option>)}
        </select>
      ) : q.Kind === 'long' ? (
        <TextArea value={value} required={q.Required} maxLength={10000} onChange={e => change(e.target.value)}/>
      ) : q.Kind === 'date' ? (
        <input {...props} type="date" min="0001-01-01" max="9999-12-31" onChange={e => change(e.target.value)}/>
      ) : (
        <input {...props} inputMode="decimal" pattern="-?(0|[1-9][0-9]{0,17})([.][0-9]{1,8})?"
          title={labels.number} onChange={e => change(e.target.value)}/>
      )}
    </label>
  );
}

export function GuestQuestions({application, answers, onChange, labels}: Props) {
  return visiblePages(application, answers).map(page => (
    <fieldset key={page.ID} className="grid min-w-0 gap-4">
      <legend className="mb-3 font-semibold">{page.Title}</legend>
      {page.Questions.map(q => <QuestionField key={q.ID} q={q} labels={labels} values={answers[q.ID] ?? []}
        set={values => onChange({...answers, [q.ID]: values})}/>)}
    </fieldset>
  ));
}
