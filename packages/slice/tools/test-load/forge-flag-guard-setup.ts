import { FORGE_FLAGS } from './forge-split';

const forbidden = new Set<string>(FORGE_FLAGS);

process.env = new Proxy(process.env, {
  get(target, name) {
    if (typeof name === 'string' && forbidden.has(name)) {
      throw new Error(
        `${name} was read in the gate's non-Forge group: this test needs the Forge bridge, so forgeNeedingTests missed it`,
      );
    }
    return target[name as string];
  },
  set(target, name, value) {
    target[name as string] = value as string;
    return true;
  },
  deleteProperty(target, name) {
    return delete target[name as string];
  },
  has: (target, name) => name in target,
  ownKeys: (target) => Reflect.ownKeys(target),
  getOwnPropertyDescriptor: (target, name) => Reflect.getOwnPropertyDescriptor(target, name),
});
