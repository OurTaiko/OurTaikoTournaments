/** Stored state of an event whose format is not decided yet: it carries the organizers, nothing to play. */
export type RegistrationOnly = { format: 'registration'; revision: number; updatedAt: string; matches: [] };

export function makeRegistrationOnly(): RegistrationOnly {
  return { format: 'registration', revision: 0, updatedAt: new Date().toISOString(), matches: [] };
}
