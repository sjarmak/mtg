import { describe, expect, it } from 'vitest';
import { planForgeManaPayment } from '../src/observed/mana-payment';

type PaymentOption = Parameters<typeof planForgeManaPayment>[0]['options'][number];

type Color = 'W' | 'U' | 'B' | 'R' | 'G' | 'C';

function mana(
  id: string,
  resource: string,
  color: Color,
  produces: readonly Color[] = [color],
): PaymentOption {
  return { id, payment: { kind: 'mana', resource, color, produces } };
}

function unstated(id: string, resource: string, color: Color): PaymentOption {
  return { id, payment: { kind: 'mana', resource, color } };
}

const cancel: PaymentOption = {
  id: 'mana-payment-cancel',
  payment: { kind: 'cancel' },
};

describe('Forge mana payment planning', () => {
  it('pays generic mana with another permanent before consuming the only green-capable source', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['{1}', '{G}'],
        options: [
          mana('mana-source-43-0-U', 'forge-card-43', 'U'),
          mana('mana-source-43-1-G', 'forge-card-43', 'G'),
          mana('mana-source-46-0-B', 'forge-card-46', 'B'),
          mana('mana-source-46-0-R', 'forge-card-46', 'R'),
          cancel,
        ],
      }),
    ).toEqual({ move: 'mana-source-46-0-B', kind: 'payment' });
  });

  it('spends floating mana on a generic shard before a required colored source', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['1', 'G'],
        options: [
          mana('mana-pool-0', 'mana-pool-0', 'U'),
          mana('mana-source-75-0-G', 'forge-card-75', 'G'),
          cancel,
        ],
      }),
    ).toEqual({ move: 'mana-pool-0', kind: 'payment' });
  });

  it('decrements a multi-mana generic shard while preserving the required colored source', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['{2}', '{G}'],
        options: [
          mana('mana-source-1-0-G', 'forge-card-1', 'G'),
          mana('mana-source-2-0-U', 'forge-card-2', 'U'),
          mana('mana-source-3-0-R', 'forge-card-3', 'R'),
          cancel,
        ],
      }),
    ).toEqual({ move: 'mana-source-2-0-U', kind: 'payment' });
  });

  it('preserves a hybrid-capable source while another source pays generic mana', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['1', 'G/U'],
        options: [
          mana('mana-source-10-0-G', 'forge-card-10', 'G'),
          mana('mana-source-10-0-U', 'forge-card-10', 'U'),
          mana('mana-source-11-0-R', 'forge-card-11', 'R'),
          cancel,
        ],
      }),
    ).toEqual({ move: 'mana-source-11-0-R', kind: 'payment' });
  });

  it('uses colored mana for an admitted Phyrexian shard and life when it is the only payment', () => {
    const life: PaymentOption = {
      id: 'mana-payment-phyrexian-life',
      payment: { kind: 'phyrexian-life' },
    };
    expect(
      planForgeManaPayment({
        unpaid: ['W/P'],
        options: [mana('mana-source-12-0-W', 'forge-card-12', 'W'), life, cancel],
      }),
    ).toEqual({ move: 'mana-source-12-0-W', kind: 'payment' });
    expect(planForgeManaPayment({ unpaid: ['W/P'], options: [life, cancel] })).toEqual({
      move: 'mana-payment-phyrexian-life',
      kind: 'payment',
    });
  });

  it('returns the explicit cancellation when no offered payment can finish the cost', () => {
    expect(planForgeManaPayment({ unpaid: ['G'], options: [cancel] })).toEqual({
      move: 'mana-payment-cancel',
      kind: 'cancel',
    });
  });

  it('does not cancel while an unmodeled mana ability can still make the cost payable', () => {
    const activation: PaymentOption = {
      id: 'mana-activate-12-0',
      payment: { kind: 'activation' },
    };
    expect(planForgeManaPayment({ unpaid: ['G'], options: [activation, cancel] })).toBeNull();
  });

  it('does not cancel when Forge may offer another Phyrexian life payment next', () => {
    const life: PaymentOption = {
      id: 'mana-payment-phyrexian-life',
      payment: { kind: 'phyrexian-life' },
    };
    expect(planForgeManaPayment({ unpaid: ['W/P', 'W/P'], options: [life, cancel] })).toBeNull();
  });

  it('declines to interpret a generic shard beyond the safe integer range', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['999999999999999999999999999999'],
        options: [mana('mana-pool-0', 'mana-pool-0', 'U'), cancel],
      }),
    ).toBeNull();
  });

  it('declines to guess when Forge reports an unsupported shard shape', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['S'],
        options: [mana('mana-source-75-0-G', 'forge-card-75', 'G'), cancel],
      }),
    ).toBeNull();
  });
  it('counts every mana a multi-mana source adds, so Thragtusk is paid from Rofellos and three lands (#351)', () => {
    const options = [
      mana('mana-source-40-0-G', 'forge-card-40', 'G', ['G', 'G']),
      mana('mana-source-41-0-G', 'forge-card-41', 'G'),
      mana('mana-source-42-0-G', 'forge-card-42', 'G'),
      mana('mana-source-43-0-U', 'forge-card-43', 'U'),
      cancel,
    ];
    const plan = planForgeManaPayment({ unpaid: ['4', 'G'], options });
    expect(plan?.kind).toBe('payment');
    // Without Rofellos the lands leave {1} unpaid, so each land must keep it.
    expect(planForgeManaPayment({ unpaid: ['4', 'G'], options: options.slice(1) })).toEqual({
      move: 'mana-payment-cancel',
      kind: 'cancel',
    });
  });

  it('pays a {3} from Sol Ring and Ancient Tomb, and spends a single land on a {1} before Sol Ring', () => {
    const solRing = mana('mana-source-50-0-C', 'forge-card-50', 'C', ['C', 'C']);
    const tomb = mana('mana-source-51-0-C', 'forge-card-51', 'C', ['C', 'C']);
    expect(planForgeManaPayment({ unpaid: ['3'], options: [solRing, tomb, cancel] })?.kind).toBe('payment');
    expect(
      planForgeManaPayment({
        unpaid: ['1'],
        options: [solRing, mana('mana-source-52-0-G', 'forge-card-52', 'G'), cancel],
      }),
    ).toEqual({ move: 'mana-source-52-0-G', kind: 'payment' });
  });

  it('pays both colors of a fixed two-color source such as Orzhov Basilica', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['W', 'B'],
        options: [mana('mana-source-60-0-W', 'forge-card-60', 'W', ['W', 'B']), cancel],
      }),
    ).toEqual({ move: 'mana-source-60-0-W', kind: 'payment' });
  });

  it('hands the payment to the player rather than cancel while a source of unstated amount is offered', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['4', 'G'],
        options: [
          unstated('mana-source-40-0-G', 'forge-card-40', 'G'),
          mana('mana-source-41-0-G', 'forge-card-41', 'G'),
          cancel,
        ],
      }),
    ).toBeNull();
  });

  it('never chooses a source of unstated amount, but pays from stated sources that finish the cost', () => {
    expect(
      planForgeManaPayment({
        unpaid: ['G'],
        options: [
          unstated('mana-source-70-0-G', 'forge-card-70', 'G'),
          mana('mana-source-71-0-G', 'forge-card-71', 'G'),
          cancel,
        ],
      }),
    ).toEqual({ move: 'mana-source-71-0-G', kind: 'payment' });
  });
});
