
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const readline = require("node:readline");

const port = Number(process.env.PORT || 3000);
const maxRequestBytes = 64 * 1024;
const maxPromptLength = 4000;
const venvPython = process.platform === "win32"
  ? path.join(__dirname, "venv", "Scripts", "python.exe")
  : path.join(__dirname, "venv", "bin", "python");
const python = process.env.PYTHON || (fs.existsSync(venvPython) ? venvPython : "python");

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

let modelReady = false;
let workerError = null;
let shuttingDown = false;
let requestQueue = Promise.resolve();
const pendingReplies = [];
const readyWaiters = [];

const pythonProcess = spawn(python, ["-u", "chat.py", "--jsonl"], {
  cwd: __dirname,
  stdio: ["pipe", "pipe", "inherit"],
});
const output = readline.createInterface({ input: pythonProcess.stdout });

function failWorker(error) {
  if (workerError || shuttingDown) {
    return;
  }

  workerError = error;
  console.error(`Python worker failed: ${error.message}`);

  for (const waiter of readyWaiters.splice(0)) {
    waiter.reject(error);
  }
  for (const pending of pendingReplies.splice(0)) {
    pending.reject(error);
  }
}

function waitForModel() {
  if (workerError) {
    return Promise.reject(workerError);
  }
  if (modelReady) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    readyWaiters.push({ resolve, reject });
  });
}

output.on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    failWorker(new Error("Python returned invalid JSON."));
    return;
  }

  if (message.ready === true) {
    modelReady = true;
    for (const waiter of readyWaiters.splice(0)) {
      waiter.resolve();
    }
    console.log("Shakespeare GPT model is ready.");
    return;
  }

  const pending = pendingReplies.shift();
  if (!pending) {
    failWorker(new Error(message.error || "Python returned a response with no matching request."));
  } else if (typeof message.reply === "string") {
    pending.resolve(message.reply);
  } else {
    pending.reject(new Error(message.error || "Python could not generate a reply."));
  }
});

pythonProcess.stdin.on("error", (error) => {
  failWorker(new Error(`Could not write to Python: ${error.message}`));
});

pythonProcess.on("error", (error) => {
  failWorker(new Error(`Could not start Python (${python}): ${error.message}`));
});

pythonProcess.on("exit", (code, signal) => {
  const reason = signal
    ? `Python stopped by ${signal}.`
    : `Python exited with code ${code}.`;
  failWorker(new Error(reason));
});

function exchangePrompt(prompt) {
  return waitForModel().then(() => new Promise((resolve, reject) => {
    pendingReplies.push({ resolve, reject });
    pythonProcess.stdin.write(`${JSON.stringify({ prompt })}\n`, (error) => {
      if (!error) {
        return;
      }

      const index = pendingReplies.findIndex((pending) => pending.resolve === resolve);
      if (index !== -1) {
        pendingReplies.splice(index, 1);
      }
      reject(error);
    });
  }));
}

function generateReply(prompt) {
  const reply = requestQueue.then(() => exchangePrompt(prompt));
  requestQueue = reply.catch(() => {});
  return reply;
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxRequestBytes) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/chat", ["index.html", "text/html; charset=utf-8"]],
  ["/chat.html", ["index.html", "text/html; charset=utf-8"]],
]);

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;

  if (pathname === "/api/status") {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      sendJson(response, 405, { error: "Method not allowed." });
      return;
    }
    sendJson(response, workerError ? 503 : 200, {
      ready: modelReady,
      error: workerError ? workerError.message : undefined,
    });
    return;
  }

  if (pathname === "/api/chat") {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJson(response, 405, { error: "Method not allowed." });
      return;
    }

    try {
      const body = await readJsonBody(request);
      if (!body || typeof body.prompt !== "string" || !body.prompt.trim()) {
        sendJson(response, 400, { error: "Enter a message before sending." });
        return;
      }
      if (body.prompt.length > maxPromptLength) {
        sendJson(response, 400, {
          error: `Messages must be ${maxPromptLength} characters or fewer.`,
        });
        return;
      }

      const reply = await generateReply(body.prompt);
      sendJson(response, 200, { reply });
    } catch (error) {
      const status = error.statusCode || 502;
      if (status >= 500) {
        console.error(`Chat request failed: ${error.message}`);
      }
      sendJson(response, status, { error: error.message });
    }
    return;
  }

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    sendJson(response, 405, { error: "Method not allowed." });
    return;
  }

  const file = staticFiles.get(pathname);
  if (!file) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }

  try {
    const contents = await fs.promises.readFile(path.join(__dirname, file[0]));
    response.writeHead(200, {
      "Content-Type": file[1],
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(contents);
  } catch (error) {
    console.error(`Could not read ${file[0]}: ${error.message}`);
    sendJson(response, 500, { error: "Could not load the requested page." });
  }
});

function openChatPage(url) {
  if (process.env.OPEN_BROWSER === "0") {
    return;
  }

  let command;
  let args;
  if (process.platform === "win32") {
    command = "rundll32.exe";
    args = ["url.dll,FileProtocolHandler", url];
  } else if (process.platform === "darwin") {
    command = "open";
    args = [url];
  } else {
    command = "xdg-open";
    args = [url];
  }

  const browser = spawn(command, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  browser.on("error", () => {
    console.warn(`Could not open a browser automatically. Visit ${url}`);
  });
  browser.unref();
}

server.on("error", (error) => {
  console.error(`Web server error: ${error.message}`);
  process.exitCode = 1;
  pythonProcess.kill();
});

server.listen(port, "0.0.0.0", () => {
  const chatUrl = `http://127.0.0.1:${port}/chat.html`;
  console.log(`Shakespeare GPT: ${chatUrl}`);
  console.log(`Loading the model with ${python}...`);
  openChatPage(chatUrl);
});

function shutdown() {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  server.close();
  pythonProcess.kill();
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, shutdown);
}
