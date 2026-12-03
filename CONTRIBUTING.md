# How can I contribute?

Thanks for your interest in contributing! Contributions are welcome, but a bit of coordination up front goes a long way toward ensuring everyone’s time is well spent.

## Start with a Discussion

Before opening a pull request—especially for **new features or behavioral changes**—please start a discussion first:

👉 [https://github.com/coddingtonbear/obsidian-local-rest-api/discussions](https://github.com/coddingtonbear/obsidian-local-rest-api/discussions)

This helps confirm that the idea aligns with the project’s direction and avoids contributors investing time in changes that ultimately won’t be merged.

## Consider an API Extension First

If you’re looking to add new functionality that doesn’t currently exist in the API, you may want to consider building an **API extension** instead of modifying the core project:

👉 [https://github.com/coddingtonbear/obsidian-local-rest-api/wiki/Adding-your-own-API-Routes-via-an-Extension](https://github.com/coddingtonbear/obsidian-local-rest-api/wiki/Adding-your-own-API-Routes-via-an-Extension)

API extensions:

- Are not subject to any gatekeeping by the core project
- Can be developed and released independently
- Are often a better fit for experimental or niche features

Not all ideas need to live in core to be useful.

## Contribution Expectations

### Project Direction & Scope

- Contributions are evaluated based on **alignment with the project’s design goals and philosophy**, not just correctness.
- Bug fixes are generally easier to accept than new features.
- Not all well-implemented contributions are guaranteed to be merged.
    
### API Design

- Any new APIs **must be REST-ful**, or as REST-ful as is reasonably achievable given constraints.
- Consistency with existing API patterns is strongly preferred.
- Backward-incompatible changes are **discouraged**, though not strictly forbidden; if a breaking change is proposed, it should be clearly justified and discussed in advance.
    

### Tests & Documentation

All contributions that modify behavior or add features are expected to:

- Update or add tests covering the new behavior
- Update documentation to describe the change or new functionality
    
Changes without corresponding tests or documentation are unlikely to be accepted.

### Scope & Quality

- Pull requests should remain **narrowly scoped** to the problem they intend to solve.
- Unrelated refactors, cleanup, or stylistic changes should be avoided unless discussed beforehand.
- CI failures or linting issues should be resolved before review.

### Ownership & Follow-Through

- Contributors are expected to **actively shepherd their pull requests**, including responding to feedback and making requested changes.
- Maintainers may make small edits, but won’t complete large reworks on a contributor’s behalf.
- Pull requests that see **no forward progress for 90 days** may be closed due to inactivity.

## Development Setup

### Prerequisites

- **Node.js 22 or newer** (`.tool-versions` pins 22 for asdf/mise users).
- **Obsidian 1.15.1 or newer** on desktop.
- **A vault just for testing.** The integration tests create and delete notes, and a
  development build can misbehave, so keep it away from notes you care about.
- **[jsonnet](https://jsonnet.org/)**, only if you change the API docs under `docs/src/`.
  The compiled `docs/openapi.yaml` is committed, so building the plugin doesn't need it.

### Building

```sh
npm install
npm run build   # one-off production build: main.js, plus the extension API's publicApi.js/.d.ts
npm run dev     # watch mode: rebuilds main.js (with inline sourcemaps) on every save
```

Obsidian loads three files from the repository root: `main.js`, `manifest.json`, and
`styles.css`.

### Deploying to a local vault

`scripts/deploy-local.mjs` copies those three files into
`<vault>/.obsidian/plugins/obsidian-local-rest-api/` in one or more vaults. It reads the
vaults from `OBSIDIAN_VAULTS`, absolute paths separated by `:` (or `;` on Windows):

```sh
export OBSIDIAN_VAULTS="$HOME/vaults/rest-api-dev"           # put this in your shell profile
npm run dev                                                  # rebuilds and redeploys on every save
npm run deploy                                               # or: one production build, then deploy
npm run deploy -- /path/to/another/vault                     # deploy to the vaults named here instead
```

The script only overwrites the plugin's own files. The vault's `data.json`, which holds
the plugin's settings, API key, and certificate, is left alone, so your settings survive
a redeploy. If the plugin is installed in that vault from the Community store, the
deployed build replaces it until the store next updates it.

The vault must have been opened in Obsidian at least once, because the script refuses a
folder with no `.obsidian` directory. The first time you deploy, enable the plugin under
**Settings → Community plugins** (turn off Restricted mode if prompted).

### Reloading after a rebuild

Obsidian does not notice a new `main.js` on its own. Either toggle the plugin off and on
in **Settings → Community plugins**, or install the
[Hot Reload](https://github.com/pjeby/hot-reload) plugin in the test vault. The deploy
script writes the `.hotreload` marker that Hot Reload looks for, so with
`npm run dev` running, every save rebuilds, redeploys, and reloads the plugin.

The script copies files instead of symlinking them because Hot Reload watches the
vault, and a change to the target of a symlink does not happen inside the vault.

### Things to watch for

- **Port clashes.** Every vault defaults to ports 27124 (HTTPS) and 27123 (HTTP). If
  another open vault already runs this plugin, the second one cannot start its server.
  Close the other vault, or change the ports in one of them.
- **Integration tests** (`npm run test:integration`) need **Enable non-encrypted (HTTP)
  Server** turned on in the test vault and `OBSIDIAN_API_KEY` set to that vault's key.
  See [AGENTS.md](AGENTS.md#running-tests-before-committing) for the optional variables
  that turn on the remaining tests.
- **Unit tests** (`npm test`), `npm run lint`, and `npm run typecheck` need no Obsidian
  and run in CI, so run them before opening a pull request.

## Communication & Conduct

- Please communicate respectfully and patiently.
- Maintainers work on this project in their limited free time; demands for timelines or merges are discouraged.
- Questions, suggestions, and constructive disagreement are welcome—but entitlement or pressure is not.
