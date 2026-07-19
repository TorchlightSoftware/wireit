/**
 * @license
 * Copyright 2026 Torchlight Software
 * SPDX-License-Identifier: Apache-2.0
 */

import {suite} from 'uvu';
import * as assert from 'uvu/assert';
import {rigTest} from './util/rig-test.js';

/**
 * "sequence" is a Torchlight addition: like "dependencies", but the entries run
 * one at a time in the order given instead of in parallel. It takes the same
 * entry syntax as "dependencies" — a bare specifier, or an object with "script"
 * and an optional "cascade" — because a sequence edge is just a dependency that
 * additionally imposes ordering.
 */
const test = suite<object>();

test(
  'sequence items run one at a time, in the order given',
  rigTest(async ({rig}) => {
    const a = await rig.newCommand();
    const s1 = await rig.newCommand();
    const s2 = await rig.newCommand();
    await rig.write({
      'package.json': {
        scripts: {a: 'wireit', s1: 'wireit', s2: 'wireit'},
        wireit: {
          a: {command: a.command, sequence: ['s1', 's2']},
          s1: {command: s1.command},
          s2: {command: s2.command},
        },
      },
    });

    const wireit = rig.exec('npm run a');

    // The second item must not start until the first has finished.
    const inv1 = await s1.nextInvocation();
    assert.equal(s2.numInvocations, 0);
    inv1.exit(0);

    const inv2 = await s2.nextInvocation();
    assert.equal(s1.numInvocations, 1);
    inv2.exit(0);

    (await a.nextInvocation()).exit(0);
    assert.equal((await wireit.exit).code, 0);
    assert.equal(s1.numInvocations, 1);
    assert.equal(s2.numInvocations, 1);
  }),
);

test(
  'a sequence edge cascades its fingerprint by default',
  rigTest(async ({rig}) => {
    const a = await rig.newCommand();
    const b = await rig.newCommand();
    await rig.write({
      'package.json': {
        scripts: {a: 'wireit', b: 'wireit'},
        wireit: {
          a: {
            command: a.command,
            sequence: ['b'],
            files: ['inputs/a'],
            output: [],
          },
          b: {command: b.command, files: ['inputs/b'], output: []},
        },
      },
    });
    await rig.write('inputs/a', 'v1');
    await rig.write('inputs/b', 'v1');

    {
      const wireit = rig.exec('npm run a');
      (await b.nextInvocation()).exit(0);
      (await a.nextInvocation()).exit(0);
      assert.equal((await wireit.exit).code, 0);
    }
    assert.equal(a.numInvocations, 1);
    assert.equal(b.numInvocations, 1);

    // Changing the sequenced script's input re-runs it, and — because the edge
    // cascades by default, like a dependency — re-runs the script that
    // sequenced it too.
    await rig.write('inputs/b', 'v2');
    {
      const wireit = rig.exec('npm run a');
      (await b.nextInvocation()).exit(0);
      (await a.nextInvocation()).exit(0);
      assert.equal((await wireit.exit).code, 0);
    }
    assert.equal(b.numInvocations, 2);
    assert.equal(a.numInvocations, 2);
  }),
);

test(
  'a cascade:false sequence edge does not inherit the fingerprint',
  rigTest(async ({rig}) => {
    const a = await rig.newCommand();
    const b = await rig.newCommand();
    await rig.write({
      'package.json': {
        scripts: {a: 'wireit', b: 'wireit'},
        wireit: {
          a: {
            command: a.command,
            sequence: [{script: 'b', cascade: false}],
            files: ['inputs/a'],
            output: [],
          },
          b: {command: b.command, files: ['inputs/b'], output: []},
        },
      },
    });
    await rig.write('inputs/a', 'v1');
    await rig.write('inputs/b', 'v1');

    {
      const wireit = rig.exec('npm run a');
      (await b.nextInvocation()).exit(0);
      (await a.nextInvocation()).exit(0);
      assert.equal((await wireit.exit).code, 0);
    }
    assert.equal(a.numInvocations, 1);
    assert.equal(b.numInvocations, 1);

    // Now the sequenced script re-runs on its own input change, but the script
    // that sequenced it stays fresh — ordering without fingerprint coupling.
    // This is what keeps a long-running service from restarting every time one
    // of the builds it sequences produces new output.
    await rig.write('inputs/b', 'v2');
    {
      const wireit = rig.exec('npm run a');
      (await b.nextInvocation()).exit(0);
      assert.equal((await wireit.exit).code, 0);
    }
    assert.equal(b.numInvocations, 2);
    assert.equal(a.numInvocations, 1, 'the sequencing script stayed fresh');

    // Its own input still makes it stale, of course.
    await rig.write('inputs/a', 'v2');
    {
      const wireit = rig.exec('npm run a');
      (await a.nextInvocation()).exit(0);
      assert.equal((await wireit.exit).code, 0);
    }
    assert.equal(a.numInvocations, 2);
  }),
);

test(
  'a script reached by both a dependency and a sequence edge runs once',
  rigTest(async ({rig}) => {
    const a = await rig.newCommand();
    const shared = await rig.newCommand();
    await rig.write({
      'package.json': {
        scripts: {a: 'wireit', shared: 'wireit'},
        wireit: {
          a: {
            command: a.command,
            dependencies: ['shared'],
            sequence: ['shared'],
          },
          shared: {command: shared.command},
        },
      },
    });

    const wireit = rig.exec('npm run a');
    (await shared.nextInvocation()).exit(0);
    (await a.nextInvocation()).exit(0);
    assert.equal((await wireit.exit).code, 0);
    assert.equal(
      shared.numInvocations,
      1,
      'executions are deduped per script, not per edge',
    );
  }),
);

test.run();
