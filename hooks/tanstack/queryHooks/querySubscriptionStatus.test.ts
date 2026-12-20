import { ApiError } from "../../../apiFetch";
import apiFetch from "../../../apiFetch";
import { getUserFacingError } from "../../../utils/errorMessages";
import querySubscriptionStatus from "./querySubscriptionStatus";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  multiRemove: jest.fn(),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock("../../../components/Icon", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../apiFetch", () => {
  const actual = jest.requireActual("../../../apiFetch");
  return { __esModule: true, ...actual, default: jest.fn() };
});

const fetchStatus = () =>
  (querySubscriptionStatus("user-1").queryFn as () => Promise<unknown>)();

it.each([
  [429, "Too many requests. Please wait a moment and try again."],
  [404, "We couldn't find that. It may have been removed."],
])(
  "shows status copy for a %i from the subscription status query",
  async (status, copy) => {
    (apiFetch as jest.Mock).mockRejectedValueOnce(
      new ApiError("raw body", status)
    );
    const err = await fetchStatus().catch((e: unknown) => e);
    expect(getUserFacingError(err)).toBe(copy);
  }
);
