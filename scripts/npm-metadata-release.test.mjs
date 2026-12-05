import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";

const script = resolve(import.meta.dirname, "npm-metadata-release.mjs");
const scratch = resolve(".amp/in/orb-backup");
const run = (command, directory, env = process.env) =>
	spawnSync(process.execPath, [script, command, directory], {
		env,
		encoding: "utf8",
		maxBuffer: 10 * 1024 * 1024,
	});

test("metadata patches preserve registry contents and reject runtime or dependency changes", async () => {
	await mkdir(scratch, { recursive: true });
	const directory = await mkdtemp(join(scratch, "metadata-test-"));
	try {
		const result = run("prepare", directory);
		assert.equal(result.status, 0, result.stderr);
		for (const [name, from, to] of [
			["vite-plugin-rsync", "3.1.0", "3.1.1"],
			["vite-plugin-zip", "3.0.1", "3.0.2"],
			["vite-plugin-sass-glob-import", "8.0.1", "8.0.2"],
			["vite-wp-theme", "3.2.5", "3.2.6"],
		]) {
			const archive = join(directory, `moritzloewenstein-${name}-${to}.tgz`);
			const manifest = JSON.parse(
				execFileSync("tar", ["-xOf", archive, "package/package.json"]),
			);
			const published = await (
				await fetch(
					`https://registry.npmjs.org/@moritzloewenstein%2f${name}/${from}`,
				)
			).json();
			assert.equal(manifest.version, to);
			assert.deepEqual(manifest.repository, {
				type: "git",
				url: "git+https://github.com/MoritzLoewenstein/vite-plugins.git",
				directory: `packages/${name}`,
			});
			for (const field of [
				"dependencies",
				"peerDependencies",
				"engines",
				"exports",
				"main",
				"types",
			]) {
				assert.deepEqual(manifest[field], published[field]);
			}
			const original = join(directory, `${name}-original.tgz`);
			await writeFile(
				original,
				Buffer.from(await (await fetch(published.dist.tarball)).arrayBuffer()),
			);
			const entries = execFileSync("tar", ["-tzf", original], {
				encoding: "utf8",
			})
				.trim()
				.split("\n")
				.sort();
			assert.deepEqual(
				execFileSync("tar", ["-tzf", archive], { encoding: "utf8" })
					.trim()
					.split("\n")
					.sort(),
				entries,
			);
			for (const entry of entries.filter(
				(entry) => entry !== "package/package.json",
			)) {
				assert.deepEqual(
					execFileSync("tar", ["-xOf", archive, entry]),
					execFileSync("tar", ["-xOf", original, entry]),
					`${name}: ${entry}`,
				);
			}
		}

		for (const [name, version, file, transform, error] of [
			[
				"vite-wp-theme",
				"3.2.6",
				"dist/index.mjs",
				(code) => `${code}\nthrow new Error('unrelated runtime change');\n`,
				/non-manifest bytes|must remain byte-identical/,
			],
			[
				"vite-plugin-sass-glob-import",
				"8.0.2",
				"package.json",
				(json) => {
					const manifest = JSON.parse(json);
					manifest.dependencies.glob = "^15.0.0";
					return JSON.stringify(manifest);
				},
				/Only version and repository may change/,
			],
		]) {
			const archive = join(
				directory,
				`moritzloewenstein-${name}-${version}.tgz`,
			);
			const original = await readFile(archive);
			const changed = await mkdtemp(join(directory, "changed-"));
			execFileSync("tar", ["-xzf", archive, "-C", changed]);
			const path = join(changed, "package", file);
			await writeFile(path, transform(await readFile(path, "utf8")));
			execFileSync("tar", ["-czf", archive, "-C", changed, "package"]);
			const rejected = run("verify", directory);
			assert.notEqual(rejected.status, 0);
			assert.match(rejected.stderr, error);
			await writeFile(archive, original);
		}
		assert.equal(run("verify", directory).status, 0);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("publishing rejects local, wrong-branch, automatic, and non-OIDC runs before any writes", () => {
	const destination = join(scratch, "must-not-publish");
	assert(!existsSync(destination));
	const safe = {
		...process.env,
		GITHUB_REPOSITORY: "MoritzLoewenstein/vite-plugins",
		GITHUB_REF: "refs/heads/main",
		GITHUB_EVENT_NAME: "workflow_dispatch",
	};
	delete safe.ACTIONS_ID_TOKEN_REQUEST_URL;
	for (const [overrides, message] of [
		[{ GITHUB_REPOSITORY: "another/repo" }, /only allowed in the monorepo/],
		[{ GITHUB_REF: "refs/heads/release" }, /requires main/],
		[{ GITHUB_EVENT_NAME: "push" }, /requires an explicit manual dispatch/],
		[{}, /requires GitHub OIDC/],
	]) {
		const result = run("publish", destination, {
			...safe,
			...overrides,
		});
		assert.notEqual(result.status, 0);
		assert.match(result.stderr, message);
		assert(!existsSync(destination));
	}
});
