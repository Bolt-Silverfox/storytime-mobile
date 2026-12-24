import { useNavigation } from "@react-navigation/native";
import { useState, useMemo } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import ErrorMessageDisplay from "../../components/ErrorMessageDisplay";
import PasswordInput from "../../components/PasswordInput";
import useAuth from "../../contexts/AuthContext";
import { RootNavigatorProp } from "../../Navigation/RootNavigator";
import { GuestNavigatorProp } from "../../Navigation/GuestNavigator";
import { makeDefaultStyles, useDefaultStyles } from "../../styles";
import LoadingOverlay from "../../components/LoadingOverlay";
import PageTitle from "../../components/PageTitle";
import SafeAreaWrapper from "../../components/UI/SafeAreaWrapper";
import CustomButton from "../../components/UI/CustomButton";
import { useTheme } from "../../theme/ThemeContext";
import { FIXED_INK_BLACK, type Tokens } from "../../theme/tokens";

const LoginScreen = () => {
  const defaultStyles = useDefaultStyles();
  const { tokens, isDark } = useTheme();
  const styles = useMemo(
    () => makeStyles(defaultStyles, tokens),
    [defaultStyles, tokens]
  );
  const navigator = useNavigation<RootNavigatorProp | GuestNavigatorProp>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const { login, isLoading, handleGoogleAuth, handleAppleAuth } = useAuth();

  return (
    <SafeAreaWrapper variant="solid">
      <View className="flex flex-1 bg-background-soft">
        <PageTitle title="" goBack={() => navigator.goBack()} />
        <ScrollView
          className=""
          contentContainerClassName=""
          showsVerticalScrollIndicator={false}
        >
          <View className="mt-8 flex flex-1 flex-col gap-y-8 px-4">
            <View style={styles.textContainer}>
              <Text style={defaultStyles.heading}>Welcome back</Text>
              <Text style={styles.text}>Glad to have you back</Text>
            </View>
            <View style={styles.form}>
              <View style={styles.formItem}>
                <Text style={defaultStyles.label}>Email:</Text>
                <TextInput
                  className={`relative h-[50px] justify-center rounded-full border px-4 font-[abeezee] text-base text-fg ${error ? "border-red-600" : "border-line"}`}
                  placeholder="Enter your email"
                  placeholderTextColor={error ? "red" : tokens.textBody}
                  onChangeText={(text) => {
                    // Clear the previous failure as soon as the field is
                    // edited, otherwise a stale "Invalid Email" sits under a
                    // corrected address and the form looks rejected when it
                    // isn't.
                    if (error) setError("");
                    setEmail(text);
                  }}
                  value={email}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  inputMode="email"
                />
                {error && <ErrorMessageDisplay errorMessage={error} />}
              </View>
              <PasswordInput
                label="Password:"
                password={password}
                setPassword={setPassword}
                placeholder="Enter your password"
              />
              <Text
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                onPress={() => (navigator as any).navigate("resetPassword")}
                className="text-right"
                style={defaultStyles.linkText}
              >
                Forgot Password?
              </Text>
            </View>
            <CustomButton
              onPress={() =>
                login({
                  email: email.trim().toLowerCase(),
                  password,
                  setErrorCb: setError,
                })
              }
              disabled={isLoading}
              text="Log in"
            />
            <View className="flex flex-row items-center gap-x-4">
              <View className="flex-1 border-b border-fg" />
              <Text className="text-center font-[abeezee] text-fg">
                Or log in with
              </Text>
              <View className="flex-1 border-b border-fg" />
            </View>
            <View className="flex flex-row items-center justify-center gap-x-6">
              <Pressable
                onPress={handleGoogleAuth}
                className="flex size-16 items-center justify-center rounded-full border border-line-soft bg-surface"
                accessibilityLabel="Sign in with Google"
                accessibilityRole="button"
                accessibilityHint="Opens Google sign-in flow"
              >
                <Image source={require("../../assets/icons/google-icon.png")} />
              </Pressable>
              {Platform.OS === "ios" && (
                <Pressable
                  onPress={() => handleAppleAuth("login")}
                  className="flex size-16 items-center justify-center rounded-full border border-line-soft bg-surface"
                  accessibilityLabel="Sign in with Apple"
                  accessibilityRole="button"
                  accessibilityHint="Opens Apple sign-in flow"
                >
                  <Image
                    source={require("../../assets/icons/apple-icon.png")}
                    style={{
                      tintColor: isDark ? tokens.textStrong : FIXED_INK_BLACK,
                    }}
                  />
                </Pressable>
              )}
            </View>
            <View className="mt-10 flex flex-col gap-y-4">
              <Text style={{ ...styles.text }}>
                Don't have an account?{" "}
                <Text
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  onPress={() => (navigator as any).navigate("signUp")}
                  style={{ ...defaultStyles.defaultText, color: tokens.link }}
                >
                  Register
                </Text>
              </Text>
              <Text style={{ ...styles.text }}>
                Signed up but haven't verified?{" "}
                <Text
                  onPress={() =>
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    (navigator as any).navigate("requestEmailVerification")
                  }
                  style={{ ...defaultStyles.defaultText, color: tokens.link }}
                >
                  Verify email
                </Text>
              </Text>
            </View>
          </View>
        </ScrollView>
        <LoadingOverlay visible={isLoading} />
      </View>
    </SafeAreaWrapper>
  );
};

export default LoginScreen;

const makeStyles = (
  defaultStyles: ReturnType<typeof makeDefaultStyles>,
  tokens: Tokens
) =>
  StyleSheet.create({
    text: {
      ...defaultStyles.defaultText,
      textAlign: "center",
    },
    textContainer: {
      gap: 8,
    },
    form: {
      gap: 20,
      width: "100%",
      maxWidth: 600,
      alignSelf: "center",
      marginBottom: 26,
    },
    formItem: {
      gap: 4,
    },
  });
