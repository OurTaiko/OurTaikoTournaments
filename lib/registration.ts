import { z } from 'zod';
import { RuleError } from './rules';

/** Sign-up for an event. Independent of its format: approving someone does not touch the roster. */
export type RegistrationSettings = {
  open: boolean;
  /** ISO time after which players can no longer submit, change or withdraw. */
  closesAt: string | null;
  /** Empty when the event has no groups to choose from. */
  groups: string[];
  notice: string;
  /** Shared privately with players and required for a new entry; empty when anyone may sign up. Organizers only. */
  code: string;
};
export type RegistrationStatus = 'pending' | 'approved' | 'rejected';
/** Read from Sakura Taiko Viewer by the server ("A · 完整原始 V2"); players cannot enter one. */
export type SakuraRating = {
  /** Four decimals as received; two are shown and used for comparison. */
  value: number;
  model: string;
  /** `manual`: the player typed the scores into Viewer. Shown as a label only. */
  source: 'sync' | 'manual';
  sampleCount: number;
  scoresUpdatedAt: string | null;
  fetchedAt: string;
};
export type Registration = {
  name: string;
  group: string | null;
  rating: SakuraRating | null;
  /** For organizers only. */
  note: string;
  /** SSO nickname when last submitted. */
  accountName: string;
  status: RegistrationStatus;
  /** Shown to the player. */
  reviewNote: string;
};
/** What a player sees of their own entry, and what organizers see of each entry. */
export type OwnRegistration = Registration & { version: string; updatedAt: string };
export type ReviewedRegistration = OwnRegistration & { userId: string; createdAt: string };
export type RegistrationView = Omit<RegistrationSettings, 'code'> & {
  codeRequired: boolean;
  /** Finished events never accept entries, whatever the settings say. */
  ended: boolean;
  accepting: boolean;
  /** Whether this server can ask Viewer for ratings at all. */
  ratingAvailable: boolean;
  mine: OwnRegistration | null;
};
export type RegistrationAdminView = {
  settings: RegistrationSettings;
  settingsVersion: string | null;
  registrations: ReviewedRegistration[];
};

export const closedSettings: RegistrationSettings = { open: false, closesAt: null, groups: [], notice: '', code: '' };

const text = (max: number) => z.string().trim().max(max);
const version = z.string().min(1).max(64);

export const registrationAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('submit'), version: version.nullable(), name: text(60).min(1),
    group: text(20).min(1).nullable(), note: text(200), code: text(40).optional() }).strict(),
  z.object({ type: z.literal('rating'), version }).strict(),
  z.object({ type: z.literal('withdraw'), version }).strict(),
]);
export const registrationAdminAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('settings'), version: version.nullable(), open: z.boolean(),
    closesAt: z.string().datetime().nullable(),
    groups: z.array(text(20).min(1)).max(12).refine(groups => new Set(groups).size === groups.length),
    notice: text(500), code: text(40).refine(code => !code || code.length >= 4) }).strict(),
  z.object({ type: z.literal('review'), userId: z.string().min(1).max(64), version,
    status: z.enum(['pending', 'approved', 'rejected']), reviewNote: text(200) }).strict(),
]);
type Submission = Extract<z.infer<typeof registrationAction>, { type: 'submit' }>;
type Review = Extract<z.infer<typeof registrationAdminAction>, { type: 'review' }>;

export function acceptsRegistrations(settings: RegistrationSettings, now: number) {
  return settings.open && (!settings.closesAt || now < Date.parse(settings.closesAt));
}

/** Typed from a chat message, often on a phone: letter case and full-width characters do not matter. */
const plainCode = (code: string) => code.normalize('NFKC').trim().toUpperCase();
export function codeMatches(settings: RegistrationSettings, code = '') {
  return !settings.code || plainCode(code) === plainCode(settings.code);
}

/** Any change by the player needs a new review: what was approved is no longer what is entered. */
export function submitRegistration(settings: RegistrationSettings, input: Submission, accountName: string, current: Registration | null): Registration {
  if (settings.groups.length ? !input.group || !settings.groups.includes(input.group) : input.group !== null)
    throw new RuleError('请选择本赛事的参赛组别。');
  return { name: input.name, group: input.group, note: input.note, accountName,
    rating: current?.rating ?? null,
    status: 'pending', reviewNote: '' };
}

export function withRating(current: Registration, rating: SakuraRating): Registration {
  return { ...current, rating, status: 'pending', reviewNote: '' };
}

export function reviewRegistration(current: Registration, input: Review): Registration {
  return { ...current, status: input.status, reviewNote: input.reviewNote };
}
