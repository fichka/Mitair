import { useState } from "react";
import { Platform } from "react-native";

import MitairApp from "./src/air/MitairApp";
import LandingPage from "./src/landing/LandingPage";

function webAppWasRequested(): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("app") === "1";
}

export default function App() {
  const [showProduct, setShowProduct] = useState(
    () => Platform.OS !== "web" || webAppWasRequested(),
  );

  if (showProduct) return <MitairApp />;

  return (
    <LandingPage
      onOpenApp={() => {
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", "?app=1");
        }
        setShowProduct(true);
      }}
    />
  );
}
