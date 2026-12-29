import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary.js";

function ThrowingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error("setMicMuted is not supported in text conversations");
  }
  return <div>Recovered workspace</div>;
}

describe("ErrorBoundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("catches child render errors, displays fallback message, and recovers on Reset View", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const onReset = vi.fn();

    let shouldThrow = true;
    function Harness() {
      return (
        <ErrorBoundary onReset={onReset}>
          <ThrowingChild shouldThrow={shouldThrow} />
        </ErrorBoundary>
      );
    }

    const { rerender } = render(<Harness />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(
      screen.getByText("setMicMuted is not supported in text conversations"),
    ).toBeInTheDocument();
    expect(consoleErrorSpy).toHaveBeenCalled();

    shouldThrow = false;
    rerender(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Reset View" }));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Recovered workspace")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
