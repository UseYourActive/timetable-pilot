# Progress #262 (java:S2699)
- Done: `KeycloakSessionsTest.a_logout_of_an_ended_session_is_no_error` now asserts with `assertThatCode(...).doesNotThrowAnyException()` for 400 and 204.
- Done: CI backend failed on unrelated flaky `SettingsStoreTest` (holidays is a `Set.copyOf`, order undefined); now `containsExactlyInAnyOrder` with the same two dates.
- Check: `node tools/workspace/check.mjs` -> check ok (SettingsStoreTest KeycloakSessionsTest).
- Next: wait for CI; SonarQube on the PR confirms (MCP sonarqube not reachable in these runs).
- SonarQube MCP is down; the Web API works: `curl -s -H "Authorization: Bearer $SONARQUBE_TOKEN" "https://sonarcloud.io/api/issues/search?componentKeys=$SONAR_PROJECT_KEY&pullRequest=264&rules=java:S2699&resolved=false"`. At 01:25 UTC the PR had no analysis yet (`qualitygates/project_status` -> "pull request '264' not found"), so total 0 is no proof yet.
- Next: once CI on cb72fef+ is green, rerun the curl and the quality-gate query; if the PR analysis shows 0 S2699 issues, finish with done: true.
