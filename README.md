# mcl-renovate-config

Shareable [Renovate](https://docs.renovatebot.com/) config presets for [MCL (Manifest Configuration Language)](https://github.com/manifest-configuration-language/mcl) projects.

## Usage

Extend the default preset in your Renovate configuration:

```json
{
  "extends": [
    "github>manifest-configuration-language/mcl-renovate-config"
  ]
}
```

The default preset includes:

- `github>manifest-configuration-language/mcl-renovate-config:dependencies` for `.mcl` and `mcl.toml` dependencies
- `github>manifest-configuration-language/mcl-renovate-config:self` for updating pinned references to this preset

## Supported patterns

### Helm repository charts

Use adjacent, equally indented literal fields in a formatted MCL map (two to eight spaces, in steps of two):

```mcl
let chart =
  repository: "https://charts.external-secrets.io"
  chart: "external-secrets"
  version: "2.12.0"
```

### OCI Helm charts

Either write a literal `version` field directly inside `let options = ...`:

```mcl
let chart = "oci://ghcr.io/example/charts/agent"

let options = helmOptions with:
  releaseName: "agent"
  namespace: namespace
  version: "1.2.3"
```

Or use adjacent top-level `chart` and `chartVersion` bindings (with or without a blank line):

```mcl
let chart = "oci://ghcr.io/example/charts/agent"

let chartVersion = "1.2.3"
```

### Container images

Literal Docker tags and optional SHA-256 digests are tracked in `image`, `modelImage`, `reference`, `value` (with digest), and `let ...Image` bindings.

### Custom annotations

For version bindings that do not match the patterns above, place a comment immediately above the binding:

```mcl
# renovate: datasource=docker depName=ghcr.io/example/charts/agent
let agentVersion = "1.2.3"
```

### CRD schemas in `mcl.toml`

Direct `source` URLs in `mcl.toml` are tracked for raw GitHub tags, prefixed chart tags, GitHub release assets, and Elastic ECK CRDs.

## Automatic `mcl.lock` updates (self-hosted Renovate)

The default preset does not run any shell commands because Renovate requires `allowedCommands` to be configured globally on self-hosted instances. On trusted self-hosted Renovate installations, opt in to the lockfile preset:

- `github>manifest-configuration-language/mcl-renovate-config:lockfile(<projectDir>)` runs `mise --locked exec github:manifest-configuration-language/mcl -- mcl update --all --project-dir <projectDir>` (recommended default, using `mise.lock` as the source of truth)
- `github>manifest-configuration-language/mcl-renovate-config:lockfileNoMise(<projectDir>)` runs `mcl update --all --project-dir <projectDir>` directly (opt-out when not using `mise.lock`)

Both presets run once per branch (`executionMode: "branch"`) when `mcl-chart`, `mcl-schema`, or `manifest-configuration-language/mcl` changes, and limit committed changes to `<projectDir>/mcl.lock`.

Your self-hosted Renovate global configuration (`config.js`) must explicitly allow the command in `allowedCommands`:

```js
allowedCommands: [
  "^mise --locked exec github:manifest-configuration-language/mcl -- mcl update --all --project-dir k8s$",
],
```

By default, `lockfile` uses the checkout's `mise.toml`/`mise.lock` pin instead of baking a separate `mcl` version into the Renovate container. Set `MISE_SAFE=1` and point `MISE_DATA_DIR`, `MISE_CACHE_DIR`, and `MISE_CONFIG_DIR` to writable directories if the container uses a read-only root filesystem.

## Development

```sh
mise install
mise run lint:renovate
mise run test
```
