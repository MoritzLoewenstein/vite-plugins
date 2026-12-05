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

CI does not publish. Before moving releases here, update each package's npm trusted publisher to point to this repository and its eventual publish workflow. Use pnpm to pack or publish so workspace and catalog references are converted to npm-compatible semver ranges.
