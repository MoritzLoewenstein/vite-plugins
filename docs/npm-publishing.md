# npm trusted publishing

The `npm-publish.yml` workflow starts in **validation-only mode**. It prepares the four previously authorized metadata patches, but neither a pull request nor a default manual run publishes anything. npm publishing permissions remain unverified until a real OIDC publication succeeds; a successful dry run is not an authentication check.

## Configure these settings on every npm package

Sign in on npmjs.com as a maintainer with publishing access to all four existing packages. In each package's **Settings → Trusted publishing**, add a GitHub Actions publisher with these exact, case-sensitive values:

| Setting | Value |
| --- | --- |
| Organization or user | `MoritzLoewenstein` |
| Repository | `vite-plugins` |
| Workflow filename | `npm-publish.yml` (not a path) |
| Environment name | `npm` |
| Allow `npm publish` | **Enabled**; stage-only permission is insufficient |
| Allow `npm dist-tag` | Not needed; this workflow has no separate dist-tag operations |

Apply this to each package under `@moritzloewenstein/`:

| Package | Integrity-pinned baseline | Authorized patch |
| --- | --- | --- |
| `vite-plugin-rsync` | 3.1.0 | 3.1.1 |
| `vite-plugin-zip` | 3.0.1 | 3.0.2 |
| `vite-plugin-sass-glob-import` | 8.0.1 | 8.0.2 |
| `vite-wp-theme` | 3.2.5 | 3.2.6 |

Do not point a publisher at an archived repository. An existing publisher's repository/workflow identity cannot be edited; add a new publisher for this monorepo. Configure it after this workflow reaches `main` and validation succeeds. npm requires the first successful publication within two days of creating a new publisher; an expired connection must be recreated. No npm token, `NPM_TOKEN`, or `NODE_AUTH_TOKEN` secret is required or requested.

In GitHub, create the **`npm` environment**, restrict deployment branches to `main`, and enable a required reviewer before the first publish run. The publishing job uses that environment and a GitHub-hosted `ubuntu-26.04` runner with `contents: read` and `id-token: write`. Validation has only `contents: read`, no environment approval, and no OIDC permission. Do not weaken existing branch or environment protections to make a publication pass.

## Validate before publishing

1. Review and merge the workflow PR after its checks pass. The PR's `validate` job uses the Node 26 development pin in root `package.json`, runs the workspace build/checks, and prepares/dry-runs all four archives without publishing. Existing library CI remains separate and unchanged.
2. In Actions, select **npm metadata patches → Run workflow**, choose `main`, and leave **publish unchecked**. Review the logs and download `npm-metadata-patches` (four `.tgz` files and `validation.json`). This path works without configuring npm publishers or the GitHub `npm` environment.
3. Confirm the npm publisher settings above. Only then manually run the same workflow on `main` with **publish checked**, and approve the `npm` environment. This explicitly selects the earlier-authorized four patches; no push, merge, release tag, or PR can select publishing automatically.

To prepare and inspect locally without credentials, use the development Node pin and npm 12.2.3, as the workflow does:

```sh
node scripts/npm-metadata-release.mjs prepare .amp/in/orb-backup/npm-metadata
node scripts/npm-metadata-release.mjs verify .amp/in/orb-backup/npm-metadata
```

The script's `publish` command rejects local runs, non-`main` refs, non-manual events, and missing GitHub OIDC. These checks supplement the workflow's publish condition; they do not prove npm authorization. npm 12.2.3 supports trusted publishing (minimum npm 11.5.1).

## Metadata-only means preserving the published bytes

This is a deliberately narrow, one-time metadata migration, not the general release mechanism for future functional changes. It downloads the exact baseline tarballs from the public npm registry, verifies their pinned SHA-512 integrity, and changes **only `version` and `repository`** in their packed manifests. The repository is `git+https://github.com/MoritzLoewenstein/vite-plugins.git`, with `directory: packages/<package-name>`.

Every other manifest field and every non-manifest file must remain identical: runtime, declarations, source maps, license/readme files, dependencies, Vite peers, exports, and engine compatibility. There are no `workspace:` or `catalog:` references in these registry-based artifacts. WordPress keeps its published semver dependencies, which accept the three new patches. The upgraded workspace's catalogs, dependency majors, package versions, and source code are untouched by this operation.

In particular, `vite-wp-theme@3.2.5` has different default archive exclusions from current `main`. Rebuilding current source would silently include those behavior changes. The workflow builds/tests the current workspace as a health check, **but does not use that build for these release artifacts**. All four registry distributions, especially the WordPress runtime, are preserved byte for byte. The attestation describes this auditable repackaging workflow and its integrity-pinned inputs; it must not be described as a fresh compilation of the upgraded source.

## Provenance, registry checks, and interrupted runs

The archived standalone workflows installed a current npm and ran `npm publish --tag latest --provenance` with `id-token: write`. This workflow retains that provenance intent, explicitly using `--provenance --access public --tag latest` with OIDC and no token secret. npm creates Sigstore/SLSA provenance and registry publish attestations; a separate GitHub artifact-attestation action is not needed to reproduce the old behavior.

All four artifacts and registry versions are preflighted before the first write. The three component packages publish before WordPress. After **each** publication, the script checks the exact registry version, repository URL/directory, public manifest contract, tarball SHA-512, and both attestation payload digests. Provenance must identify this monorepo, `main`, and `.github/workflows/npm-publish.yml`. It then installs from the registry with lifecycle scripts disabled and runs `npm audit signatures` to verify registry signatures and attestations cryptographically before moving on. `npm-publication-results` records partial progress, including whether signature verification passed.

Authentication, provenance, integrity, or registry failures stop the run. Unlike the old workflows, failures are never converted into a successful "already published" message. There is no automatic publish retry. If a publish command fails ambiguously, inspect the registry first, then rerun validation. An already-present target is accepted only if its bytes, metadata, and monorepo provenance match; mismatches or an unexpected newer `latest` version require review. No automatic rollback, unpublish, or dist-tag change is attempted.

Only report a release as published after the registry checks succeed. Successful validation alone does not publish, verify npm permissions, or produce new registry attestations. After all four patches are verified, plan later functional releases separately with appropriate versions rather than expanding this fixed metadata-patch plan.

References: [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/), [npm provenance and attestations](https://docs.npmjs.com/generating-provenance-statements/).
