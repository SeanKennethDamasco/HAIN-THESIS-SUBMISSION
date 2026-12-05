import React, { useEffect, useState } from "react";
import Text from "./Text";
import LoadingModal from "./LoadingModal";
import { CookingPotLoader, useLoaderTextColors } from "./HainLoaders";

/**
 * Full-screen "working on it" card for sign in / sign up, so it's obvious
 * the app is busy (the button text alone was easy to miss). The screen
 * behind dims and blurs; a HAIN cooking pot (lid rattling, steam rising)
 * sits above the title. After a few seconds a second line explains the
 * wait (the server can take a while to wake up).
 *
 *   <AuthLoadingOverlay visible={isLoading} title="Signing you in…" />
 *
 * Render it as the LAST child of the screen's root so it sits on top
 * (LoadingModal explains why this isn't a react-native Modal).
 */
const SLOW_AFTER_MS = 6000;

function AuthLoadingContent({ title }: { title: string }) {
  const colors = useLoaderTextColors();
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <CookingPotLoader />
      <Text className="mt-2 text-base font-montserrat-semibold text-center" style={[{ color: colors.title }, colors.shadow]}>
        {title}
      </Text>
      <Text className="mt-1 text-sm font-montserrat text-center" style={[{ color: colors.caption }, colors.shadow]}>
        {isSlow ? "Still working — this can take a moment." : "Please wait"}
      </Text>
    </>
  );
}

export default function AuthLoadingOverlay({ visible, title }: { visible: boolean; title: string }) {
  return (
    <LoadingModal visible={visible} label={title}>
      <AuthLoadingContent title={title} />
    </LoadingModal>
  );
}
