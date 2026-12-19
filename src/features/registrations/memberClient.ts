import {createOperationsClient} from '@hallelujahhomechurch/operations-client';
import type {Auth} from './annual';

export const sameOrigin: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    mode: 'same-origin',
    referrerPolicy: 'strict-origin',
    redirect: 'error',
    cache: 'no-store',
  });

export function memberClient(auth: Auth) {
  return createOperationsClient({baseUrl: location.origin, ...auth, fetcher: sameOrigin});
}
