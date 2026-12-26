import { spawn } from 'node:child_process';

/**
 * Runs a program and resolves with { status, stdout, stderr } (status is null when it had to be stopped after `timeoutMs`).
 *
 * Use this - never spawnSync - in a test that has a database started inside the test process (MongoMemoryServer): spawnSync freezes
 * the test process while the program runs, so nobody reads the database's output; on Linux that output pipe holds only 64 KB, and
 * when it is full the database stops and waits to be read, which looks like a database that hangs for a minute.
 */
export const runProcess = (command, args, { env = process.env, input = '', timeoutMs = 240000, cwd } = {}) => new Promise((resolve) => {
  const child = spawn(command, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
  child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
  child.on('error', (error) => { clearTimeout(timer); resolve({ status: null, stdout, stderr: `${stderr}${error.message}` }); });
  child.on('close', (code) => { clearTimeout(timer); resolve({ status: timedOut ? null : code, stdout, stderr }); });
  child.stdin.on('error', () => {}); // the program may exit before reading its input
  child.stdin.end(input);
});
