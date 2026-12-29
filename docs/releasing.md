# Releasing Mantis

The public package is `@mantis-dev/mantis` and exposes the `mantis` executable. The unscoped `mantis` name belongs to an unrelated package. Confirm the publishing account has access to the `@mantis-dev` organization scope before the first release.

## Release checklist

1. Confirm the package name, npm account ownership, version, changelog and intended dist-tag. Run `npm whoami` with the release account and verify scope access in npm.
2. From a clean checkout install the pinned pnpm version and run `pnpm install --frozen-lockfile`.
3. Run `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:branding`, `pnpm check:secrets`, `pnpm docs:check`, `pnpm check:startup` and `pnpm pack:smoke`.
4. Review the packed tarball and test installation in a disposable project. Verify version, help, scan and dry-run. Exercise the supported framework fixtures and inspect the documented limitations.
5. Run the GitHub Release workflow with dry run enabled. Configure the protected `production` environment and npm publishing credentials before a real release.
6. After approval, run the workflow with dry run disabled and the intended tag, such as `alpha`. Verify `npm view @mantis-dev/mantis@alpha version` and install it in a clean project.
7. Publish release notes and update the supported-version guidance.

## Distribution

Only the CLI package is public. Internal workspace packages are bundled into its distribution. Tree-sitter runtime and language grammars are included in the tarball. The smoke test verifies the file whitelist, size budget and a clean installation.

Users can install the published alpha with `npm install --save-dev @mantis-dev/mantis@alpha`, then run `npx --no-install mantis --help`. Before publication, use the tarball produced by `npm pack ./packages/cli` after building.
