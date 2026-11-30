// connectors.call, connectors.enqueue and dot-path tools via MutationCtx.
import { mutation, type Connectors, type ConnectorsFor } from "spacepress";

export const checkConnectors = mutation({ access: "admin" }, ({ connectors }) => {
  const now: Promise<unknown> = connectors.call("crm", "find", { q: "ada" });
  const bare: Promise<unknown> = connectors.call("crm", "ping");
  const queued: Promise<{ id: string }> = connectors.enqueue("fulfilment", "create_shipment", { order: "A-1" }, { key: "ship-A-1", delay: 30 });
  const minimal: Promise<{ id: string }> = connectors.enqueue("fulfilment", "ping");

  // Declared tools by path: typed input and output.
  const found: Promise<{ id: string; name: string }[]> = connectors.crm.find({ q: "ada" });
  const pinged: Promise<unknown> = connectors.crm.ping();
  const deals: Promise<{ id: string }[]> = connectors.crm.deals.list();
  const filtered: Promise<{ id: string }[]> = connectors.crm.deals.list({ stage: "won" });
  const deal: Promise<{ stage: string }> = connectors.crm.deals.get({ id: "d-1" });
  const posted: Promise<{ id: string }> = connectors.slack.post_message.enqueue({ channel: "#ops", text: "hi" }, { key: "k", delay: 5 });
  const listed: Promise<{ id: string }> = connectors.crm.deals.list.enqueue();
  const booked: Promise<{ id: string }> = connectors.crm.bookings.enqueue();
  const namedEnqueue: Promise<unknown> = connectors.call("crm", "bookings.enqueue");
  const pingTool: Promise<{ status: string }> = connectors.crm.ping.call();

  // @ts-expect-error the role is a string
  const wrongRole = connectors.call(42, "find");
  // @ts-expect-error enqueue options are key and delay
  const wrongOption = connectors.enqueue("fulfilment", "create_shipment", {}, { retries: 3 });
  // @ts-expect-error call takes no options
  const callOptions = connectors.call("crm", "find", {}, { key: "x" });
  // @ts-expect-error a declared tool's required input
  const missingInput = connectors.slack.post_message();
  // @ts-expect-error a declared tool's input fields
  const wrongInput = connectors.crm.deals.get({ id: 1 });
  // @ts-expect-error an undeclared tool on a declared role
  const unknownTool = connectors.crm.deals.archive();
  // @ts-expect-error an undeclared role
  const unknownRole = connectors.github.issues.create({ title: "x" });
  // @ts-expect-error path enqueue options are key and delay
  const pathOption = connectors.crm.ping.enqueue({}, { retries: 3 });
  // @ts-expect-error terminal enqueue queues bookings and returns a job ID
  const nameCollision: Promise<{ id: string }[]> = connectors.crm.bookings.enqueue();
  // @ts-expect-error undeclared Function methods are unavailable on a connector tool
  const functionCall = connectors.crm.deals.list.call(null);
  // @ts-expect-error call is reserved at the root
  const reservedRole = connectors.call.now();
  void [now, bare, queued, minimal, found, pinged, deals, filtered, deal, posted, listed, booked, namedEnqueue, pingTool];
  void [wrongRole, wrongOption, callOptions, missingInput, wrongInput, unknownTool, unknownRole, pathOption, nameCollision, functionCall, reservedRole];
  return true;
});

declare const c: Connectors;
void c;

// No connectors declared: every role and tool path is accepted, untyped.
declare const untyped: ConnectorsFor<never>;
const anyTool: Promise<unknown> = untyped.github.issues.create({ title: "x" });
const anyBare: Promise<unknown> = untyped.slack.post_message();
const anyQueued: Promise<{ id: string }> = untyped.github.issues.create.enqueue({ title: "x" }, { key: "k" });
const explicit: Promise<unknown> = untyped.call("github", "issues.create");
const functionNamedTool: Promise<unknown> = untyped.github.issues.call({ title: "x" });
const nestedEnqueue: Promise<unknown> = untyped.github.enqueue.issue();
// @ts-expect-error tool args are an object
const notObject = untyped.slack.post_message("hi");
// @ts-expect-error a role name needs a tool
const bareRole = untyped.github();
// @ts-expect-error enqueue needs a tool before it
const queueRole = untyped.github.enqueue();
// @ts-expect-error call is a tool name here and takes one optional arguments object
const wrongFunctionCall = untyped.github.issues.call(null, { title: "x" });
void [anyTool, anyBare, anyQueued, explicit, functionNamedTool, nestedEnqueue, notObject, bareRole, queueRole, wrongFunctionCall];
