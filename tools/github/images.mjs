// Base images of the Dockerfiles must be pinned by digest (OpenSSF Scorecard, Pinned-Dependencies, #467):
// a tag such as node:24-alpine can be moved to other content, a digest cannot. The tag stays in front of the
// digest, so people and Dependabot still see the version; Dependabot updates both together.
import { execFileSync } from 'node:child_process';

const DIGEST = /@sha256:[0-9a-f]{64}$/;

/**
 * The base images of a Dockerfile that are not pinned by digest, as { line, image }.
 * A FROM that names an earlier stage of the same file, or scratch, is not an image to pull.
 */
export function unpinned(dockerfile) {
  const stages = new Set(['scratch']);
  const found = [];
  dockerfile.split(/\r?\n/).forEach((text, i) => {
    const m = text.match(/^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i);
    if (!m) return;
    const [, image, stage] = m;
    if (!stages.has(image.toLowerCase()) && !DIGEST.test(image)) found.push({ line: i + 1, image });
    if (stage) stages.add(stage.toLowerCase());
  });
  return found;
}

/** The Dockerfiles git knows of, relative to the repository root. */
export function dockerfiles(cwd) {
  return execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8' })
    .split('\n')
    .filter((f) => /(^|\/)(Dockerfile|Containerfile)[^/]*$/.test(f));
}

/** The directories the docker ecosystem of .github/dependabot.yml watches. */
export function dependabotDockerDirs(yaml) {
  const block = yaml.split(/\n(?=\s*- package-ecosystem:)/).find((b) => /package-ecosystem:\s*docker\b/.test(b)) ?? '';
  const list = block.match(/directories:\s*\[([^\]]*)\]/);
  if (list) return list[1].split(',').map((d) => d.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  const one = block.match(/directory:\s*(\S+)/);
  return one ? [one[1]] : [];
}
