# Contributing

Use Node.js 24.22.3 or later and the pnpm version specified in `package.json`. Run `pnpm install --frozen-lockfile` and `pnpm test`. The suite uses a local feed and loopback HTTP servers. Use `pnpm run build-watch` while editing the library or CLI.

Run `pnpm run examples` to regenerate the JSON example from the checked-in protobuf. Verify changes to the decoded fields before committing.

Before opening a pull request, run `pnpm run lint`, `pnpm run format:check`, `pnpm run typecheck` and `pnpm run test:release`. The release test packs the project with pnpm, installs it with npm in a temporary directory, type-checks a consumer and runs the installed API and CLI.
