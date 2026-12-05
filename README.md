# Vite plugins

Four independently versioned npm packages in one pnpm workspace:

- [`@moritzloewenstein/vite-plugin-rsync`](packages/vite-plugin-rsync)
- [`@moritzloewenstein/vite-plugin-zip`](packages/vite-plugin-zip)
- [`@moritzloewenstein/vite-wp-theme`](packages/vite-wp-theme)
- [`@moritzloewenstein/vite-plugin-sass-glob-import`](packages/vite-plugin-sass-glob-import)

Use the Node version in `package.json`'s `engines.node` and pnpm version in `devEngines.packageManager`:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm check
```

`pnpm build` builds the plugins in dependency order. The WordPress theme plugin uses the other three directly from the workspace, while packed packages retain ordinary semver dependencies. Shared development ranges are in the pnpm catalog; public peer dependency ranges remain in each package.

CI does not publish automatically. The [npm trusted-publishing workflow](docs/npm-publishing.md) validates the four metadata-only patches without publishing by default; actual publication requires a manual run on `main`, the `npm` environment, and each package's monorepo trusted-publisher configuration. These patches preserve the published distributions rather than rebuilding the upgraded workspace. For future workspace releases, use pnpm to pack so workspace and catalog references become npm-compatible semver ranges.
