import {setupServer} from 'msw/node';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {createMinistryMock, mockMeetings, mockMembers, mockPositions} from '@/mocks/ministry-schedule';
import {MinistryApiError, MinistryScheduleApi} from './api';
import {confirmPublication, publishAndConfirm} from './publish';

vi.mock('@/lib/observability', () => ({captureHandledError: vi.fn()}));

// Wednesday 2026-12-30 12:00 Taipei: the first two meetings are over, the rest are ahead.
const start = Date.parse('2026-12-30T12:00:00+08:00');
const server = setupServer();
let time = start;
let mock = createMinistryMock({now: () => time});
const api = new MinistryScheduleApi({getAccessToken: () => 'token', baseUrl: 'http://localhost'});
const range = {from: '2026-12-01T00:00:00+08:00', to: '2027-01-31T00:00:00+08:00'};
const fast = {timeoutMs: 200, intervalMs: 5};
const sound = (...memberIds: string[]) => ({positions: [{positionId: mockPositions.sound, memberIds}]});
const next = () => mock.occurrences.find(o => o.meetingId === mockMeetings.sunday && Date.parse(o.startsAt) > start)!;
const youth = () => mock.occurrences.find(o => o.meetingId === mockMeetings.youth && Date.parse(o.startsAt) > start)!;
const failure = (promise: Promise<unknown>) => promise.then(() => { throw new Error('expected a refusal'); }, (error: MinistryApiError) => error);

async function draftAndPreview() {
  const {occurrenceId} = next();
  const {version} = await api.saveDraft(occurrenceId, 0, sound(mockMembers.me));
  const {operationId, items: [item]} = await api.previewPublication(occurrenceId, version);
  return {occurrenceId, version, operationId, previewId: item.previewId, item};
}

beforeAll(() => server.listen({onUnhandledRequest: 'error'}));
beforeEach(() => { time = start; mock = createMinistryMock({now: () => time}); server.use(...mock.handlers); });
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('first ministry schedule flow', () => {
  it('shows members nothing until an editor publishes', async () => {
    const {items: [before]} = await api.listManaged({...range, meetingId: mockMeetings.sunday, status: 'unscheduled'});
    expect(before).toMatchObject({status: 'unscheduled', version: 0});
    const plan = await draftAndPreview();
    expect(plan.item).toMatchObject({publishable: true, notifyMembers: [{memberId: mockMembers.me}]});
    const visible = async () => (await api.listPublished({...range, mineOnly: true})).items.map(item => item.occurrence.occurrenceId);
    expect(await visible()).not.toContain(plan.occurrenceId);

    await expect(publishAndConfirm(api, plan, fast)).resolves.toMatchObject({state: 'settled', item: {status: 'published', publishedRevision: 1}});
    expect(await visible()).toContain(plan.occurrenceId);
    expect(await api.getArrangement(plan.occurrenceId)).toMatchObject({status: 'published', draft: null, publicationPending: false});
  });

  it('clears a draft that matches the published arrangement and keeps first drafts deletable', async () => {
    const plan = await draftAndPreview();
    await publishAndConfirm(api, plan, fast);
    const changed = await api.saveDraft(plan.occurrenceId, 2, sound(mockMembers.sameNameA));
    expect(changed.status).toBe('pending_changes');
    expect(await api.saveDraft(plan.occurrenceId, changed.version, sound(mockMembers.me))).toMatchObject({status: 'published', draft: null});
    await api.saveDraft(youth().occurrenceId, 0, {positions: []});
    expect(await api.deleteDraft(youth().occurrenceId, 1)).toMatchObject({status: 'unscheduled', version: 2});
  });

  it('warns about overlapping service with the other meeting and its state', async () => {
    await api.saveDraft(youth().occurrenceId, 0, {positions: [{positionId: mockPositions.youthUsher, memberIds: [mockMembers.me]}]});
    const saved = await api.saveDraft(next().occurrenceId, 0, sound(mockMembers.me));
    expect(saved.issues).toEqual([expect.objectContaining({
      severity: 'warning', code: 'servant_time_conflict', conflictingAssignment: expect.objectContaining({meetingName: '青年聚會', positionName: '招待', state: 'draft'})
    })]);
  });

  it('distinguishes members with the same name and marks those who cannot be chosen', async () => {
    const {items} = await api.searchCandidates({q: '林雅婷', occurrenceId: next().occurrenceId});
    expect(items.map(item => item.maskedPhoneSuffix ?? item.memberShortCode)).toEqual(['***123', 'K7Q2']);
    expect((await api.searchCandidates({q: '陳安平', occurrenceId: next().occurrenceId})).items[0]).toMatchObject({selectable: false, unselectableReason: 'identity_ambiguous'});
    expect((await api.searchCandidates({q: '吳恩典', occurrenceId: next().occurrenceId})).items).toEqual([]);
  });

  it('creates a position once for a repeated submission', async () => {
    const first = await api.createPosition(mockMeetings.sunday, ' 投影 ', 'key-1');
    expect(first.name).toBe('投影');
    expect(await api.createPosition(mockMeetings.sunday, ' 投影 ', 'key-1')).toEqual(first);
    expect(await failure(api.createPosition(mockMeetings.sunday, '投影', 'key-2'))).toMatchObject({status: 409, code: 'conflict'});
    expect(await failure(api.createPosition(mockMeetings.sunday, ' ', 'key-3'))).toMatchObject({status: 422, details: {fields: [{path: 'name', code: 'required'}]}});
    expect(await api.listPositions(mockMeetings.sunday)).toHaveLength(3);
  });
});

describe('refusals', () => {
  it('reports each error class with its stable code', async () => {
    const {occurrenceId} = next();
    expect(await failure(api.listManaged({from: 'x', to: 'y'}))).toMatchObject({status: 400, code: 'bad_request'});
    expect(await failure(api.getArrangement('missing/one'))).toMatchObject({status: 404, code: 'not_found'});
    await api.saveDraft(occurrenceId, 0, sound());
    expect(await failure(api.saveDraft(occurrenceId, 0, sound(mockMembers.me)))).toMatchObject({status: 412, code: 'precondition_failed'});
    expect((await api.getArrangement(occurrenceId)).draft?.positions[0].members).toEqual([]);
    expect(await failure(api.saveDraft(occurrenceId, 1, sound(mockMembers.me, mockMembers.me)))).toMatchObject({status: 409, code: 'duplicate_assignment'});
    expect(await failure(api.saveDraft(occurrenceId, 1, sound(mockMembers.former)))).toMatchObject({
      status: 409, code: 'assignment_not_allowed', details: {issues: [{code: 'membership_inactive', severity: 'blocking'}]}
    });
    expect(await failure(api.saveDraft(mock.occurrences[1].occurrenceId, 0, {positions: []}))).toMatchObject({code: 'occurrence_ended'});
    expect(await failure(api.saveDraft(mock.occurrences.at(-1)!.occurrenceId, 0, {positions: []}))).toMatchObject({code: 'occurrence_cancelled'});
    mock.control.role = 'member';
    expect(await failure(api.saveDraft(occurrenceId, 1, sound()))).toMatchObject({status: 403, code: 'forbidden'});
    mock.control.role = 'anonymous';
    expect(await failure(api.getMyAccess())).toMatchObject({status: 401, code: 'unauthenticated'});
  });

  it('refreshes an expired session once and never on 403', async () => {
    const refresh = vi.fn(async () => 'fresh');
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({error: 'unauthorized'}, {status: 401}));
    const client = new MinistryScheduleApi({getAccessToken: () => 'old', refreshAfterUnauthorized: refresh, fetch: fetcher});
    expect(await failure(client.getMyAccess())).toMatchObject({status: 401, code: 'unauthorized'});
    expect(refresh).toHaveBeenCalledExactlyOnceWith('old');
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockImplementation(async () => Response.json({data: null, error: {code: 'forbidden'}}, {status: 403}));
    expect(await failure(client.getMyAccess())).toMatchObject({status: 403});
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('rejects unreadable or incomplete responses instead of showing them as empty', async () => {
    const reply = (body: BodyInit, status = 200) => new MinistryScheduleApi({getAccessToken: () => null, fetch: async () => new Response(body, {status})});
    expect(await failure(reply('<html>').listPublished(range))).toMatchObject({code: 'invalid_response'});
    expect(await failure(reply('{"data":[],"meta":{"requestId":"1"},"error":null}').listPublished(range))).toMatchObject({code: 'invalid_response'});
    expect(await failure(reply('{"data":{"canRead":true}}').getMyAccess())).toMatchObject({code: 'invalid_response'});
    expect(await failure(reply('down', 503).getMyAccess())).toMatchObject({status: 503, code: 'unknown'});
  });
});

describe('publication result', () => {
  it('finds the result when the response is lost, without publishing twice', async () => {
    const plan = await draftAndPreview();
    mock.control.publishMode = 'lost';
    const publish = vi.spyOn(api, 'publish');
    await expect(publishAndConfirm(api, plan, fast)).resolves.toMatchObject({state: 'settled', item: {status: 'published', publishedRevision: 1}});
    expect(publish).toHaveBeenCalledOnce();
    publish.mockRestore();
    mock.control.publishMode = 'success';
    expect((await api.publish(plan)).items[0]).toMatchObject({publishedRevision: 1});
    expect((await api.getArrangement(plan.occurrenceId)).published?.revision).toBe(1);
  });

  it('stays unconfirmed and locked while processing, then settles on return', async () => {
    const plan = await draftAndPreview();
    mock.control.publishMode = 'processing';
    await expect(publishAndConfirm(api, plan, fast)).resolves.toEqual({state: 'unconfirmed'});
    expect(await api.getArrangement(plan.occurrenceId)).toMatchObject({publicationPending: true});
    expect(await failure(api.saveDraft(plan.occurrenceId, plan.version, sound()))).toMatchObject({code: 'publication_pending'});
    await expect(api.saveDraft(youth().occurrenceId, 0, {positions: []})).resolves.toMatchObject({status: 'draft'});
    mock.settle('failed');
    await expect(confirmPublication(api, plan, fast)).resolves.toMatchObject({state: 'settled', item: {status: 'failed'}});
    expect(await api.getArrangement(plan.occurrenceId)).toMatchObject({publicationPending: false, status: 'draft'});
  });

  it('voids an unreceived request once the editor previews again', async () => {
    const plan = await draftAndPreview();
    mock.control.publishMode = 'unreceived';
    await expect(publishAndConfirm(api, plan, fast)).resolves.toEqual({state: 'unconfirmed'});
    await api.previewPublication(plan.occurrenceId, plan.version);
    await expect(confirmPublication(api, plan, fast)).resolves.toMatchObject({state: 'settled', item: {status: 'not_accepted'}});
    mock.control.publishMode = 'success';
    expect(await failure(publishAndConfirm(api, plan, fast))).toMatchObject({code: 'repreview_required', details: {reasons: ['preview_superseded']}});
  });

  it('throws only when publishing was refused, not when a later query was', async () => {
    const plan = await draftAndPreview();
    time += 31 * 60_000;
    expect(await failure(publishAndConfirm(api, plan, fast))).toMatchObject({code: 'repreview_required', details: {reasons: ['preview_expired']}});
    time = start;
    mock.control.publishMode = 'processing';
    const query = vi.spyOn(api, 'getPublication').mockRejectedValue(new MinistryApiError(401, 'unauthenticated'));
    await expect(publishAndConfirm(api, plan, fast)).resolves.toMatchObject({state: 'unconfirmed', error: {status: 401}});
    query.mockRestore();
  });

  it('stops asking when the page is left', async () => {
    const plan = await draftAndPreview();
    mock.control.publishMode = 'processing';
    const leave = new AbortController();
    const waiting = publishAndConfirm(api, plan, {signal: leave.signal, timeoutMs: 5_000, intervalMs: 5});
    setTimeout(() => leave.abort(), 30);
    await expect(waiting).rejects.toMatchObject({name: 'AbortError'});
  });

  it('gives up waiting on a request that hangs', async () => {
    const hanging = new MinistryScheduleApi({getAccessToken: () => null, fetch: (_, init) => new Promise((_, reject) =>
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)))});
    await expect(confirmPublication(hanging, {occurrenceId: 'o', operationId: 'p'}, {timeoutMs: 20})).resolves.toEqual({state: 'unconfirmed'});
  });
});
