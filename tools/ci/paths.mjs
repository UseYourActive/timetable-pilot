// Which files cannot affect which slow job of CI; read by changes.mjs and reuse.mjs.

// Files no Maven module, image or smoke check reads. The access table is a document that
// AccessRulesTest and AccessTest read (Q004), so it is not paperwork; ci.test.mjs finds every file
// outside the modules that a Java test reads and fails when one of them would leave its job out.
const PAPERWORK = [
  /^docs\/(?!architecture\/access\.md$)/,
  /^thesis\//,
  /^site\//,
  /^agents\//,
  /^\.agent\//,
  /^[^/]+\.md$/,
  /^LICENSE$/,
  /^\.github\/(?!workflows\/ci\.yml$)/,
  /^tools\/(?!ci\/)/,
];

export const UNRELATED = {
  // The backend job also analyses the client with its coverage, so frontend/ counts; the tests
  // of timetable-auth start Keycloak with keycloak/realm and keycloak/dev, so keycloak/ counts too.
  backend: [...PAPERWORK, /^scripts\//, /^compose[^/]*\.ya?ml$/, /^monitoring\//, /^timetable-it\//],
  container: PAPERWORK,
  // The monitoring checks run for every change that runs container (#432).
  monitoring: PAPERWORK,
  // PIT mutates the control code of timetable-app only, tested by the modules of its command.
  mutation: [...PAPERWORK, /^frontend\//, /^scripts\//, /^compose[^/]*\.ya?ml$/, /^monitoring\//, /^keycloak\//, /^timetable-(it|auth)\//],
};
