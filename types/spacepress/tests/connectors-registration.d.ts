import "spacepress";

interface FindInput {
  q: string;
}

declare module "spacepress" {
  interface Register {
    connectors: {
      crm: {
        find: { input: FindInput; output: { id: string; name: string }[] };
        ping: {};
        "ping.call": { output: { status: string } };
        "deals.list": { input: { stage?: string }; output: { id: string }[] };
        "deals.get": { input: { id: string }; output: { id: string; stage: string } };
        bookings: {};
        "bookings.enqueue": { output: { id: string }[] };
      };
      slack: { post_message: { input: { channel: string; text: string } } };
      call: { now: {} };
    };
  }
}
