import Module from "node:module";

const originalLoad = Reflect.get(Module, "_load");
Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
  if (request === "server-only") return {};
  return Reflect.apply(originalLoad, this, [request, ...args]);
});
