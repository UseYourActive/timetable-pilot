// Which files cannot affect which slow job of CI; read by changes.mjs and reuse.mjs.

// Files that no job of this list reads.
const NEVER_READ = [/^thesis\//, /^site\//, /^agents\//, /^\.agent\//, /^[^/]+\.md$/, /^LICENSE$/, /^\.github\/(?!workflows\/ci\.yml$)/];

// Files no Maven module, image or smoke check reads. The access table is a document that
// AccessRulesTest and AccessTest read (Q004), so it is not paperwork; ci.test.mjs finds every file
// outside the modules that a Java test reads and fails when one of them would leave its job out.
const PAPERWORK = [...NEVER_READ, /^docs\/(?!architecture\/access\.md$)/, /^tools\/(?!ci\/)/];

// container and monitoring. The smoke checks of the monitoring profile (scripts/smoke.ps1) run tools/monitoring/, and
// its dashboards.mjs reads the metrics that 08-concepts.md documents, so both count.
const STACK = [...NEVER_READ, /^docs\/(?!architecture\/(access|08-concepts)\.md$)/, /^tools\/(?!(ci|monitoring)\/)/];

export const UNRELATED = {
  // The backend job also analyses the client with its coverage, so frontend/ counts; the tests
  // of timetable-auth start Keycloak with keycloak/realm and keycloak/dev, so keycloak/ counts too.
  backend: [...PAPERWORK, /^scripts\//, /^compose[^/]*\.ya?ml$/, /^monitoring\//, /^timetable-it\//],
  container: STACK,
  // The monitoring checks run for every change that runs container (#432).
  monitoring: STACK,
  // The browser tests (#578) start the stack with tools/e2e/. They build it without running the Java
  // tests, so no document can change their result, the access table included.
  e2e: [...NEVER_READ, /^docs\//, /^tools\/(?!(ci|e2e)\/)/],
  // The browser tests without a server (#961) build the client, whose types come from the contracts of two server
  // modules, and answer every call themselves. Whatever runs them must run backend too, because frontend, which
  // checks the same client, runs exactly when backend does; ci.test.mjs checks it for every file.
  'ui-speed': [
    ...NEVER_READ, /^docs\//, /^tools\/(?!ci\/)/, /^(scripts|monitoring|keycloak|data|deploy)\//, /^compose[^/]*\.ya?ml$/,
    /^(pom\.xml|mvnw|mvnw\.cmd)$/, /^\.mvn\//, /^timetable-[^/]+\/(?!src\/main\/openapi\/)/,
  ],
  // The design scan (#960) starts the same stack as the browser tests, fills it with their main path and runs
  // tools/design/. Only its fingerprint reads this list; which pull requests need a scan says DESIGN_FILES (changes.mjs).
  design: [...NEVER_READ, /^docs\//, /^tools\/(?!(ci|e2e|design)\/)/],
  // PIT mutates the control code of timetable-app only, tested by the modules of its command.
  mutation: [...PAPERWORK, /^frontend\//, /^scripts\//, /^compose[^/]*\.ya?ml$/, /^monitoring\//, /^keycloak\//, /^timetable-(it|auth)\//],
};
