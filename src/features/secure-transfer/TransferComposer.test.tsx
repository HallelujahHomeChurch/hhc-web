import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {TransferComposer} from './TransferComposer';

function setup() {
  const seal = vi.fn();
  const props = {locale: 'zh-Hant' as const, binding: 'session-a', ready: true, busy: false, passwordEnabled:true, seal};
  const view = render(<TransferComposer {...props}/>);
  const text = screen.getByRole('textbox');
  const button = screen.getByRole('button', {name: '安全傳送'});
  const type = (value: string) => fireEvent.change(text, {target: {value}});
  return {seal, text, type, button, props, view};
}

describe('member transfer composition', () => {
  it('keeps the member-only form small and leaves the payload out of native form serialization', () => {
    const {seal, text, type, button} = setup();
    expect(screen.getAllByRole('radio')).toHaveLength(6);
    expect(screen.getByLabelText('10 分鐘')).toBeChecked();
    expect(screen.queryByLabelText('解密密碼')).not.toBeInTheDocument();
    expect(button).toBeDisabled();
    type('  ');
    expect(button).toBeDisabled();
    type(' 合成測試 ');
    expect(Array.from(new FormData(text.closest('form')!).values())).not.toContain(' 合成測試 ');
    fireEvent.click(button);
    expect(seal).toHaveBeenCalledExactlyOnceWith({text:' 合成測試 ', seconds:600});
    expect(text).toHaveValue('');
  });
  it('counts code points without truncating, and never sends an unchecked password', () => {
    const {type, button, seal} = setup();
    type('🌱'.repeat(4001));
    expect(button).toBeDisabled();
    type('🌱'.repeat(4000));
    expect(button).toBeEnabled();
    fireEvent.click(screen.getByLabelText('24 小時'));
    const toggle = screen.getByRole('switch');
    fireEvent.click(toggle);
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('解密密碼'), {target:{value:'synthetic passphrase'}});
    fireEvent.click(toggle);
    fireEvent.click(button);
    expect(seal).toHaveBeenCalledExactlyOnceWith({text:'🌱'.repeat(4000),seconds:86400});
  });
  it('drops drafts on session change and when leaving the page, and gates unavailable devices', () => {
    const {view, props, type, button} = setup();
    type('fixture');
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.change(screen.getByLabelText('解密密碼'), {target:{value:'synthetic passphrase'}});
    fireEvent(window, new Event('pagehide'));
    expect(button).toBeDisabled();
    expect(screen.queryByLabelText('解密密碼')).not.toBeInTheDocument();
    type('another fixture');
    view.rerender(<TransferComposer {...props} binding="session-b"/>);
    expect(screen.getByRole('textbox')).toHaveValue('');
    view.rerender(<TransferComposer {...props} ready={false}/>);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('暫時無法收件');
  });
  it('blocks passphrases longer than the envelope limit', () => {
    const {type, button} = setup();
    type('fixture');
    fireEvent.click(screen.getByRole('switch'));
    const password = screen.getByLabelText('解密密碼');
    fireEvent.change(password, {target:{value:'🌱'.repeat(129)}});
    expect(button).toBeDisabled();
    fireEvent.change(password, {target:{value:'🌱'.repeat(128)}});
    expect(button).toBeEnabled();
  });
  it('seals the selected passphrase once and refuses submission while busy', () => {
    const {view, props, type, button, seal} = setup();
    type('fixture');
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.change(screen.getByLabelText('解密密碼'), {target:{value:'synthetic passphrase'}});
    fireEvent.click(button);
    expect(seal).toHaveBeenCalledExactlyOnceWith({text:'fixture',seconds:600,password:'synthetic passphrase'});
    view.rerender(<TransferComposer {...props} busy/>);
    expect(screen.getByRole('button')).toBeDisabled();
  });
});

it('keeps password mode off by default and clears drafts on capability change', () => {
  const {view, props, type} = setup();
  type('fixture');
  fireEvent.click(screen.getByRole('switch'));
  view.rerender(<TransferComposer {...props} passwordEnabled={undefined}/>);
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('clears both private fields when the tab is hidden', () => {
  const {type, text, button, seal} = setup();
  type('synthetic private fixture');
  fireEvent.click(screen.getByRole('switch'));
  fireEvent.change(screen.getByLabelText('解密密碼'), {target:{value:'synthetic passphrase'}});
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(text).toHaveValue('');
    expect(screen.queryByLabelText('解密密碼')).toBeNull();
    expect(button).toBeDisabled();
    expect(seal).not.toHaveBeenCalled();
  } finally {
    hidden.mockRestore();
  }
});
