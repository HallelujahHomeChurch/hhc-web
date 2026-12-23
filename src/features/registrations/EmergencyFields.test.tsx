import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState} from 'react';
import {expect, it} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {EmergencyFields, emergencyValue, type EmergencyContact} from './EmergencyFields';

const labels = getMessages('zh-Hant').registrations;
const contacts = [{name: '測試甲', phone: '0912345678'}, {name: '測試乙', phone: '0933123456'}];
function Form() {
  const [values, setValues] = useState<EmergencyContact[]>(contacts);
  return <form>
    {values.map((contact, i) => <section key={i} aria-label={`Participant ${i+1}`}>
      <EmergencyFields labels={labels} value={contact} change={next => setValues(values.map((old, index) => index===i?next:old))} />
      <output>{!!contact.draft && emergencyValue(contact)?.phone}</output>
    </section>)}
  </form>;
}

it('searches, picks a prefix and cancels with the keyboard, restoring focus and keeping participant numbers independent', async () => {
  const user = userEvent.setup();
  render(<Form />);
  const participant = within(screen.getByRole('region', {name: 'Participant 1'}));
  const other = within(screen.getByRole('region', {name: 'Participant 2'}));
  const trigger = participant.getByRole('button', {name: /國碼/});
  act(() => trigger.focus());
  await user.keyboard('{Enter}');
  const search = await screen.findByRole('searchbox', {name: '國碼'});
  await waitFor(() => expect(search).toHaveFocus());
  fireEvent.change(search, {target: {value: 'taiwan'}});
  expect(await screen.findByRole('option', {name: /\+886/})).toBeVisible();
  await user.keyboard('{ArrowDown}{Enter}');
  await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull());
  expect(trigger).toHaveFocus();
  expect(participant.getByRole('status')).toHaveTextContent('+886912345678');
  expect(participant.getByRole('textbox', {name: labels.emergency.phone})).toHaveValue(contacts[0].phone);
  expect(other.getByRole('textbox', {name: labels.emergency.phone})).toHaveValue(contacts[1].phone);
  await user.keyboard('{Enter}');
  await waitFor(() => expect(screen.getByRole('searchbox')).toHaveFocus());
  fireEvent.change(screen.getByRole('searchbox'), {target: {value: 'japan'}});
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveAccessibleName(/\+886/);
}, 12000);
