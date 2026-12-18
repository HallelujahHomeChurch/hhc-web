import {createPublicRegistrationClient} from '@hallelujahhomechurch/operations-client';

export function publicClient() {
  return createPublicRegistrationClient({baseUrl: location.origin});
}

export type RegistrationPage = Awaited<ReturnType<ReturnType<typeof publicClient>['page']>>;
