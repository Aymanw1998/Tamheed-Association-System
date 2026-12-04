// The nasheed site's service worker (owner, 2026-12-03): the installed app
// opens without internet. Registered only in a production build.
import { register } from "./serviceWorkerRegistration";

const realEnv = process.env.NODE_ENV;
afterEach(() => { process.env.NODE_ENV = realEnv; delete navigator.serviceWorker; jest.resetModules(); });

test("nothing is registered outside a production build", () => {
  const registerSw = jest.fn(() => Promise.resolve({ update: jest.fn(), addEventListener: jest.fn() }));
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { register: registerSw } });
  register();
  expect(registerSw).not.toHaveBeenCalled();
});

test("a production build registers /service-worker.js, never cached by the browser", () => {
  process.env.NODE_ENV = "production";
  const registerSw = jest.fn(() => Promise.resolve({ update: jest.fn(), addEventListener: jest.fn() }));
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { register: registerSw } });
  const { register: fresh } = require("./serviceWorkerRegistration");
  fresh();
  expect(registerSw).toHaveBeenCalledWith("/service-worker.js", { updateViaCache: "none" });
});
