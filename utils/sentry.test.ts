import * as Sentry from "@sentry/react-native";
import { clearSentryUser, setSentryUser } from "./sentry";

jest.mock("@sentry/react-native", () => ({
  init: jest.fn(),
  setUser: jest.fn(),
  reactNativeTracingIntegration: jest.fn(),
  reactNavigationIntegration: jest.fn(),
}));

describe("Sentry user", () => {
  it("identifies the parent by id only", () => {
    setSentryUser("user-1");

    expect(jest.mocked(Sentry.setUser).mock.lastCall).toStrictEqual([
      { id: "user-1" },
    ]);
  });

  it("clears the user on logout", () => {
    clearSentryUser();

    expect(Sentry.setUser).toHaveBeenLastCalledWith(null);
  });
});
