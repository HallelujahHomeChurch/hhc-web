import {publicClient} from './client';

type Guest = ReturnType<typeof publicClient>['guest'];
export type GuestCommand = Parameters<Guest>[0];
export type GuestResult = Awaited<ReturnType<Guest>>;
export type Application = NonNullable<GuestResult['application']>;
export type Question = Application['form']['Pages'][number]['Questions'][number];
export type Answers = Record<string, string[]>;
export const token = /^[A-Za-z0-9_-]{43}$/;
export const validId = (value: string | undefined): value is string =>
  !!value && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value) && !/^0{8}-(0000-){3}0{12}$/.test(value);

export type GuestView = {link: string; application: Application} | 'unavailable' | 'failed';

// Only Operations can authorize a non-annual, reviewed, email-verified form.
// Never infer eligibility from the public page layout or a listed event.
export async function loadGuest(link: string, signal: AbortSignal): Promise<GuestView> {
  try {
    const result = await publicClient().guest({action: 'form', link}, signal);
    const a = result.application;
    if (result.state !== 'form' || result.submissionEnabled !== false || result.verificationRequired !== true ||
      !a || a.submissionEnabled !== false || ![a.eventId, a.eventVersion, a.programRevision, a.surfaceRevision, a.form.ID].every(validId) ||
      !(Math.min(Date.parse(a.endsAt), Date.parse(a.visibleUntil)) > Date.now()) || !a.form.Pages.length) return 'unavailable';
    const seen = new Map<string, Question>();
    for (const page of a.form.Pages) {
      if (!page.Questions.length) return 'unavailable';
      for (const q of page.Questions) {
        if (q.Field || !validId(q.ID) || seen.has(q.ID) ||
          !['short', 'long', 'date', 'number', 'dropdown', 'single', 'multi'].includes(q.Kind) ||
          (['dropdown', 'single', 'multi'].includes(q.Kind) && !q.Options?.length) ||
          q.When?.some(c => !seen.get(c.Parent)?.Options?.some(o => o.ID === c.Option))) return 'unavailable';
        seen.set(q.ID, q);
      }
    }
    return {link, application: a};
  } catch (error) {
    return error && typeof error === 'object' && 'status' in error && (error.status === 403 || error.status === 404)
      ? 'unavailable' : 'failed';
  }
}

// Conditions only reference earlier choices. Omit inactive descendants even
// if they still have a value in the editable draft.
export function visiblePages(application: Pick<Application, 'form'>, answers: Answers) {
  const visible = new Set<string>();
  return application.form.Pages.map(page => ({
    ...page,
    Questions: page.Questions.filter(q => {
      if (q.When?.some(c => !visible.has(c.Parent) || !answers[c.Parent]?.includes(c.Option))) return false;
      visible.add(q.ID);
      return true;
    })
  })).filter(page => page.Questions.length);
}

export function challenge(link: string, application: Application, email: string, answers: Answers): GuestCommand {
  const {eventVersion, programRevision, surfaceRevision} = application;
  const common: NonNullable<GuestCommand['common']> = [];
  const person: typeof common = [];
  for (const page of visiblePages(application, answers)) {
    for (const q of page.Questions) {
      const values = answers[q.ID];
      if (values?.length) (q.Individual ? person : common).push({question: q.ID, values});
    }
  }
  return {action: 'challenge', link, eventVersion, programRevision, surfaceRevision, email, common, people: [person]};
}
