import { configDefaults, defineConfig } from 'vitest/config';

// Agent worktrees live under .claude/worktrees inside this checkout; their copies of the tests are not ours.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, '.claude/**'] } });
