import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import type { ChatMessage } from "../src/types";
import { FakeWebSocket, jsonResponse, makeBall, makeScoreboard } from "./helpers";

const say = (id: number, text: string, name = "Asha"): ChatMessage => ({
  type: "chat", id, matchId: "demo", userId: `u-${name}`, name, text, createdAt: "",
});
const server = { history: [] as ChatMessage[], answer: null as { status: number; error: string } | null };

beforeEach(() => {
  server.history = [say(1, "Come on Mumbai")];
  server.answer = null;
  window.localStorage.clear();
  FakeWebSocket.reset();
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input, "http://localhost");
    if (pathname.endsWith("/scoreboard")) return jsonResponse({ scoreboard: makeScoreboard() });
    if (pathname.endsWith("/balls")) return jsonResponse({ balls: [makeBall(12)] });
    if (pathname === "/api/auth/me") {
      return jsonResponse({ user: { id: "u1", email: "me@example.com", name: "Rabi", role: "fan", createdAt: "" } });
    }
    if (pathname.endsWith("/chat")) {
      if (init?.method !== "POST") return jsonResponse({ messages: server.history });
      if (server.answer) return jsonResponse({ error: server.answer.error }, server.answer.status);
      const message = say(3, JSON.parse(String(init.body)).text, "Rabi");
      return jsonResponse({ message }, 201);
    }
    return jsonResponse({ error: "Not found" }, 404);
  });
});

const chat = () => screen.getByRole("region", { name: "Fan chat" });

async function open(loggedIn = true) {
  if (loggedIn) window.localStorage.setItem("krikbuzz.token", "tok");
  render(<App />);
  await screen.findByText("Come on Mumbai");
}

describe("fan chat", () => {
  it("lets a visitor read, and asks them to log in to write", async () => {
    await open(false);
    expect(within(chat()).getByRole("button", { name: "Log in to chat" })).toBeInTheDocument();
    expect(within(chat()).queryByLabelText("Message")).not.toBeInTheDocument();
  });

  it("shows other fans' messages as they arrive, as plain text", async () => {
    await open();
    act(() => FakeWebSocket.latest.accept());
    act(() => FakeWebSocket.latest.send(say(2, "<b>What a ball</b>", "Ben")));
    expect(within(chat()).getByText("<b>What a ball</b>")).toBeInTheDocument();
    act(() => FakeWebSocket.latest.send(say(2, "<b>What a ball</b>", "Ben")));
    expect(within(chat()).getAllByText("Ben")).toHaveLength(1);
  });

  it("sends a message and clears the box", async () => {
    await open();
    const box = await within(chat()).findByLabelText("Message");
    await userEvent.type(box, "Six please{Enter}");
    expect(await within(chat()).findByText("Six please")).toBeInTheDocument();
    expect(box).toHaveValue("");
  });

  it("says why a message was refused and keeps the text", async () => {
    await open();
    server.answer = { status: 422, error: "Message blocked: keep it respectful" };
    const box = await within(chat()).findByLabelText("Message");
    await userEvent.type(box, "rude words{Enter}");
    expect(await within(chat()).findByRole("alert")).toHaveTextContent("Message blocked");
    expect(box).toHaveValue("rude words");
  });
});
