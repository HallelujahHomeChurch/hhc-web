import {createContext, useContext, useState, useCallback} from 'react';

// Owned by the account-bound playback provider. Never write drafts to browser storage.
export function createDiscussionSession() {
  return {
    attempts: new Map<string, {text: string; key: string}>(),
    likes: new Map<string, boolean>(),
    drafts: new Map<string, string>(),
    panels: new Map<
      string,
      {
        scroll: number;
        order?: 'top' | 'newest';
        counts?: Map<string, number>;
        anchor?: string;
        thread?: string | null;
        composer?: string | null;
      }
    >(),
  };
}
export const DiscussionSession = createContext<ReturnType<typeof createDiscussionSession> | null>(null);
export function useDraft(key: string) {
  const session = useContext(DiscussionSession);
  const [value, setValue] = useState(() => session?.drafts.get(key) ?? '');
  const change = useCallback(
    (next: string) => {
      if (next) session?.drafts.set(key, next);
      else session?.drafts.delete(key);
      setValue(next);
    },
    [session, key],
  );
  return [value, change] as const;
}
