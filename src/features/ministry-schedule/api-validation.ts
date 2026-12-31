/** Runtime checks for the fields screens rely on. Unknown extra fields are ignored so the API can add to a response. */
export type Check = (value: unknown) => boolean;

const text: Check = value => typeof value === 'string';
const flag: Check = value => typeof value === 'boolean';
const count: Check = value => Number.isSafeInteger(value) && (value as number) >= 0;
const time: Check = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const literal = (...values: unknown[]): Check => value => values.includes(value);
const optional = (check: Check): Check => value => value === undefined || check(value);
const nullable = (check: Check): Check => value => value === null || check(value);
const either = (...checks: Check[]): Check => value => checks.some(check => check(value));
export const listOf = (check: Check): Check => value => Array.isArray(value) && value.every(check);
const shape = (fields: Record<string, Check>): Check => value =>
  typeof value === 'object' && value !== null && !Array.isArray(value) &&
  Object.entries(fields).every(([key, check]) => check((value as Record<string, unknown>)[key]));

const occurrenceFields = {occurrenceId: text, meetingId: text, meetingName: text, startsAt: time, endsAt: time};
const managedOccurrence = shape({...occurrenceFields, cancelled: flag});
const status = literal('unscheduled', 'draft', 'published', 'pending_changes', 'published_empty');
const member = shape({memberId: text, displayName: text, membershipActive: flag});
const editor = shape({displayName: text});
const managedPositions = listOf(shape({positionId: text, name: text, deleted: flag, members: listOf(member)}));
const repreviewReason = literal('preview_expired', 'preview_superseded', 'occurrence_time_changed', 'occurrence_ended',
  'membership_changed', 'availability_changed', 'position_changed', 'recipients_changed');

const issue = shape({
  severity: literal('blocking', 'warning'),
  code: literal('servant_time_conflict', 'member_unavailable', 'membership_inactive', 'identity_ambiguous', 'position_empty', 'position_deleted'),
  positionId: optional(text),
  memberId: optional(text),
  conflictingAssignment: optional(shape({
    meetingName: text, startsAt: time, endsAt: time, positionName: text, state: literal('draft', 'published')
  }))
});

export const access = shape({canRead: flag, canEdit: flag, canDelegate: flag});
export const position = shape({positionId: text, meetingId: text, name: text, version: count});
export const publishedSchedule = shape({
  occurrence: shape(occurrenceFields),
  positions: listOf(shape({
    positionId: text, name: text,
    servants: listOf(either(
      shape({status: literal('assigned'), displayName: text, isMe: flag}),
      shape({status: literal('to_be_rearranged', 'deleted_member'), isMe: literal(false)})
    ))
  }))
});
export const candidate = shape({
  memberId: text, displayName: text, groupNames: listOf(text), maskedPhoneSuffix: optional(text), memberShortCode: optional(text),
  selectable: flag, unselectableReason: optional(literal('member_unavailable', 'identity_ambiguous'))
});
export const scheduleSummary = shape({
  occurrence: managedOccurrence, version: count, status, publicationPending: flag, blockingCount: count, warningCount: count
});
export const arrangement = shape({
  occurrence: managedOccurrence, version: count, status, publicationPending: flag,
  published: nullable(shape({revision: count, publishedAt: time, publishedBy: editor, positions: managedPositions})),
  draft: nullable(shape({updatedAt: time, updatedBy: editor, positions: managedPositions})),
  issues: listOf(issue)
});
export const preview = shape({
  operationId: text, expiresAt: time,
  items: listOf(shape({
    occurrenceId: text, previewId: text, version: count, publishable: flag,
    changes: listOf(shape({positionId: text, positionName: text, added: listOf(member), removed: listOf(member)})),
    issues: listOf(issue), notifyMembers: listOf(member)
  }))
});
export const operation = shape({
  operationId: text, createdBy: editor, submittedAt: nullable(time),
  items: listOf(shape({
    occurrenceId: text,
    status: literal('awaiting_confirmation', 'processing', 'published', 'failed', 'repreview_required', 'not_accepted'),
    publishedRevision: optional(count), version: optional(count),
    reasons: optional(listOf(repreviewReason)), issues: optional(listOf(issue))
  }))
});
