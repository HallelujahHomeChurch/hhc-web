// Browser-only synthetic entry. Vite aliases account and transport imports to these readers.
import {createRoot} from 'react-dom/client';
import {getMessages} from '@/i18n/messages';
import {EventRegistration} from '@/features/registrations/EventRegistration';
import {annualForm, first, flight, independentFlights, office} from '@/features/registrations/annual';
import '@/app/globals.css';
import '@hallelujahhomechurch/ui/styles.css';

const params = new URLSearchParams(location.search);
const locale = params.get('locale') || 'zh-Hant';
document.documentElement.lang = locale;
const saved = !params.has('signup');
const stayEnabled = !params.has('noStay');
const pending = params.has('pending');
const uuid = () => crypto.randomUUID();
const fares = params.get('fares');
const names = fares ? [fares === 'passenger' ? '王欣怡' : '陳志明', '林雅婷', '陳小安'] :
  ['測試會員', '範例孩子', 'SyntheticLongUnbrokenFamilyName', '測試家人'];
const ids = names.map(uuid);
const people = ids.map((subjectId, i) => ({subjectId, kind: i ? 'child' : 'self', name: names[i]}));
const members = people.slice(0, Number(params.get('people') || 2));
const room = {choice: 'family', groupId: uuid(), people: members.length + 1, effective: true};
const questions = [
  {ID: uuid(), Kind: 'member', Field: 'phone', Label: '手機'},
  {ID: first, Kind: 'single', Individual: true, Required: true, Label: '首次參加',
    Options: [{ID: uuid(), Label: '是'}, {ID: uuid(), Label: '否'}]},
  {ID: flight, Kind: 'single', Individual: true, Required: true, Label: '機票',
    Options: [office, independentFlights.overseas, independentFlights.specialCircumstances].map((ID, i) =>
      ({ID, Label: ['代訂', '海外', '特殊'][i]}))},
];
const ticketInfo = {
  legs: [
    {direction: 'out', flight: 'HH 101', route: 'TPE → KUL', date: '2027-07-09', time: '09:15', zone: 'Asia/Taipei'},
    {direction: 'back', flight: 'HH 102', route: 'KUL → TPE', date: '2027-07-15', time: '15:20', zone: 'Asia/Kuala_Lumpur'},
  ],
  amountTwd: 8400,
};
const row = {
  title: '2027 年會', layout: [], mode: 'live', phase: 'open', annualHousehold: true, annualConsent: true,
  eventId: uuid(), eventVersion: uuid(), programRevision: uuid(), surfaceRevision: uuid(),
  opensAt: '2026-01-01', closesAt: '2099-01-01', passportUntil: '2099-02-15T16:00:00Z',
  basicUntil: '2099-01-31T16:00:00Z', activityUntil: '2099-03-31T16:00:00Z', stayEnabled,
  form: {ID: annualForm, Pages: [{Questions: questions}]},
  ...(saved && {
    receipt: {entryId: uuid(), entryVersion: uuid(), mode: 'live', state: 'confirmed'},
    ...((fares === 'payer' || fares === 'shared') && {myTicketAdvanceTwd: 22000}),
    participants: members.map(({subjectId}, i) => ({
      subjectId, position: i + 1, state: 'active', revision: uuid(), firstTime: false,
      requiresCare: !!i, choice: fares ? 'office' : 'independent',
      ...(fares ? {ticketInfo: {...ticketInfo, amountTwd: i === 2 ? 6000 : 8000}} :
        !i && !params.has('blank') && {ticketInfo}),
      ...(stayEnabled && {stay: room}),
    })),
  }),
};

const session = {};
export const useAccountAuthorization = () => session;
export const useAccountIdentity = () => 'fixture';
export const memberClient = () => ({myRegistrationCompanions: async () => ({joined: false})});
export async function annualRequest({action, subjects, command}) {
  if (action === 'annual_self') return {subjectId: ids[0]};
  if (action === 'annual_people') return {people: people.filter(p => subjects.includes(p.subjectId))};
  if (action === 'annual_household' && command.task === 'list') {
    const items = pending ? [{scopeId: uuid(), state: 'pending', direction: 'received',
      name: '測試家人', expiresAt: '2099-01-01T12:00:00Z'}] : [];
    return {items, linked: [], open: true, registered: saved, supported: true};
  }
  if (action === 'annual_review') return {
    values: {name: names[0], phone: '+886900000000'}, registrationName: names[0],
    editable: {mobile: '+886900000000', gender: 'female', birthDate: '1990-03-11', email: 'demo@example.invalid'},
    expiresAt: Math.floor(Date.now() / 1000) + 120, basicVersion: uuid(), additionalVersion: uuid(),
    dependents: [{...people[1], registrationName: names[1], basicVersion: uuid(), additionalVersion: uuid()}],
  };
  throw Error('Unexpected registration operation: ' + action);
}
const api = {
  async stay({stay}) {
    if (stay.action === 'family') return {members: [], familyLocked: false, suggestFamily: false};
    if (stay.action === 'status') return {...room, revision: uuid(), locked: false, canLeaveFamily: true,
      ...(pending && {pending: {choice: 'office', waitReason: 'office'}}),
      familySubjects: members.slice(1).map(p => p.subjectId), familyRoomPeers: [{name: '測試家人', relationship: 'spouse'}]};
    throw Error('Unexpected lodging operation: ' + stay.action);
  },
};
const noop = () => {};
createRoot(document.getElementById('root')).render(
  <EventRegistration locale={locale} labels={getMessages(locale).registrations} resume={0}
    row={row} api={api} back={noop} refresh={noop} records={noop} />
);
