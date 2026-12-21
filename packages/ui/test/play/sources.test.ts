import { describe, expect, it } from 'vitest';
import type { PrintedFormatRow } from '../../src/lab/printed-format';
import { LEGACY_CUBE_FORMAT } from '../../src/routes/legacy-cube/model';
import {
  CUBE_SOURCE_NAME,
  movedPlaySource,
  orderPrintedFormats,
  playSources,
  resolvePlaySource,
} from '../../src/routes/play/sources';
import { playSourceEngineLabel } from '../../src/routes/play/SourceChoice';
import type { StagedSources } from '../../src/routes/play/sources';

const READY = {
  browse: 'available',
  draft: 'available',
  sealed: 'available',
  play: { status: 'supported', reason: 'Admitted.' },
} as const;

function printed(id: string, name: string, over: Partial<PrintedFormatRow> = {}): PrintedFormatRow {
  return {
    id,
    name,
    availability: READY,
    formatUrl: `formats/${id}/${id}-limited-format-v1.json`,
    catalogs: [{ code: id.toUpperCase().replace(/-/gu, ''), url: `formats/${id}/${id}-catalog.json` }],
    ...over,
  } as PrintedFormatRow;
}

const staged: StagedSources = {
  kernel: [
    { stem: 'xmp', name: 'the flagship set', origin: 'custom' },
    { stem: 'm11', name: 'Magic 2011', origin: 'official' },
  ],
  printed: [
    printed('akh-hou', 'Amonkhet / Hour of Devastation', { releaseDate: '2017-04-28' }),
    printed('ktk', 'Khans of Tarkir', {
      releaseDate: '2014-09-26',
      constructedFormatUrl: 'formats/ktk/ktk-constructed-format-v1.json',
      constructedAdmissionUrl: 'formats/ktk/ktk-constructed-admission-v1.json',
    }),
    printed('scd', 'Starter Commander Decks 2022', {
      kind: 'constructed',
      variant: 'commander',
      availability: { ...READY, draft: 'unavailable', sealed: 'unavailable' },
    }),
  ],
  cube: true,
};

const withMomir: StagedSources = {
  ...staged,
  printed: [
    ...staged.printed,
    printed('momir-basic', 'Momir Basic', {
      kind: 'constructed',
      variant: 'momir',
      availability: { ...READY, draft: 'unavailable', sealed: 'unavailable' },
    }),
  ],
};

const stems = (sub: 'constructed' | 'draft' | 'sealed' | 'commander' | 'momir'): readonly string[] =>
  playSources(sub, staged).map((source) => source.stem);

describe('what a Play section can be played with', () => {
  it('offers bundled local Commander beside Forge Commander, only in Commander', () => {
    const withLocal = { ...staged, localCommander: true };
    const sources = playSources('commander', withLocal);
    expect(sources.map((source) => source.stem)).toEqual(['local-commander', 'printed:scd']);
    expect(resolvePlaySource({ source: 'printed:scd' }, sources, null)?.kind).toBe('printed');
    expect(playSources('constructed', withLocal)).toEqual(playSources('constructed', staged));

    const dccNamed = playSources('commander', { ...staged, localCommander: 'Dungeon Crawler Carl' });
    expect(dccNamed[0]).toEqual({
      kind: 'kernel',
      stem: 'local-commander',
      name: 'Dungeon Crawler Carl',
      origin: 'custom',
    });
  });

  it('plays generated sets and limited formats that carry constructed decks on Constructed', () => {
    expect(stems('constructed')).toEqual(['xmp', 'printed:ktk']);
    expect(playSources('constructed', staged).at(-1)).toEqual({
      kind: 'printed',
      stem: 'printed:ktk',
      name: 'Khans of Tarkir',
    });
  });

  it.each(['constructed', 'draft', 'sealed'] as const)(
    'never lists a kernel build of a real printing on %s, whatever printed rows are staged',
    (sub) => {
      expect(stems(sub)).not.toContain('m11');
      expect(playSources(sub, { ...staged, printed: [], cube: false }).map((source) => source.stem)).toEqual([
        'xmp',
      ]);
    },
  );

  it.each([
    { modes: ['draft'] as const, draft: true, sealed: false },
    { modes: ['sealed'] as const, draft: false, sealed: true },
    { modes: ['draft', 'sealed'] as const, draft: true, sealed: true },
    { modes: [] as const, draft: false, sealed: false },
  ])('offers an official kernel source only in its checked modes: $modes', ({ modes, draft, sealed }) => {
    const qualified: StagedSources = {
      ...staged,
      kernel: [
        staged.kernel[0]!,
        { stem: 'm11', name: 'Magic 2011', origin: 'official', nativeLimitedModes: [...modes] },
      ],
    };
    for (const [mode, available] of [
      ['draft', draft],
      ['sealed', sealed],
    ] as const) {
      const sources = playSources(mode, qualified);
      expect(sources.some((source) => source.kind === 'kernel' && source.stem === 'm11')).toBe(available);
      expect(sources[0]).toEqual({
        kind: 'kernel',
        stem: 'xmp',
        name: 'the flagship set',
        origin: 'custom',
      });
    }
    for (const mode of ['constructed', 'commander', 'momir'] as const) {
      expect(playSources(mode, qualified).some((source) => source.stem === 'm11')).toBe(false);
    }
    expect(playSources('draft', qualified).filter((source) => source.kind !== 'kernel')).toEqual(
      playSources('draft', staged).filter((source) => source.kind !== 'kernel'),
    );
  });

  it.each(['constructed', 'draft', 'sealed'] as const)('lists every generated set first on %s', (sub) => {
    const twoCustom = {
      ...staged,
      kernel: [
        ...staged.kernel,
        { stem: 'tideglass-reach', name: 'Tideglass Reach', origin: 'custom' as const },
      ],
    };
    expect(playSources(sub, twoCustom).slice(0, 2)).toEqual([
      { kind: 'kernel', stem: 'xmp', name: 'the flagship set', origin: 'custom' },
      { kind: 'kernel', stem: 'tideglass-reach', name: 'Tideglass Reach', origin: 'custom' },
    ]);
  });

  it('adds every printed format that deals packs, and the cube, to Draft', () => {
    expect(stems('draft')).toEqual(['xmp', 'printed:akh-hou', 'printed:ktk', LEGACY_CUBE_FORMAT]);
    expect(playSources('draft', staged).at(-1)?.name).toBe(CUBE_SOURCE_NAME);
  });

  it('opens the same printed formats on Sealed and never the cube, which deals no pool', () => {
    expect(stems('sealed')).toEqual(['xmp', 'printed:akh-hou', 'printed:ktk']);
  });

  it('plays the printed constructed formats alone on Commander', () => {
    expect(stems('commander')).toEqual(['printed:scd']);
    expect(playSources('commander', staged)[0]).toEqual({
      kind: 'printed',
      stem: 'printed:scd',
      name: 'Starter Commander Decks 2022',
    });
  });

  it('lists a Commander format that can be played ahead of one that can only be read', () => {
    const browseOnly = printed('commander-precons', 'Commander Preconstructed Decks', {
      kind: 'constructed',
      variant: 'commander',
      availability: {
        ...READY,
        draft: 'unavailable',
        sealed: 'unavailable',
        play: { status: 'unavailable', reason: 'Not admitted.' },
      },
    });
    const sources = playSources('commander', { ...staged, printed: [browseOnly, ...staged.printed] });
    expect(sources.map((source) => source.stem)).toEqual(['printed:scd', 'printed:commander-precons']);
    expect(sources[1]).toEqual({
      kind: 'printed',
      stem: 'printed:commander-precons',
      name: 'Commander Preconstructed Decks',
    });
    expect(resolvePlaySource({}, sources, null)?.stem).toBe('printed:scd');
    expect(resolvePlaySource({ source: 'printed:commander-precons' }, sources, null)?.stem).toBe(
      'printed:commander-precons',
    );
  });

  it('plays a Momir-variant constructed row on its own section, never on Constructed or Commander', () => {
    expect(playSources('momir', withMomir).map((source) => source.stem)).toEqual(['printed:momir-basic']);
    expect(playSources('commander', withMomir).map((source) => source.stem)).toEqual(['printed:scd']);
    expect(playSources('constructed', withMomir).map((source) => source.stem)).toEqual([
      'xmp',
      'printed:ktk',
    ]);
  });

  it('lists nothing on Momir when no Momir-variant row is staged, not the kernel sets', () => {
    expect(playSources('momir', staged)).toEqual([]);
  });

  it('offers one on-device Momir source ahead of Forge Momir and falls back from stale curated links', () => {
    const sources = playSources('momir', { ...withMomir, compiledMomir: 'Momir (1,719 creatures)' });
    expect(sources.map((source) => source.stem)).toEqual(['compiled-momir', 'printed:momir-basic']);
    expect(resolvePlaySource({ source: 'curated-momir' }, sources, null)?.stem).toBe('compiled-momir');
  });

  it('keeps a product the format cannot deal and states why it is unavailable', () => {
    const closed = {
      ...staged,
      printed: [
        printed('akh-hou', 'Amonkhet / Hour of Devastation', {
          availability: { ...READY, draft: 'unavailable' },
        }),
      ],
    };
    expect(playSources('draft', closed)).toContainEqual({
      kind: 'printed',
      stem: 'printed:akh-hou',
      name: 'Amonkhet / Hour of Devastation',
      unavailableReason: 'Draft is not available for this printed format.',
    });
    expect(playSources('sealed', closed).map((source) => source.stem)).toEqual(['xmp', 'printed:akh-hou']);
  });

  it('lists a format once however many sets it collates', () => {
    const both = playSources('draft', staged).filter((source) => source.stem.startsWith('printed:'));
    expect(both).toHaveLength(2);
  });
});

describe('the order the printed formats are listed in', () => {
  const rows = [
    printed('undated', 'Undated format', { releaseDate: undefined }),
    printed('old', 'Alpha', { releaseDate: '1993-08-05' }),
    printed('new', 'Zebra', { releaseDate: '2024-11-15' }),
    printed('tie-b', 'Beta', { releaseDate: '2024-11-15' }),
    printed('tie-a', 'Aardvark', { releaseDate: '2024-11-15' }),
    printed('mid', 'Middle', { releaseDate: '2010-07-16' }),
    printed('also-undated', 'Also undated', { releaseDate: undefined }),
  ];

  it('is newest release first, same date by name, undated last', () => {
    expect(orderPrintedFormats(rows).map((row) => row.id)).toEqual([
      'tie-a',
      'tie-b',
      'new',
      'mid',
      'old',
      'also-undated',
      'undated',
    ]);
  });

  it.each(['draft', 'sealed'] as const)('is the order %s lists them in, after the generated sets', (sub) => {
    expect(playSources(sub, { ...staged, printed: rows, cube: false }).map((source) => source.stem)).toEqual([
      'xmp',
      'printed:tie-a',
      'printed:tie-b',
      'printed:new',
      'printed:mid',
      'printed:old',
      'printed:also-undated',
      'printed:undated',
    ]);
  });

  it('orders Constructed and Commander the same way over the rows they keep', () => {
    const constructed = rows.map((row) =>
      printed(row.id, row.name, {
        ...(row.releaseDate === undefined ? {} : { releaseDate: row.releaseDate }),
        constructedFormatUrl: `formats/${row.id}/constructed.json`,
      }),
    );
    expect(
      playSources('constructed', { ...staged, printed: constructed }).map((source) => source.stem),
    ).toEqual([
      'xmp',
      'printed:tie-a',
      'printed:tie-b',
      'printed:new',
      'printed:mid',
      'printed:old',
      'printed:also-undated',
      'printed:undated',
    ]);
    const commander = rows.map((row) =>
      printed(row.id, row.name, {
        ...(row.releaseDate === undefined ? {} : { releaseDate: row.releaseDate }),
        kind: 'constructed',
      }),
    );
    expect(playSources('commander', { ...staged, printed: commander }).map((source) => source.stem)).toEqual([
      'printed:tie-a',
      'printed:tie-b',
      'printed:new',
      'printed:mid',
      'printed:old',
      'printed:also-undated',
      'printed:undated',
    ]);
  });

  it('leaves the staged rows as they were', () => {
    const before = rows.map((row) => row.id);
    orderPrintedFormats(rows);
    expect(rows.map((row) => row.id)).toEqual(before);
  });
});

describe('which of them a link lands on', () => {
  const sources = playSources('draft', staged);

  it('takes the stem the hash names', () => {
    expect(resolvePlaySource({ source: 'printed:ktk' }, sources, 'xmp')?.stem).toBe('printed:ktk');
  });

  it('reads the older cube spelling as the same answer', () => {
    expect(resolvePlaySource({ cube: LEGACY_CUBE_FORMAT }, sources, 'xmp')?.stem).toBe(LEGACY_CUBE_FORMAT);
  });

  it('reads a Cards link into one set of a format as that format', () => {
    expect(resolvePlaySource({ source: 'printed:akh-hou:HOU' }, sources, 'xmp')?.stem).toBe(
      'printed:akh-hou',
    );
  });

  it('falls to the launcher’s own set when the hash names something this section cannot play', () => {
    expect(resolvePlaySource({ source: 'printed:scd' }, sources, 'xmp')?.stem).toBe('xmp');
  });

  it('falls back from a link to a kernel build of a real printing, which no section lists', () => {
    expect(resolvePlaySource({ source: 'm11' }, sources, 'xmp')?.stem).toBe('xmp');
    expect(resolvePlaySource({ source: 'm11' }, sources, 'm11')?.stem).toBe('xmp');
  });

  it('falls to the head of the list when the launcher’s set is not listed either', () => {
    expect(resolvePlaySource({}, playSources('commander', staged), 'm11')?.stem).toBe('printed:scd');
  });

  it('keeps an unavailable deep link selected so the page can explain its refusal', () => {
    const unavailable = playSources('draft', {
      ...staged,
      printed: [
        printed('no-draft', 'Unavailable format', {
          availability: { ...READY, draft: 'unavailable' },
        }),
      ],
    });
    expect(resolvePlaySource({ source: 'printed:no-draft' }, unavailable, 'xmp')?.stem).toBe(
      'printed:no-draft',
    );
  });

  it('answers nothing at all for a section with nothing staged', () => {
    expect(resolvePlaySource({ source: 'xmp' }, [], 'xmp')).toBeNull();
  });
});

describe('where an old link to Momir Basic now belongs', () => {
  it('sends a Momir-variant source on Constructed or Commander to the Momir section', () => {
    expect(movedPlaySource('constructed', { source: 'printed:momir-basic' }, withMomir.printed)).toBe(
      'momir',
    );
    expect(movedPlaySource('commander', { source: 'printed:momir-basic' }, withMomir.printed)).toBe('momir');
  });

  it('reads a Cards-tab set address for a Momir-variant source the same way', () => {
    expect(movedPlaySource('constructed', { source: 'printed:momir-basic:M11' }, withMomir.printed)).toBe(
      'momir',
    );
  });

  it('leaves a source its section lists alone', () => {
    expect(movedPlaySource('commander', { source: 'printed:scd' }, withMomir.printed)).toBeNull();
    expect(movedPlaySource('constructed', { source: 'printed:ktk' }, withMomir.printed)).toBeNull();
    expect(movedPlaySource('momir', { source: 'printed:momir-basic' }, withMomir.printed)).toBeNull();
  });

  it('never moves a Draft or Sealed link', () => {
    expect(movedPlaySource('draft', { source: 'printed:momir-basic' }, withMomir.printed)).toBeNull();
  });

  it('answers nothing for a source naming no staged printed row', () => {
    expect(movedPlaySource('constructed', { source: 'printed:unknown' }, withMomir.printed)).toBeNull();
  });

  it('answers nothing when the hash names no source at all', () => {
    expect(movedPlaySource('constructed', {}, withMomir.printed)).toBeNull();
  });
});

describe('native Constructed sources', () => {
  it('marks a printed format native when its set row has a suffixed stem but the same code', () => {
    const rows: StagedSources = {
      ...staged,
      kernel: [
        { stem: 'rtr', name: 'Return to Ravnica', origin: 'official', code: 'RTR' },
        {
          stem: 'rtr-2',
          name: 'Return to Ravnica',
          origin: 'official',
          code: 'RTR',
          nativeConstructedInventoryUrl: 'sets/rtr-2/native-constructed-inventory.json',
        },
      ],
      printed: [
        printed('rtr', 'Return to Ravnica', {
          constructedFormatUrl: 'formats/rtr/rtr-constructed-format-v1.json',
        }),
      ],
    };
    const native = playSources('constructed', rows).filter(
      (source) => source.kind === 'printed' && source.nativeEngine === true,
    );
    expect(native.map((source) => source.stem)).toEqual(['printed:rtr']);
  });
});

describe('nativeOnly builds (no Forge sources)', () => {
  const nativeStaged: StagedSources = {
    kernel: [
      { stem: 'xmp', name: 'the flagship set', origin: 'custom' },
      {
        stem: 'm11',
        name: 'Magic 2011',
        origin: 'official',
        code: 'M11',
        nativeLimitedModes: ['draft', 'sealed'],
        nativeConstructedInventoryUrl: 'sets/m11/native-constructed-inventory.json',
      },
      {
        stem: 'rtr',
        name: 'Return to Ravnica',
        origin: 'official',
        code: 'RTR',
        nativeLimitedModes: ['draft', 'sealed'],
      },
      {
        stem: 'akh-hou',
        name: 'Amonkhet / Hour of Devastation',
        origin: 'official',
        code: 'AKH-HOU',
      },
    ],
    printed: [
      printed('m11', 'Magic 2011', {
        releaseDate: '2010-07-16',
        constructedFormatUrl: 'formats/m11/m11-constructed-format-v1.json',
      }),
      printed('ktk', 'Khans of Tarkir', {
        releaseDate: '2014-09-26',
        constructedFormatUrl: 'formats/ktk/ktk-constructed-format-v1.json',
      }),
      printed('akh-hou', 'Amonkhet / Hour of Devastation', { releaseDate: '2017-04-28' }),
      printed('scd', 'Starter Commander Decks 2022', {
        kind: 'constructed',
        variant: 'commander',
        availability: { ...READY, draft: 'unavailable', sealed: 'unavailable' },
      }),
      printed('momir-basic', 'Momir Basic', {
        kind: 'constructed',
        variant: 'momir',
        availability: { ...READY, draft: 'unavailable', sealed: 'unavailable' },
      }),
    ],
    cube: true,
    compiledMomir: 'Momir (1,719 creatures)',
    nativeOnly: true,
  };

  it('offers only kernel sets with matching nativeLimitedModes on Draft and Sealed, omitting printed and cube', () => {
    expect(playSources('draft', nativeStaged).map((source) => source.stem)).toEqual(['xmp', 'm11', 'rtr']);
    expect(playSources('sealed', nativeStaged).map((source) => source.stem)).toEqual(['xmp', 'm11', 'rtr']);
  });

  it('offers only kernel custom sets and native-engine printed sets on Constructed', () => {
    expect(playSources('constructed', nativeStaged).map((source) => source.stem)).toEqual([
      'xmp',
      'printed:m11',
    ]);
  });

  it('offers only compiled Momir on Momir and only local Commander when present on Commander', () => {
    expect(playSources('momir', nativeStaged).map((source) => source.stem)).toEqual(['compiled-momir']);
    expect(playSources('commander', nativeStaged)).toEqual([]);
    expect(
      playSources('commander', { ...nativeStaged, localCommander: true }).map((source) => source.stem),
    ).toEqual(['local-commander']);
  });

  it('never labels any source as Forge when nativeOnly is enabled', () => {
    for (const sub of ['constructed', 'draft', 'sealed', 'commander', 'momir'] as const) {
      const list = playSources(sub, { ...nativeStaged, localCommander: true });
      for (const source of list) {
        expect(playSourceEngineLabel(source)).toBe('DSL');
      }
    }
  });

  it('offers official sets carrying both nativeLimitedModes and nativeConstructedInventoryUrl across Draft, Sealed, and Constructed natively', () => {
    const combined: StagedSources = {
      kernel: [
        { stem: 'xmp', name: 'the flagship set', origin: 'custom' },
        {
          stem: 'm12',
          name: 'Magic 2012',
          origin: 'official',
          code: 'M12',
          nativeLimitedModes: ['draft', 'sealed'],
          nativeConstructedInventoryUrl: 'sets/m12/native-constructed-inventory.json',
        },
        {
          stem: 'som',
          name: 'Scars of Mirrodin',
          origin: 'official',
          code: 'SOM',
          nativeLimitedModes: ['draft', 'sealed'],
          nativeConstructedInventoryUrl: 'sets/som/native-constructed-inventory.json',
        },
        {
          stem: 'zen',
          name: 'Zendikar',
          origin: 'official',
          code: 'ZEN',
          nativeLimitedModes: ['draft', 'sealed'],
          nativeConstructedInventoryUrl: 'sets/zen/native-constructed-inventory.json',
        },
      ],
      printed: [
        printed('m12', 'Magic 2012', {
          releaseDate: '2011-07-15',
          constructedFormatUrl: 'formats/m12/m12-constructed-format-v1.json',
        }),
        printed('som', 'Scars of Mirrodin', {
          releaseDate: '2010-10-01',
          constructedFormatUrl: 'formats/som/som-constructed-format-v1.json',
        }),
        printed('zen', 'Zendikar', {
          releaseDate: '2009-10-02',
          constructedFormatUrl: 'formats/zen/zen-constructed-format-v1.json',
        }),
      ],
      cube: false,
      nativeOnly: true,
    };

    expect(playSources('draft', combined).map((source) => source.stem)).toEqual(['xmp', 'm12', 'som', 'zen']);
    expect(playSources('sealed', combined).map((source) => source.stem)).toEqual([
      'xmp',
      'm12',
      'som',
      'zen',
    ]);
    expect(playSources('constructed', combined).map((source) => source.stem)).toEqual([
      'xmp',
      'printed:m12',
      'printed:som',
      'printed:zen',
    ]);
    for (const sub of ['draft', 'sealed', 'constructed'] as const) {
      for (const source of playSources(sub, combined)) {
        expect(playSourceEngineLabel(source)).toBe('DSL');
      }
    }
  });

  it('offers staged commanderTableUrl sources under Commander in both standard and nativeOnly modes without leaking into other formats', () => {
    const withTables: StagedSources = {
      ...staged,
      kernel: [
        ...staged.kernel.map((row) =>
          row.stem === 'xmp' ? { ...row, commanderTableUrl: 'sets/xmp/commander-table.json' } : row,
        ),
        {
          stem: 'scd',
          name: 'Starter Commander Decks 2022',
          origin: 'official',
          code: 'SCD',
          artUrl: 'sets/scd/art.json',
          commanderTableUrl: 'sets/scd/commander-table.json',
        },
        {
          stem: 'commander-precons',
          name: 'Commander Preconstructed Decks',
          origin: 'official',
          code: 'COMMANDER-PRECONS',
          artUrl: 'sets/commander-precons/art.json',
          commanderTableUrl: 'sets/commander-precons/commander-table.json',
        },
      ],
      localCommander: true,
    };
    const standardCmd = playSources('commander', withTables);
    expect(standardCmd.map((s) => s.stem)).toEqual([
      'local-commander',
      'commander:xmp',
      'commander:scd',
      'commander:commander-precons',
      'printed:scd',
    ]);
    const nativeCmd = playSources('commander', { ...withTables, nativeOnly: true });
    expect(nativeCmd.map((s) => s.stem)).toEqual([
      'local-commander',
      'commander:xmp',
      'commander:scd',
      'commander:commander-precons',
    ]);
    for (const s of nativeCmd) expect(playSourceEngineLabel(s)).toBe('DSL');
    expect(playSources('constructed', withTables).map((s) => s.stem)).not.toContain('scd');
    expect(playSources('draft', withTables).map((s) => s.stem)).not.toContain('scd');
    expect(playSources('constructed', withTables).map((s) => s.stem)).not.toContain('commander-precons');
    expect(playSources('draft', withTables).map((s) => s.stem)).not.toContain('commander-precons');
  });
});
