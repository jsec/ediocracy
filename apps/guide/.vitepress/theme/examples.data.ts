import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { EXAMPLE_FILENAMES } from '../../src/lib/examples.mjs';
import { buildWalkthrough } from '../../src/lib/walkthrough.mjs';

type Walkthrough = ReturnType<typeof buildWalkthrough>;

const EXAMPLES_DIRECTORY = resolve(import.meta.dirname, '../../public/examples');

export declare const data: Record<string, Walkthrough>;

export default {
  async load() {
    const walkthroughs: Record<string, Walkthrough> = {};

    for (const file of EXAMPLE_FILENAMES) {
      const source = await readFile(resolve(EXAMPLES_DIRECTORY, file), 'utf8');

      walkthroughs[file] = buildWalkthrough(source);
    }

    return walkthroughs;
  },
};
