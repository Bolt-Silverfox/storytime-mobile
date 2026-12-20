import { useMutation, useQueryClient } from "@tanstack/react-query";
import { uploadUserAvatar } from "../../../utils/utils";
import useAuth from "../../../contexts/AuthContext";
import { Alert } from "react-native";
import {
  getUserFacingError,
  UserFacingError,
} from "../../../utils/errorMessages";

const useUploadCustomAvatar = ({ onSuccess }: { onSuccess: () => void }) => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (imageUri: string) => {
      if (!user?.id) throw new UserFacingError("Not authenticated");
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
      Alert.alert("Failed to upload avatar", getUserFacingError(err));
    },
  });
};

export default useUploadCustomAvatar;
