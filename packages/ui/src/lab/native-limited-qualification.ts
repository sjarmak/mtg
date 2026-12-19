import { z } from 'zod';

export const NATIVE_LIMITED_MODES = ['draft', 'sealed'] as const;
export type NativeLimitedMode = (typeof NATIVE_LIMITED_MODES)[number];
export const NATIVE_LIMITED_QUALIFICATION_FILENAME = 'native-limited-qualification.json';

const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);

const JourneySchema = z.strictObject({
  seed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  poolSha256: Sha256Schema,
  deckSha256: z.tuple([Sha256Schema, Sha256Schema]),
  evidence: z.strictObject({ path: z.string(), sha256: Sha256Schema }),
});

const ModeSchema = z.strictObject({ journeys: z.array(JourneySchema).min(2) });

const QualificationSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    documentSha256: Sha256Schema,
    collationSha256: Sha256Schema,
    capabilitySha256: Sha256Schema,
    modes: z.strictObject({ draft: ModeSchema.optional(), sealed: ModeSchema.optional() }),
  })
  .superRefine((receipt, ctx) => {
    for (const mode of NATIVE_LIMITED_MODES) {
      const journeys = receipt.modes[mode]?.journeys;
      if (journeys === undefined) continue;
      for (const field of ['seed', 'poolSha256'] as const) {
        if (new Set(journeys.map((journey) => journey[field])).size !== journeys.length) {
          ctx.addIssue({ code: 'custom', path: ['modes', mode], message: `${field} must be distinct` });
        }
      }
      journeys.forEach((journey, index) => {
        if (journey.deckSha256[0] === journey.deckSha256[1]) {
          ctx.addIssue({
            code: 'custom',
            path: ['modes', mode, 'journeys', index, 'deckSha256'],
            message: 'the two decks must differ',
          });
        }
        const path = `native-limited-evidence/${mode}/${String(journey.seed)}/match.json`;
        if (journey.evidence.path !== path) {
          ctx.addIssue({
            code: 'custom',
            path: ['modes', mode, 'journeys', index, 'evidence', 'path'],
            message: `expected ${path}`,
          });
        }
      });
    }
  });

export type NativeLimitedQualification = z.infer<typeof QualificationSchema>;
export type NativeLimitedJourney = z.infer<typeof JourneySchema>;

export type NativeLimitedQualificationResult =
  | { readonly ok: true; readonly receipt: NativeLimitedQualification }
  | { readonly ok: false; readonly message: string };

export function readNativeLimitedQualification(
  value: unknown,
  source: string,
): NativeLimitedQualificationResult {
  const parsed = QualificationSchema.safeParse(value);
  if (parsed.success) return { ok: true, receipt: parsed.data };
  const issue = parsed.error.issues[0];
  const where = issue === undefined || issue.path.length === 0 ? '' : ` at ${issue.path.join('.')}`;
  return {
    ok: false,
    message: `${source} is not a native Limited qualification receipt${where}: ${issue?.message ?? 'invalid receipt'}`,
  };
}
