// The extension never takes plan.ts's import of a plan (it fetches the plan's own file), but esbuild resolves that
// template import to every plan before it drops the dead branch: without this stub, app.js carried all of them
// (~510 KB). The stub throws if it is ever reached, so a wrong branch fails loudly instead of drawing nothing.
export const indoorStub = {
  name: 'indoor-stub',
  setup(b) {
    b.onLoad({ filter: /[\\/]indoor[\\/]data[\\/][A-Z]+\.json$/ }, () => ({
      contents: `throw new Error('IS Mendelu+: plány budov rozšíření čte ze svých souborů (indoor/*.json)')`,
      loader: 'js',
    }));
  },
};
