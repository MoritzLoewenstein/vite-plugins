import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";

// One-time metadata patches. Never build these from the upgraded workspace.
const releases = [
	[
		"vite-plugin-rsync",
		"3.1.0",
		"3.1.1",
		"sha512-c1/eazt7moCvdLcLHj50/g3Xh3bOf0nKlcgLBBTGUGvB3L7VNXjjvFI/vRssfjhUuBjRszLoYCMX0YerRTbkfQ==",
	],
	[
		"vite-plugin-zip",
		"3.0.1",
		"3.0.2",
		"sha512-bRiL47AUG8oFDnoFpyYT+BVmPU87KYrDpby2++ogKtProcviQdqjSqwZMiYGZyRg9mhgKsJSJrfTckNkgCQAYw==",
	],
	[
		"vite-plugin-sass-glob-import",
		"8.0.1",
		"8.0.2",
		"sha512-Kg5v7i9f1PiYBEfU9H2qlbpKNtoTseAh8qh6UMxaaaF6Ta3UUzwCRJegHKOgHUBlBuVUi+qmga06dVqegJulOQ==",
	],
	[
		"vite-wp-theme",
		"3.2.5",
		"3.2.6",
		"sha512-RmtkDqU+76vBbRdsX/6WycQoVPF6ozOpWBfVgMzAS30werKZKylbZ4vySeLH6PPKFnmHqbr37/6uUistwNrAMw==",
	],
].map(([directory, from, to, integrity]) => ({
	directory,
	from,
	to,
	integrity,
	name: `@moritzloewenstein/${directory}`,
	file: `moritzloewenstein-${directory}-${to}.tgz`,
}));
const registry = "https://registry.npmjs.org";
const repository = "git+https://github.com/MoritzLoewenstein/vite-plugins.git";
const [command, destination] = process.argv.slice(2);
assert(
	["prepare", "verify", "publish"].includes(command) && destination,
	"Usage: node scripts/npm-metadata-release.mjs <prepare|verify|publish> <output-directory>",
);
const output = resolve(destination);
const digest = (bytes) =>
	`sha512-${createHash("sha512").update(bytes).digest("base64")}`;

async function metadata(release, version) {
	const response = await fetch(
		`${registry}/${encodeURIComponent(release.name)}/${version}`,
	);
	if (response.status === 404) return null;
	assert(
		response.ok,
		`Registry lookup failed: ${release.name}@${version}: ${response.status}`,
	);
	return response.json();
}

async function files(directory) {
	const result = {};
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			for (const [child, hash] of Object.entries(await files(path))) {
				result[`${entry.name}/${child}`] = hash;
			}
		} else {
			assert(entry.isFile(), `Only regular files are allowed: ${path}`);
			result[entry.name] = digest(await readFile(path));
		}
	}
	return result;
}

async function unpack(archive, destination) {
	const entries = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" })
		.trim()
		.split("\n");
	assert(
		entries.every(
			(path) => path.startsWith("package/") && !path.split("/").includes(".."),
		),
		"Archive paths must stay inside package/",
	);
	const details = execFileSync("tar", ["-tvzf", archive], { encoding: "utf8" })
		.trim()
		.split("\n");
	assert(
		details.every((line) => /^[d-]/.test(line)),
		"Archive links and special files are forbidden",
	);
	await mkdir(destination);
	execFileSync("tar", ["-xzf", archive, "-C", destination]);
	return join(destination, "package");
}

async function baseline(release, work) {
	const source = await metadata(release, release.from);
	assert.equal(
		source?.dist.integrity,
		release.integrity,
		"Published baseline integrity changed",
	);
	assert.equal(new URL(source.dist.tarball).origin, registry);
	const response = await fetch(source.dist.tarball);
	assert(response.ok, `Tarball download failed: ${response.status}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	assert.equal(
		digest(bytes),
		release.integrity,
		"Baseline tarball failed integrity verification",
	);
	const archive = join(work, "baseline.tgz");
	await writeFile(archive, bytes);
	const directory = await unpack(archive, join(work, "baseline"));
	const manifest = JSON.parse(
		await readFile(join(directory, "package.json"), "utf8"),
	);
	assert.equal(manifest.name, release.name);
	assert.equal(manifest.version, release.from);
	return { directory, manifest };
}

function patch(manifest, release) {
	return {
		...manifest,
		version: release.to,
		repository: {
			type: "git",
			url: repository,
			directory: `packages/${release.directory}`,
		},
	};
}

async function verify(release, source, work) {
	const archive = join(output, release.file);
	const directory = await unpack(archive, join(work, "candidate"));
	const manifest = JSON.parse(
		await readFile(join(directory, "package.json"), "utf8"),
	);
	assert.deepEqual(
		manifest,
		patch(source.manifest, release),
		"Only version and repository may change",
	);
	assert(
		!JSON.stringify(manifest).match(/(?:catalog|workspace):/),
		"Unresolved pnpm reference",
	);
	const before = await files(source.directory);
	const after = await files(directory);
	delete before["package.json"];
	delete after["package.json"];
	assert.deepEqual(
		after,
		before,
		"Published runtime, declarations, maps, and ancillary files must remain byte-identical",
	);
	assert(
		after["dist/index.mjs"] && after["dist/index.d.mts"],
		"Missing public entrypoints",
	);
	return { manifest, directory, integrity: digest(await readFile(archive)) };
}

function npm(args, cwd) {
	return execFileSync("npm", args, {
		cwd,
		encoding: "utf8",
		stdio: "inherit",
	});
}

async function verifyRegistry(release, expected) {
	const published = await metadata(release, release.to);
	assert(published, `Not visible in registry: ${release.name}@${release.to}`);
	for (const field of [
		"name",
		"version",
		"repository",
		"dependencies",
		"peerDependencies",
		"engines",
		"exports",
		"main",
		"module",
		"types",
	]) {
		assert.deepEqual(
			published[field],
			expected.manifest[field],
			`Registry ${field} mismatch`,
		);
	}
	assert.equal(
		published.dist.integrity,
		expected.integrity,
		"Registry tarball differs from validated artifact",
	);
	assert.equal(
		published.dist.attestations?.provenance?.predicateType,
		"https://slsa.dev/provenance/v1",
		"Registry provenance attestation is missing",
	);
	assert.equal(new URL(published.dist.attestations.url).origin, registry);
	const attestations = await fetch(published.dist.attestations.url);
	assert(attestations.ok, "Registry attestations endpoint is unavailable");
	const bundles = (await attestations.json()).attestations;
	for (const type of [
		"https://slsa.dev/provenance/v1",
		"https://github.com/npm/attestation/tree/main/specs/publish/v0.1",
	]) {
		const envelope = bundles.find(
			(attestation) => attestation.predicateType === type,
		)?.bundle.dsseEnvelope;
		assert(envelope, `Missing attestation bundle: ${type}`);
		const statement = JSON.parse(Buffer.from(envelope.payload, "base64"));
		assert.equal(statement.predicateType, type);
		assert.equal(
			statement.subject[0].digest.sha512,
			Buffer.from(expected.integrity.slice(7), "base64").toString("hex"),
		);
		if (type === "https://slsa.dev/provenance/v1") {
			assert.deepEqual(
				statement.predicate.buildDefinition.externalParameters.workflow,
				{
					ref: "refs/heads/main",
					repository: "https://github.com/MoritzLoewenstein/vite-plugins",
					path: ".github/workflows/npm-publish.yml",
				},
			);
		}
	}
	return {
		name: release.name,
		version: release.to,
		integrity: published.dist.integrity,
		attestations: published.dist.attestations,
	};
}

if (command === "publish") {
	assert.equal(
		process.env.GITHUB_REPOSITORY,
		"MoritzLoewenstein/vite-plugins",
		"Publishing is only allowed in the monorepo workflow",
	);
	assert.equal(
		process.env.GITHUB_REF,
		"refs/heads/main",
		"Publishing requires main",
	);
	assert.equal(
		process.env.GITHUB_EVENT_NAME,
		"workflow_dispatch",
		"Publishing requires an explicit manual dispatch",
	);
	assert(
		process.env.ACTIONS_ID_TOKEN_REQUEST_URL,
		"Publishing requires GitHub OIDC, not a pasted token",
	);
}
await mkdir(output, { recursive: true });
const work = await mkdtemp(join(output, "work-"));
const verified = [];
try {
	// Validate every artifact and preflight every version before the first publish.
	for (const release of releases) {
		const directory = join(work, release.directory);
		await mkdir(directory);
		const source = await baseline(release, directory);
		if (command === "prepare") {
			await writeFile(
				join(source.directory, "package.json"),
				`${JSON.stringify(patch(source.manifest, release), null, 2)}\n`,
			);
			npm(
				["pack", "--ignore-scripts", "--pack-destination", output],
				source.directory,
			);
			// Restore the baseline manifest so verification compares the original contract.
			await writeFile(
				join(source.directory, "package.json"),
				`${JSON.stringify(source.manifest, null, 2)}\n`,
			);
		}
		const candidate = await verify(release, source, directory);
		const latest = await metadata(release, "latest");
		assert(
			[release.from, release.to].includes(latest?.version),
			`${release.name}: latest moved; review the release plan before proceeding`,
		);
		const existing = await metadata(release, release.to);
		if (existing) await verifyRegistry(release, candidate);
		if (command === "prepare") {
			npm(
				[
					"publish",
					join(output, release.file),
					"--dry-run",
					"--ignore-scripts",
					"--access",
					"public",
					"--tag",
					"latest",
					"--registry",
					registry,
				],
				candidate.directory,
			);
		}
		verified.push({ release, candidate, existing: Boolean(existing) });
		console.log(
			`Verified ${release.name}@${release.to}: metadata only, all non-manifest bytes preserved`,
		);
	}
	await writeFile(
		join(output, "validation.json"),
		`${JSON.stringify(
			verified.map(({ release, candidate, existing }) => ({
				...release,
				artifactIntegrity: candidate.integrity,
				existing,
			})),
			null,
			2,
		)}\n`,
	);
	if (command === "publish") {
		const published = [];
		const audit = join(work, "audit");
		await mkdir(audit);
		await writeFile(
			join(audit, "package.json"),
			'{"name":"metadata-release-verification","private":true}\n',
		);
		for (const { release, candidate, existing } of verified) {
			if (!existing) {
				// Never swallow an auth, provenance, or registry failure as "already published".
				npm(
					[
						"publish",
						join(output, release.file),
						"--ignore-scripts",
						"--access",
						"public",
						"--tag",
						"latest",
						"--provenance",
						"--registry",
						registry,
					],
					candidate.directory,
				);
			}
			let result;
			for (let attempt = 0; ; attempt++) {
				try {
					result = await verifyRegistry(release, candidate);
					break;
				} catch (error) {
					if (attempt === 5) throw error;
					await setTimeout(5000);
				}
			}
			published.push({ ...result, signaturesVerified: false });
			await writeFile(
				join(output, "publications.json"),
				`${JSON.stringify(published, null, 2)}\n`,
			);
			npm(
				[
					"install",
					"--ignore-scripts",
					"--no-audit",
					"--no-fund",
					"--save-exact",
					"--registry",
					registry,
					`${release.name}@${release.to}`,
				],
				audit,
			);
			npm(["audit", "signatures", "--registry", registry], audit);
			published.at(-1).signaturesVerified = true;
			await writeFile(
				join(output, "publications.json"),
				`${JSON.stringify(published, null, 2)}\n`,
			);
			console.log(
				`Registry verified ${release.name}@${release.to}, including integrity and provenance`,
			);
		}
	}
} finally {
	await rm(work, { recursive: true, force: true });
}
