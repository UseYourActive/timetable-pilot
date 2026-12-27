import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// The backend job of ci.yml runs `npm run coverage` next to the Maven build, so a busy runner can take longer than
// the default 1 s until a findBy*/waitFor sees the answer of a mocked call. Only the wait is longer; every
// expectation stays the same (#196).
configure({ asyncUtilTimeout: 5000 });
