import { statSync } from 'node:fs';
import { relative } from 'node:path';
import { mergeConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import { partsBySize } from './sharding.ts';
import viteConfig from './vite.config.ts';

/**
 * `--shard=n/3` of the client-tests jobs takes parts of about the same size. Vitest itself divides by a hash of the
 * path; its slowest part took 1.9 times as long as its fastest.
 */
class BySize extends BaseSequencer {
  override shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { config } = this.ctx;
    if (!config.shard) return Promise.resolve(files);
    const sized = files.map((spec) => ({ spec, path: relative(config.root, spec.moduleId), size: statSync(spec.moduleId).size }));
    return Promise.resolve(partsBySize(sized, config.shard.count)[config.shard.index - 1].map(({ spec }) => spec));
  }
}

// A file of its own beside vite.config.ts, which holds all other settings, so the build of the client loads no Vitest.
export default mergeConfig(viteConfig, defineConfig({ test: { sequence: { sequencer: BySize } } }));
