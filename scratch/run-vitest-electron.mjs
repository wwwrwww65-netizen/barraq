import { startVitest } from 'vitest/node';
const ctx = await startVitest('test', ['tests/unit/sync-outbox.test.js', 'tests/unit/firebase-sync-seed.test.js'], { run: true, watch: false, reporters: ['verbose'] });
const failed = ctx.state.getFiles().some(file => file.result?.state === 'fail');
await ctx.close();
if (failed) process.exitCode = 1;
