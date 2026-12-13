import { spawn } from "node:child_process";

interface Options {
  cwd: string;
  timeoutMs: number;
  maxBytes: number;
  input?: string;
  acceptNonzero?: boolean;
}

/** Only user-selected executables and arguments may reach this boundary. */
export function runTrustedProcess(executable: string, args: readonly string[], options: Options):
  Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [...args], { cwd: options.cwd, shell: false, windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"] });
    let done = false;
    let size = 0;
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    const fail = (message: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail("Execution timed out."), options.timeoutMs);
    const append = (out: Buffer[], buf: Buffer) => {
      if (done) return;
      size += buf.length;
      if (size > options.maxBytes) fail("Process exceeded the output limit.");
      else out.push(buf);
    };
    child.stdout.on("data", (buf: Buffer) => append(stdout, buf));
    child.stderr.on("data", (buf: Buffer) => append(stderr, buf));
    child.on("error", () => fail("Could not start the selected executable."));
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") fail("Could not write the process request.");
    });
    child.on("close", (code) => {
      if (done) return;
      if (code === null || (code !== 0 && options.acceptNonzero !== true)) {
        fail("The selected executable did not complete successfully.");
        return;
      }
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") });
    });
    child.stdin.end(options.input);
  });
}
