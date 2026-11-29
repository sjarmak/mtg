/**
 * The answering side of the handoff provider.
 *
 *   pending --dir <d>                                  list requests with no answer, oldest first
 *   show    --dir <d> --id <id>                        print one request's system, prompt and schema
 *   answer  --dir <d> --id <id> --model <m> --file <f> answer it with the JSON value in <f>
 *
 * `answer` checks the value against the request's own schema before writing,
 * so the answerer learns of a bad answer here rather than from a repair round.
 * It refuses to overwrite an answer: the directory is the record of the run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import {
  HandoffRequestSchema,
  handoffRequestPath,
  handoffResponsePath,
  pendingHandoffs,
  writeAtomically,
  type HandoffResponse,
} from '../src/providers/handoff';

const USAGE =
  'usage: handoff (pending --dir <d> | show --dir <d> --id <id> | answer --dir <d> --id <id> --model <m> --file <f>)';

const { values, positionals } = parseArgs({
  options: {
    dir: { type: 'string' },
    id: { type: 'string' },
    model: { type: 'string' },
    file: { type: 'string' },
  },
  allowPositionals: true,
  strict: true,
});
const [command] = positionals;
if (values.dir === undefined || positionals.length !== 1) throw new Error(USAGE);
const dir = values.dir;

function request(id: string | undefined) {
  if (id === undefined) throw new Error(USAGE);
  const path = handoffRequestPath(dir, id);
  if (!existsSync(path)) throw new Error(`no request ${id} in ${dir}`);
  return HandoffRequestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

switch (command) {
  case 'pending':
    for (const pending of pendingHandoffs(dir)) {
      process.stdout.write(`${pending.id}\t${String(pending.prompt.length)} chars\n`);
    }
    break;
  case 'show': {
    const shown = request(values.id);
    process.stdout.write(
      `# system\n${shown.system}\n\n# prompt\n${shown.prompt}\n\n# schema\n${JSON.stringify(shown.jsonSchema, null, 2)}\n`,
    );
    break;
  }
  case 'answer': {
    const answered = request(values.id);
    if (values.model === undefined || values.file === undefined) throw new Error(USAGE);
    const target = handoffResponsePath(dir, answered.id);
    if (existsSync(target)) throw new Error(`${answered.id} is already answered`);
    const text = readFileSync(values.file, 'utf8').trim();
    const checked = z.fromJSONSchema(answered.jsonSchema).safeParse(JSON.parse(text));
    if (!checked.success)
      throw new Error(`answer does not match the request schema:\n${z.prettifyError(checked.error)}`);
    const response: HandoffResponse = { schemaVersion: 1, model: values.model, text };
    writeAtomically(target, `${JSON.stringify(response, null, 2)}\n`);
    process.stdout.write(`${target}\n`);
    break;
  }
  default:
    throw new Error(USAGE);
}
