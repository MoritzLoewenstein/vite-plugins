# npm publishing

1. Bump the four package versions and merge the changes after CI passes.
2. In GitHub Actions, run **Publish Vite plugins to npm** on `main`. It builds the workspace, packs with pnpm to resolve workspace and catalog references, and publishes the three component plugins before the WordPress theme plugin.
3. Check the new versions and provenance on npm.

Each package on npm uses a GitHub Actions trusted publisher for `MoritzLoewenstein/vite-plugins`, workflow `npm-publish.yml`, environment `npm`, with **Allow npm publish** enabled. In GitHub, restrict the `npm` environment to `main`. The workflow uses OIDC and publishes with provenance; no npm token is required.
