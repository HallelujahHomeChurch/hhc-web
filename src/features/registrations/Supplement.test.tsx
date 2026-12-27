import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {createRegistrationWindowsClient} from '@hallelujahhomechurch/operations-client';
import {getMessages} from '@/i18n/messages';
import {annualForm} from './annual';
import {EventRegistration} from './EventRegistration';

vi.mock('@/components/layout/AccountControl', () => ({useAccountAuthorization: () => ({})}));
vi.mock('./FamilyGroup', () => ({FamilyGroup: () => null}));

const id = () => crypto.randomUUID();
const eventId = id(), entryId = id(), version = id();
const shared = id(), yes = id(), no = id(), individual = id(), option = id();
const pending = {
  entryId, status: 'pending', version, positions: [1, 3],
  form: {ID: id(), Pages: [{ID: id(), Title: '交通', Questions: [
    {ID: shared, Label: '接送', Kind: 'single', Required: true, Options: [{ID: yes, Label: '需要'}, {ID: no, Label: '不用'}]},
    {ID: individual, Label: '車站', Kind: 'multi', Individual: true, When: [{Parent: shared, Option: yes}],
      Options: [{ID: option, Label: '北站'}]},
  ]}]},
};
const submitted = {entryId, version, status: 'submitted'};
const t = getMessages('zh-Hant').registrations;

function setup(studioEnabled?: boolean, request = vi.fn().mockResolvedValueOnce(pending).mockResolvedValue(submitted), annual = false) {
  const row = {eventId, eventVersion: id(), programRevision: id(), surfaceRevision: id(), mode: 'live' as const,
    phase: 'open' as const, opensAt: '2021-01-01', closesAt: '2099-01-02', endsAt: '2099-01-03', title: '活動',
    layout: [], form: annual ? {ID: annualForm, Pages: []} : undefined, studioEnabled, receipt: {entryId, entryVersion: id(), mode: 'live' as const,
      state: 'confirmed' as const, submittedAt: new Date().toISOString()}};
  const api = createRegistrationWindowsClient({baseUrl: location.origin, getAccessToken: async () => null,
    refreshAfterUnauthorized: async () => null}).me;
  const submit = vi.spyOn(api, 'submit');
  const {unmount} = render(<EventRegistration row={row} api={{...api, ...{submitRegistrationWindowFormStudio: request}}}
    resume={0} locale="zh-Hant" labels={t} back={vi.fn()} records={vi.fn()} refresh={vi.fn()} />);
  return {request, submit, unmount};
}

it('does not query or change existing registrations without a published supplement', () => {
  const {request, submit} = setup();
  expect(request).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(screen.queryByText(/活動補充資料/)).toBeNull();
});

it('keeps protected annual receipts isolated even with a stale enablement flag', () => {
  const {request, submit} = setup(true, undefined, true);
  expect(request).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(screen.queryByText(/活動補充資料/)).toBeNull();
});

it.each([true, false])('separates shared and individual answers, excluding hidden descendants (%s)', async show => {
  const {request, submit} = setup(true);
  fireEvent.click(await screen.findByText('填寫 · 活動補充資料'));
  fireEvent.click(screen.getByLabelText('需要'));
  fireEvent.click(screen.getAllByLabelText('北站')[1]);
  if (!show) fireEvent.click(screen.getByLabelText('不用'));
  fireEvent.click(screen.getByText('送出補充資料'));
  expect(await screen.findByText('活動補充資料 · 已送出')).toBeVisible();
  expect(request.mock.calls[1][0]).toEqual({eventId, entryId, version, positions: [1, 3], action: 'submit',
    common: [{Question: shared, Values: [show ? yes : no]}],
    people: [[], show ? [{Question: individual, Values: [option]}] : []]});
  expect(submit).not.toHaveBeenCalled();
});

it('recovers a lost receipt with a read instead of resubmitting', async () => {
  const request = vi.fn().mockResolvedValueOnce(pending).mockRejectedValueOnce(Error()).mockResolvedValueOnce(submitted);
  setup(true, request);
  fireEvent.click(await screen.findByText('填寫 · 活動補充資料'));
  fireEvent.click(screen.getByLabelText('不用'));
  fireEvent.click(screen.getByText('送出補充資料'));
  fireEvent.click(await screen.findByText(t.retry));
  expect(await screen.findByText('活動補充資料 · 已送出')).toBeVisible();
  expect(request.mock.calls.map(([body]) => body.action)).toEqual(['query','submit','query']);
});

it('rejects a mismatched receipt and aborts the pending read on unmount', async () => {
  const {unmount, request} = setup(true, vi.fn().mockResolvedValue({...pending, entryId: id()}));
  await screen.findByRole('alert');
  expect(screen.queryByText(/填寫 · 活動補充資料/)).toBeNull();
  unmount();
  expect(request.mock.calls[0][1].aborted).toBe(true);
});

it.each([true, false])('only reuses a local draft with the exact same people and version (%s)', async same => {
  const request = vi.fn().mockResolvedValueOnce(pending).mockRejectedValueOnce(Error()).mockResolvedValueOnce(
    same ? pending : {...pending, positions: [1, 4]});
  setup(true, request);
  fireEvent.click(await screen.findByText('填寫 · 活動補充資料'));
  fireEvent.click(screen.getByLabelText('需要'));
  fireEvent.click(screen.getByText('送出補充資料'));
  const check = await screen.findByText(t.retry);
  expect(screen.getByLabelText('需要')).toBeChecked();
  expect(screen.getByText('送出補充資料')).toBeDisabled();
  fireEvent.click(check);
  if (!same) fireEvent.click(await screen.findByRole('button', {name:'填寫 · 活動補充資料', expanded:false}));
  await screen.findByText(/送出後無法修改/);
  expect((screen.getByLabelText('需要') as HTMLInputElement).checked).toBe(same);
});
