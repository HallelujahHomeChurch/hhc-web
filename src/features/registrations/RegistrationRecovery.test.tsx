import {fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import {getMessages} from '@/i18n/messages';
import {annualRequest} from './annualTransport';
import {type Auth} from './annual';
import {RegistrationGender} from './RegistrationControls';
import {RegistrationTasks} from './RegistrationTasks';
import {saveParticipant, type Person} from './participantChanges';
import {sameStay, StayFields, stayRequest} from './Stay';

vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));
afterEach(() => vi.resetAllMocks());
const labels = getMessages('zh-Hant').registrations;
const auth = {} as Auth;
const eventId = crypto.randomUUID(),
  entryId = crypto.randomUUID(),
  subjectId = crypto.randomUUID();
const member = {
  subjectId,
  revision: crypto.randomUUID(),
  state: 'active',
  position: 1,
  firstTime: false,
  choice: 'office',
} as Person;

it('keeps known tasks after one lookup fails and retries without fetching private documents', async () => {
  const other = crypto.randomUUID();
  const row = {
    eventId,
    receipt: {entryId},
    participants: [member, {...member, subjectId: other, position: 2}],
    ticketFollowUp: true,
    dependentTicketSubjects: [other],
  } as RegistrationWindowMember;
  const response = {state: 'missing', revision: crypto.randomUUID(), entryId};
  const request = vi.mocked(annualRequest);
  request.mockRejectedValueOnce(Error()).mockResolvedValue(response);
  render(<RegistrationTasks row={row} auth={auth} labels={labels} />);
  const hint = (count: number) => labels.travelActionNeeded + ' · ' + count + ' ' + labels.party.count;
  expect(await screen.findByText(hint(1), {}, {timeout: 3000})).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: labels.retry}));
  expect(await screen.findByText(hint(2), {}, {timeout: 3000})).toBeVisible();
  expect(screen.queryByText(labels.retry)).toBeNull();
  for (const [b] of request.mock.calls)
    expect(b).toEqual({action: 'annual_ticket_status', eventId, entryId, subjectId: expect.any(String)});
});

it('counts only missing and returned passports, even if the applicant can confirm a review', async () => {
  const ids = [subjectId, crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const row = {
    eventId,
    receipt: {entryId},
    participants: ids.map((id, i) => ({...member, subjectId: id, position: i + 1})),
    ticketFollowUp: true,
    dependentTicketSubjects: ids.slice(1),
  } as RegistrationWindowMember;
  const request = vi.mocked(annualRequest);
  for (const state of ['review', 'ready', 'missing', 'returned'])
    request.mockResolvedValueOnce({state, revision: crypto.randomUUID(), entryId, canConfirmPassport: state === 'review'});
  render(<RegistrationTasks row={row} auth={auth} labels={labels} />);
  expect(await screen.findByText(labels.travelActionNeeded + ' · 2 ' + labels.party.count, {}, {timeout: 3000})).toBeVisible();
  expect(request).toHaveBeenCalledTimes(4);
  for (const [body] of request.mock.calls) expect(body.action).toBe('annual_ticket_status');
});

function changes() {
  const person = vi.fn().mockResolvedValue({});
  const query = vi.fn();
  const report = vi.fn();
  const ticket = {submit: vi.fn().mockResolvedValue(true), ready: true};
  const body: Parameters<typeof saveParticipant>[0] = {
    report,
    member,
    auth,
    eventId,
    entryId,
    ticket,
    signal: new AbortController().signal,
    api: {person, query} as unknown as Parameters<typeof saveParticipant>[0]['api'],
    basicChanged: false,
    firstChanged: true,
    flightChanged: false,
    shared: false,
    draft: {
      source: {subjectId, name: '甲', kind: 'self'},
      revision: member.revision,
      needs: '',
      firstTime: true,
      delegate: false,
      ticket: {},
      shared: false,
      touchedStay: false,
    },
  };
  return {body, query, person, report, ticket};
}
it('uses the refreshed revision following passport resubmission and stops after an uncertain change', async () => {
  const {body, query, person, report, ticket} = changes();
  const revision = crypto.randomUUID();
  query.mockResolvedValue({rows: [{eventId, receipt: {entryId}, participants: [{...member, revision}]}]});
  person.mockRejectedValue(Error());
  await expect(saveParticipant({...body, room: {choice: 'office'}})).rejects.toThrow();
  expect(ticket.submit).toHaveBeenCalledOnce();
  expect(person).toHaveBeenCalledOnce();
  expect(person.mock.calls[0][0].person.revision).toBe(revision);
  expect(report.mock.calls).toEqual([
    ['ticket', false],
    ['ticket', true],
    ['first', false],
  ]);
});
it('will not overwrite a concurrent room request after a successful passport update', async () => {
  const {body, query, person, report} = changes();
  query.mockResolvedValue({
    rows: [{eventId, receipt: {entryId}, participants: [{...member, pendingStay: {choice: 'friends'}}]}],
  });
  await expect(saveParticipant(body)).rejects.toThrow();
  expect(person).not.toHaveBeenCalled();
  expect(report.mock.calls).toEqual([
    ['ticket', false],
    ['ticket', true],
  ]);
});
it('selects the current group without requesting or submitting an invitation code', async () => {
  const groupId = crypto.randomUUID();
  const change = vi.fn();
  const current = {
    revision: crypto.randomUUID(),
    choice: 'friends' as const,
    groupId,
    locked: false,
    people: 2,
  };
  const value = {choice: current.choice, keepGroup: true};
  render(
    <StayFields
      personal
      labels={labels}
      names={[]}
      api={changes().body.api}
      eventId={eventId}
      currentGroup={groupId}
      change={change}
      value={value}
    />,
  );
  expect(screen.getByRole('radio', {name: new RegExp(labels.retainStay)})).toBeChecked();
  expect(sameStay(value, current)).toBe(true);
  expect(stayRequest(value)).toEqual({choice: 'friends'});
  fireEvent.click(screen.getByRole('radio', {name: labels.switchStay}));
  expect(change).toHaveBeenCalledWith({choice: 'friends', code: ''});
  expect(() => stayRequest(change.mock.calls[0][0])).toThrow();
});

it.each(['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'] as const)(
  'keeps a saved gender visible and distinct from missing in %s',
  (locale) => {
    const copy = getMessages(locale).registrations;
    const field = (value: string) => (
      <RegistrationGender labels={copy} value={value} original={value} onChange={vi.fn()} disabled />
    );
    const {rerender} = render(field('other'));
    expect(screen.getByRole('radio', {name: copy.otherGender})).toBeChecked();
    rerender(field('prefer_not_to_say'));
    expect(screen.getByRole('radio', {name: copy.privateGender})).toBeChecked();
    expect(copy.privateGender).not.toBe(copy.unspecified);
    rerender(field(''));
    expect(screen.queryByRole('radio', {name: copy.unspecified})).toBeNull();
    expect(screen.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
  },
);
