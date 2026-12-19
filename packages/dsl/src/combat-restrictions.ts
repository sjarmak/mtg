import { z } from 'zod';

/** The Aura's controller and their planeswalkers, not Battles they protect. */
export const CantAttackAuraControllerOrPlaneswalkersSchema = z.strictObject({
  kind: z.literal('cantAttackAuraControllerOrPlaneswalkers'),
});

/** CR 509.1b: compare the prospective blocker's power with this ability's live source. */
export const CantBeBlockedByLowerPowerThanSourceSchema = z.strictObject({
  kind: z.literal('cantBeBlockedByLowerPowerThanSource'),
});

/** CR 509.1b: attacker can't be blocked by more than one creature. */
export const CantBeBlockedByMoreThanOneSchema = z.strictObject({
  kind: z.literal('cantBeBlockedByMoreThanOne'),
});
