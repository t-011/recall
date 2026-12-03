import { afterEach, expect, test, vi } from "vitest";
import { startConversation } from "../../src/claude/conversation.js";
import { conversationRequest } from "../../src/claude/request.js";
import { ClaudeUnavailable, MissingApiKey, transportFromEnvironment } from "../../src/claude/transport.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const request = conversationRequest({ ...startConversation({ system: "You are a tutor." }), turns: [{ from: "user", text: "Hello." }] });

function answerWith(status: number, body: unknown) {
  const received: { url: string; headers: Headers; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
    received.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return received;
}

test("a missing ANTHROPIC_API_KEY says how to set it", () => {
  expect(() => transportFromEnvironment({})).toThrow(MissingApiKey);
  expect(() => transportFromEnvironment({ ANTHROPIC_API_KEY: " " })).toThrow("export ANTHROPIC_API_KEY=");
});

test("the real transport sends the request through the SDK with the key and the fallback beta", async () => {
  const reply = { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: "end_turn", usage: {} };
  const received = answerWith(200, reply);

  const answer = await transportFromEnvironment({ ANTHROPIC_API_KEY: "sk-ant-test" }).send(request);

  expect(answer).toMatchObject({ id: "msg_1" });
  expect(received).toHaveLength(1);
  expect(received[0]?.url).toContain("/v1/messages");
  expect([...(received[0]?.headers.values() ?? [])].join(" ")).toContain("sk-ant-test");
  expect(received[0]?.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
  expect(received[0]?.body).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", thinking: { type: "adaptive" } });
  expect(received[0]?.body).not.toHaveProperty("betas");
});

test("a rejected key becomes a message that says what to check", async () => {
  answerWith(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });

  const sending = transportFromEnvironment({ ANTHROPIC_API_KEY: "sk-ant-wrong" }).send(request);

  await expect(sending).rejects.toThrow(ClaudeUnavailable);
  await expect(sending).rejects.toThrow("Claude rejected ANTHROPIC_API_KEY");
});
