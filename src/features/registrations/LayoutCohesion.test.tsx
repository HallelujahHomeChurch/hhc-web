import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {
  createRegistrationWindowsClient,
  type RegistrationWindowMember,
} from '@hallelujahhomechurch/operations-client';
import {getMessages} from '@/i18n/messages';
import {AnnualPeople, type AnnualPeopleProps} from './AnnualPeople';
import {ApplicantFields} from './ApplicantFields';
import {EventRegistration} from './EventRegistration';
import {RegistrationPhone} from './RegistrationPhone';
import {annualRequest} from './annualTransport';

vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));
vi.mock('@/components/layout/AccountControl', () => ({
  useAccountIdentity: () => 'member-1',
  useAccountAuthorization: () => ({}),
}));

const t = getMessages('zh-Hant').registrations;
const request = vi.mocked(annualRequest);

beforeEach(() => {
  vi.resetAllMocks();
});

it('keeps a valid international number stable on blur and explains incomplete prefixes', () => {
  const phone = (raw: string) => <RegistrationPhone labels={t} value={raw}
    draft={{region: 'TW', raw}} change={vi.fn()} />;
  const {rerender} = render(phone('+81'));
  expect(screen.getByText(t.internationalPhone.internationalHint)).toBeVisible();
  const input = screen.getByLabelText(t.profileFields.phone);
  act(() => input.focus());
  rerender(phone('+819012345678'));
  expect(screen.queryByText(t.internationalPhone.internationalHint)).toBeNull();
  expect(screen.getByText('+819012345678')).toBeVisible();
  act(() => input.blur());
  expect(screen.queryByText(t.internationalPhone.internationalHint)).toBeNull();
  expect(screen.getByText('+819012345678')).toBeVisible();
});

it('allows collapsing an expanded clean applicant profile card', () => {
  const onCollapse = vi.fn();
  render(
    <ApplicantFields
      labels={t}
      verifiedEmail
      onCollapse={onCollapse}
      collapseLabel={t.collapse}
      originalGender="male"
      value={{
        registrationName: '王小明',
        mobile: '+886912345678',
        gender: 'male',
        birthDate: '1990-01-01',
        email: 'demo@example.invalid',
      }}
      change={vi.fn()}
    />,
  );

  fireEvent.click(screen.getByRole('button', {name: t.collapse}));
  expect(onCollapse).toHaveBeenCalledOnce();
});

it('saves an unlinked family guest in a single click without a two-step checkbox flow', async () => {
  const subjectId = crypto.randomUUID();
  const childId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') {
      return {
        people: [
          {subjectId, kind: 'self', name: '王小明'},
          {subjectId: childId, kind: 'child', name: '王小華', canSave: true},
        ],
      };
    }
    if (body.action === 'annual_save_guest') return {saved: true};
    throw Error(`Unexpected action: ${String(body.action)}`);
  });

  render(
    <AnnualPeople
      auth={{getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()}}
      locale="zh-Hant"
      labels={t}
      entryId={entryId}
      row={{
        eventId,
        eventVersion: crypto.randomUUID(),
        mode: 'live',
        phase: 'open',
        programRevision: crypto.randomUUID(),
        surfaceRevision: crypto.randomUUID(),
        opensAt: '2026-01-01',
        closesAt: '2099-01-02',
        endsAt: '2099-01-03',
        title: '年度特會',
        layout: [],
        receipt: {
          entryId,
          entryVersion: crypto.randomUUID(),
          mode: 'live',
          state: 'confirmed',
          submittedAt: '2026-12-01T00:00:00Z',
        },
      }}
      api={{} as AnnualPeopleProps['api']}
      refresh={vi.fn()}
      members={[
        {subjectId, revision: crypto.randomUUID(), state: 'active', choice: 'independent', firstTime: true},
        {subjectId: childId, revision: crypto.randomUUID(), state: 'active', choice: 'independent', firstTime: true},
      ]}
      resume={0}
    />,
  );

  fireEvent.click(await screen.findByRole('button', {name: '王小華'}));
  fireEvent.click(await screen.findByRole('button', {name: t.party.save}));

  expect(await screen.findByText(t.party.saved)).toBeVisible();
  expect(request.mock.calls.filter(([q]) => q.action === 'annual_save_guest')).toHaveLength(1);
});

it('links directly to member profile settings when general registration finds missing profile fields', async () => {
  const subjectId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const eventVersion = crypto.randomUUID();
  const programRevision = crypto.randomUUID();
  const surfaceRevision = crypto.randomUUID();
  const attend = crypto.randomUUID();
  const yes = crypto.randomUUID();
  request
    .mockResolvedValueOnce({subjectId})
    .mockResolvedValueOnce({available: [], expiresAt: Math.floor(Date.now() / 1000) + 90});

  const row: RegistrationWindowMember = {
    eventId,
    eventVersion,
    programRevision,
    surfaceRevision,
    mode: 'live',
    phase: 'open',
    opensAt: '2020-01-01',
    closesAt: '2099-01-02',
    endsAt: '2099-01-03',
    layout: [],
    title: '一般活動',
    form: {
      ID: crypto.randomUUID(),
      Pages: [
        {
          ID: crypto.randomUUID(),
          Title: '問卷',
          Questions: [
            {ID: crypto.randomUUID(), Kind: 'member', Label: '電話', Field: 'phone', Individual: true, Required: true},
            {ID: attend, Kind: 'single', Label: '出席', Required: true, Options: [{ID: yes, Label: '參加'}]},
          ],
        },
      ],
    },
  };
  const api = createRegistrationWindowsClient({
    baseUrl: location.origin,
    getAccessToken: async () => 'synthetic',
    refreshAfterUnauthorized: async () => null,
  }).me;

  render(
    <EventRegistration
      locale="zh-Hant"
      labels={t}
      row={row}
      resume={0}
      api={api}
      refresh={vi.fn()}
      records={vi.fn()}
      back={vi.fn()}
    />,
  );

  fireEvent.click(screen.getByLabelText('參加'));
  fireEvent.click(screen.getByRole('checkbox', {name: t.party.dataConfirm}));
  fireEvent.click(screen.getByRole('button', {name: t.confirmRegistration}));

  const alert = await screen.findByRole('alert');
  const profileLink = within(alert).getByRole('link', {name: new RegExp(t.profileFields.fill)});
  expect(profileLink).toHaveAttribute('href', expect.stringContaining('/profile'));
});
