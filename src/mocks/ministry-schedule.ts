import {http, HttpResponse} from 'msw';
import type {components} from '@/features/ministry-schedule/openapi-draft.generated';

/**
 * Stateful mock of docs/work/ministry-schedule/openapi-draft.yaml. All people and meetings are invented.
 * It follows the draft contract only; it is not evidence of how Operations will behave.
 */
type Schemas = components['schemas'];
type Role = 'anonymous' | 'outsider' | 'member' | 'editor' | 'manager';
/**
 * How the next publish requests behave:
 * - lost: takes effect, but the response never arrives
 * - unreceived: never reaches the server
 * - processing: accepted, stays unknown until `settle` is called
 * - failed: accepted, then fails and keeps the draft
 */
type PublishMode = 'success' | 'lost' | 'unreceived' | 'processing' | 'failed';
type Slots = {positionId: string; memberIds: string[]}[];
type Occurrence = Schemas['ManagedOccurrence'];
type Issue = Schemas['ArrangementIssue'];
type Person = {id: string; name: string; groups: string[]; phone?: string; code?: string; active: boolean; ambiguous?: boolean; blocks?: [string, string][]};
type Row = {
  occurrence: Occurrence; version: number;
  published?: {revision: number; publishedAt: string; positions: Slots};
  draft?: {updatedAt: string; positions: Slots};
};
type Operation = {
  value: Schemas['PublicationOperation']; previewId: string; version: number; expiresAt: number; basis: string; superseded: boolean;
};

const id = (group: number, n: number) => `3f0c1c1e-${String(group).repeat(4)}-4${String(group).repeat(3)}-8${String(group).repeat(3)}-${String(n).padStart(12, '0')}`;
export const mockMeetings = {sunday: id(1, 1), youth: id(1, 2)};
export const mockPositions = {sound: id(2, 1), usher: id(2, 2), youthUsher: id(2, 3)};
export const mockMembers = {me: id(3, 1), sameNameA: id(3, 2), sameNameB: id(3, 3), away: id(3, 4), former: id(3, 5), ambiguous: id(3, 6)};

const day = 86_400_000;
const taipei = (ms: number) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 19) + '+08:00';
const overlaps = (a: {startsAt: string; endsAt: string}, from: string, to: string) => Date.parse(a.startsAt) < Date.parse(to) && Date.parse(from) < Date.parse(a.endsAt);
const same = (a?: Slots, b?: Slots) => {
  const key = (slots: Slots = []) => JSON.stringify(slots.map(s => [s.positionId, [...s.memberIds].sort()]).sort());
  return key(a) === key(b);
};

class Refusal extends Error {
  constructor(readonly status: number, readonly code: string, readonly details?: object) { super(code); }
}

export function createMinistryMock({role = 'manager', now = () => Date.now()}: {role?: Role; now?: () => number} = {}) {
  const control = {role, publishMode: 'success' as PublishMode, now};
  let request = 0;
  let created = 0;
  const people: Person[] = [
    {id: mockMembers.me, name: '王小明', groups: ['信義小家'], phone: '678', active: true},
    {id: mockMembers.sameNameA, name: '林雅婷', groups: ['恩典小家'], phone: '123', active: true},
    {id: mockMembers.sameNameB, name: '林雅婷', groups: ['恩典小家'], code: 'K7Q2', active: true},
    {id: mockMembers.away, name: '李柏翰', groups: ['盼望小家'], active: true},
    {id: mockMembers.former, name: '吳恩典', groups: [], active: false},
    {id: mockMembers.ambiguous, name: '陳安平', groups: ['盼望小家'], active: true, ambiguous: true}
  ];
  const positions: (Schemas['Position'] & {deleted?: boolean})[] = [
    {positionId: mockPositions.sound, meetingId: mockMeetings.sunday, name: '音控', version: 1},
    {positionId: mockPositions.usher, meetingId: mockMeetings.sunday, name: '招待', version: 1},
    {positionId: mockPositions.youthUsher, meetingId: mockMeetings.youth, name: '招待', version: 1}
  ];
  const creations = new Map<string, {body: string; position: Schemas['Position']}>();
  const operations = new Map<string, Operation>();
  const rows = new Map<string, Row>();

  // Sundays from last week to three weeks ahead: 10:00 worship, 11:30 youth meeting (overlapping).
  const today = Math.floor((now() + 8 * 3_600_000) / day);
  const firstSunday = today - ((today + 4) % 7) - 7;
  for (let week = 0; week < 5; week++) {
    const date = (firstSunday + week * 7) * day - 8 * 3_600_000;
    const stamp = taipei(date).slice(0, 10).replaceAll('-', '');
    const add = (key: string, meetingId: string, meetingName: string, from: number, to: number, cancelled = false) =>
      rows.set(`occ_${stamp}_${key}`, {version: 0, occurrence: {
        occurrenceId: `occ_${stamp}_${key}`, meetingId, meetingName, cancelled,
        startsAt: taipei(date + from * 3_600_000), endsAt: taipei(date + to * 3_600_000)
      }});
    add('sunday', mockMeetings.sunday, '主日聚會', 10, 12);
    add('youth', mockMeetings.youth, '青年聚會', 11.5, 13, week === 4);
  }
  const occurrences = [...rows.values()].map(row => row.occurrence);
  const past = rows.get(occurrences[0].occurrenceId)!;
  past.version = 2;
  past.published = {revision: 1, publishedAt: taipei(now() - 8 * day), positions: [{positionId: mockPositions.sound, memberIds: [mockMembers.me, mockMembers.former]}]};
  const third = occurrences[6];
  people[3].blocks = [[third.startsAt, third.endsAt]];

  const ended = (row: Row) => Date.parse(row.occurrence.endsAt) <= control.now();
  const pending = (row: Row) => [...operations.values()].some(op => op.value.items[0].occurrenceId === row.occurrence.occurrenceId && op.value.items[0].status === 'processing');
  const person = (memberId: string) => people.find(p => p.id === memberId);
  const managed = (memberId: string): Schemas['ManagedMember'] => {
    const found = person(memberId);
    return {memberId, displayName: found?.name ?? '', membershipActive: found?.active ?? false};
  };
  const positionOf = (positionId: string) => positions.find(p => p.positionId === positionId);
  const expand = (slots: Slots): Schemas['ManagedPosition'][] => slots.map(slot => ({
    positionId: slot.positionId, name: positionOf(slot.positionId)?.name ?? '', deleted: !!positionOf(slot.positionId)?.deleted, members: slot.memberIds.map(managed)
  }));
  const holds = (slots: Slots | undefined, positionId: string, memberId: string) => !!slots?.some(s => s.positionId === positionId && s.memberIds.includes(memberId));

  function assignmentIssue(row: Row, positionId: string, memberId: string): Issue | undefined {
    const found = person(memberId);
    const severity = holds(row.published?.positions, positionId, memberId) ? 'warning' : 'blocking';
    const at = {positionId, memberId};
    if (!found?.active) return {severity, code: 'membership_inactive', ...at};
    if (found.ambiguous) return {severity: 'blocking', code: 'identity_ambiguous', ...at};
    if (found.blocks?.some(([from, to]) => overlaps(row.occurrence, from, to))) return {severity, code: 'member_unavailable', ...at};
  }

  function issues(row: Row): Issue[] {
    const slots = row.draft?.positions ?? row.published?.positions ?? [];
    return slots.flatMap(slot => {
      const found: Issue[] = [];
      if (positionOf(slot.positionId)?.deleted && row.draft) found.push({severity: 'blocking', code: 'position_deleted', positionId: slot.positionId});
      if (!slot.memberIds.length) found.push({severity: 'blocking', code: 'position_empty', positionId: slot.positionId});
      for (const memberId of slot.memberIds) {
        const problem = assignmentIssue(row, slot.positionId, memberId);
        if (problem) found.push(problem);
        for (const other of rows.values()) {
          if (other === row || other.occurrence.cancelled || !overlaps(row.occurrence, other.occurrence.startsAt, other.occurrence.endsAt)) continue;
          for (const state of ['published', 'draft'] as const) for (const busy of other[state]?.positions ?? []) {
            if (!busy.memberIds.includes(memberId)) continue;
            // An unchanged assignment appears once, as published.
            if (state === 'draft' && holds(other.published?.positions, busy.positionId, memberId)) continue;
            const {meetingName, startsAt, endsAt} = other.occurrence;
            found.push({severity: 'warning', code: 'servant_time_conflict', positionId: slot.positionId, memberId,
              conflictingAssignment: {meetingName, startsAt, endsAt, positionName: positionOf(busy.positionId)?.name ?? '', state}});
          }
        }
      }
      return found;
    });
  }

  const statusOf = (row: Row): Schemas['ArrangementStatus'] => row.draft ? row.published ? 'pending_changes' : 'draft'
    : row.published ? row.published.positions.length ? 'published' : 'published_empty' : 'unscheduled';
  const editorRef = {displayName: '編輯者甲'};
  const view = (row: Row): Schemas['ManagedArrangement'] => ({
    occurrence: row.occurrence, version: row.version, status: statusOf(row), publicationPending: pending(row),
    published: row.published ? {revision: row.published.revision, publishedAt: row.published.publishedAt, publishedBy: editorRef, positions: expand(row.published.positions)} : null,
    draft: row.draft ? {updatedAt: row.draft.updatedAt, updatedBy: editorRef, positions: expand(row.draft.positions)} : null,
    issues: issues(row)
  });

  const meta = () => ({requestId: `req_${++request}`});
  const ok = (data: unknown, status = 200) => HttpResponse.json({data, meta: meta(), error: null}, {status});
  function paged(items: unknown[], query: URLSearchParams) {
    const [page, pageSize] = [['page', 1], ['pageSize', 50]].map(([key, fallback]) => {
      const value = query.get(key as string) ?? String(fallback);
      if (!/^\d+$/.test(value)) throw new Refusal(400, 'bad_request');
      return Number(value);
    });
    if (page < 1 || pageSize < 1 || pageSize > 100) throw invalid('pageSize', 'out_of_range');
    const pagination = {page, pageSize, totalItems: items.length, totalPages: Math.ceil(items.length / pageSize)};
    return HttpResponse.json({data: items.slice((page - 1) * pageSize, page * pageSize), meta: {...meta(), pagination}, error: null});
  }
  const invalid = (path: string, code: string) => new Refusal(422, 'validation_failed', {fields: [{path, code, message: `${path} is invalid`}]});

  function requireRole(need: 'member' | 'editor') {
    if (control.role === 'anonymous') throw new Refusal(401, 'unauthenticated');
    if (control.role === 'outsider' || (need === 'editor' && control.role === 'member')) throw new Refusal(403, 'forbidden');
  }
  function find(value: unknown) {
    const row = rows.get(String(value));
    if (!row) throw new Refusal(404, 'not_found');
    return row;
  }
  function range(query: URLSearchParams) {
    const [from, to] = [query.get('from'), query.get('to')];
    if (!from || !to || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to))) throw new Refusal(400, 'bad_request');
    if (Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 62 * day) throw invalid('to', 'out_of_range');
    const meetingId = query.get('meetingId');
    return (row: Row, intersects = false) => (!meetingId || row.occurrence.meetingId === meetingId) &&
      (intersects ? overlaps(row.occurrence, from, to)
        : Date.parse(row.occurrence.startsAt) >= Date.parse(from) && Date.parse(row.occurrence.startsAt) < Date.parse(to));
  }
  function checkVersion(row: Row, req: Request) {
    const header = req.headers.get('If-Match');
    if (!header) throw new Refusal(428, 'precondition_required');
    if (header !== `"${row.version}"`) throw new Refusal(412, 'precondition_failed');
  }
  function writable(row: Row) {
    if (row.occurrence.cancelled) throw new Refusal(409, 'occurrence_cancelled');
    if (ended(row)) throw new Refusal(409, 'occurrence_ended');
    if (pending(row)) throw new Refusal(409, 'publication_pending');
  }
  async function body(req: Request) {
    const value: unknown = await req.json().catch(() => undefined);
    if (typeof value !== 'object' || value === null) throw new Refusal(400, 'bad_request');
    return value as Record<string, unknown>;
  }

  function changes(row: Row) {
    const [before, after] = [row.published?.positions ?? [], row.draft?.positions ?? []];
    return [...new Set([...after, ...before].map(slot => slot.positionId))].flatMap(positionId => {
      const ids = (slots: Slots) => slots.find(slot => slot.positionId === positionId)?.memberIds ?? [];
      const added = ids(after).filter(member => !ids(before).includes(member)).map(managed);
      const removed = ids(before).filter(member => !ids(after).includes(member)).map(managed);
      return added.length || removed.length ? [{positionId, positionName: positionOf(positionId)?.name ?? '', added, removed}] : [];
    });
  }
  const recipients = (row: Row) => [...new Map(changes(row).flatMap(c => [...c.added, ...c.removed]).filter(m => m.membershipActive).map(m => [m.memberId, m])).values()];
  const basis = (row: Row) => JSON.stringify([row.version, row.occurrence, issues(row), recipients(row).map(m => m.memberId)]);

  function commit(operation: Operation, row: Row) {
    row.published = {revision: (row.published?.revision ?? 0) + 1, publishedAt: taipei(control.now()), positions: row.draft!.positions};
    row.draft = undefined;
    row.version++;
    operation.value.items = [{occurrenceId: row.occurrence.occurrenceId, status: 'published', publishedRevision: row.published.revision, version: row.version}];
  }
  /** Resolves every operation left in `processing`. */
  function settle(result: 'published' | 'failed') {
    for (const operation of operations.values()) {
      const [item] = operation.value.items;
      if (item.status !== 'processing') continue;
      if (result === 'published') commit(operation, find(item.occurrenceId));
      else operation.value.items = [{...item, status: 'failed'}];
    }
  }

  type Handler = (context: {request: Request; params: Record<string, string | readonly string[] | undefined>; query: URLSearchParams}) => Response | Promise<Response>;
  const route = (method: 'get' | 'post' | 'put' | 'delete', path: string, need: 'member' | 'editor' | undefined, handle: Handler) =>
    http[method](`*/api/operations/ministry${path}`, async ({request: req, params}) => {
      try {
        if (need) requireRole(need);
        return await handle({request: req, params, query: new URL(req.url).searchParams});
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        const {status, code, details} = error;
        return HttpResponse.json({data: null, meta: meta(), error: {code, message: code, ...(details ? {details} : {})}}, {status});
      }
    });

  const handlers = [
    route('get', '/me/access', undefined, () => {
      if (control.role === 'anonymous') throw new Refusal(401, 'unauthenticated');
      const canEdit = control.role === 'editor' || control.role === 'manager';
      return ok({canRead: control.role !== 'outsider', canEdit, canDelegate: control.role === 'manager'});
    }),
    route('get', '/schedules', 'member', ({query}) => {
      const within = range(query);
      const mine = query.get('mineOnly') === 'true';
      const items = [...rows.values()].filter(row => row.published && !row.occurrence.cancelled && within(row, query.get('view') === 'calendar')).map(row => {
        const {occurrenceId, meetingId, meetingName, startsAt, endsAt} = row.occurrence;
        const slots = row.published!.positions.filter(slot => !mine || slot.memberIds.includes(mockMembers.me));
        return {occurrence: {occurrenceId, meetingId, meetingName, startsAt, endsAt}, positions: slots.map(slot => ({
          positionId: slot.positionId, name: positionOf(slot.positionId)?.name ?? '',
          servants: slot.memberIds.map((memberId): Schemas['PublicServant'] => person(memberId)?.active || ended(row)
            ? {status: 'assigned', displayName: person(memberId)?.name ?? '', isMe: memberId === mockMembers.me}
            : {status: 'to_be_rearranged', isMe: false})
        }))};
      }).filter(item => !mine || item.positions.length);
      return paged(items.sort((a, b) => a.occurrence.startsAt.localeCompare(b.occurrence.startsAt)), query);
    }),
    route('get', '/meetings/:meetingId/positions', 'editor', ({params}) => {
      if (!Object.values(mockMeetings).includes(String(params.meetingId))) throw new Refusal(404, 'not_found');
      return ok(positions.filter(p => p.meetingId === params.meetingId && !p.deleted));
    }),
    route('post', '/meetings/:meetingId/positions', 'editor', async ({params, request: req}) => {
      const meetingId = String(params.meetingId);
      if (!Object.values(mockMeetings).includes(meetingId)) throw new Refusal(404, 'not_found');
      const key = req.headers.get('Idempotency-Key');
      if (!key) throw new Refusal(400, 'bad_request');
      const input = await body(req);
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const replay = creations.get(key);
      if (replay) {
        if (replay.body !== meetingId + name) throw new Refusal(409, 'idempotency_conflict');
        return ok(replay.position, 201);
      }
      if (!name) throw invalid('name', 'required');
      if (name.length > 100) throw invalid('name', 'too_long');
      if (positions.some(p => p.meetingId === meetingId && !p.deleted && p.name === name)) throw new Refusal(409, 'conflict');
      const position = {positionId: id(6, ++created), meetingId, name, version: 1};
      positions.push(position);
      creations.set(key, {body: meetingId + name, position});
      return ok(position, 201);
    }),
    route('get', '/member-candidates', 'editor', ({query}) => {
      const q = query.get('q')?.trim();
      if (!q || !query.get('occurrenceId')) throw new Refusal(400, 'bad_request');
      const row = find(query.get('occurrenceId'));
      if (ended(row)) throw new Refusal(409, 'occurrence_ended');
      const items = people.filter(p => p.active && p.name.includes(q)).map((p): Schemas['MemberCandidate'] => {
        const twin = people.some(other => other !== p && other.active && other.name === p.name && other.groups.join() === p.groups.join());
        const away = p.blocks?.some(([from, to]) => overlaps(row.occurrence, from, to));
        return {memberId: p.id, displayName: p.name, groupNames: p.groups,
          ...(twin && p.phone ? {maskedPhoneSuffix: `***${p.phone}`} : {}), ...(twin && p.code ? {memberShortCode: p.code} : {}),
          ...(p.ambiguous ? {selectable: false, unselectableReason: 'identity_ambiguous'} : away ? {selectable: false, unselectableReason: 'member_unavailable'} : {selectable: true})};
      });
      return paged(items, query);
    }),
    route('get', '/manage/schedules', 'editor', ({query}) => {
      const within = range(query);
      const status = query.get('status');
      const items = [...rows.values()].filter(row => within(row) && (!status || (!row.occurrence.cancelled && statusOf(row) === status))).map((row): Schemas['ManagedScheduleSummary'] => {
        const found = issues(row);
        const blockingCount = found.filter(issue => issue.severity === 'blocking').length;
        return {occurrence: row.occurrence, version: row.version, status: statusOf(row), publicationPending: pending(row), blockingCount, warningCount: found.length - blockingCount};
      });
      return paged(items.sort((a, b) => a.occurrence.startsAt.localeCompare(b.occurrence.startsAt)), query);
    }),
    route('get', '/manage/occurrences/:occurrenceId', 'editor', ({params}) => ok(view(find(params.occurrenceId)))),
    route('put', '/manage/occurrences/:occurrenceId/draft', 'editor', async ({params, request: req}) => {
      const row = find(params.occurrenceId);
      checkVersion(row, req);
      writable(row);
      const {positions: input} = await body(req);
      if (!Array.isArray(input)) throw invalid('positions', 'required');
      const slots = input as Slots;
      if (!slots.every(slot => typeof slot?.positionId === 'string' && Array.isArray(slot.memberIds))) throw new Refusal(400, 'bad_request');
      if (new Set(slots.map(slot => slot.positionId)).size !== slots.length) throw invalid('positions', 'duplicate');
      for (const [index, slot] of slots.entries()) {
        const known = positionOf(slot.positionId);
        const kept = [...row.draft?.positions ?? [], ...row.published?.positions ?? []].some(s => s.positionId === slot.positionId);
        if (known?.meetingId !== row.occurrence.meetingId || (known.deleted && !kept)) throw invalid(`positions[${index}].positionId`, 'not_found');
        if (new Set(slot.memberIds).size !== slot.memberIds.length) throw new Refusal(409, 'duplicate_assignment');
      }
      const refused = slots.flatMap(slot => slot.memberIds.filter(memberId => !holds(row.draft?.positions, slot.positionId, memberId))
        .flatMap(memberId => assignmentIssue(row, slot.positionId, memberId) ?? [])).filter(issue => issue.severity === 'blocking');
      if (refused.length) throw new Refusal(409, 'assignment_not_allowed', {issues: refused});
      row.draft = row.published && same(slots, row.published.positions) ? undefined
        : {updatedAt: taipei(control.now()), positions: slots.map(({positionId, memberIds}) => ({positionId, memberIds: [...memberIds]}))};
      row.version++;
      return ok(view(row));
    }),
    route('delete', '/manage/occurrences/:occurrenceId/draft', 'editor', ({params, request: req}) => {
      const row = find(params.occurrenceId);
      checkVersion(row, req);
      writable(row);
      if (!row.draft) throw new Refusal(409, 'no_draft');
      row.draft = undefined;
      row.version++;
      return ok(view(row));
    }),
    route('post', '/manage/publication-preview', 'editor', async ({request: req}) => {
      const {items} = await body(req);
      if (!Array.isArray(items) || items.length !== 1) throw invalid('items', 'out_of_range');
      const row = find(items[0]?.occurrenceId);
      if (items[0].version !== row.version) throw new Refusal(412, 'precondition_failed');
      writable(row);
      if (!row.draft) throw new Refusal(409, 'no_draft');
      const {occurrenceId} = row.occurrence;
      for (const operation of operations.values()) {
        const [item] = operation.value.items;
        if (item.occurrenceId === occurrenceId && item.status === 'awaiting_confirmation') {
          operation.superseded = true;
          operation.value.items = [{occurrenceId, status: 'not_accepted'}];
        }
      }
      const n = operations.size + 1;
      const [operationId, previewId, expiresAt] = [id(4, n), id(5, n), control.now() + 30 * 60_000];
      const found = issues(row);
      operations.set(operationId, {previewId, version: row.version, expiresAt, basis: basis(row), superseded: false,
        value: {operationId, createdBy: editorRef, submittedAt: null, items: [{occurrenceId, status: 'awaiting_confirmation'}]}});
      return ok({operationId, expiresAt: taipei(expiresAt), items: [{occurrenceId, previewId, version: row.version,
        publishable: !found.some(issue => issue.severity === 'blocking'), changes: changes(row), issues: found, notifyMembers: recipients(row)}]});
    }),
    route('post', '/manage/occurrences/:occurrenceId/publish', 'editor', async ({params, request: req}) => {
      if (control.publishMode === 'unreceived') return HttpResponse.error();
      const row = find(params.occurrenceId);
      const {occurrenceId} = row.occurrence;
      const key = req.headers.get('Idempotency-Key');
      if (!key) throw new Refusal(400, 'bad_request');
      const operation = operations.get(key);
      if (!operation || operation.value.items[0].occurrenceId !== occurrenceId) throw new Refusal(404, 'not_found');
      if ((await body(req)).previewId !== operation.previewId) throw new Refusal(409, 'idempotency_conflict');
      // A replay returns the original result before any other check.
      if (operation.value.submittedAt) return ok(operation.value, operation.value.items[0].status === 'processing' ? 202 : 200);
      if (operation.superseded) throw new Refusal(409, 'repreview_required', {reasons: ['preview_superseded']});
      checkVersion(row, req);
      writable(row);
      if (control.now() >= operation.expiresAt) throw new Refusal(409, 'repreview_required', {reasons: ['preview_expired']});
      if (basis(row) !== operation.basis) throw new Refusal(409, 'repreview_required', {reasons: ['availability_changed']});
      const blocking = issues(row).filter(issue => issue.severity === 'blocking');
      if (blocking.length) throw new Refusal(409, 'publication_blocked', {issues: blocking});
      operation.value.submittedAt = taipei(control.now());
      if (control.publishMode === 'processing') {
        operation.value.items = [{occurrenceId, status: 'processing'}];
        return ok(operation.value, 202);
      }
      if (control.publishMode === 'failed') operation.value.items = [{occurrenceId, status: 'failed'}];
      else commit(operation, row);
      return control.publishMode === 'lost' ? HttpResponse.error() : ok(operation.value);
    }),
    route('get', '/manage/publications/:operationId', 'editor', ({params}) => {
      const operation = operations.get(String(params.operationId));
      if (!operation) throw new Refusal(404, 'not_found');
      return ok(operation.value);
    })
  ];
  return {handlers, control, people, positions, occurrences, settle};
}
