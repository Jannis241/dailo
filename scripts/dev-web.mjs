// Browser-Vorschau zum Entwickeln: Vite mit Hot Reload + das echte Backend als
// Test-Server. Die Daten liegen in .dailo-dev/ (nicht in deinen echten Daten).
//   npm run dev:web            Daten bleiben zwischen den Starts erhalten
//   npm run dev:web -- --demo  frisch mit ~4 Monaten Demo-Verlauf
import { spawn } from "node:child_process";
import { demoSql, startBackend } from "./test-backend.mjs";

const root = new URL("..", import.meta.url).pathname;
const pad = (n) => String(n).padStart(2, "0");
const d = new Date();
const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

console.log("Starte das Backend (beim ersten Mal wird es kompiliert) …");
const backend = await startBackend({ port: 4188, dir: `${root}.dailo-dev` });
if (process.argv.includes("--demo")) {
  await backend.reset();
  await backend.exec(demoSql(today, 125));
  console.log("Demo-Daten geladen.");
}
const vite = spawn("npx", ["vite"], { cwd: root, stdio: "inherit", env: { ...process.env, VITE_DAILO_BACKEND: backend.url } });
const stop = () => {
  vite.kill();
  backend.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
vite.on("exit", stop);
