import { useMutation, useQueryClient } from "@tanstack/react-query";
import { uploadUserAvatar } from "../../../utils/utils";
import useAuth from "../../../contexts/AuthContext";
import { Alert } from "react-native";
import { ApiError } from "../../../apiFetch";
import {
  SESSION_EXPIRED_MESSAGE,
  getUserFacingError,
} from "../../../utils/errorMessages";

const useUploadCustomAvatar = ({ onSuccess }: { onSuccess: () => void }) => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (imageUri: string) => {
      if (!user?.id) throw new Error("Not authenticated");
      return uploadUserAvatar(imageUri, user.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["userProfile", user?.id],
      });
      Alert.alert("Success", "Avatar uploaded successfully");
      onSuccess();
    },
    onError: (err) => {
      const sessionExpired =
        err.cause instanceof ApiError &&
        err.cause.status === 401 &&
        !err.cause.transientAuth;
      Alert.alert(
        "Failed to upload avatar",
        sessionExpired ? SESSION_EXPIRED_MESSAGE : getUserFacingError(err)
      );
    },
  });
};

export default useUploadCustomAvatar;
