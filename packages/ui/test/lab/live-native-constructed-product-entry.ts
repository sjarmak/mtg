interface ProductFixture {
  readonly documents: Readonly<Record<string, unknown>>;
}

const fixture = (globalThis as { readonly nativeConstructedFixture?: ProductFixture })
  .nativeConstructedFixture;
if (fixture === undefined) throw new Error('Native Constructed product fixture is missing');

Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  value: async (url: string) => {
    const body = fixture.documents[url];
    return {
      ok: body !== undefined,
      status: body === undefined ? 404 : 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    };
  },
});

void import('../../src/main');
