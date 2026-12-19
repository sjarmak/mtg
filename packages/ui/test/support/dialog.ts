import { afterAll, beforeAll } from 'vitest';

interface DialogNode {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

const prototype = (globalThis as unknown as { HTMLDialogElement: { prototype: object } }).HTMLDialogElement
  .prototype;
const methods = ['showModal', 'close'] as const;
const originals = methods.map((name) => Object.getOwnPropertyDescriptor(prototype, name));

beforeAll(() => {
  Object.defineProperty(prototype, 'showModal', {
    configurable: true,
    value(this: DialogNode): void {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(prototype, 'close', {
    configurable: true,
    value(this: DialogNode): void {
      this.removeAttribute('open');
    },
  });
});

afterAll(() => {
  methods.forEach((name, index) => {
    const original = originals[index];
    if (original === undefined) Reflect.deleteProperty(prototype, name);
    else Object.defineProperty(prototype, name, original);
  });
});
