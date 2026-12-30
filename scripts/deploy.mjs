// Publishes dist/ to the gh-pages branch, which GitHub Pages serves.
// That branch only ever holds the latest build, so it is replaced each time.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

const git = (args, options = {}) => execFileSync('git', args, { stdio: 'inherit', ...options });
const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
const cwd = 'dist';

rmSync('dist/.git', { recursive: true, force: true });
writeFileSync('dist/.nojekyll', ''); // serve the files exactly as built
try {
  git(['init', '-q', '-b', 'gh-pages'], { cwd });
  git(['add', '-A', '-f'], { cwd });
  git(['commit', '-q', '-m', 'Publish site'], { cwd });
  git(['push', '--force', remote, 'gh-pages'], { cwd });
} finally {
  rmSync('dist/.git', { recursive: true, force: true });
}
