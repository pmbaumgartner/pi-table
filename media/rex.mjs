import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { stripTerminalSequences } from "@earendil-works/pi-tui";

function rex(...args) {
  try {
    return execFileSync("rex", args, { encoding: "utf8", timeout: 15000, stdio: "pipe" });
  } catch (error) {
    if (error.code === "ENOENT")
      throw new Error("README captures require rex on PATH.", { cause: error });
    throw error;
  }
}

async function close(session, target) {
  // Cancel a picker or clear an unsent draft before quitting Pi.
  rex("send-key", ...target, "ctrl+c");
  rex("send-key", ...target, "ctrl+d");
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    const state = JSON.parse(rex("session", "inspect", session, "--json"));
    assert.equal(state.session_id, session);
    if ((state.windows ?? []).length === 0) {
      rex("kill", session);
      return;
    }
  }
  throw new Error(`Rex session ${session} is still occupied. Left it open for inspection.`);
}

export async function withPi(extensions, replay, record) {
  const home = mkdtempSync(join(tmpdir(), "pi-table-"));
  const agent = join(home, "agent");
  const cwd = join(home, "pi-table");
  try {
    mkdirSync(cwd);
    cpSync(resolve("media/pi-agent"), agent, { recursive: true });
    symlinkSync("fd", join(agent, "bin/rg")); // Neither search tool is used during capture.
    const sessionArgs = replay ? ["--session", join(agent, "sessions", replay)] : ["--no-session"];
    // Start with an empty environment. No credentials, user extensions or real working tree.
    const created = JSON.parse(
      rex(
        "new",
        `tui-test-${basename(home)}`,
        "-c",
        cwd,
        "--json",
        "--shell=none",
        "--",
        "/usr/bin/env",
        "-i",
        `HOME=${home}`,
        "PATH=/usr/bin:/bin",
        "LANG=en_US.UTF-8",
        "TERM=xterm-256color",
        "COLORTERM=truecolor",
        "PI_OFFLINE=1",
        `PI_CODING_AGENT_DIR=${agent}`,
        process.execPath,
        resolve("node_modules/.bin/pi"),
        "--no-extensions",
        "--no-skills",
        "--no-context-files",
        "--no-mcp",
        "--no-prompt-templates",
        "--no-approve",
        ...sessionArgs,
        ...extensions.flatMap(file => ["-e", resolve(file)]),
      ),
    );
    const session = created.session_id;
    const target = ["-s", session, "-b", created.initial_windows[0].block_ids[0]];
    console.log("Recording", extensions.at(-1), session);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once("SIGINT", cancel);
    process.once("SIGTERM", cancel);
    const call = (method, ...args) => JSON.parse(rex("block", "call", ...target, method, ...args));
    const key = name => rex("send-key", ...target, name);
    const send = text => rex("send", ...target, text);
    let height;
    function resize(columns, rows) {
      call("resize", JSON.stringify({ columns, rows }));
      const size = call("size");
      assert.equal(size.columns, columns);
      assert.equal(size.rows, rows);
      height = rows;
    }
    // Match and save the same VT frame, even while the widget timer is advancing.
    async function wait(...patterns) {
      const deadline = Date.now() + 15000;
      let text;
      do {
        const vt = rex("capture", ...target, "--format=vt");
        const lines = vt.split(/\r?\n/).slice(0, -1).slice(-height);
        text = lines.map(stripTerminalSequences).join("\n");
        if (patterns.every(pattern => pattern.test(text))) return lines;
        await sleep(80, undefined, { signal: controller.signal });
      } while (Date.now() < deadline);
      console.error(text, call("process"));
      throw new Error(`Pi did not show ${patterns.join(", ")}`);
    }
    async function command(name) {
      send(name);
      await wait(new RegExp(`^${name}\\s*$`, "m"));
      key("enter");
    }
    try {
      await record({ resize, wait, key, send, command });
    } finally {
      process.off("SIGINT", cancel);
      process.off("SIGTERM", cancel);
      await close(session, target).catch(error => {
        // A server may already have removed the session when its last pane exited.
        if (!error.stderr?.includes(`session target "${session}" not found`)) throw error;
      });
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
