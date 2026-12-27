import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AuthProvider } from "../src/auth";
import { Ask } from "../src/components/Ask";

afterEach(cleanup);

describe("ask the match", () => {
  it("asks a logged-out fan to log in", async () => {
    render(
      <AuthProvider>
        <Ask matchId="demo" onLogin={() => {}} />
      </AuthProvider>,
    );
    expect(await screen.findByRole("button", { name: "Log in to ask" })).toBeTruthy();
  });
});
