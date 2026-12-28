import type {Locale} from '@/i18n/locales';

export const saveCopy = {
  'zh-Hant': {unchanged:'尚未變更資料', scan:'正在處理護照照片', check:'請核對'},
  'zh-Hans': {unchanged:'尚未更改资料', scan:'正在处理护照照片', check:'请核对'},
  en: {unchanged:'No changes to save', scan:'Processing passport photo', check:'Check'},
  ja: {unchanged:'変更はありません', scan:'パスポート写真を処理中です', check:'要確認'},
  ko: {unchanged:'변경 사항이 없습니다', scan:'여권 사진 처리 중', check:'확인 필요'},
};

export function OverseasSaveHint({locale, issue}: {locale: Locale; issue: {label: string; field?: string}}) {
  const {field, label} = issue;
  return <div role="status" className="text-sm">
    {field ? <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={event => {
      const group = event.currentTarget.closest('section')?.querySelector<HTMLElement>(field);
      if (!group) return;
      let target = group.querySelector<HTMLElement>(
        '[data-registration-invalid="true"], input[aria-invalid="true"], input[type=checkbox]:not(:checked)',
      ) ?? group;
      if (group.hasAttribute('data-emergency')) {
        const name = group.querySelector<HTMLInputElement>('input[required]');
        if (name) target = !name.value || name.getAttribute('aria-invalid') === 'true'
          ? name : group.querySelector<HTMLElement>('input[type=tel]') ?? group;
      }
      const control = target.querySelector<HTMLElement>('[role=spinbutton], input[type=tel], select, button, input:not([type=hidden]):not([type=file])') ?? target;
      control.focus({preventScroll:true});
      control.scrollIntoView?.({block:'center'});
    }}>{saveCopy[locale].check} · {label}</button> : label}
  </div>;
}
