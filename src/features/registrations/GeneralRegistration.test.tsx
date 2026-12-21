import {fireEvent, render, screen} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {
  createRegistrationWindowsClient,
  type RegistrationWindowMember,
} from '@hallelujahhomechurch/operations-client';
import {getMessages} from '@/i18n/messages';
import {EventRegistration} from './EventRegistration';
import {annualRequest} from './annualTransport';
import {annualForm} from './annual';

vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));
vi.mock('@/components/layout/AccountControl', () => ({useAccountIdentity:()=>null,useAccountAuthorization: () => ({})}));

const t = getMessages('zh-Hant').registrations;
const id = () => crypto.randomUUID();
const subjectId = id();
const eventId = id();
const eventVersion = id();
const programRevision = id();
const surfaceRevision = id();
const attend = id();
const yes = id();
const no = id();
const food = id();
const meal = id();
const scopes = {eventId, eventVersion, programRevision, surfaceRevision};
const form = {
  ID: id(),
  Pages: [{
    ID: id(), Title: '問卷', Questions: [
      {ID: id(), Kind: 'member', Label: '電話', Field: 'phone', Individual: true, Required: true},
      {ID: attend, Kind: 'single', Label: '午餐', Required: true, Options: [
        {ID: yes, Label: '用餐'}, {ID: no, Label: '不參加'},
      ]},
      {ID: food, Kind: 'multi', Label: '選餐', Individual: true, Required: true,
        When: [{Parent: attend, Option: yes}], Options: [{ID: meal, Label: '素食'}]},
      {ID: id(), Kind: 'member', Label: '姓名', Field: 'name', Individual: true, Required: true,
        When: [{Parent: attend, Option: yes}]},
    ],
  }],
} satisfies NonNullable<RegistrationWindowMember['form']>;
const entryId = id();
const grant = (available = ['name', 'phone']) => ({available, expiresAt: Math.floor(Date.now() / 1000) + 90});
beforeEach(() => {
  vi.mocked(annualRequest).mockReset().mockResolvedValueOnce({subjectId}).mockResolvedValue(grant());
});

function setup(
  override: Partial<RegistrationWindowMember> & {annualConsent?: boolean} = {},
  scenario = '',
) {
  const row: RegistrationWindowMember = {
    ...scopes, mode: 'live', phase: 'open', opensAt: '2020-01-01', closesAt: '2099-01-02',
    endsAt: '2099-01-03', layout: [], title: '一般活動', form, ...override,
  };
  const receipt = {entryId, entryVersion: id(), state: 'pending', mode: row.mode, submittedAt: new Date().toISOString()};
  const calls: {path: string; body: unknown}[] = [];
  const api = createRegistrationWindowsClient({
    baseUrl: location.origin, getAccessToken: async () => 'synthetic', refreshAfterUnauthorized: async () => null,
    fetcher: async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      const body = await request.json();
      calls.push({path, body});
      if (path.endsWith('/review')) return Response.json({
        mode: scenario === 'retired' ? 'trial' : row.mode, operationId: scenario === 'changed' ? id() : body.operationId, state: 'pending',
      });
      if (path.endsWith('/submit')) {
        if (scenario === 'lost' || scenario === 'unknown') throw Error();
        return Response.json(receipt);
      }
      return Response.json({rows: scenario === 'lost' ? [{...row, receipt}] : []});
    },
  }).me;
  const refresh = vi.fn();
  render(<EventRegistration locale="zh-Hant" labels={t} row={row} resume={0} api={api}
    refresh={refresh} records={vi.fn()} back={vi.fn()} />);
  return {calls, refresh};
}
function send(name = t.party.dataConfirm) {
  fireEvent.click(screen.getByRole('checkbox', {name}));
  fireEvent.click(screen.getByText(t.confirmRegistration));
}

it.each(['2020-01-01', '2099-01-01'])('uses full consent and live review for general admission with public opening %s', async (opensAt) => {
  const {calls, refresh} = setup({opensAt});
  const mode = 'live';
  const name = t.party.dataConfirm;
  expect(screen.getByRole('checkbox', {name})).not.toBeChecked();
  fireEvent.click(screen.getByLabelText('用餐'));
  fireEvent.click(screen.getByLabelText('素食'));
  expect(screen.getByText(t.confirmRegistration)).toBeDisabled();
  expect(annualRequest).not.toHaveBeenCalled();
  send(name);
  expect(await screen.findByText(t.registered)).toBeVisible();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(vi.mocked(annualRequest).mock.calls.map(([body]) => body)).toEqual([
    {action: 'annual_self'},
    {...scopes, action: 'general_review', mode, dataUseConsent: true, subjectId, fields: ['name', 'phone']},
  ]);
  expect(calls.map((r) => r.path)).toEqual(['review', 'submit'].map((a) => '/api/operations/me/registrations/windows/' + a));
  expect(calls[1].body).toEqual(calls[0].body);
  expect(calls[0].body).toEqual({
    mode, eventId, eventVersion, subjects: [subjectId], operationId: expect.any(String),
    application: {programRevision, surfaceRevision, common: [{question: attend, values: [yes]}],
      people: [[{question: food, values: [meal]}]]},
  });
});

it('leaves hidden questions out of the write and recovers a lost receipt without replaying', async () => {
  const {calls} = setup({}, 'lost');
  vi.mocked(annualRequest).mockResolvedValue(grant(['phone']));
  fireEvent.click(screen.getByLabelText('用餐'));
  fireEvent.click(screen.getByLabelText('素食'));
  fireEvent.click(screen.getByLabelText('不參加'));
  send();
  expect(await screen.findByText(t.registered)).toBeVisible();
  expect(calls[1].body).toMatchObject({application: {people: [[]]}});
  expect(calls.map((call) => call.path.split('/').pop())).toEqual(['review', 'submit', 'query']);
});

it('stops on missing required profile fields', async () => {
  const {calls} = setup();
  vi.mocked(annualRequest).mockResolvedValue(grant(['name']));
  fireEvent.click(screen.getByLabelText('不參加'));
  send();
  expect(await screen.findByRole('alert')).toHaveTextContent(t.profileFields.phone);
  expect(calls).toHaveLength(0);
});

it.each(['changed', 'retired', 'unknown'])('does not silently retry after a %s response', async (scenario) => {
  const {calls} = setup({}, scenario);
  fireEvent.click(screen.getByLabelText('不參加'));
  send();
  expect(await screen.findByRole('alert')).toHaveTextContent(scenario === 'unknown' ? t.checkRecords : t.checkProfile);
  expect(calls).toHaveLength(scenario === 'unknown' ? 3 : 1);
});

it.each([
  {mode: 'trial' as const, phase: 'scheduled' as const},
  {mode: 'trial' as const, phase: 'open' as const},
  {mode: 'none' as const},
  {phase: 'scheduled' as const},
  {annualConsent: true},
  {form: {...form, ID: annualForm}},
  {stayEnabled: true},
  {phase: 'paused' as const},
  {form: {...form, Pages: [{ID: id(), Title: '文字', Questions: [{ID: id(), Kind: 'short' as const, Label: '姓名'}]}]}},
])('does not substitute a general form for protected or unavailable windows %#', (override) => {
  setup(override);
  expect(screen.queryByText(t.confirmRegistration)).not.toBeInTheDocument();
  expect(annualRequest).not.toHaveBeenCalled();
});

it('points to the first missing visible choice and then the existing consent', () => {
  setup();
  fireEvent.click(screen.getByRole('button', {name: /尚未填寫.*午餐/}));
  expect(screen.getByLabelText('用餐')).toHaveFocus();
  fireEvent.click(screen.getByLabelText('用餐'));
  fireEvent.click(screen.getByRole('button', {name: /尚未填寫.*選餐/}));
  expect(screen.getByLabelText('素食')).toHaveFocus();
  fireEvent.click(screen.getByLabelText('不參加'));
  fireEvent.click(screen.getByRole('button', {name: /尚未填寫/}));
  expect(screen.getByRole('checkbox', {name: t.party.dataConfirm})).toHaveFocus();
  fireEvent.click(screen.getByRole('checkbox', {name: t.party.dataConfirm}));
  expect(screen.queryByRole('button', {name: /尚未填寫/})).toBeNull();
  expect(screen.getByText(t.confirmRegistration)).toBeEnabled();
});
