import {RegistrationProgress, useCheckField} from './RegistrationFeedback';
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
  const check = useCheckField();
  return <div role="status" className="text-sm text-muted">
    {field ? <RegistrationProgress onClick={event => {
      const group = event.currentTarget.closest('section')?.querySelector<HTMLElement>(field);
      if (!group) return;
      const target = group.querySelector<HTMLElement>('[data-registration-invalid=true], input[type=checkbox]:not(:checked)') ?? group;
      check(target.closest<HTMLElement>('[data-check-id]') ?? target);
    }}>{saveCopy[locale].check} · {label}</RegistrationProgress> : label}
  </div>;
}
