// End the process at the remote commit boundary, before the client sees a response.
import { writeSync } from 'node:fs';
import { openIntake } from './assignment-intake.mjs';

const f = openIntake(process.argv[2]);
if (process.argv[3]) {
  f.setDecisionWindow(JSON.parse(process.argv[3]));
  f.onDecision = ({ assertCurrent }) => { assertCurrent(); process.exit(18); };
}
f.afterCreate = () => {
  f.issues[0].attachments.nodes = [];
  writeSync(1, JSON.stringify({ issues: f.issues, posts: f.posts, githubWrites: f.githubWrites }));
  process.exit(17);
};
await f.run();
throw Error('expected an interrupted Linear mutation');
