import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import dependenciesPreset from "../dependencies.json" with { type: "json" };
import lockfilePreset from "../lockfile.json" with { type: "json" };
import lockfileNoMisePreset from "../lockfileNoMise.json" with { type: "json" };
import selfPreset from "../self.json" with { type: "json" };

function matches(preset, path, input) {
  return preset.customManagers.flatMap(({ managerFilePatterns, matchStrings, datasourceTemplate, depNameTemplate }) => {
    if (!managerFilePatterns.some((pattern) => new RegExp(pattern.slice(1, -1)).test(path))) return [];
    return matchStrings.flatMap((pattern) =>
      Array.from(input.matchAll(new RegExp(pattern, "g")), ({ groups }) => ({
        datasource: datasourceTemplate,
        depName: depNameTemplate,
        ...groups,
      })),
    );
  });
}

test("mcl fmt output exposes each literal dependency exactly once", () => {
  const fixture = fileURLToPath(new URL("./fixtures/dependencies.mcl", import.meta.url));
  const formatted = execFileSync("mcl", ["fmt", fixture], { encoding: "utf8" });
  const deps = matches(dependenciesPreset, "apps/example/app.mcl", formatted);
  assert.deepEqual(
    deps.map(({ datasource, depName, currentValue }) => `${datasource}:${depName}@${currentValue}`).sort(),
    [
      "docker:ghcr.io/example/charts/worker@0.15.0",
      "docker:ghcr.io/example/server@2.4.0",
      "github-releases:example/agent@3.2.1",
      "helm:api@1.4.1",
    ],
  );
});

test("Helm triples stay within one formatted map; adjacent charts are independent", () => {
  const source = `let first =
  repository: "https://charts.example.org"
  chart: "app"
  version: "1.2.3"
let second =
  repository: "https://charts.example.org/other"
  chart: "db"
  version: "1.0.0-rc.1"
# repository: "https://ignored.example.org"
  chart: "bad"
  version: "3.2.1"
let nested =
  component:
    repository: "https://not-a-chart.example.org"
  chart: "different-map"
  version: "4.5.6"
let nonAdjacent =
  repository: "https://charts.example.org"
  # chart: "disabled"
  version: "1.2.3"`;
  const deps = matches(dependenciesPreset, "apps/hello/app.mcl", source.replaceAll("\n", "\r\n"));
  assert.deepEqual(deps, [
    { datasource: "helm", depName: "app", registryUrl: "https://charts.example.org", currentValue: "1.2.3" },
    { datasource: "helm", depName: "db", registryUrl: "https://charts.example.org/other", currentValue: "1.0.0-rc.1" },
  ]);
  assert.deepEqual(matches(dependenciesPreset, "helmfile.yaml", source), []);
});

test("OCI chart matches literal options.version at top level and inside functions", () => {
  const optionsInput = `let chart = "oci://ghcr.io/example/charts/app"

let baseValues: Map<String, Any> = manifest.loadOne("./values.yaml")

let options = fleet.helmOptions(fleet.clusters[cluster]) with:
  releaseName: "app"
  namespace: namespace
  version: "8.5.0"
  values:
    nested:
      version: "9.9.9"`;
  assert.deepEqual(matches(dependenciesPreset, "apps/app/app.mcl", optionsInput), [
    { datasource: "docker", depName: "ghcr.io/example/charts/app", currentValue: "8.5.0" },
  ]);
  const fnInput = `let chart = "oci://ghcr.io/example/charts/runner"

fn scaleSet(config: Cluster) -> List<Map<String, Any>>:
  let options = helmOptions(config) with:
    version: "0.15.1"
    releaseName: "runner"`;
  assert.deepEqual(matches(dependenciesPreset, "apps/runner/app.mcl", fnInput), [
    { datasource: "docker", depName: "ghcr.io/example/charts/runner", currentValue: "0.15.1" },
  ]);
  const ignored = `# let chart = "oci://ghcr.io/example/comment"
let options = helmOptions with:
  version: "0.1.1"
let chart = "oci://ghcr.io/example/other"
let values =
  version: "2.2.2"
let chart = "oci://ghcr.io/example/computed"
let options = helmOptions with:
  version: "1.0.0" + suffix`;
  assert.deepEqual(matches(dependenciesPreset, "apps/worker/app.mcl", ignored), []);
});

test("Docker captures tag and digest once, not comments, YAML or computed names", () => {
  const digest = "sha256:" + "ab".repeat(32);
  const source = `    image: "registry.example:5000/app/server:v1@${digest}"
  - image: "busybox:1.37"
  # image: "example:2.0"
  image: registry + "/app:v1"`;
  assert.deepEqual(matches(dependenciesPreset, "containers.mcl", source), [
    { datasource: "docker", depName: "registry.example:5000/app/server", currentValue: "v1", currentDigest: digest },
    { datasource: "docker", depName: "busybox", currentValue: "1.37", currentDigest: undefined },
  ]);
  assert.deepEqual(matches(dependenciesPreset, "values.yml", source), []);
  const [oci] = matches(
    dependenciesPreset,
    "controller.mcl",
    '# renovate: datasource=docker depName=ghcr.io/example/controller\nlet version = "0.3.0"',
  );
  assert.equal(oci.depName, "ghcr.io/example/controller");
  assert.equal(oci.currentValue, "0.3.0");
});

test("direct schema sources track raw tags, prefixed tags, releases and ECK", () => {
  const source = `source = "https://raw.githubusercontent.com/org/repo/v1.2.3/manifest.yaml"
source = "https://raw.githubusercontent.com/org/charts/controller-1.3.0/crd.yaml"
source = "https://github.com/org/project/releases/download/v0.9.1/schema-0.9.1.yaml"
source = "https://download.elastic.co/downloads/eck/3.0.0/crds.yaml"
# source = "https://github.com/org/project/releases/download/v0.1.0/schema.yaml"
source = "https://raw.githubusercontent.com/org/repo/main/schema.yaml"`;
  assert.deepEqual(matches(dependenciesPreset, "k8s/mcl.toml", source), [
    { datasource: "github-tags", depName: "org/repo", currentValue: "1.2.3" },
    { datasource: "github-tags", depName: "controller", packageName: "org/charts", currentValue: "1.3.0" },
    { datasource: "github-releases", depName: "org/project", currentValue: "0.9.1" },
    { datasource: "github-releases", depName: "elastic/cloud-on-k8s", currentValue: "3.0.0" },
  ]);
  assert.deepEqual(matches(dependenciesPreset, "other.toml", source), []);
});

test("self preset matches pinned preset references", () => {
  const source = `{
  "extends": [
    "github>manifest-configuration-language/mcl-renovate-config#v0.1.0",
    "github>manifest-configuration-language/mcl-renovate-config:lockfile(k8s)#v0.1.0",
    "github>manifest-configuration-language/mcl-renovate-config"
  ]
}`;
  assert.deepEqual(matches(selfPreset, "renovate.json5", source), [
    { datasource: "github-releases", depName: "manifest-configuration-language/mcl-renovate-config", currentValue: "v0.1.0" },
    { datasource: "github-releases", depName: "manifest-configuration-language/mcl-renovate-config", currentValue: "v0.1.0" },
  ]);
});

test("lockfile presets use {{arg0}} placeholder without extra braces", () => {
  for (const preset of [lockfilePreset, lockfileNoMisePreset]) {
    for (const rule of preset.packageRules) {
      const { commands, fileFilters, executionMode } = rule.postUpgradeTasks;
      assert.equal(executionMode, "branch");
      assert.deepEqual(fileFilters, ["{{arg0}}/mcl.lock"]);
      assert.equal(commands.length, 1);
      assert.ok(commands[0].endsWith("--project-dir {{arg0}}"), commands[0]);
      assert.ok(!commands[0].includes("{{{arg0}}}"), commands[0]);
    }
  }
});
