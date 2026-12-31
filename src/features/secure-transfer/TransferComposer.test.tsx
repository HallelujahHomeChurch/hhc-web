import {act, fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {receipts} from './labels';
import {TransferComposer} from './TransferComposer';

function setup() {
  const seal = vi.fn();
  const props = {locale: 'zh-Hant' as const, binding: 'session-a', busy: false, seal};
  const view = render(<TransferComposer {...props}/>);
  const text = screen.getByRole('textbox');
  const button = screen.getByRole('button', {name: '安全傳送'});
  const type = (value: string) => fireEvent.change(text, {target: {value}});
  return {seal, text, type, button, props, view};
}

describe('member transfer composition', () => {
  it.each(['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'] as const)('describes the draft and count in %s', locale => {
    render(<TransferComposer locale={locale} binding="session-a" busy={false} seal={vi.fn()}/>);
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(receipts[locale].draftNotice + ' 0 / 4,000');
  });

  it('requires an explicit duration, text and password, without a password switch', () => {
    const {seal, text, type, button} = setup();
    const password = screen.getByLabelText('解密密碼');
    expect(text).toBeRequired();
    expect(password).toBeRequired();
    expect(password).toHaveAttribute('type','password');
    expect(screen.queryByRole('switch')).toBeNull();
    const choices = screen.getAllByRole('radio');
    expect(choices.map(radio => radio.getAttribute('value'))).toEqual(['1800','3600','10800','86400','259200','604800']);
    ['30 分鐘','1 小時','3 小時','24 小時','3 天','7 天'].forEach((label, i) => {
      expect(choices[i]).toHaveAccessibleName(label);
    });
    expect(screen.queryByRole('radio',{checked:true})).toBeNull();
    type(' 合成測試 ');
    fireEvent.change(password, {target:{value:' synthetic passphrase '}});
    expect(button).toBeDisabled();
    fireEvent.submit(text.closest('form')!);
    expect(seal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('7 天'));
    expect(button).toBeEnabled();
    expect(Array.from(new FormData(text.closest('form')!).values())).toEqual(['604800']);
    fireEvent.click(button);
    expect(seal).toHaveBeenCalledExactlyOnceWith({text:' 合成測試 ',seconds:604800,password:' synthetic passphrase '});
    expect(seal).toHaveBeenCalledOnce();
  });

  it('rejects missing, whitespace-only or oversized values even on native submit', () => {
    const {type, button, text, seal} = setup();
    fireEvent.click(screen.getByLabelText('24 小時'));
    const password = screen.getByLabelText('解密密碼');
    for (const [message,pass] of [['test',''],['test','  '],['  ','test'],['🌱'.repeat(4001),'test'],['test','🌱'.repeat(129)]]) {
      type(message);
      fireEvent.change(password,{target:{value:pass}});
      expect(button).toBeDisabled();
      fireEvent.submit(text.closest('form')!);
    }
    expect(seal).not.toHaveBeenCalled();
    type('🌱'.repeat(4000));
    fireEvent.change(password,{target:{value:'🌱'.repeat(128)}});
    fireEvent.click(button);
    expect(seal).toHaveBeenCalledExactlyOnceWith({text:'🌱'.repeat(4000),seconds:86400,password:'🌱'.repeat(128)});
  });

  it('clears drafts on pagehide and session changes and keeps busy submissions disabled', () => {
    const {view, props, type, text, button, seal} = setup();
    const password = screen.getByLabelText('解密密碼');
    type('fixture');
    fireEvent.click(screen.getByLabelText('3 天'));
    fireEvent.change(password, {target:{value:'test'}});
    view.rerender(<TransferComposer {...props} busy/>);
    expect(button).toBeDisabled();
    fireEvent.submit(text.closest('form')!);
    expect(seal).not.toHaveBeenCalled();
    fireEvent(window, new Event('pagehide'));
    expect(password).toHaveValue('');
    expect(text).toHaveValue('');
    view.rerender(<TransferComposer {...props}/>);
    type('other');
    fireEvent.change(password,{target:{value:'test'}});
    view.rerender(<TransferComposer {...props} binding="session-b"/>);
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.getByLabelText('解密密碼')).toHaveValue('');
    expect(screen.queryByRole('radio',{checked:true})).toBeNull();
  });
});

it.each([1000,60000])('masks fields while hidden and enforces the background deadline after %i ms', elapsed => {
  const {type, seal} = setup();
  type('synthetic private fixture');
  fireEvent.click(screen.getByLabelText('3 天'));
  fireEvent.change(screen.getByLabelText('解密密碼'), {target:{value:'synthetic passphrase'}});
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByLabelText('解密密碼')).toBeNull();
    clock.mockReturnValue(now + elapsed);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByRole('textbox')).toHaveValue(elapsed < 60000 ? 'synthetic private fixture' : '');
    expect(screen.getByLabelText('解密密碼')).toHaveValue(elapsed < 60000 ? 'synthetic passphrase' : '');
    expect(screen.getByLabelText('3 天')).toHaveProperty('checked',elapsed < 60000);
    expect(seal).not.toHaveBeenCalled();
  } finally {
    hidden.mockRestore();
    clock.mockRestore();
  }
});

it.each(['timeout','hide','pagehide','cancel','switch'])('cancels a waiting submit on %s without a late send', reason => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document,'hidden','get').mockReturnValue(false);
  try {
    const {view,props,type,button,seal} = setup();
    type('fixture');
    fireEvent.click(screen.getByLabelText('3 天'));
    fireEvent.change(screen.getByLabelText('解密密碼'),{target:{value:'fixture'}});
    view.rerender(<TransferComposer {...props} refreshing/>);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(seal).not.toHaveBeenCalled();
    if (reason === 'timeout') act(() => vi.advanceTimersByTime(15000));
    if (reason === 'hide') {
      hidden.mockReturnValue(true);
      fireEvent(document,new Event('visibilitychange'));
      hidden.mockReturnValue(false);
      fireEvent(document,new Event('visibilitychange'));
    }
    if (reason === 'pagehide') fireEvent(window,new Event('pagehide'));
    if (reason === 'cancel') fireEvent.click(screen.getByRole('button',{name:'取消'}));
    if (reason === 'switch') view.rerender(<TransferComposer {...props} binding="session-b"/>);
    view.rerender(<TransferComposer {...props}/>);
    act(() => vi.advanceTimersByTime(20000));
    expect(seal).not.toHaveBeenCalled();
    if (reason === 'timeout' || reason === 'hide' || reason === 'cancel') {
      expect(screen.getByText(receipts['zh-Hant'].cancelled)).toBeVisible();
      expect(screen.getByRole('textbox')).toHaveValue('fixture');
      fireEvent.click(screen.getByRole('button',{name:'安全傳送'}));
      expect(seal).toHaveBeenCalledOnce();
    }
  } finally {
    hidden.mockRestore();
    vi.useRealTimers();
  }
});
